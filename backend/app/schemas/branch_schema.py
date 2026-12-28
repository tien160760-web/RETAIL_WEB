from datetime import datetime
from typing import Annotated

from pydantic import (
    AfterValidator,
    BaseModel,
    ConfigDict,
    Field,
    StringConstraints,
    model_validator,
)


BranchId = Annotated[
    int,
    Field(strict=True, ge=1, le=2147483647),
]

BranchCode = Annotated[
    str,
    StringConstraints(
        strip_whitespace=True,
        min_length=1,
        max_length=50,
        pattern=r"^[A-Za-z0-9_-]+$",
    ),
    AfterValidator(str.upper),
]

BranchName = Annotated[
    str,
    StringConstraints(
        strip_whitespace=True,
        min_length=1,
        max_length=255,
    ),
]

BranchAddress = Annotated[
    str,
    StringConstraints(
        strip_whitespace=True,
        min_length=1,
    ),
]

BranchPhone = Annotated[
    str,
    StringConstraints(
        strip_whitespace=True,
        min_length=1,
        max_length=20,
        pattern=r"^\+?[0-9]+$",
    ),
]

ManagerUserId = Annotated[
    int,
    Field(strict=True, ge=1, le=2147483647),
]

# Branch create request
# POST /api/v1/branches


class BranchCreateRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    branch_code: BranchCode

    branch_name: BranchName

    address: BranchAddress

    phone: BranchPhone | None = None

    is_active: bool = Field(
        default=True,
        strict=True,
    )

# Branch update request
# PATCH /api/v1/branches/{branch_id}


class BranchUpdateRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    branch_code: BranchCode | None = None

    branch_name: BranchName | None = None

    address: BranchAddress | None = None

    phone: BranchPhone | None = None

    manager_user_id: ManagerUserId | None = None

    is_active: bool | None = Field(
        default=None,
        strict=True,
    )

    @model_validator(mode="after")
    def validate_update_fields(self):
        if not self.model_fields_set:
            raise ValueError(
                "Phải cung cấp ít nhất một trường để cập nhật"
            )

        for name in self.model_fields_set - {
            "phone",
            "manager_user_id",
        }:
            if getattr(self, name) is None:
                raise ValueError(
                    f"{name} không được null"
                )

        return self


# Branch response
# GET /api/v1/branches/{branch_id}
# POST /api/v1/branches
# PATCH /api/v1/branches/{branch_id}


class BranchResponse(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    branch_id: BranchId
    branch_code: str
    branch_name: str
    address: str
    phone: str | None
    manager_user_id: ManagerUserId | None
    manager_name: str | None
    is_active: bool
    created_at: datetime
    updated_at: datetime


# Branch list response
# GET /api/v1/branches


class BranchListResponse(BaseModel):
    items: list[BranchResponse]
    page: int
    page_size: int
    total: int