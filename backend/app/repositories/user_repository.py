
from sqlalchemy import func, or_, select
from sqlalchemy.orm import Session, selectinload

from app.models.rbac import (
    User,
    Role,
    UserRole,
    UserBranchAccess,
    Branch,
)

class UserRepository:

    def __init__(self, db: Session):
        self.db = db

    def get_by_id(self, user_id: int) -> User | None:
        stmt = select(User).where(User.user_id == user_id)
        return self.db.scalar(stmt)

    def get_by_username(self, username: str) -> User | None:
        stmt = select(User).where(User.username == username)
        return self.db.scalar(stmt)

    def get_by_email(self, email: str) -> User | None:
        stmt = select(User).where(User.email == email)
        return self.db.scalar(stmt)

    def get_by_login(self, login: str) -> User | None:
        stmt = select(User).where(
            or_(
                User.username == login,
                User.email == login
            )
        )
        return self.db.scalar(stmt)

    def add(self, user: User) -> User:
        self.db.add(user)
        self.db.flush()
        return user

    def lock_by_id(self, user_id: int) -> User | None:
        """Khóa bản ghi người dùng trong transaction hiện tại."""
        stmt = (
            select(User)
            .where(User.user_id == user_id)
            .with_for_update()
            .execution_options(populate_existing=True)
        )
        return self.db.scalar(stmt)

    # Staff management - UC04

    def get_roles(self, names: list[str]) -> list[Role]:
        """Lấy danh sách vai trò theo tên."""

        stmt = select(Role).where(
            Role.role_name.in_(names)
        )

        return list(self.db.scalars(stmt))

    def get_active_branch_ids(
        self,
        branch_ids: list[int],
        *,
        for_share: bool = False,
    ) -> set[int]:
        """Lấy ID các chi nhánh đang hoạt động.

        Khi phân công nhân viên, khóa chia sẻ bản ghi
        để ngăn thay đổi trạng thái trước khi commit.
        """

        stmt = (
            select(Branch.branch_id)
            .where(
                Branch.branch_id.in_(branch_ids),
                Branch.is_active.is_(True),
            )
            .order_by(Branch.branch_id.asc())
        )

        if for_share:
            stmt = stmt.with_for_update(
                read=True,
                of=Branch,
            )

        return set(self.db.scalars(stmt))

    def assign_roles(
        self,
        user: User,
        roles: list[Role],
        actor_id: int | None = None,
    ) -> None:
        """Gán vai trò cho người dùng."""

        user.user_roles = [
            UserRole(
                role=role,
                assigned_by=actor_id,
            )
            for role in roles
        ]

    def replace_access(
        self,
        user: User,
        roles: list[Role],
        branch_ids: list[int],
        actor_id: int,
    ) -> None:
        """Thay thế vai trò và phạm vi chi nhánh."""

        # Xóa các quyền hiện tại.
        user.user_roles.clear()
        user.branch_accesses.clear()

        self.db.flush()

        # Gán vai trò mới.
        self.assign_roles(user, roles, actor_id)

        # Gán phạm vi chi nhánh mới.
        user.branch_accesses = [
            UserBranchAccess(
                branch_id=branch_id,
                assigned_by=actor_id,
            )
            for branch_id in branch_ids
        ]

        self.db.flush()

    def update(
        self,
        user: User,
        changes: dict,
    ) -> User:
        """Cập nhật thông tin tài khoản nhân viên."""

        for name, value in changes.items():
            setattr(user, name, value)

        self.db.flush()

        return user

    def list_staff(
        self,
        role_names: tuple[str, ...],
        page: int,
        page_size: int,
        search: str | None = None,
        branch_id: int | None = None,
        is_active: bool | None = None,
    ) -> tuple[list[User], int]:
        """Tìm kiếm, lọc và phân trang nhân viên."""

        # Chỉ lấy tài khoản có vai trò nhân viên.
        # Loại trừ tài khoản có thêm quyền ADMIN hoặc CUSTOMER.
        conditions = [
            User.user_roles.any(
                UserRole.role.has(
                    Role.role_name.in_(role_names)
                )
            ),
            ~User.user_roles.any(
                UserRole.role.has(
                    ~Role.role_name.in_(role_names)
                )
            ),
        ]

        # Tìm kiếm theo username, email hoặc họ tên.
        if search and search.strip():
            keyword = search.strip()

            conditions.append(
                or_(
                    User.username.icontains(
                        keyword,
                        autoescape=True,
                    ),
                    User.email.icontains(
                        keyword,
                        autoescape=True,
                    ),
                    User.full_name.icontains(
                        keyword,
                        autoescape=True,
                    ),
                )
            )

        # Lọc theo chi nhánh.
        if branch_id is not None:
            conditions.append(
                User.branch_accesses.any(
                    UserBranchAccess.branch_id == branch_id
                )
            )

        # Lọc theo trạng thái tài khoản.
        if is_active is not None:
            conditions.append(
                User.is_active.is_(is_active)
            )

        # Đếm tổng số nhân viên phù hợp.
        count_stmt = (
            select(func.count())
            .select_from(User)
            .where(*conditions)
        )

        total = self.db.scalar(count_stmt) or 0

        # Truy vấn danh sách nhân viên và phân trang.
        stmt = (
            select(User)
            .where(*conditions)
            .options(
                selectinload(User.user_roles)
                .selectinload(UserRole.role),
                selectinload(User.branch_accesses),
            )
            .order_by(User.user_id.asc())
            .offset((page - 1) * page_size)
            .limit(page_size)
        )

        users = list(self.db.scalars(stmt))

        return users, total
