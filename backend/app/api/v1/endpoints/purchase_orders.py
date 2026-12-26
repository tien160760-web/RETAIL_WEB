from typing import Annotated

from fastapi import APIRouter, Query

from app.api.v1.procurement_dependencies import Actor, DB
from app.repositories import purchase_orders as repo
from app.schemas.purchase_orders import Cancel, ID, OrderCreate, OrderFilter, OrderOut, OrderPatch
from app.schemas.purchasing import Page
from app.services import purchase_orders as service

router = APIRouter(prefix="/purchase-orders", tags=["Purchase orders"])


@router.get("", response_model=Page[OrderOut])
def list_orders(db: DB, actor: Actor, filters: Annotated[OrderFilter, Query()]):
    return repo.list_orders(db, actor.user_id, filters)


@router.get("/{po_id}", response_model=OrderOut)
def get_order(db: DB, actor: Actor, po_id: ID):
    return repo.get_order(db, actor.user_id, po_id)


@router.post("", response_model=OrderOut, status_code=201)
def create_order(db: DB, actor: Actor, payload: OrderCreate):
    return service.save(db, actor.user_id, payload)


@router.patch("/{po_id}", response_model=OrderOut)
def edit_order(db: DB, actor: Actor, po_id: ID, payload: OrderPatch):
    return service.save(db, actor.user_id, payload, po_id)


@router.post("/{po_id}/confirm", response_model=OrderOut)
def confirm_order(db: DB, actor: Actor, po_id: ID):
    return service.transition(db, actor.user_id, po_id)


@router.post("/{po_id}/cancel", response_model=OrderOut)
def cancel_order(db: DB, actor: Actor, po_id: ID, payload: Cancel | None = None):
    return service.transition(db, actor.user_id, po_id, cancel=True,
                              reason=payload.reason if payload else None)
