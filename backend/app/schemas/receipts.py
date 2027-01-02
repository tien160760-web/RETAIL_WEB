from datetime import datetime
from decimal import Decimal

from pydantic import AliasPath, Field, computed_field

from app.schemas.purchase_orders import BodyID, BranchOut, ID, Qty, VariantOut
from app.schemas.purchasing import Input, Paging


class ReceiptLine(Input):
    po_item_id: BodyID
    variant_id: BodyID
    received_qty: Qty


class ReceiptCreate(Input):
    note: str | None = Field(default=None, max_length=2000)
    items: list[ReceiptLine] = Field(min_length=1, max_length=500)


class ReceiptFilter(Paging):
    branch_id: ID | None = None
    po_id: ID | None = None


class ReceiptLineOut(VariantOut):
    receipt_item_id: int
    po_item_id: int
    received_qty: int
    unit_cost: Decimal

    @computed_field
    @property
    def line_total(self) -> Decimal:
        return self.received_qty * self.unit_cost


class ReceiptOut(BranchOut):
    receipt_id: int
    receipt_number: str
    po_id: int
    po_number: str = Field(validation_alias=AliasPath("purchase_order", "po_number"))
    supplier_name: str = Field(validation_alias=AliasPath("purchase_order", "supplier", "supplier_name"))
    received_by: int
    received_by_name: str = Field(validation_alias=AliasPath("receiver", "full_name"))
    received_at: datetime
    note: str | None
    items: list[ReceiptLineOut]

    @computed_field
    @property
    def total_received_qty(self) -> int:
        return sum(i.received_qty for i in self.items)

    @computed_field
    @property
    def total_amount(self) -> Decimal:
        return sum((i.line_total for i in self.items), Decimal(0))
