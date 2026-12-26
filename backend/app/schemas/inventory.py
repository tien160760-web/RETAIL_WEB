from datetime import date, datetime
from decimal import Decimal
from typing import Literal

from pydantic import AliasPath, BaseModel, Field, model_validator

from app.schemas.purchase_orders import BranchOut, ID, VariantOut
from app.schemas.purchasing import Paging


class StockFilter(Paging):
    branch_id: ID | None = None
    variant_id: ID | None = None
    product_id: ID | None = None
    stock_status: Literal["low_stock", "in_stock", "out_of_stock"] | None = None


class MovementFilter(Paging):
    branch_id: ID | None = None
    variant_id: ID | None = None
    movement_type: str | None = Field(default=None, max_length=40)
    date_from: date | None = None
    date_to: date | None = None

    @model_validator(mode="after")
    def dates(self):
        if self.date_from and self.date_to and self.date_from > self.date_to:
            raise ValueError("Khoảng ngày không hợp lệ")
        return self


class Level(BranchOut, VariantOut):
    inventory_id: int
    product_id: int = Field(validation_alias=AliasPath("variant", "product_id"))
    price: Decimal = Field(validation_alias=AliasPath("variant", "price"))
    on_hand_qty: int
    reserved_qty: int
    available_qty: int
    reorder_level: int
    updated_at: datetime


class Lookup(BaseModel):
    variant_id: int
    total_on_hand: int
    total_reserved: int
    total_available: int
    branches: list[Level]


class Movement(BranchOut, VariantOut):
    movement_id: int
    movement_type: str
    reference_type: str
    reference_id: int
    qty_change: int
    balance_after: int
    created_at: datetime
    created_by: int | None
    created_by_name: str | None = Field(default=None, validation_alias=AliasPath("creator", "full_name"))
