from datetime import datetime
from typing import Annotated, Generic, TypeVar

from pydantic import BaseModel, ConfigDict, EmailStr, Field, field_validator, model_validator


class Input(BaseModel):
    model_config = ConfigDict(extra="forbid", str_strip_whitespace=True)


class Paging(Input):
    page: int = Field(default=1, ge=1)
    page_size: int = Field(default=20, ge=1, le=100)
    q: str = Field(default="", max_length=255)


T = TypeVar("T")


class Page(BaseModel, Generic[T]):
    items: list[T]
    total: int
    page: int
    page_size: int


Code = Annotated[str, Field(min_length=1, max_length=50)]
Name = Annotated[str, Field(min_length=1, max_length=255)]
Phone = Annotated[str, Field(pattern=r"^[0-9+() -]{8,20}$")]


class SupplierPatch(Input):
    supplier_code: Code | None = None
    supplier_name: Name | None = None
    phone: Phone | None = None
    email: EmailStr | None = None
    contact_name: Annotated[str, Field(min_length=1, max_length=100)] | None = None
    address: Name | None = None
    is_active: bool | None = None

    @field_validator("phone")
    @classmethod
    def valid_phone(cls, value):
        if value and sum(c.isdigit() for c in value) < 8:
            raise ValueError("Cần ít nhất 8 chữ số")
        return value

    @model_validator(mode="after")
    def validate_patch(self):
        required = {"supplier_code", "supplier_name", "phone", "is_active"}
        if not self.model_fields_set or any(getattr(self, k) is None for k in required & self.model_fields_set):
            raise ValueError("Thiếu thông tin nhà cung cấp")
        return self


class SupplierCreate(SupplierPatch):
    supplier_code: Code
    supplier_name: Name
    phone: Phone
    is_active: bool = True


class SupplierFilter(Paging):
    is_active: bool | None = None


class SupplierOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)
    supplier_id: int
    supplier_code: str
    supplier_name: str
    phone: str
    email: str | None
    address: str | None
    contact_name: str | None
    is_active: bool
    created_at: datetime
    updated_at: datetime


class BranchChoice(BaseModel):
    model_config = ConfigDict(from_attributes=True)
    branch_id: int
    branch_name: str
    branch_code: str
    is_active: bool
