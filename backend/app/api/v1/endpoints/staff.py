from typing import Annotated

from fastapi import APIRouter, Depends, Path, Query, status
from sqlalchemy.orm import Session

from app.core.database import get_db
from app.core.dependencies import require_role
from app.models.rbac import User
from app.schemas.auth_schema import UserProfileResponse
from app.schemas.staff_schema import (
    StaffAccessRequest,
    StaffCreateRequest,
    StaffListResponse,
    StaffUpdateRequest,
)
from app.services.staff_service import StaffService


router = APIRouter(
    prefix="/staff",
    tags=["Staff management (UC04)"],
)


# Dependencies


AdminUser = Annotated[
    User,
    Depends(require_role("ADMIN")),
]

Db = Annotated[
    Session,
    Depends(get_db),
]

StaffId = Annotated[
    int,
    Path(ge=1, le=2147483647),
]


# Response mapper


def _build_staff_profile(user: User) -> UserProfileResponse:
    """Chuyển dữ liệu nhân viên thành response."""

    return UserProfileResponse(
        user_id=user.user_id,
        username=user.username,
        email=user.email,
        full_name=user.full_name,
        phone=user.phone,
        is_active=user.is_active,
        roles=sorted(
            assignment.role.role_name
            for assignment in user.user_roles
        ),
        branch_ids=sorted(
            access.branch_id
            for access in user.branch_accesses
        ),
        created_at=user.created_at,
    )


# GET /api/v1/staff


@router.get(
    "",
    response_model=StaffListResponse,
    summary="Xem danh sách nhân viên",
)
def list_staff(
    current_user: AdminUser,
    db: Db,
    page: int = Query(1, ge=1),
    page_size: int = Query(20, ge=1, le=100),
    search: str | None = Query(None, max_length=255),
    branch_id: int | None = Query(
        None,
        ge=1,
        le=2147483647,
    ),
    is_active: bool | None = Query(None),
):
    """Tìm kiếm, lọc và phân trang danh sách nhân viên."""

    users, total = StaffService(db).list_staff(
        page=page,
        page_size=page_size,
        search=search,
        branch_id=branch_id,
        is_active=is_active,
    )

    return StaffListResponse(
        items=[
            _build_staff_profile(user)
            for user in users
        ],
        total=total,
        page=page,
        page_size=page_size,
    )


# POST /api/v1/staff


@router.post(
    "",
    response_model=UserProfileResponse,
    status_code=status.HTTP_201_CREATED,
    summary="Tạo tài khoản nhân viên",
)
def create_staff(
    payload: StaffCreateRequest,
    current_user: AdminUser,
    db: Db,
):
    """Tạo nhân viên và gán vai trò, phạm vi chi nhánh."""

    user = StaffService(db).create(
        payload=payload,
        actor_id=current_user.user_id,
    )

    return _build_staff_profile(user)


# PATCH /api/v1/staff/{user_id}


@router.patch(
    "/{user_id}",
    response_model=UserProfileResponse,
    summary="Cập nhật thông tin nhân viên",
)
def update_staff(
    user_id: StaffId,
    payload: StaffUpdateRequest,
    current_user: AdminUser,
    db: Db,
):
    """Cập nhật thông tin, khóa hoặc mở khóa nhân viên."""

    user = StaffService(db).update(
        user_id=user_id,
        payload=payload,
    )

    return _build_staff_profile(user)


# PUT /api/v1/staff/{user_id}/access


@router.put(
    "/{user_id}/access",
    response_model=UserProfileResponse,
    summary="Cập nhật phân quyền nhân viên",
)
def set_staff_access(
    user_id: StaffId,
    payload: StaffAccessRequest,
    current_user: AdminUser,
    db: Db,
):
    """Thay đổi vai trò và phạm vi chi nhánh của nhân viên."""

    user = StaffService(db).set_access(
        user_id=user_id,
        payload=payload,
        actor_id=current_user.user_id,
    )

    return _build_staff_profile(user)