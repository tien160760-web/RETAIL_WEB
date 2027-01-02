from datetime import datetime

from pydantic import BaseModel, ConfigDict, Field

from app.schemas.sales import PositiveInt, SalesInput


class ReviewCreate(SalesInput):
    model_config = ConfigDict(json_schema_extra={"examples": [
        {"order_item_id": 1, "rating": 5, "comment": "Sản phẩm đúng mô tả."}
    ]})

    order_item_id: PositiveInt
    rating: int = Field(strict=True, ge=1, le=5)
    comment: str = Field(min_length=1, max_length=2000)


class PublicReview(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    product_id: int
    rating: int
    comment: str | None
    created_at: datetime


class MyReview(PublicReview):
    review_id: int
    order_item_id: int


class ProductReviews(BaseModel):
    items: list[PublicReview]
    page: int
    page_size: int
    total: int


class MyReviews(BaseModel):
    items: list[MyReview]
    page: int
    page_size: int
    total: int
