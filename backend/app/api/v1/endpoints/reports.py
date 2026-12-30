from typing import Annotated

from fastapi import APIRouter, Query

from app.api.v1.procurement_dependencies import Actor, DB
from app.repositories import reports
from app.schemas.reports import Orders, Period, Product, ProductFilter, Revenue, Stock, StockFilter

router = APIRouter(prefix="/reports", tags=["Reports"])


@router.get("/revenue")
def revenue(db: DB, actor: Actor, filters: Annotated[Period, Query()]) -> list[Revenue]:
    return reports.rows(db, actor, filters, reports.REVENUE)


@router.get("/orders")
def orders(db: DB, actor: Actor, filters: Annotated[Period, Query()]) -> list[Orders]:
    return reports.rows(db, actor, filters, reports.ORDERS)


@router.get("/products")
def products(db: DB, actor: Actor, filters: Annotated[ProductFilter, Query()]) -> list[Product]:
    return reports.rows(db, actor, filters, reports.PRODUCTS)


@router.get("/inventory")
def inventory(db: DB, actor: Actor, filters: Annotated[StockFilter, Query()]) -> list[Stock]:
    return reports.rows(db, actor, filters, reports.INVENTORY)
