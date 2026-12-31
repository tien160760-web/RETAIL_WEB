from sqlalchemy import func, or_, select
from sqlalchemy.orm import Session, selectinload

from app.models.rbac import Branch, User
from app.models.sales import Order


class BranchRepository:
    def __init__(self, db: Session):
        self.db = db

    # Common branch response query

    @staticmethod
    def _branch_response_query():
        return (
            select(
                Branch.branch_id,
                Branch.branch_code,
                Branch.branch_name,
                Branch.address,
                Branch.phone,
                Branch.manager_user_id,
                User.full_name.label("manager_name"),
                Branch.is_active,
                Branch.created_at,
                Branch.updated_at,
            )
            .select_from(Branch)
            .outerjoin(
                User,
                Branch.manager_user_id == User.user_id,
            )
        )

    # List branches

    def list_branches(
        self,
        page: int = 1,
        page_size: int = 20,
        search: str | None = None,
        is_active: bool | None = None,
    ):
        conditions = []

        if search and search.strip():
            keyword = search.strip()

            conditions.append(
                or_(
                    Branch.branch_code.icontains(
                        keyword, autoescape=True
                    ),
                    Branch.branch_name.icontains(
                        keyword, autoescape=True
                    ),
                    Branch.address.icontains(
                        keyword, autoescape=True
                    ),
                    Branch.phone.icontains(
                        keyword, autoescape=True
                    ),
                )
            )

        if is_active is not None:
            conditions.append(
                Branch.is_active.is_(is_active)
            )

        count_stmt = (
            select(func.count())
            .select_from(Branch)
            .where(*conditions)
        )

        total = self.db.scalar(count_stmt) or 0

        stmt = (
            self._branch_response_query()
            .where(*conditions)
            .order_by(Branch.branch_id.desc())
            .offset((page - 1) * page_size)
            .limit(page_size)
        )

        items = self.db.execute(stmt).mappings().all()

        return items, total

    # Get branch detail

    def get_branch_detail(
        self,
        branch_id: int,
    ):
        stmt = (
            self._branch_response_query()
            .where(Branch.branch_id == branch_id)
        )

        return self.db.execute(
            stmt
        ).mappings().one_or_none()

    # Get branch model

    def get_by_id(
        self,
        branch_id: int,
        *,
        for_update: bool = False,
    ) -> Branch | None:
        stmt = select(Branch).where(
            Branch.branch_id == branch_id
        )

        if for_update:
            stmt = stmt.with_for_update()

        return self.db.scalar(stmt)

    def has_open_sales_orders(self, branch_id: int) -> bool:
        # Deactivation already holds the branch lock shared by checkout. Do not
        # lock orders here: a payment may hold the order while checking the branch.
        stmt = select(Order.order_id).where(
            Order.branch_id == branch_id,
            Order.order_status.not_in(("CANCELLED", "COMPLETED")),
        )
        return self.db.scalar(stmt.limit(1)) is not None

    # Check duplicate branch code

    def branch_code_exists(
        self,
        branch_code: str,
        exclude_branch_id: int | None = None,
    ) -> bool:
        stmt = select(Branch.branch_id).where(
            func.upper(Branch.branch_code) == branch_code.upper()
        )

        if exclude_branch_id is not None:
            stmt = stmt.where(
                Branch.branch_id != exclude_branch_id
            )

        return self.db.scalar(stmt.limit(1)) is not None

    # Get manager account

    def get_manager_by_id(
        self,
        user_id: int,
        *,
        for_update: bool = False,
    ) -> User | None:
        stmt = (
            select(User)
            .options(
                selectinload(User.user_roles),
                selectinload(User.branch_accesses),
            )
            .where(User.user_id == user_id)
        )

        if for_update:
            stmt = stmt.with_for_update(of=User)

        return self.db.scalar(stmt)

    # Check manager assignment

    def manager_already_assigned(
        self,
        manager_user_id: int,
        exclude_branch_id: int | None = None,
    ) -> bool:
        stmt = select(Branch.branch_id).where(
            Branch.manager_user_id == manager_user_id
        )

        if exclude_branch_id is not None:
            stmt = stmt.where(
                Branch.branch_id != exclude_branch_id
            )

        return self.db.scalar(stmt.limit(1)) is not None

    # Create branch

    def create_branch(
        self,
        *,
        branch_code: str,
        branch_name: str,
        address: str,
        phone: str | None,
        is_active: bool,
    ) -> Branch:
        branch = Branch(
            branch_code=branch_code,
            branch_name=branch_name,
            address=address,
            phone=phone,
            is_active=is_active,
        )

        self.db.add(branch)
        self.db.flush()

        return branch

    # Update branch

    def update_branch(
        self,
        branch: Branch,
        fields: dict,
    ) -> Branch:
        allowed_fields = {
            "branch_code",
            "branch_name",
            "address",
            "phone",
            "manager_user_id",
            "is_active",
        }

        for name, value in fields.items():
            if name in allowed_fields:
                setattr(branch, name, value)

        self.db.flush()

        return branch