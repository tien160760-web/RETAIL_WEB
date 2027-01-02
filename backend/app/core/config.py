from pathlib import Path

from pydantic import Field, model_validator
from pydantic_settings import BaseSettings, SettingsConfigDict


BACKEND_DIR = Path(__file__).resolve().parents[2]


class Settings(BaseSettings):
    DATABASE_URL: str
    DB_POOL_SIZE: int = Field(default=5, gt=0)
    DB_MAX_OVERFLOW: int = Field(default=5, ge=0)
    DB_POOL_RECYCLE: int = Field(default=1800, gt=0)
    SECRET_KEY: str
    ACCESS_TOKEN_EXPIRE_MINUTES: int = Field(default=60, gt=0)
    PRODUCTION: bool = False
    AUTH_REQUESTS_PER_MINUTE: int = Field(default=20, ge=1, le=1000)
    CORS_ORIGINS: list[str] = ["http://localhost:3000", "http://127.0.0.1:3000"]

    @model_validator(mode="after")
    def validate_security_config(self):
        if not self.SECRET_KEY.strip() or self.SECRET_KEY == "super-secret-jwt-key-change-in-production-2026":
            raise ValueError("SECRET_KEY must be unique and cannot use the example value")
        if self.PRODUCTION:
            if len(self.SECRET_KEY.encode("utf-8")) < 32:
                raise ValueError("Production SECRET_KEY must have at least 32 bytes")
            if self.ACCESS_TOKEN_EXPIRE_MINUTES > 60:
                raise ValueError("Production access token expiration cannot exceed 60 minutes")
            if any(not origin.startswith("https://") or "*" in origin for origin in self.CORS_ORIGINS):
                raise ValueError("Production CORS_ORIGINS must contain explicit HTTPS origins or an empty list")
        return self

    model_config = SettingsConfigDict(
        env_file=BACKEND_DIR / ".env",
        env_file_encoding="utf-8",
        extra="ignore",
    )


settings = Settings()
