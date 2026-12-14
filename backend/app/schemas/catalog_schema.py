from decimal import Decimal
from typing import Annotated

from pydantic import BaseModel, ConfigDict, Field, HttpUrl, model_validator


CatalogId = Annotated[int, Field(strict=True, ge=1, le=2147483647)]
Price = Annotated[Decimal, Field(gt=0, max_digits=15, decimal_places=2)]
Name = Annotated[str, Field(min_length=1, max_length=255)]
Sku = Annotated[str, Field(min_length=1, max_length=100)]
Option = Annotated[str, Field(min_length=1, max_length=50)]
Slug = Annotated[
    str,
    Field(min_length=1, max_length=255, pattern=r"^[a-z0-9]+(-[a-z0-9]+)*$"),
]


class InputModel(BaseModel):
    model_config = ConfigDict(extra="forbid", str_strip_whitespace=True)


class VariantWrite(InputModel):
    variant_id: CatalogId | None = None
    sku: Sku
    color: Option | None = None
    size: Option | None = None
    price: Price
    is_active: bool
    images: list[HttpUrl] | None = None


class ProductWrite(InputModel):
    category_id: CatalogId
    product_name: Name
    slug: Slug
    description: str | None = None
    base_price: Price
    is_active: bool
    variants: list[VariantWrite] = Field(min_length=1)
    images: list[HttpUrl] | None = None

    @model_validator(mode="after")
    def check_duplicate_variants(self):
        ids = [v.variant_id for v in self.variants if v.variant_id is not None]
        if len(ids) != len(set(ids)):
            raise ValueError("Một variant_id xuất hiện nhiều lần trong yêu cầu")

        skus = [v.sku for v in self.variants]
        if len(skus) != len(set(skus)):
            raise ValueError("Một SKU xuất hiện nhiều lần trong yêu cầu")
        return self


class CategoryOut(BaseModel):
    category_id: int
    parent_id: int | None
    category_name: str
    slug: str
    is_active: bool


class ImageOut(BaseModel):
    image_id: int
    image_url: str
    is_primary: bool
    display_order: int


class VariantOut(BaseModel):
    variant_id: int
    sku: str
    color: str | None
    size: str | None
    price: Decimal
    is_active: bool
    images: list[ImageOut]


class ProductSummary(BaseModel):
    product_id: int
    category_id: int
    product_name: str
    slug: str
    description: str | None
    base_price: Decimal
    display_price: Decimal | None
    is_active: bool
    thumbnail_url: str | None


class ProductDetail(ProductSummary):
    variants: list[VariantOut]
    images: list[ImageOut]


class VariantSummary(BaseModel):
    variant_id: int
    sku: str
    color: str | None
    size: str | None
    price: Decimal
    is_active: bool


class ProductListItem(ProductSummary):
    variant_count: int
    variants: list[VariantSummary]


class ProductPage(BaseModel):
    items: list[ProductListItem]
    total: int
    page: int
    page_size: int