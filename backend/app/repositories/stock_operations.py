from sqlalchemy import exists, or_, select
from sqlalchemy.orm import selectinload

from app.core.exceptions import AppException
from app.models import InventoryAdjustment, StockTransfer
from app.repositories.purchase_orders import branches
from app.repositories.purchasing import paginate, search


def has_pending_outbound(db, branch_id):
    # Deactivation holds FOR UPDATE on the branch. Transfers take FOR SHARE
    # before reserving. Never lock transfer rows here (approval locks them first).
    return db.scalar(select(exists().where(
        StockTransfer.from_branch_id == branch_id,
        StockTransfer.status == "PENDING",
    )))


def transfer_query(db, actor, branch_id=None):
    scope = branches(db, actor, "TRANSFER_CREATE", "TRANSFER_APPROVE", "TRANSFER_RECEIVE",
                     branch_id=branch_id)
    return select(StockTransfer).where(or_(
        StockTransfer.from_branch_id.in_(scope), StockTransfer.to_branch_id.in_(scope)
    )).options(selectinload(StockTransfer.items))


def adjustment_query(db, actor, branch_id=None):
    scope = branches(db, actor, "INVENTORY_ADJUST_CREATE", "INVENTORY_ADJUST_APPROVE",
                     branch_id=branch_id)
    return select(InventoryAdjustment).where(
        InventoryAdjustment.branch_id.in_(scope)
    ).options(selectinload(InventoryAdjustment.items))


def list_documents(db, actor, filters, query, number, key):
    stmt = query(db, actor, filters.branch_id)
    if filters.status:
        stmt = stmt.filter_by(status=filters.status)
    if filters.q:
        stmt = stmt.where(search(filters.q, number))
    return paginate(db, stmt.order_by(key.desc()), filters)


def detail(db, stmt):
    row = db.scalar(stmt.execution_options(populate_existing=True))
    if row is None:
        raise AppException("DOCUMENT_NOT_FOUND", "Không tìm thấy phiếu", 404)
    return row
