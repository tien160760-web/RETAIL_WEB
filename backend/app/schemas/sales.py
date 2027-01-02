from datetime import datetime
from decimal import Decimal
from typing import Annotated, Literal

from pydantic import BaseModel, BeforeValidator, ConfigDict, Field, field_validator


PositiveInt = Annotated[int, Field(strict=True, ge=1, le=2147483647)]
# Use Python's whitespace rules before checking coupon length and format.
TRIM_COUPON_CODE = BeforeValidator(lambda value: value.strip() if isinstance(value, str) else value)


class SalesInput(BaseModel):
    model_config = ConfigDict(extra="forbid", str_strip_whitespace=True)

    @field_validator("*", mode="before")
    @classmethod
    def reject_nul(cls, value):
        if isinstance(value, str) and "\x00" in value:
            raise ValueError("Không chấp nhận ký tự NUL")
        return value


class ErrorDetail(BaseModel):
    field: str
    message: str


class SalesError(BaseModel):
    code: str
    message: str
    details: list[ErrorDetail] | None


class ErrorResponse(BaseModel):
    success: Literal[False]
    error: SalesError


class Quantity(SalesInput):
    quantity: PositiveInt


class CartAdd(Quantity):
    variant_id: PositiveInt


class CartLine(BaseModel):
    cart_item_id: int
    variant_id: int
    product_id: int
    product_name: str
    sku: str
    quantity: int
    unit_price: Decimal
    line_total: Decimal
    available: bool


class CartResponse(BaseModel):
    items: list[CartLine]
    subtotal_amount: Decimal


class ServingBranch(BaseModel):
    branch_id: int
    branch_name: str
    address: str


class CheckoutInput(SalesInput):
    model_config = ConfigDict(json_schema_extra={"examples": [
        {"branch_id": 2, "address_id": 1, "payment_method": "COD", "coupon_code": None}
    ]})

    branch_id: PositiveInt
    address_id: PositiveInt
    payment_method: Literal["COD", "ONLINE_PAYMENT"]
    coupon_code: Annotated[str | None, Field(min_length=1, max_length=50), TRIM_COUPON_CODE] = None


class PriceLine(BaseModel):
    variant_id: int
    quantity: int
    unit_price: Decimal
    line_total: Decimal


class PreviewLine(PriceLine):
    available_qty: int


class Totals(BaseModel):
    subtotal_amount: Decimal
    discount_amount: Decimal
    shipping_fee: Decimal
    total_amount: Decimal


class Preview(Totals):
    branch_id: int
    items: list[PreviewLine]
    in_stock: bool


class OrderLine(PriceLine):
    order_item_id: int
    product_id: int
    sku: str
    product_name: str


class OrderSummary(Totals):
    model_config = ConfigDict(from_attributes=True)

    order_id: int
    order_number: str
    branch_id: int
    payment_method: str
    payment_status: str
    order_status: str
    created_at: datetime


class OrderDetail(OrderSummary):
    recipient_name: str
    recipient_phone: str
    shipping_address: str
    cancel_reason: str | None
    coupon_id: int | None
    items: list[OrderLine]
    shipment: "ShipmentResponse | None"


class OrderPage(BaseModel):
    items: list[OrderSummary]
    page: int
    page_size: int
    total: int


class PaymentResult(SalesInput):
    model_config = ConfigDict(json_schema_extra={"examples": [
        {"order_id": 1, "transaction_ref": "SIM-example", "amount": "10.00", "status": "SUCCESS"}
    ]})

    order_id: PositiveInt
    transaction_ref: str = Field(min_length=1, max_length=100)
    amount: Decimal = Field(gt=0, max_digits=15, decimal_places=2)
    status: Literal["SUCCESS", "FAILED"]


class PaymentResponse(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    payment_id: int
    order_id: int
    payment_method: str
    transaction_ref: str | None
    amount: Decimal
    status: str
    created_at: datetime
    paid_at: datetime | None


class StatusEntry(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    status: str
    note: str | None
    changed_at: datetime


class ShipmentResponse(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    shipment_id: int
    order_id: int
    carrier_name: str | None
    tracking_number: str | None
    shipping_status: str
    shipped_at: datetime | None
    delivered_at: datetime | None


class Tracking(OrderSummary):
    history: list[StatusEntry]
    shipment: ShipmentResponse | None
    payment_deadline: datetime | None


class CancelOrder(SalesInput):
    reason: str = Field(min_length=1, max_length=500)


class ShipmentCreate(SalesInput):
    order_id: PositiveInt
    carrier_name: str = Field(min_length=1, max_length=100)
    tracking_number: str = Field(min_length=1, max_length=100)


class ShipmentUpdate(SalesInput):
    shipping_status: Literal["HANDED_TO_CARRIER", "IN_TRANSIT", "DELIVERED", "DELIVERY_FAILED"]
    cod_collected: bool = Field(default=False, strict=True)
    note: str | None = Field(default=None, min_length=1, max_length=500)
