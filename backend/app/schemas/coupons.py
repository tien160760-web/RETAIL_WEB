from datetime import datetime
from decimal import Decimal
from typing import Annotated, Literal

from pydantic import AwareDatetime, BaseModel, ConfigDict, Field, StrictBool, StringConstraints, model_validator
from pydantic.json_schema import SkipJsonSchema

from app.schemas.sales import TRIM_COUPON_CODE, PositiveInt, SalesInput, Totals


Code = Annotated[str, StringConstraints(to_upper=True, min_length=1, max_length=50,
                                        pattern=r"^[a-zA-Z0-9_-]+$"), TRIM_COUPON_CODE]
DiscountType = Literal["PERCENTAGE", "FIXED_AMOUNT"]
Amount = Annotated[Decimal, Field(gt=0, max_digits=15, decimal_places=2)]
Minimum = Annotated[Decimal, Field(ge=0, max_digits=15, decimal_places=2)]


class CouponCreate(SalesInput):
    model_config = ConfigDict(json_schema_extra={"examples": [{
        "code": "SAVE10", "discount_type": "PERCENTAGE", "discount_value": "10.00",
        "start_date": "2026-12-01T00:00:00+07:00", "end_date": "2027-02-01T00:00:00+07:00",
        "usage_limit": 100,
    }]})

    code: Code
    discount_type: DiscountType
    discount_value: Amount
    min_order_amount: Minimum = Decimal("0.00")
    max_discount_amount: Amount | None = None
    usage_limit: PositiveInt | None = None
    start_date: AwareDatetime
    end_date: AwareDatetime
    is_active: StrictBool = True


class CouponUpdate(SalesInput):
    model_config = ConfigDict(json_schema_extra={"minProperties": 1})

    # Omit unchanged fields. Only the cap and usage limit can explicitly be cleared.
    code: Code | SkipJsonSchema[None] = None
    discount_type: DiscountType | SkipJsonSchema[None] = None
    discount_value: Amount | SkipJsonSchema[None] = None
    min_order_amount: Minimum | SkipJsonSchema[None] = None
    max_discount_amount: Amount | None = None
    usage_limit: PositiveInt | None = None
    start_date: AwareDatetime | SkipJsonSchema[None] = None
    end_date: AwareDatetime | SkipJsonSchema[None] = None
    is_active: StrictBool | SkipJsonSchema[None] = None

    @model_validator(mode="after")
    def validate_patch(self):
        if not self.model_fields_set:
            raise ValueError("Cần ít nhất một trường cập nhật")
        for field in self.model_fields_set - {"max_discount_amount", "usage_limit"}:
            if getattr(self, field) is None:
                raise ValueError(f"{field} không được null")
        return self


class CouponCheck(SalesInput):
    coupon_code: Code


class CouponQuote(Totals):
    coupon_code: str


class AvailableCoupon(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    code: str
    discount_type: DiscountType
    discount_value: Decimal
    min_order_amount: Decimal
    max_discount_amount: Decimal | None
    start_date: datetime
    end_date: datetime


class CouponResponse(AvailableCoupon):
    coupon_id: int
    usage_limit: int | None
    used_count: int
    is_active: bool
    created_at: datetime


class CouponPage(BaseModel):
    items: list[CouponResponse]
    page: int
    page_size: int
    total: int


class AvailablePage(BaseModel):
    items: list[AvailableCoupon]
    page: int
    page_size: int
    total: int
