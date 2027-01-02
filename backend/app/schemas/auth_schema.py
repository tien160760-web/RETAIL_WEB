from datetime import datetime
from typing import Annotated

from pydantic import AfterValidator, BaseModel, ConfigDict, EmailStr, Field, model_validator


def validate_password_bytes(value: str) -> str:
    """Kiểm tra giới hạn 72 byte của bcrypt."""
    if len(value.encode("utf-8")) > 72:
        raise ValueError(
            "Mật khẩu vượt quá độ dài cho phép. "
            "Vui lòng sử dụng mật khẩu ngắn hơn."
        )
    return value


Password = Annotated[str, AfterValidator(validate_password_bytes)]


class RegisterRequest(BaseModel):
    username: str = Field(min_length=3, max_length=50)
    email: EmailStr
    password: Password = Field(min_length=8)
    full_name: str = Field(min_length=1, max_length=100)
    phone: str | None = Field(default=None, max_length=20)

    @model_validator(mode="after")
    def production_password_policy(self):
        # Apply to new customers and StaffCreateRequest, not existing logins.
        from app.core.config import settings
        if settings.PRODUCTION:
            folded = self.password.casefold()
            if (len(self.password) < 12 or len(set(self.password)) < 4
                    or self.password.isdecimal()
                    or folded in {self.username.casefold(), str(self.email).casefold()}):
                raise ValueError("Mật khẩu mới cần ít nhất 12 ký tự và không được quá dễ đoán")
        return self


class LoginRequest(BaseModel):
    username: str
    password: Password


class TokenResponse(BaseModel):
    access_token: str
    token_type: str = "bearer"
    user_id: int
    username: str
    roles: list[str]
    branch_ids: list[int]


class UserProfileResponse(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    user_id: int
    username: str
    email: str
    full_name: str
    phone: str | None
    is_active: bool
    roles: list[str]
    branch_ids: list[int]
    created_at: datetime


class UpdateProfileRequest(BaseModel):
    full_name: str | None = Field(
        default=None, min_length=1, max_length=100
    )
    phone: str | None = Field(default=None, max_length=20)
