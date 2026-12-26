from datetime import datetime
from typing import Annotated

from pydantic import (
    AfterValidator,
    BaseModel,
    BeforeValidator,
    ConfigDict,
    Field,
    StrictBool,
    StringConstraints,
    field_validator,
    model_validator,
)
from pydantic.json_schema import SkipJsonSchema

from app.schemas.catalog_schema import (
    CatalogId,
    CategoryOut,
)


# ============================================================
# Common validators
# ============================================================


def normalize_category_description(value: object) -> object:
    """Chuẩn hóa mô tả danh mục và chuyển chuỗi rỗng thành None."""

    if isinstance(value, str):
        return value.strip() or None

    return value


# ============================================================
# Common field types
# ============================================================


CategoryId = CatalogId


CategoryName = Annotated[
    str,
    StringConstraints(
        strip_whitespace=True,
        min_length=1,
        max_length=150,
    ),
]


CategorySlug = Annotated[
    str,
    StringConstraints(
        strip_whitespace=True,
        min_length=1,
        max_length=180,
        pattern=r"^[A-Za-z0-9]+(-[A-Za-z0-9]+)*$",
    ),
    AfterValidator(str.lower),
]


CategoryDescription = Annotated[
    str | None,
    BeforeValidator(normalize_category_description),
]


# ============================================================
# Category create request
# POST /api/v1/admin/categories
# ============================================================


class CategoryCreateRequest(BaseModel):
    """Dữ liệu tạo danh mục sản phẩm."""

    model_config = ConfigDict(extra="forbid")

    category_name: CategoryName = Field(
        description="Tên danh mục sản phẩm.",
        examples=["Điện thoại"],
    )

    slug: CategorySlug = Field(
        description="Slug danh mục, được chuẩn hóa thành chữ thường.",
        examples=["dien-thoai"],
    )

    parent_id: CategoryId | None = Field(
        default=None,
        description="ID danh mục cha. Để null nếu là danh mục gốc.",
        examples=[1],
    )

    description: CategoryDescription = Field(
        default=None,
        description="Mô tả danh mục sản phẩm.",
        examples=["Danh mục điện thoại thông minh"],
    )

    is_active: StrictBool = Field(
        default=True,
        description="Trạng thái hoạt động của danh mục.",
        examples=[True],
    )


# ============================================================
# Category update request
# PATCH /api/v1/admin/categories/{category_id}
# ============================================================


class CategoryUpdateRequest(BaseModel):
    """Dữ liệu cập nhật từng phần thông tin danh mục."""

    model_config = ConfigDict(
        extra="forbid",
        json_schema_extra={"minProperties": 1},
    )

    category_name: CategoryName | SkipJsonSchema[None] = Field(
        default_factory=lambda: None,
        description="Tên danh mục mới.",
        examples=["Điện thoại thông minh"],
    )

    slug: CategorySlug | SkipJsonSchema[None] = Field(
        default_factory=lambda: None,
        description="Slug mới của danh mục.",
        examples=["dien-thoai-thong-minh"],
    )

    parent_id: CategoryId | None = Field(
        default=None,
        description=(
            "ID danh mục cha mới. "
            "Gửi null để chuyển thành danh mục gốc."
        ),
        examples=[1],
    )

    description: CategoryDescription = Field(
        default=None,
        description=(
            "Mô tả danh mục. "
            "Gửi null hoặc chuỗi rỗng để xóa mô tả."
        ),
        examples=["Các dòng smartphone chính hãng"],
    )

    is_active: StrictBool | SkipJsonSchema[None] = Field(
        default_factory=lambda: None,
        description="Trạng thái hoạt động của danh mục.",
        examples=[True],
    )

    @field_validator(
        "category_name",
        "slug",
        "is_active",
        mode="before",
    )
    @classmethod
    def reject_explicit_null(cls, value: object) -> object:
        """Không cho phép gửi null cho các trường bắt buộc có giá trị."""

        if value is None:
            raise ValueError("Trường này không được null")

        return value

    @model_validator(mode="after")
    def validate_update_fields(self):
        """Yêu cầu ít nhất một trường được cập nhật."""

        if not self.model_fields_set:
            raise ValueError(
                "Phải cung cấp ít nhất một trường để cập nhật"
            )

        return self


# ============================================================
# Admin category response
# GET /api/v1/admin/categories
# GET /api/v1/admin/categories/{category_id}
# POST /api/v1/admin/categories
# PATCH /api/v1/admin/categories/{category_id}
# ============================================================


class AdminCategoryResponse(CategoryOut):
    """Thông tin danh mục dành cho quản trị viên."""

    model_config = ConfigDict(from_attributes=True)

    description: str | None = Field(
        description="Mô tả danh mục.",
    )

    product_count: int = Field(
        ge=0,
        description=(
            "Tổng số sản phẩm trực tiếp thuộc danh mục, "
            "bao gồm sản phẩm đang hoạt động và đã ẩn."
        ),
    )

    created_at: datetime = Field(
        description="Thời điểm tạo danh mục.",
    )