from typing import Annotated, Literal

from fastapi import (
    APIRouter,
    Depends,
    Path,
    Query,
    status,
)
from pydantic import BaseModel
from sqlalchemy.orm import Session

from app.core.database import get_db
from app.core.dependencies import require_role
from app.repositories.catalog_repository import CatalogRepository
from app.schemas.catalog_schema import (
    CategoryOut,
    ProductDetail,
    ProductPage,
    ProductWrite,
    PublicProductDetail,
    PublicProductPage,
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
# Product error response schemas
# ============================================================


class ProductErrorDetail(BaseModel):
    field: str
    message: str


class ProductError(BaseModel):
    code: str
    message: str
    details: list[ProductErrorDetail] | None = None


class ProductErrorResponse(BaseModel):
    success: Literal[False]
    error: ProductError


# ============================================================
# Product OpenAPI error responses
# ============================================================


def product_error_response(
    description: str,
    *errors: ProductError,
) -> dict:
    """Khai báo cấu trúc và ví dụ lỗi trên Swagger."""

    examples = {
        error.code: {
            "summary": error.code,
            "value": ProductErrorResponse(
                success=False,
                error=error,
            ).model_dump(),
        }
        for error in errors
    }

    return {
        "model": ProductErrorResponse,
        "description": description,
        "content": {
            "application/json": {
                "examples": examples,
            }
        },
    }


# ============================================================
# Authentication and authorization errors
# ============================================================


PRODUCT_ADMIN_ERRORS: dict[int | str, dict] = {
    401: product_error_response(
        "Chưa đăng nhập hoặc token không hợp lệ.",
        ProductError(
            code="HTTP_401",
            message="Token không hợp lệ hoặc đã hết hạn",
        ),
    ),

    403: product_error_response(
        "Không có quyền quản trị sản phẩm.",
        ProductError(
            code="HTTP_403",
            message="Bạn không có quyền thực hiện chức năng này",
        ),
    ),
}


# ============================================================
# Product list errors
# ============================================================


PRODUCT_LIST_ERRORS: dict[int | str, dict] = {
    422: product_error_response(
        "Tham số tìm kiếm, lọc, sắp xếp hoặc phân trang không hợp lệ.",
        ProductError(
            code="VALIDATION_ERROR",
            message="Du lieu dau vao khong hop le",
            details=[
                ProductErrorDetail(
                    field="query.q",
                    message=(
                        "String should have at most 255 characters"
                    ),
                )
            ],
        ),
    ),
}


# ============================================================
# Product detail errors
# ============================================================


PRODUCT_DETAIL_ERRORS: dict[int | str, dict] = {
    404: product_error_response(
        "Không tìm thấy sản phẩm hoặc sản phẩm không được hiển thị.",
        ProductError(
            code="PRODUCT_NOT_FOUND",
            message="Không tìm thấy sản phẩm",
        ),
    ),

    422: product_error_response(
        "ID sản phẩm không hợp lệ.",
        ProductError(
            code="VALIDATION_ERROR",
            message="Du lieu dau vao khong hop le",
            details=[
                ProductErrorDetail(
                    field="path.product_id",
                    message=(
                        "Input should be greater than or equal to 1"
                    ),
                )
            ],
        ),
    ),
}


# ============================================================
# Product create and update errors
# ============================================================


PRODUCT_WRITE_VALIDATION_ERROR = product_error_response(
    "Dữ liệu sản phẩm hoặc biến thể không hợp lệ.",

    ProductError(
        code="VALIDATION_ERROR",
        message="Du lieu dau vao khong hop le",
        details=[
            ProductErrorDetail(
                field="body.category_id",
                message="Field required",
            )
        ],
    ),

    ProductError(
        code="INVALID_VARIANT_ID",
        message="ID biến thể không hợp lệ",
    ),
)


PRODUCT_CREATE_CONFLICT_ERROR = product_error_response(
    "Dữ liệu sản phẩm hoặc biến thể bị xung đột.",

    ProductError(
        code="CATEGORY_INACTIVE",
        message="Danh mục hoặc danh mục cấp trên đã bị ẩn",
    ),

    ProductError(
        code="SLUG_ALREADY_EXISTS",
        message="Slug sản phẩm đã được sử dụng",
    ),

    ProductError(
        code="SKU_ALREADY_EXISTS",
        message="SKU đã được sử dụng",
    ),

    ProductError(
        code="VARIANT_COMBINATION_ALREADY_EXISTS",
        message=(
            "Tổ hợp màu sắc và kích thước "
            "của biến thể đã tồn tại"
        ),
    ),
)


PRODUCT_CREATE_ERRORS: dict[int | str, dict] = {
    **PRODUCT_ADMIN_ERRORS,

    404: product_error_response(
        "Không tìm thấy danh mục.",
        ProductError(
            code="CATEGORY_NOT_FOUND",
            message="Danh mục không tồn tại",
        ),
    ),

    409: PRODUCT_CREATE_CONFLICT_ERROR,

    422: PRODUCT_WRITE_VALIDATION_ERROR,
}


PRODUCT_UPDATE_ERRORS: dict[int | str, dict] = {
    **PRODUCT_ADMIN_ERRORS,

    404: product_error_response(
        "Không tìm thấy sản phẩm hoặc danh mục.",

        ProductError(
            code="PRODUCT_NOT_FOUND",
            message="Không tìm thấy sản phẩm",
        ),

        ProductError(
            code="CATEGORY_NOT_FOUND",
            message="Danh mục không tồn tại",
        ),
    ),

    409: product_error_response(
        "Dữ liệu sản phẩm hoặc biến thể bị xung đột.",

        ProductError(
            code="CATEGORY_INACTIVE",
            message="Danh mục hoặc danh mục cấp trên đã bị ẩn",
        ),

        ProductError(
            code="SLUG_ALREADY_EXISTS",
            message="Slug sản phẩm đã được sử dụng",
        ),

        ProductError(
            code="SKU_ALREADY_EXISTS",
            message="SKU đã được sử dụng",
        ),

        ProductError(
            code="VARIANT_SKU_LOCKED",
            message=(
                "Không thể thay đổi SKU của biến thể "
                "đã phát sinh giao dịch"
            ),
        ),

        ProductError(
            code="VARIANT_ATTRIBUTES_LOCKED",
            message=(
                "Không thể thay đổi màu sắc hoặc kích thước "
                "của biến thể đã phát sinh giao dịch"
            ),
        ),

        ProductError(
            code="VARIANT_COMBINATION_ALREADY_EXISTS",
            message=(
                "Tổ hợp màu sắc và kích thước "
                "của biến thể đã tồn tại"
            ),
        ),
    ),

    422: PRODUCT_WRITE_VALIDATION_ERROR,
}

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
    response_model=PublicProductPage,
    status_code=status.HTTP_200_OK,
    responses=PRODUCT_LIST_ERRORS,
    summary="Lấy danh sách sản phẩm công khai",
    description=(
        "Tìm kiếm, lọc danh mục, sắp xếp và phân trang "
        "sản phẩm đang hoạt động. "
        "Chỉ hiển thị sản phẩm thuộc danh mục và toàn bộ "
        "danh mục cấp trên đang hoạt động. "
        "Chỉ trả về các biến thể đang hoạt động. "
        "Giá hiển thị được tính từ biến thể đang hoạt động "
        "có giá thấp nhất."
    ),
)
def public_products(
    db: Db,
    page: Page = 1,
    page_size: PageSize = 20,
    category_id: CategoryFilter = None,
    q: SearchQuery = None,
    sort: ProductSort = "newest",
) -> PublicProductPage:
    result = CatalogRepository(db).products(
        admin=False,
        page=page,
        page_size=page_size,
        category_id=category_id,
        q=q,
        sort=sort,
    )

    return PublicProductPage.model_validate(result)


