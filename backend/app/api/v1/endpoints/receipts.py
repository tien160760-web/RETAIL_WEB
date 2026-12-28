from typing import Annotated
from uuid import UUID

from fastapi import APIRouter, Header, Query

from app.api.v1.procurement_dependencies import Actor, DB
from app.repositories.receipts import get_receipt, list_receipts
from app.schemas.purchase_orders import ID
from app.schemas.purchasing import Page
from app.schemas.receipts import ReceiptCreate, ReceiptFilter, ReceiptOut
from app.services.procurement import receive_purchase_order

router = APIRouter(tags=["Purchase receipts"])


@router.post("/purchase-orders/{po_id}/receipts", response_model=ReceiptOut)
def receive(db: DB, actor: Actor, po_id: ID, payload: ReceiptCreate,
            request_id: Annotated[UUID, Header(alias="Idempotency-Key")]):
    actor_id = actor.user_id
    return receive_purchase_order(
        db, po_id=po_id, received_by=actor_id, request_id=request_id, note=payload.note,
        items=[(i.po_item_id, i.received_qty) for i in payload.items],
        variants={i.po_item_id: i.variant_id for i in payload.items},
        snapshot=lambda key: ReceiptOut.model_validate(get_receipt(db, actor_id, key)),
    )


@router.get("/purchase-receipts", response_model=Page[ReceiptOut])
def receipts(db: DB, actor: Actor, filters: Annotated[ReceiptFilter, Query()]):
    return list_receipts(db, actor.user_id, filters)


@router.get("/purchase-receipts/{receipt_id}", response_model=ReceiptOut)
def detail(db: DB, actor: Actor, receipt_id: ID):
    return get_receipt(db, actor.user_id, receipt_id)
