from typing import Annotated

from fastapi import Depends, Path, Query
from sqlalchemy.orm import Session

from app.core.database import get_db
from app.core.dependencies import require_role
from app.models import User
from app.schemas.sales import ErrorResponse


Db = Annotated[Session, Depends(get_db)]
Customer = Annotated[User, Depends(require_role("CUSTOMER"))]
ResourceId = Annotated[int, Path(ge=1, le=2147483647)]
Page = Annotated[int, Query(ge=1, le=2147483647)]
PageSize = Annotated[int, Query(ge=1, le=100)]


def errors(*codes: int):
    descriptions = {
        400: "Dữ liệu không đáp ứng quy tắc nghiệp vụ",
        401: "Thiếu hoặc sai Bearer token",
        403: "Không có quyền thao tác",
        404: "Không tìm thấy trong phạm vi truy cập",
        409: "Xung đột dữ liệu hoặc trạng thái",
        422: "Dữ liệu đầu vào không hợp lệ",
    }
    return {code: {"model": ErrorResponse, "description": descriptions[code]} for code in codes}