# ============================================================
# Public product detail
# GET /api/v1/products/{product_id}
# ============================================================


@router.get(
    "/products/{product_id}",
    response_model=PublicProductDetail,
    status_code=status.HTTP_200_OK,
    responses=PRODUCT_DETAIL_ERRORS,
    summary="Lấy chi tiết sản phẩm công khai",
    description=(
        "Lấy thông tin chi tiết sản phẩm đang hoạt động "
        "thuộc danh mục hợp lệ. "
        "Chỉ trả về các biến thể đang hoạt động "
        "và hình ảnh tương ứng. "
        "Nếu không có biến thể đang hoạt động, "
        "base_price và display_price có giá trị null."
    ),
)
def public_product(
    product_id: ProductId,
    db: Db,
) -> PublicProductDetail:
    result = CatalogService(db).detail(
        product_id=product_id,
        admin=False,
    )

    return PublicProductDetail.model_validate(result)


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
    responses={
        **PRODUCT_ADMIN_ERRORS,
        **PRODUCT_LIST_ERRORS,
    },
    summary="Lấy danh sách sản phẩm quản trị",
    description=(
        "Quản trị viên có thể xem toàn bộ sản phẩm, "
        "bao gồm sản phẩm và biến thể đã ngừng hoạt động. "
        "Hỗ trợ tìm kiếm, lọc danh mục, lọc trạng thái, "
        "sắp xếp và phân trang."
    ),
)
def admin_products(
    db: Db,
    page: Page = 1,
    page_size: PageSize = 20,
    category_id: CategoryFilter = None,
    q: SearchQuery = None,
    sort: ProductSort = "newest",
    is_active: bool | None = None,
) -> ProductPage:
    result = CatalogRepository(db).products(
        admin=True,
        page=page,
        page_size=page_size,
        category_id=category_id,
        q=q,
        sort=sort,
        is_active=is_active,
    )

    return ProductPage.model_validate(result)


