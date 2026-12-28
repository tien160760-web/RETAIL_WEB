from decimal import Decimal
from typing import Annotated

from pydantic import (
    AfterValidator,
    BaseModel,
    BeforeValidator,
    ConfigDict,
    Field,
    HttpUrl,
    StrictBool,
    StringConstraints,
    TypeAdapter,
    ValidationInfo,
    field_validator,
    model_validator,
)


# ============================================================
# Common validators
# ============================================================


def normalize_optional_text(value: object) -> object:
    if isinstance(value, str):
        return value.strip() or None

    return value


def validate_price_input(value: object) -> object:
    if isinstance(value, bool):
        raise ValueError(
            "Giá tiền không được là giá trị boolean"
        )

    if not isinstance(value, (int, float, Decimal, str)):
        raise ValueError(
            "Giá tiền phải là số hợp lệ"
        )

    if isinstance(value, str):
        return value.strip()

    return value


def validate_unique_images(
    images: list[HttpUrl],
) -> list[HttpUrl]:
    urls = [str(image) for image in images]

    if len(urls) != len(set(urls)):
        raise ValueError(
            "Danh sách hình ảnh không được chứa URL trùng lặp"
        )

    return images


# ============================================================
# Common field types
# ============================================================


CatalogId = Annotated[
    int,
    Field(
        strict=True,
        ge=1,
        le=2147483647,
    ),
]


Price = Annotated[
    Decimal,
    Field(
        gt=0,
        max_digits=15,
        decimal_places=2,
        allow_inf_nan=False,
    ),
    BeforeValidator(validate_price_input),
]


Name = Annotated[
    str,
    StringConstraints(
        strip_whitespace=True,
        min_length=1,
        max_length=255,
    ),
]


Slug = Annotated[
    str,
    StringConstraints(
        strip_whitespace=True,
        min_length=1,
        max_length=255,
        pattern=r"^[A-Za-z0-9]+(-[A-Za-z0-9]+)*$",
    ),
    AfterValidator(str.lower),
]


Sku = Annotated[
    str,
    StringConstraints(
        strip_whitespace=True,
        min_length=1,
        max_length=100,
        pattern=r"^[A-Za-z0-9_-]+$",
    ),
    AfterValidator(str.upper),
]


Option = Annotated[
    Annotated[
        str,
        StringConstraints(
            min_length=1,
            max_length=50,
        ),
    ] | None,
    BeforeValidator(normalize_optional_text),
]


ProductDescription = Annotated[
    str | None,
    BeforeValidator(normalize_optional_text),
]


ImageList = Annotated[
    list[HttpUrl],
    AfterValidator(validate_unique_images),
]


SKU_ADAPTER = TypeAdapter(Sku)


# ============================================================
# Common input model
# ============================================================


class InputModel(BaseModel):
    model_config = ConfigDict(
        extra="forbid",
    )

    @field_validator("*", mode="before")
    @classmethod
    def reject_null_character(cls, value):
        if isinstance(value, str) and "\x00" in value:
            raise ValueError(
                "Dữ liệu không được chứa ký tự NULL"
            )

        return value


# ============================================================
# Variant request
# ============================================================


class VariantWrite(InputModel):
    """Dữ liệu tạo hoặc cập nhật biến thể."""

    variant_id: CatalogId | None = Field(
        default=None,
        description=(
            "ID biến thể hiện có. "
            "Bỏ qua khi tạo biến thể mới."
        ),
    )

    sku: str = Field(
        min_length=1,
        max_length=100,
        description=(
            "SKU duy nhất. SKU mới chỉ chứa chữ cái ASCII, "
            "chữ số, dấu gạch ngang và dấu gạch dưới."
        ),
        examples=["IP15-BLACK-128"],
    )

    color: Option = Field(
        default=None,
        description="Màu sắc của biến thể.",
        examples=["Đen"],
    )

    size: Option = Field(
        default=None,
        description="Kích thước hoặc quy cách.",
        examples=["128GB"],
    )

    price: Price = Field(
        description="Giá bán phải lớn hơn 0.",
        examples=[18000000],
    )

    is_active: StrictBool = Field(
        description="Trạng thái hoạt động của biến thể.",
        examples=[True],
    )

    images: ImageList | None = Field(
        default=None,
        description=(
            "Danh sách URL ảnh biến thể. "
            "Khi cập nhật, null hoặc bỏ qua để giữ nguyên, "
            "mảng rỗng để xóa ảnh."
        ),
        examples=[
            [
                "https://example.com/iphone-black.jpg"
            ]
        ],
    )

    @field_validator("sku", mode="before")
    @classmethod
    def validate_sku(
        cls,
        value: object,
        info: ValidationInfo,
    ) -> str:
        if not isinstance(value, str):
            raise ValueError(
                "SKU phải là chuỗi ký tự"
            )

        if not value.strip():
            raise ValueError(
                "SKU không được để trống"
            )

        if "\x00" in value:
            raise ValueError(
                "SKU chứa ký tự không hợp lệ"
            )

        if info.data.get("variant_id") is None:
            return SKU_ADAPTER.validate_python(value)

        # Giữ SKU cũ để đối chiếu trong Service.
        return value

    def resolve_sku(
        self,
        current_sku: str | None = None,
    ) -> str:
        if (
            self.variant_id is not None
            and current_sku is not None
            and self.sku == current_sku
        ):
            return current_sku

        return SKU_ADAPTER.validate_python(self.sku)

    def combination_key(
        self,
    ) -> tuple[str | None, str | None]:
        return (
            self.color.casefold()
            if self.color is not None
            else None,
            self.size.casefold()
            if self.size is not None
            else None,
        )


