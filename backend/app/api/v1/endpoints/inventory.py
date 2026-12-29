from typing import Annotated

from fastapi import APIRouter, Query

from app.api.v1.procurement_dependencies import Actor, DB
from app.repositories import inventory
from app.schemas.inventory import Level, Lookup, Movement, MovementFilter, StockFilter
from app.schemas.purchase_orders import ID
from app.schemas.purchasing import Page

router = APIRouter(prefix="/inventory", tags=["Inventory"])


@router.get("", response_model=Page[Level])
def levels(db: DB, actor: Actor, filters: Annotated[StockFilter, Query()]):
    return inventory.levels(db, actor.user_id, filters)


@router.get("/variants/{variant_id}", response_model=Lookup)
def variant(db: DB, actor: Actor, variant_id: ID):
    return inventory.lookup(db, actor.user_id, variant_id)


@router.get("/movements", response_model=Page[Movement])
def movements(db: DB, actor: Actor, filters: Annotated[MovementFilter, Query()]):
    return inventory.movements(db, actor.user_id, filters)
