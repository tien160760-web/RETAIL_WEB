from datetime import datetime

from pydantic import BaseModel, ConfigDict, Field, model_validator



PHONE_PATTERN = r"^(?:0|\+84)[1-9][0-9]{8}$"


class AddressCreateRequest(BaseModel):
    model_config = ConfigDict(extra="forbid", str_strip_whitespace=True)

    recipient_name: str = Field(min_length=1, max_length=100)
    recipient_phone: str = Field(
    min_length=10,
    max_length=12,
    pattern=PHONE_PATTERN,
    description="Số điện thoại người nhận dạng 0xxxxxxxxx hoặc +84xxxxxxxxx",
    examples=["0901234567", "+84901234567"],
)
    address_line: str = Field(min_length=1)
    ward: str | None = Field(default=None, max_length=100)
    district: str | None = Field(default=None, max_length=100)
    city: str = Field(min_length=1, max_length=100)
    is_default: bool = False


class AddressUpdateRequest(BaseModel):
    model_config = ConfigDict(extra="forbid", str_strip_whitespace=True)

    recipient_name: str | None = Field(default=None, min_length=1, max_length=100)
    recipient_phone: str | None = Field(
    default=None,
    min_length=10,
    max_length=12,
    pattern=PHONE_PATTERN,
    description="Số điện thoại người nhận dạng 0xxxxxxxxx hoặc +84xxxxxxxxx",
    examples=["0901234567", "+84901234567"],
)
    address_line: str | None = Field(default=None, min_length=1)
    ward: str | None = Field(default=None, max_length=100)
    district: str | None = Field(default=None, max_length=100)
    city: str | None = Field(default=None, min_length=1, max_length=100)
    is_default: bool | None = None

    @model_validator(mode="after")
    def validate_non_nullable_fields(self):
        for name in self.model_fields_set - {"ward", "district"}:
            if getattr(self, name) is None:
                raise ValueError(f"{name} khong duoc null")
        return self


class AddressResponse(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    address_id: int
    user_id: int
    recipient_name: str
    recipient_phone: str
    address_line: str
    ward: str | None
    district: str | None
    city: str
    is_default: bool
    created_at: datetime
    updated_at: datetime


class AddressListResponse(BaseModel):
    items: list[AddressResponse]
    page: int
    page_size: int
    total: int
