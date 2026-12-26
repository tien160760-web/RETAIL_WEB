from typing import Annotated, Literal

from fastapi import (
    APIRouter,
    Depends,
    Path,
    Query,
    status,
)
from sqlalchemy.orm import Session

from app.core.database import get_db
from app.core.dependencies import require_role
from app.repositories.catalog_repository import CatalogRepository
from app.schemas.catalog_schema import (
    CategoryOut,
    ProductDetail,
    ProductPage,
    ProductWrite,
)
from app.schemas.category_schema import (
    AdminCategoryResponse,
    CategoryCreateRequest,
    CategoryUpdateRequest,
)
from app.services.catalog_service import CatalogService
from app.services.category_service import CategoryService


# ============================================================
# Catalog routers
# ============================================================


router = APIRouter(
    tags=["Catalog"],
)

admin_router = APIRouter(
    prefix="/admin",
    tags=["Admin catalog"],
    dependencies=[Depends(require_role("ADMIN"))],
)


# ============================================================
# Common dependencies and parameters
# ============================================================


Db = Annotated[
    Session,
    Depends(get_db),
]

ProductId = Annotated[
    int,
    Path(ge=1, le=2147483647),
]

CategoryId = Annotated[
    int,
    Path(ge=1, le=2147483647),
]

Page = Annotated[
    int,
    Query(ge=1, le=2147483647),
]

PageSize = Annotated[
    int,
    Query(ge=1, le=100),
]

CategoryFilter = Annotated[
    int | None,
    Query(ge=1, le=2147483647),
]

SearchQuery = Annotated[
    str | None,
    Query(max_length=255),
]

ProductSort = Literal[
    "newest",
    "price_asc",
    "price_desc",
]


# ============================================================
# Public categories
# GET /api/v1/categories
# ============================================================


@router.get(
    "/categories",
    response_model=list[CategoryOut],
    status_code=status.HTTP_200_OK,
    summary="Lấy danh sách danh mục công khai",
)
def public_categories(
    db: Db,
) -> list[CategoryOut]:
    return CategoryService(db).list_public_categories()


# ============================================================
# Public product list
# GET /api/v1/products
# ============================================================


@router.get(
    "/products",
    response_model=ProductPage,
    status_code=status.HTTP_200_OK,
    summary="Lấy danh sách sản phẩm công khai",
)
def public_products(
    db: Db,
    page: Page = 1,
    page_size: PageSize = 20,
    category_id: CategoryFilter = None,
    q: SearchQuery = None,
    sort: ProductSort = "newest",
):
    return CatalogRepository(db).products(
        admin=False,
        page=page,
        page_size=page_size,
        category_id=category_id,
        q=q,
        sort=sort,
    )


# ============================================================
# Public product detail
# GET /api/v1/products/{product_id}
# ============================================================


@router.get(
    "/products/{product_id}",
    response_model=ProductDetail,
    status_code=status.HTTP_200_OK,
    summary="Lấy chi tiết sản phẩm công khai",
)
def public_product(
    product_id: ProductId,
    db: Db,
) -> ProductDetail:
    return CatalogService(db).detail(product_id)


# ============================================================
# Admin category list
# GET /api/v1/admin/categories
# ============================================================


@admin_router.get(
    "/categories",
    response_model=list[AdminCategoryResponse],
    status_code=status.HTTP_200_OK,
    summary="Lấy danh sách danh mục quản trị",
)
def admin_categories(
    db: Db,
) -> list[AdminCategoryResponse]:
    return CategoryService(db).list_admin_categories()


# ============================================================
# Admin category detail
# GET /api/v1/admin/categories/{category_id}
# ============================================================


@admin_router.get(
    "/categories/{category_id}",
    response_model=AdminCategoryResponse,
    status_code=status.HTTP_200_OK,
    summary="Lấy thông tin chi tiết danh mục",
)
def get_admin_category(
    category_id: CategoryId,
    db: Db,
) -> AdminCategoryResponse:
    return CategoryService(db).get_category(
        category_id=category_id,
    )


# ============================================================
# Create category
# POST /api/v1/admin/categories
# ============================================================


@admin_router.post(
    "/categories",
    response_model=AdminCategoryResponse,
    status_code=status.HTTP_201_CREATED,
    summary="Tạo danh mục sản phẩm",
)
def create_category(
    payload: CategoryCreateRequest,
    db: Db,
) -> AdminCategoryResponse:
    return CategoryService(db).create_category(
        payload=payload,
    )


# ============================================================
# Update category
# PATCH /api/v1/admin/categories/{category_id}
# ============================================================


@admin_router.patch(
    "/categories/{category_id}",
    response_model=AdminCategoryResponse,
    status_code=status.HTTP_200_OK,
    summary="Cập nhật thông tin và trạng thái danh mục",
)
def update_category(
    category_id: CategoryId,
    payload: CategoryUpdateRequest,
    db: Db,
) -> AdminCategoryResponse:
    return CategoryService(db).update_category(
        category_id=category_id,
        payload=payload,
    )


# ============================================================
# Admin product list
# GET /api/v1/admin/products
# ============================================================


@admin_router.get(
    "/products",
    response_model=ProductPage,
    status_code=status.HTTP_200_OK,
    summary="Lấy danh sách sản phẩm quản trị",
)
def admin_products(
    db: Db,
    page: Page = 1,
    page_size: PageSize = 20,
    category_id: CategoryFilter = None,
    q: SearchQuery = None,
    sort: ProductSort = "newest",
    is_active: bool | None = None,
):
    return CatalogRepository(db).products(
        admin=True,
        page=page,
        page_size=page_size,
        category_id=category_id,
        q=q,
        sort=sort,
        is_active=is_active,
    )


# ============================================================
# Admin product detail
# GET /api/v1/admin/products/{product_id}
# ============================================================


@admin_router.get(
    "/products/{product_id}",
    response_model=ProductDetail,
    status_code=status.HTTP_200_OK,
    summary="Lấy chi tiết sản phẩm quản trị",
)
def admin_product(
    product_id: ProductId,
    db: Db,
) -> ProductDetail:
    return CatalogService(db).detail(
        product_id,
        admin=True,
    )


# ============================================================
# Create product
# POST /api/v1/admin/products
# ============================================================


@admin_router.post(
    "/products",
    response_model=ProductDetail,
    status_code=status.HTTP_201_CREATED,
    summary="Tạo sản phẩm và biến thể",
)
def create_product(
    payload: ProductWrite,
    db: Db,
) -> ProductDetail:
    return CatalogService(db).save(payload)


# ============================================================
# Update product
# PUT /api/v1/admin/products/{product_id}
# ============================================================


@admin_router.put(
    "/products/{product_id}",
    response_model=ProductDetail,
    status_code=status.HTTP_200_OK,
    summary="Cập nhật sản phẩm và biến thể",
)
def update_product(
    product_id: ProductId,
    payload: ProductWrite,
    db: Db,
) -> ProductDetail:
    return CatalogService(db).save(
        payload,
        product_id,
    )