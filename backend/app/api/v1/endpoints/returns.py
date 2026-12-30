import json
from typing import Annotated

from fastapi import APIRouter, Depends, HTTPException, Query, Response
from sqlalchemy import select
from sqlalchemy.orm import Session, defer, selectinload

from app.core.database import get_db
from app.core.dependencies import require_role
from app.models import Order, Payment, Return, User
from app.schemas.returns import (
    Attempt,
    Create,
    Detail,
    Listing,
    Positive,
    Receive,
    RefundView,
    Review,
)
from app.services import returns as service
from app.services.stock import require_access
from app.services.transaction import transaction


def private(response: Response):
    response.headers["Cache-Control"] = "private, no-store"


router = APIRouter(tags=["Returns"], dependencies=[Depends(private)])
Database = Annotated[Session, Depends(get_db)]
Customer = Annotated[User, Depends(require_role("CUSTOMER"))]


def sales(db: Database, user: Annotated[User, Depends(require_role("SALES_STAFF"))]):
    if len(user.user_roles) != 1 or len(user.branch_accesses) != 1:
        raise HTTPException(403, "Phân công không hợp lệ")
    require_access(
        db, user.user_id, user.branch_accesses[0].branch_id, "RETURN_PROCESS"
    )
    return user


Staff = Annotated[User, Depends(sales)]


def detail(record, images=True):
    return Detail.model_validate(
        dict(
            **{
                key: getattr(record, key)
                for key in (
                    "return_id",
                    "order_id",
                    "return_number",
                    "return_branch_id",
                    "status",
                    "reason",
                    "rejection_reason",
                    "created_at",
                )
            },
            evidence_images=json.loads(record.evidence_images or "[]")
            if images
            else None,
            items=[
                dict(
                    **{
                        key: getattr(i, key)
                        for key in (
                            "order_item_id",
                            "variant_id",
                            "requested_qty",
                            "received_qty",
                            "restock_qty",
                            "item_condition",
                            "refund_amount",
                        )
                    },
                    damaged_qty=(i.received_qty or 0) - (i.restock_qty or 0),
                )
                for i in record.items
            ],
            refund=RefundView.model_validate(record.refund, from_attributes=True)
            if record.refund
            else None,
        )
    )


@router.post("/returns", status_code=201)
def create(data: Create, user: Customer, db: Database) -> Detail:
    with transaction(db):
        return detail(service.create(db, user, data))


def listing(db, scope, offset, status=None):
    query = (
        select(Return)
        .join(Order)
        .where(
            scope,
            Return.customer_user_id == Order.customer_user_id,
            Return.return_branch_id == Order.branch_id,
        )
        .options(
            defer(Return.evidence_images),
            selectinload(Return.items),
            selectinload(Return.refund),
        )
    )
    if status:
        query = query.where(Return.status == status)
    records = db.scalars(
        query.order_by(Return.return_id.desc()).offset(offset).limit(20)
    )
    cancelled = db.scalars(
        select(Order)
        .where(
            scope,
            Order.order_status == "CANCELLED",
            Order.payments.any(Payment.status == "SUCCESS"),
        )
        .options(selectinload(Order.refunds))
        .order_by(Order.order_id.desc())
        .offset(offset)
        .limit(20)
    )
    return {
        "items": [detail(r, False) for r in records],
        "window_days": service.window_days(),
        "cancellations": [
            {
                "order_id": o.order_id,
                "refund": next((r for r in o.refunds if r.return_id is None), None),
            }
            for o in cancelled
        ],
    }


@router.get("/returns")
def mine(user: Customer, db: Database, offset: int = Query(0, ge=0)) -> Listing:
    return listing(db, Order.customer_user_id == user.user_id, offset)


@router.get("/returns/{id}")
def one(id: Positive, user: Customer, db: Database) -> Detail:
    record = db.scalar(
        select(Return)
        .join(Order)
        .where(
            Return.return_id == id,
            Return.customer_user_id == user.user_id,
            Order.customer_user_id == user.user_id,
        )
    )
    if not record:
        raise HTTPException(404, "Không tìm thấy phiếu")
    return detail(record)


@router.get("/staff/returns", response_model=Listing | Detail)
def queue(
    user: Staff,
    db: Database,
    return_id: Positive | None = None,
    status: str | None = None,
    offset: int = Query(0, ge=0),
):
    scope = Order.branch_id == user.branch_accesses[0].branch_id
    if return_id is None:
        return listing(db, scope, offset, status=status)
    record = db.scalar(
        select(Return)
        .join(Order)
        .where(
            scope,
            Return.return_id == return_id,
            Return.return_branch_id == Order.branch_id,
            Return.customer_user_id == Order.customer_user_id,
        )
    )
    if not record:
        raise HTTPException(404, "Không tìm thấy phiếu")
    return detail(record)


@router.patch("/staff/returns/{id}/review")
def review(id: Positive, data: Review, user: Staff, db: Database) -> Detail:
    with transaction(db):
        record = service.staff_record(db, id, user)
        service.review(record, user, data)
        return detail(record, False)


@router.patch("/staff/returns/{id}/receive")
def receive(id: Positive, data: Receive, user: Staff, db: Database) -> Detail:
    with transaction(db):
        record = service.staff_record(db, id, user)
        service.receive(db, record, user, data)
        return detail(record, False)


@router.post("/staff/returns/{id}/refund")
def refund(
    id: Positive, data: Attempt, user: Staff, db: Database, cancelled: bool = False
) -> RefundView:
    """When cancelled=true, id is the cancelled order ID instead of a return ID."""
    with transaction(db):
        if cancelled:
            branch = user.branch_accesses[0].branch_id
            order = service.find_order(db, id, Order.branch_id == branch)
            service.lock_staff_scope(db, user.user_id, order.branch_id)
            record = None
        else:
            record = service.staff_record(db, id, user)
            order = record.order
        return service.refund(db, order, record, user, data)
