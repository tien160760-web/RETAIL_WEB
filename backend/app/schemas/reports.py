from datetime import date
from decimal import Decimal
from typing import Literal

from pydantic import BaseModel, ConfigDict, Field, model_validator


class Scope(BaseModel):
    model_config = ConfigDict(extra="forbid")
    branch_id: int | None = Field(None, gt=0, le=2147483647)


class Period(Scope):
    date_from: date = Field(description="Inclusive, Asia/Ho_Chi_Minh")
    date_to: date = Field(description="Inclusive, Asia/Ho_Chi_Minh")

    @model_validator(mode="after")
    def check_period(self):
        if self.date_from > self.date_to:
            raise ValueError("date_from must not exceed date_to")
        return self


class ProductFilter(Period):
    ranking: Literal["best", "slow"] = "best"
    limit: int = Field(10, ge=1, le=100)


class StockFilter(Scope):
    variant_id: int | None = Field(None, gt=0, le=2147483647)
    limit: int = Field(100, ge=1, le=500)
    offset: int = Field(0, ge=0, le=2147483647)


class BranchRow(BaseModel):
    branch_id: int
    branch_name: str


class Revenue(BranchRow):
    report_date: date
    net_revenue: Decimal
    refunds_paid: Decimal = Field(description="Payouts on refund date, do not deduct again")


class Orders(BranchRow):
    report_date: date
    total_orders: int
    average_order_value: Decimal


class Product(BranchRow):
    product_id: int
    product_name: str
    units_sold: int


class Stock(BranchRow):
    variant_id: int
    sku: str
    product_name: str
    on_hand_qty: int
    reserved_qty: int
    available_qty: int
    stock_status: str