# ============================================================
# Admin product detail
# GET /api/v1/admin/products/{product_id}
# ============================================================


@admin_router.get(
    "/products/{product_id}",
    response_model=ProductDetail,
    status_code=status.HTTP_200_OK,
    responses={
        **PRODUCT_ADMIN_ERRORS,
        **PRODUCT_DETAIL_ERRORS,
    },
    summary="Lấy chi tiết sản phẩm quản trị",
    description=(
        "Lấy đầy đủ thông tin sản phẩm, hình ảnh "
        "và toàn bộ biến thể, bao gồm các biến thể "
        "đã ngừng hoạt động."
    ),
)
def admin_product(
    product_id: ProductId,
    db: Db,
) -> ProductDetail:
    result = CatalogService(db).detail(
        product_id=product_id,
        admin=True,
    )

    return ProductDetail.model_validate(result)


# ============================================================
# Create product
# POST /api/v1/admin/products
# ============================================================


@admin_router.post(
    "/products",
    response_model=ProductDetail,
    status_code=status.HTTP_201_CREATED,
    responses=PRODUCT_CREATE_ERRORS,
    summary="Tạo sản phẩm và biến thể",
    description=(
        "Tạo sản phẩm mới cùng danh sách biến thể "
        "và hình ảnh trong một transaction. "
        "Danh mục và toàn bộ danh mục cấp trên "
        "phải đang hoạt động. "
        "Slug sản phẩm và SKU phải duy nhất. "
        "Không được truyền variant_id khi tạo mới. "
        "Giá cơ sở được hệ thống tự động tính "
        "từ giá thấp nhất của các biến thể."
    ),
)
def create_product(
    payload: ProductWrite,
    db: Db,
) -> ProductDetail:
    return CatalogService(db).save(
        payload=payload,
    )


# ============================================================
# Update product
# PUT /api/v1/admin/products/{product_id}
# ============================================================


@admin_router.put(
    "/products/{product_id}",
    response_model=ProductDetail,
    status_code=status.HTTP_200_OK,
    responses=PRODUCT_UPDATE_ERRORS,
    summary="Cập nhật sản phẩm và biến thể",
    description=(
        "Cập nhật thông tin sản phẩm và danh sách biến thể "
        "trong một transaction. "
        "Biến thể có variant_id được cập nhật. "
        "Biến thể không có variant_id được tạo mới. "
        "Biến thể hiện có bị bỏ khỏi request sẽ được "
        "chuyển sang trạng thái ngừng hoạt động. "
        "Không cho phép thay đổi SKU, màu sắc hoặc "
        "kích thước của biến thể đã phát sinh "
        "dữ liệu nghiệp vụ. "
        "Bỏ qua trường images hoặc gửi null để giữ nguyên "
        "hình ảnh, gửi danh sách rỗng để xóa hình ảnh."
    ),
)
def update_product(
    product_id: ProductId,
    payload: ProductWrite,
    db: Db,
) -> ProductDetail:
    return CatalogService(db).save(
        payload=payload,
        product_id=product_id,
    )