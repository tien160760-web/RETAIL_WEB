from datetime import datetime
from decimal import Decimal
from typing import Annotated, Literal

from pydantic import BaseModel, ConfigDict, Field


PositiveInt = Annotated[int, Field(strict=True, ge=1, le=2147483647)]


class SalesInput(BaseModel):
    model_config = ConfigDict(extra="forbid", str_strip_whitespace=True)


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
    branch_id: PositiveInt
    address_id: PositiveInt
    payment_method: Literal["COD", "ONLINE_PAYMENT"]
    coupon_code: str | None = Field(default=None, min_length=1, max_length=50)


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


class OrderPage(BaseModel):
    items: list[OrderSummary]
    page: int
    page_size: int
    total: int


class PaymentResult(SalesInput):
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
