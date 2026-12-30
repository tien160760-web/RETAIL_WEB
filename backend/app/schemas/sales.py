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
