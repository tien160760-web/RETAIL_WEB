from typing import Annotated

from fastapi import APIRouter, Query

from app.api.v1.procurement_dependencies import Actor, DB
from app.models import InventoryAdjustment, StockTransfer
from app.repositories import stock_operations as repo
from app.schemas.purchase_orders import ID
from app.schemas.purchasing import Page
from app.schemas.stock_operations import (
    AdjustmentCreate, AdjustmentFilter, AdjustmentOut, Decision, Dispatch, Receive,
    TransferCreate, TransferFilter, TransferOut,
)
from app.services import adjustments, transfers

router = APIRouter(tags=["Stock operations"])


@router.get("/stock-transfers", response_model=Page[TransferOut])
def list_transfers(db: DB, actor: Actor, filters: Annotated[TransferFilter, Query()]):
    return repo.list_documents(db, actor.user_id, filters, repo.transfer_query,
                               StockTransfer.transfer_number, StockTransfer.transfer_id)


@router.get("/stock-transfers/{id}", response_model=TransferOut)
def get_transfer(db: DB, actor: Actor, id: ID):
    return repo.detail(db, repo.transfer_query(db, actor.user_id).filter_by(transfer_id=id))


@router.post("/stock-transfers", response_model=TransferOut, status_code=201)
def create_transfer(db: DB, actor: Actor, payload: TransferCreate):
    key = transfers.request_transfer(db, actor.user_id, payload.from_branch_id, payload.to_branch_id,
                                     {i.variant_id: i.shipped_qty for i in payload.items})
    return get_transfer(db, actor, key)


@router.patch("/stock-transfers/{id}/approve", response_model=TransferOut)
def approve_transfer(db: DB, actor: Actor, id: ID, payload: Dispatch | None = None):
    if payload and payload.action == "cancel":
        transfers.cancel_for_inactive_target(db, actor.user_id, id)
    else:
        transfers.ship_transfer(db, actor.user_id, id)
    return get_transfer(db, actor, id)


@router.patch("/stock-transfers/{id}/receive", response_model=TransferOut)
def receive_transfer(db: DB, actor: Actor, id: ID, payload: Receive):
    quantities = {i.variant_id: i.received_qty for i in payload.items}
    if payload.action == "return":
        transfers.cancel_for_inactive_target(db, actor.user_id, id, returned=quantities)
    else:
        transfers.receive_transfer(db, actor.user_id, id, quantities, payload.reason or "")
    return get_transfer(db, actor, id)


@router.get("/inventory-adjustments", response_model=Page[AdjustmentOut])
def list_adjustments(db: DB, actor: Actor, filters: Annotated[AdjustmentFilter, Query()]):
    return repo.list_documents(db, actor.user_id, filters, repo.adjustment_query,
                               InventoryAdjustment.adjustment_number, InventoryAdjustment.adjustment_id)


@router.get("/inventory-adjustments/{id}", response_model=AdjustmentOut)
def get_adjustment(db: DB, actor: Actor, id: ID):
    return repo.detail(db, repo.adjustment_query(db, actor.user_id).filter_by(adjustment_id=id))


@router.post("/inventory-adjustments", response_model=AdjustmentOut, status_code=201)
def create_adjustment(db: DB, actor: Actor, payload: AdjustmentCreate):
    key = adjustments.create_adjustment(db, actor.user_id, payload)
    return get_adjustment(db, actor, key)


@router.patch("/inventory-adjustments/{id}/approve", response_model=AdjustmentOut)
def approve_adjustment(db: DB, actor: Actor, id: ID, payload: Decision):
    adjustments.decide_adjustment(db, actor.user_id, id, payload)
    return get_adjustment(db, actor, id)
