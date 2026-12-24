from sqlalchemy.orm import Session

from app.core.exceptions import AppException
from app.core.security import hash_password
from app.models.rbac import User, Role
from app.repositories.user_repository import UserRepository
from app.schemas.staff_schema import (
    STAFF_ROLES,
    StaffAccessRequest,
    StaffCreateRequest,
    StaffUpdateRequest,
)
from app.services.transaction import transaction


class StaffService:
    def __init__(self, db: Session):
        self.db = db
        self.users = UserRepository(db)


    # List staff


    def list_staff(
        self,
        page: int,
        page_size: int,
        search: str | None = None,
        branch_id: int | None = None,
        is_active: bool | None = None,
    ) -> tuple[list[User], int]:
        """Lấy danh sách nhân viên theo điều kiện lọc."""

        return self.users.list_staff(
            role_names=STAFF_ROLES,
            page=page,
            page_size=page_size,
            search=search,
            branch_id=branch_id,
            is_active=is_active,
        )


    # Validate roles and branches


    def _validate_access(
        self,
        payload: StaffAccessRequest,
    ) -> list[Role]:
        """Kiểm tra vai trò và phạm vi chi nhánh."""

        roles = self.users.get_roles(payload.roles)

        if len(roles) != len(payload.roles):
            raise AppException(
                "STAFF_ROLE_NOT_FOUND",
                "Hệ thống chưa cấu hình đầy đủ vai trò nhân viên",
                500,
            )

        active_branch_ids = self.users.get_active_branch_ids(
            payload.branch_ids
        )

        if active_branch_ids != set(payload.branch_ids):
            raise AppException(
                "INVALID_BRANCH",
                "Chi nhánh không tồn tại hoặc đã ngừng hoạt động",
                400,
            )

        return roles


    # Get and lock staff account


    def _get_staff(self, user_id: int) -> User:
        """Khóa và kiểm tra tài khoản nhân viên."""

        user = self.users.lock_by_id(user_id)

        if user is None:
            raise AppException(
                "STAFF_NOT_FOUND",
                "Không tìm thấy nhân viên",
                404,
            )

        roles = {
            assignment.role.role_name
            for assignment in user.user_roles
        }

        # Không cho phép quản lý tài khoản ADMIN,
        # CUSTOMER hoặc tài khoản không có vai trò.
        if not roles or not roles.issubset(STAFF_ROLES):
            raise AppException(
                "STAFF_NOT_FOUND",
                "Không tìm thấy nhân viên",
                404,
            )

        return user


    # Create staff
    # POST /api/v1/staff


    def create(
        self,
        payload: StaffCreateRequest,
        actor_id: int,
    ) -> User:
        """Tạo tài khoản nhân viên và gán quyền."""

        with transaction(
            self.db,
            "ACCOUNT_CONFLICT",
            "Thông tin tài khoản bị trùng hoặc xung đột",
        ):
            # Kiểm tra username.
            if self.users.get_by_username(payload.username):
                raise AppException(
                    "USERNAME_ALREADY_EXISTS",
                    "Tên đăng nhập đã được sử dụng",
                    409,
                )

            # Kiểm tra email.
            if self.users.get_by_email(payload.email):
                raise AppException(
                    "EMAIL_ALREADY_EXISTS",
                    "Email đã được sử dụng",
                    409,
                )

            # Kiểm tra vai trò và chi nhánh.
            roles = self._validate_access(payload)

            # Khởi tạo tài khoản.
            user = User(
                username=payload.username,
                email=payload.email,
                password_hash=hash_password(payload.password),
                full_name=payload.full_name,
                phone=payload.phone,
                is_active=True,
            )

            self.users.add(user)

            # Gán vai trò và phạm vi chi nhánh.
            self.users.replace_access(
                user=user,
                roles=roles,
                branch_ids=payload.branch_ids,
                actor_id=actor_id,
            )

        return user

    # ========================================================
    # Update staff
    # PATCH /api/v1/staff/{user_id}
    # ========================================================

    def update(
        self,
        user_id: int,
        payload: StaffUpdateRequest,
    ) -> User:
        """Cập nhật thông tin và trạng thái nhân viên."""

        with transaction(
            self.db,
            "ACCOUNT_CONFLICT",
            "Thông tin tài khoản bị trùng hoặc xung đột",
        ):
            user = self._get_staff(user_id)

            changes = payload.model_dump(
                exclude_unset=True
            )

            # Kiểm tra email khi có yêu cầu thay đổi.
            if "email" in changes:
                existing = self.users.get_by_email(
                    changes["email"]
                )

                if (
                    existing is not None
                    and existing.user_id != user_id
                ):
                    raise AppException(
                        "EMAIL_ALREADY_EXISTS",
                        "Email đã được sử dụng",
                        409,
                    )

            self.users.update(user, changes)

        return user

    # ========================================================
    # Update staff access
    # PUT /api/v1/staff/{user_id}/access
    # ========================================================

    def set_access(
        self,
        user_id: int,
        payload: StaffAccessRequest,
        actor_id: int,
    ) -> User:
        """Cập nhật vai trò và phạm vi chi nhánh."""

        with transaction(
            self.db,
            "STAFF_ACCESS_CONFLICT",
            "Xung đột dữ liệu khi cập nhật phân quyền",
        ):
            user = self._get_staff(user_id)

            roles = self._validate_access(payload)

            self.users.replace_access(
                user=user,
                roles=roles,
                branch_ids=payload.branch_ids,
                actor_id=actor_id,
            )

        return user