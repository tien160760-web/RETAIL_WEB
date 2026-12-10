from typing import Annotated

from fastapi import APIRouter, Depends, Path, Query
from sqlalchemy.orm import Session

from app.core.database import get_db
from app.core.dependencies import require_role
from app.repositories.catalog_repository import CatalogRepository
from app.schemas.catalog_schema import (
    CategoryOut, ProductDetail, ProductPage, ProductWrite,
)
from app.services.catalog_service import CatalogService


router = APIRouter(tags=["Catalog"])
admin_router = APIRouter(
    prefix="/admin",
    tags=["Admin catalog"],
    dependencies=[Depends(require_role("ADMIN"))],
)

Db = Annotated[Session, Depends(get_db)]
ProductId = Annotated[int, Path(ge=1, le=2147483647)]
Page = Annotated[int, Query(ge=1, le=2147483647)]
PageSize = Annotated[int, Query(ge=1, le=100)]
CategoryFilter = Annotated[int | None, Query(ge=1, le=2147483647)]


@router.get("/categories", response_model=list[CategoryOut])
def public_categories(db: Db):
    return CatalogRepository(db).categories(admin=False)


@router.get("/products", response_model=ProductPage)
def public_products(
    db: Db, page: Page = 1, page_size: PageSize = 20,
    category_id: CategoryFilter = None,
):
    return CatalogRepository(db).products(False, page, page_size, category_id)


@router.get("/products/{product_id}", response_model=ProductDetail)
def public_product(product_id: ProductId, db: Db):
    return CatalogService(db).detail(product_id)


@admin_router.get("/categories", response_model=list[CategoryOut])
def admin_categories(db: Db):
    return CatalogRepository(db).categories(admin=True)


@admin_router.get("/products", response_model=ProductPage)
def admin_products(
    db: Db, page: Page = 1, page_size: PageSize = 20,
    category_id: CategoryFilter = None,
):
    return CatalogRepository(db).products(True, page, page_size, category_id)


@admin_router.get("/products/{product_id}", response_model=ProductDetail)
def admin_product(product_id: ProductId, db: Db):
    return CatalogService(db).detail(product_id, admin=True)


@admin_router.post("/products", response_model=ProductDetail, status_code=201)
def create_product(payload: ProductWrite, db: Db):
    return CatalogService(db).save(payload)


@admin_router.put("/products/{product_id}", response_model=ProductDetail)
def update_product(product_id: ProductId, payload: ProductWrite, db: Db):
    return CatalogService(db).save(payload, product_id)