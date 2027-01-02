from datetime import datetime
from typing import Annotated, Generic, Literal, TypeVar

from pydantic import BaseModel, Field, model_validator

from app.schemas.purchase_orders import BodyID, ID, Qty
from app.schemas.purchasing import Input, Paging

Count = Annotated[int, Field(strict=True, ge=0, le=2147483647)]
Reason = Annotated[str, Field(min_length=1, max_length=2000)]
TransferStatus = Literal["PENDING", "IN_TRANSIT", "COMPLETED", "CANCELLED"]
AdjustmentStatus = Literal["PENDING_APPROVAL", "APPROVED", "REJECTED"]


class TransferFilter(Paging):
    branch_id: ID | None = None
    status: TransferStatus | None = None


class AdjustmentFilter(Paging):
    branch_id: ID | None = None
    status: AdjustmentStatus | None = None


class Shipment(Input):
    variant_id: BodyID
    shipped_qty: Qty


class Receipt(Input):
    variant_id: BodyID
    received_qty: Count


class CountLine(Input):
    variant_id: BodyID
    actual_qty: Count


Line = TypeVar("Line", Shipment, Receipt, CountLine)


class Lines(Input, Generic[Line]):
    items: list[Line] = Field(min_length=1, max_length=500)

    @model_validator(mode="after")
    def unique_variants(self):
        if len({i.variant_id for i in self.items}) != len(self.items):
            raise ValueError("Trùng biến thể")
        return self


class TransferCreate(Lines[Shipment]):
    from_branch_id: BodyID
    to_branch_id: BodyID


class Dispatch(Input):
    action: Literal["ship", "cancel"] = "ship"


class Receive(Lines[Receipt]):
    action: Literal["receive", "return"] = "receive"
    reason: Reason | None = None


class AdjustmentCreate(Lines[CountLine]):
    branch_id: BodyID
    reason: Reason


class Decision(Input):
    decision: Literal["APPROVED", "REJECTED"]
    reason: Reason | None = None

    @model_validator(mode="after")
    def rejection_reason(self):
        if self.decision == "REJECTED" and not self.reason:
            raise ValueError("Cần lý do từ chối")
        return self


class TransferLine(BaseModel):
    variant_id: int
    shipped_qty: int
    received_qty: int | None


class TransferOut(BaseModel):
    transfer_id: int
    transfer_number: str
    from_branch_id: int
    to_branch_id: int
    status: TransferStatus
    requested_by: int
    created_at: datetime
    approved_by: int | None
    shipped_at: datetime | None
    received_by: int | None
    received_at: datetime | None
    note: str | None
    items: list[TransferLine]


class AdjustmentLine(BaseModel):
    variant_id: int
    system_qty: int
    actual_qty: int
    diff_qty: int


class AdjustmentOut(BaseModel):
    adjustment_id: int
    adjustment_number: str
    branch_id: int
    status: AdjustmentStatus
    reason: str
    created_by: int
    created_at: datetime
    approved_by: int | None
    approved_at: datetime | None
    items: list[AdjustmentLine]