# ============================================================
# Product request
# POST /api/v1/admin/products
# PUT /api/v1/admin/products/{product_id}
# ============================================================


class ProductWrite(InputModel):
    """Dữ liệu tạo hoặc cập nhật sản phẩm."""

    category_id: CatalogId = Field(
        description="ID danh mục trực thuộc.",
        examples=[3],
    )

    product_name: Name = Field(
        description="Tên sản phẩm.",
        examples=["iPhone 15"],
    )

    slug: Slug = Field(
        description="Slug duy nhất của sản phẩm.",
        examples=["iphone-15"],
    )

    description: ProductDescription = Field(
        default=None,
        description="Mô tả sản phẩm.",
        examples=["Điện thoại iPhone 15 chính hãng"],
    )

    base_price: Price = Field(
        description=(
            "Backend tính lại giá cơ bản theo giá thấp nhất "
            "của toàn bộ biến thể."
        ),
        examples=[18000000],
    )

    is_active: StrictBool = Field(
        description="Trạng thái hoạt động của sản phẩm.",
        examples=[True],
    )

    images: ImageList | None = Field(
        default=None,
        description=(
            "Danh sách URL ảnh sản phẩm. "
            "Khi cập nhật, null hoặc bỏ qua để giữ nguyên, "
            "mảng rỗng để xóa ảnh."
        ),
        examples=[
            [
                "https://example.com/iphone-15.jpg"
            ]
        ],
    )

    variants: list[VariantWrite] = Field(
        min_length=1,
        description="Phải có ít nhất một biến thể.",
    )

    @model_validator(mode="after")
    def validate_duplicate_variant_ids(self):
        variant_ids = [
            variant.variant_id
            for variant in self.variants
            if variant.variant_id is not None
        ]

        if len(variant_ids) != len(set(variant_ids)):
            raise ValueError(
                "Một variant_id xuất hiện nhiều lần trong yêu cầu"
            )

        return self

    @model_validator(mode="after")
    def validate_duplicate_skus(self):
        skus = [
            variant.sku.strip().upper()
            for variant in self.variants
        ]

        if len(skus) != len(set(skus)):
            raise ValueError(
                "Một SKU xuất hiện nhiều lần trong yêu cầu"
            )

        return self

    @model_validator(mode="after")
    def validate_variant_combinations(self):
        combinations: set[
            tuple[str | None, str | None]
        ] = set()

        for variant in self.variants:
            if not variant.is_active:
                continue

            key = variant.combination_key()

            if key in combinations:
                raise ValueError(
                    "Các biến thể đang hoạt động không được "
                    "trùng màu sắc và kích thước"
                )

            combinations.add(key)

        return self


# ============================================================
# Category response
# ============================================================


class CategoryOut(BaseModel):
    category_id: int
    parent_id: int | None
    category_name: str
    slug: str
    is_active: bool


# ============================================================
# Image response
# ============================================================


class ImageOut(BaseModel):
    image_id: int
    image_url: str
    is_primary: bool
    display_order: int


# ============================================================
# Variant responses
# ============================================================


class VariantSummary(BaseModel):
    variant_id: int
    sku: str
    color: str | None
    size: str | None
    price: Decimal
    is_active: bool


class VariantOut(VariantSummary):
    images: list[ImageOut]


# ============================================================
# Common product response
# ============================================================


class ProductBaseResponse(BaseModel):
    product_id: int
    category_id: int
    product_name: str
    slug: str
    description: str | None
    display_price: Decimal | None
    is_active: bool
    thumbnail_url: str | None


# ============================================================
# Admin product responses
# ============================================================


class ProductSummary(ProductBaseResponse):
    base_price: Decimal


class ProductDetail(ProductSummary):
    variants: list[VariantOut]
    images: list[ImageOut]


class ProductListItem(ProductSummary):
    variant_count: int
    variants: list[VariantSummary]


class ProductPage(BaseModel):
    items: list[ProductListItem]
    total: int
    page: int
    page_size: int


# ============================================================
# Public product responses
# ============================================================


class PublicProductSummary(ProductBaseResponse):
    base_price: Decimal | None

    @model_validator(mode="after")
    def protect_public_price(self):
        self.base_price = self.display_price
        return self


class PublicProductDetail(PublicProductSummary):
    variants: list[VariantOut]
    images: list[ImageOut]


class PublicProductListItem(PublicProductSummary):
    variant_count: int
    variants: list[VariantSummary]


class PublicProductPage(BaseModel):
    items: list[PublicProductListItem]
    total: int
    page: int
    page_size: int