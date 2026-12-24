from typing import Annotated, Literal

from pydantic import (
    BaseModel,
    ConfigDict,
    EmailStr,
    Field,
    StringConstraints,
    model_validator,
)

from app.schemas.auth_schema import (
    RegisterRequest,
    UserProfileResponse,
)


# Staff roles


StaffRole = Literal[
    "BRANCH_MANAGER",
    "WAREHOUSE_STAFF",
    "SALES_STAFF",
]

STAFF_ROLES = (
    "BRANCH_MANAGER",
    "WAREHOUSE_STAFF",
    "SALES_STAFF",
)

# Common field types

BranchId = Annotated[
    int,
    Field(strict=True, ge=1, le=2147483647),
]

StaffUsername = Annotated[
    str,
    StringConstraints(
        strip_whitespace=True,
        min_length=3,
        max_length=50,
    ),
]

StaffFullName = Annotated[
    str,
    StringConstraints(
        strip_whitespace=True,
        min_length=1,
        max_length=100,
    ),
]

StaffPhone = Annotated[
    str,
    StringConstraints(
        strip_whitespace=True,
        min_length=1,
        max_length=20,
    ),
]


# Staff access request
# PUT /api/v1/staff/{user_id}/access


class StaffAccessRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    roles: list[StaffRole] = Field(
        min_length=1,
        max_length=3,
    )

    branch_ids: list[BranchId] = Field(
        min_length=1,
    )

    @model_validator(mode="after")
    def validate_unique_access(self):
        if len(set(self.roles)) != len(self.roles):
            raise ValueError(
                "Vai trò không được trùng lặp"
            )

        if len(set(self.branch_ids)) != len(self.branch_ids):
            raise ValueError(
                "Chi nhánh không được trùng lặp"
            )

        return self


# Staff create request
# POST /api/v1/staff


class StaffCreateRequest(RegisterRequest, StaffAccessRequest):
    model_config = ConfigDict(extra="forbid")

    username: StaffUsername

    email: EmailStr = Field(
        max_length=255,
    )

    full_name: StaffFullName

    phone: StaffPhone | None = None


# Staff update request
# PATCH /api/v1/staff/{user_id}


class StaffUpdateRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    email: EmailStr | None = Field(
        default=None,
        max_length=255,
    )

    full_name: StaffFullName | None = None

    phone: StaffPhone | None = None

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

        for name in self.model_fields_set - {"phone"}:
            if getattr(self, name) is None:
                raise ValueError(
                    f"{name} không được null"
                )

        return self


# Staff list response
# GET /api/v1/staff


class StaffListResponse(BaseModel):
    items: list[UserProfileResponse]
    page: int
    page_size: int
    total: int