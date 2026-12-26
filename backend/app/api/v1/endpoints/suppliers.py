from typing import Annotated

from fastapi import APIRouter, Query

from app.api.v1.procurement_dependencies import Actor, DB
from app.schemas.purchasing import Page, SupplierCreate, SupplierFilter, SupplierOut, SupplierPatch
from app.services import suppliers

router = APIRouter(prefix="/suppliers", tags=["Suppliers"])


@router.get("", response_model=Page[SupplierOut])
def list_suppliers(db: DB, actor: Actor, filters: Annotated[SupplierFilter, Query()]):
    return suppliers.list_suppliers(db, actor.user_id, filters)


@router.get("/{supplier_id}", response_model=SupplierOut)
def get_supplier(db: DB, actor: Actor, supplier_id: int):
    return suppliers.get_supplier(db, actor.user_id, supplier_id)


@router.post("", response_model=SupplierOut, status_code=201)
def create_supplier(db: DB, actor: Actor, payload: SupplierCreate):
    return suppliers.save(db, actor.user_id, payload)


@router.patch("/{supplier_id}", response_model=SupplierOut)
def update_supplier(db: DB, actor: Actor, supplier_id: int, payload: SupplierPatch):
    return suppliers.save(db, actor.user_id, payload, supplier_id)
