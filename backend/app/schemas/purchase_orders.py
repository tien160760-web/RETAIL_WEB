from datetime import date, datetime
from decimal import Decimal
from typing import Annotated, Literal

from pydantic import AliasPath, BaseModel, ConfigDict, Field, model_validator

from app.schemas.purchasing import Input, Paging

ID = Annotated[int, Field(gt=0, le=2147483647)]
BodyID = Annotated[int, Field(strict=True, gt=0, le=2147483647)]
Qty = Annotated[int, Field(strict=True, gt=0, le=2147483647)]
Status = Literal["DRAFT", "PENDING_RECEIPT", "PARTIALLY_RECEIVED", "COMPLETED", "CANCELLED"]


class OrderFilter(Paging):
    status: Status | None = None
    supplier_id: ID | None = None
    branch_id: ID | None = None


class Line(Input):
    variant_id: BodyID
    ordered_qty: Qty
    unit_cost: Decimal = Field(gt=0, max_digits=15, decimal_places=2)


Lines = Annotated[list[Line], Field(min_length=1, max_length=500)]


class OrderPatch(Input):
    supplier_id: BodyID | None = None
    branch_id: BodyID | None = None
    items: Lines | None = None
    expected_delivery_date: date | None = None
    note: str | None = Field(default=None, max_length=2000)

    @model_validator(mode="after")
    def validate_order(self):
        required = {"supplier_id", "branch_id", "items"}
        if not self.model_fields_set or any(getattr(self, k) is None for k in required & self.model_fields_set):
            raise ValueError("Thiếu thông tin đơn nhập")
        if self.items:
            if len({i.variant_id for i in self.items}) != len(self.items):
                raise ValueError("Trùng biến thể")
            if sum(i.ordered_qty * i.unit_cost for i in self.items) >= 10**13:
                raise ValueError("Tổng tiền vượt giới hạn")
        return self


class OrderCreate(OrderPatch):
    supplier_id: BodyID
    branch_id: BodyID
    items: Lines


class Cancel(Input):
    reason: str | None = Field(default=None, max_length=500)


class VariantOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)
    variant_id: int
    sku: str = Field(validation_alias=AliasPath("variant", "sku"))
    color: str | None = Field(validation_alias=AliasPath("variant", "color"))
    size: str | None = Field(validation_alias=AliasPath("variant", "size"))
    product_name: str = Field(validation_alias=AliasPath("variant", "product", "product_name"))


class BranchOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)
    branch_id: int
    branch_name: str = Field(validation_alias=AliasPath("branch", "branch_name"))
    branch_code: str = Field(validation_alias=AliasPath("branch", "branch_code"))


class OrderLineOut(VariantOut):
    po_item_id: int
    ordered_qty: int
    received_qty: int
    unit_cost: Decimal
    line_total: Decimal


class OrderOut(BranchOut):
    po_id: int
    po_number: str
    supplier_id: int
    supplier_name: str = Field(validation_alias=AliasPath("supplier", "supplier_name"))
    supplier_code: str = Field(validation_alias=AliasPath("supplier", "supplier_code"))
    created_by: int
    created_by_name: str = Field(validation_alias=AliasPath("creator", "full_name"))
    expected_delivery_date: date | None
    total_amount: Decimal
    status: Status
    note: str | None
    created_at: datetime
    updated_at: datetime
    items: list[OrderLineOut]
