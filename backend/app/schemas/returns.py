from datetime import datetime
from decimal import Decimal
from typing import Annotated, Literal

from pydantic import BaseModel, ConfigDict, Field, StringConstraints

Positive = Annotated[int, Field(gt=0, le=2147483647)]
Quantity = Annotated[int, Field(ge=0, le=2147483647)]
Reason = Annotated[
    str, StringConstraints(strip_whitespace=True, min_length=1, max_length=2000)
]


class Input(BaseModel):
    model_config = ConfigDict(extra="forbid", strict=True)


class Requested(Input):
    order_item_id: Positive
    requested_qty: Positive


class Create(Input):
    request_id: Annotated[str, Field(pattern="^[a-f0-9]{32}$")] | None = None
    order_id: Positive
    reason: Reason
    items: list[Requested] = Field(min_length=1, max_length=100)
    evidence_images: list[Annotated[str, Field(max_length=2796204)]] = Field(
        default_factory=list, max_length=3
    )


class Review(Input):
    status: Literal["APPROVED", "REJECTED"]
    rejection_reason: Reason | None = None


class Received(Input):
    order_item_id: Positive
    received_qty: Quantity
    restock_qty: Quantity


class Receive(Input):
    items: list[Received] = Field(min_length=1, max_length=100)


class Attempt(Input):
    simulate_failure: bool = False


class RefundView(BaseModel):
    refund_id: int
    order_id: int
    return_id: int | None
    status: str
    amount: Decimal
    refunded_at: datetime | None
    transaction_ref: str | None


class Line(BaseModel):
    order_item_id: int
    variant_id: int
    requested_qty: int
    received_qty: int | None
    restock_qty: int | None
    damaged_qty: int
    item_condition: str | None
    refund_amount: Decimal


class Detail(BaseModel):
    return_id: int
    order_id: int
    return_number: str
    return_branch_id: int
    status: str
    reason: str
    rejection_reason: str | None
    created_at: datetime
    evidence_images: list[str] | None
    items: list[Line]
    refund: RefundView | None


class Cancellation(BaseModel):
    order_id: int
    refund: RefundView | None


class Listing(BaseModel):
    items: list[Detail]
    cancellations: list[Cancellation]
    window_days: int | None
