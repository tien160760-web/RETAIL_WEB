from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app.core.exceptions import AppException
from app.repositories.branch_repository import BranchRepository
from app.repositories.purchase_orders import has_open_orders
from app.repositories.return_workflow import has_unsettled_returns
from app.repositories.stock_operations import (
    has_in_transit_transfer,
    has_pending_adjustment,
    has_pending_outbound,
)
from app.schemas.branch_schema import (
    BranchCreateRequest,
    BranchUpdateRequest,
    BranchResponse,
    BranchListResponse,
)


class BranchService:
    def __init__(self, db: Session):
        self.db = db
        self.branches = BranchRepository(db)

    # List branches

    def list_branches(
        self,
        page: int = 1,
        page_size: int = 20,
        search: str | None = None,
        is_active: bool | None = None,
    ) -> BranchListResponse:
        items, total = self.branches.list_branches(
            page=page,
            page_size=page_size,
            search=search,
            is_active=is_active,
        )

        return BranchListResponse(
            items=[
                BranchResponse.model_validate(item)
                for item in items
            ],
            page=page,
            page_size=page_size,
            total=total,
        )

    # Get branch detail

    def get_branch(
        self,
        branch_id: int,
    ) -> BranchResponse:
        branch = self.branches.get_branch_detail(branch_id)

        if branch is None:
            raise AppException(
                "BRANCH_NOT_FOUND",
                "Không tìm thấy chi nhánh",
                404,
            )

        return BranchResponse.model_validate(branch)

    # Validate branch code

    def _validate_branch_code(
        self,
        branch_code: str,
        exclude_branch_id: int | None = None,
    ) -> None:
        if self.branches.branch_code_exists(
            branch_code=branch_code,
            exclude_branch_id=exclude_branch_id,
        ):
            raise AppException(
                "BRANCH_CODE_ALREADY_EXISTS",
                "Mã chi nhánh đã tồn tại",
                409,
            )

    # Validate branch manager

    def _validate_manager(
        self,
        manager_user_id: int,
        branch_id: int,
    ) -> None:
        manager = self.branches.get_manager_by_id(
            manager_user_id,
            for_update=True,
        )

        if manager is None:
            raise AppException(
                "INVALID_BRANCH_MANAGER",
                "Người quản lý không tồn tại",
                422,
            )

        if not manager.is_active:
            raise AppException(
                "INVALID_BRANCH_MANAGER",
                "Tài khoản người quản lý đã bị vô hiệu hóa",
                422,
            )

        roles = {
            assignment.role.role_name
            for assignment in manager.user_roles
        }

        if roles != {"BRANCH_MANAGER"}:
            raise AppException(
                "INVALID_BRANCH_MANAGER",
                "Người quản lý phải có đúng vai trò BRANCH_MANAGER",
                422,
            )

        if self.branches.manager_already_assigned(
            manager_user_id=manager_user_id,
            exclude_branch_id=branch_id,
        ):
            raise AppException(
                "MANAGER_ALREADY_ASSIGNED",
                "Người quản lý đã được gán cho chi nhánh khác",
                409,
            )

        branch_ids = {
            access.branch_id
            for access in manager.branch_accesses
        }

        if branch_ids != {branch_id}:
            raise AppException(
                "MANAGER_BRANCH_MISMATCH",
                "Người quản lý phải được phân công đúng chi nhánh này",
                422,
            )

    # Handle database integrity errors

    @staticmethod
    def _handle_integrity_error(
        exc: IntegrityError,
    ) -> None:
        diag = getattr(exc.orig, "diag", None)
        constraint = getattr(diag, "constraint_name", None)

        if constraint == "ix_branches_branch_code":
            raise AppException(
                "BRANCH_CODE_ALREADY_EXISTS",
                "Mã chi nhánh đã tồn tại",
                409,
            ) from exc

        raise exc

    # Create branch

    def create_branch(
        self,
        payload: BranchCreateRequest,
    ) -> BranchResponse:
        try:
            self._validate_branch_code(
                payload.branch_code
            )

            branch = self.branches.create_branch(
                branch_code=payload.branch_code,
                branch_name=payload.branch_name,
                address=payload.address,
                phone=payload.phone,
                is_active=payload.is_active,
            )

            result = self.get_branch(branch.branch_id)

            self.db.commit()

            return result

        except IntegrityError as exc:
            self.db.rollback()
            self._handle_integrity_error(exc)

        except Exception:
            self.db.rollback()
            raise

    # Update branch

    def update_branch(
        self,
        branch_id: int,
        payload: BranchUpdateRequest,
    ) -> BranchResponse:
        try:
            branch = self.branches.get_by_id(
                branch_id,
                for_update=True,
            )

            if branch is None:
                raise AppException(
                    "BRANCH_NOT_FOUND",
                    "Không tìm thấy chi nhánh",
                    404,
                )

            fields = payload.model_dump(
                exclude_unset=True
            )

            if "branch_code" in fields:
                self._validate_branch_code(
                    branch_code=fields["branch_code"],
                    exclude_branch_id=branch_id,
                )

            if (
                "manager_user_id" in fields
                and fields["manager_user_id"] is not None
            ):
                self._validate_manager(
                    manager_user_id=fields["manager_user_id"],
                    branch_id=branch_id,
                )

            if branch.is_active and fields.get("is_active") is False:
                if self.branches.has_open_sales_orders(branch_id):
                    raise AppException(
                        "BRANCH_HAS_OPEN_SALES_ORDERS",
                        "Không thể ngừng hoạt động chi nhánh còn đơn bán chưa hoàn tất",
                        409,
                    )

                if has_open_orders(self.db, branch_id):
                    raise AppException(
                        "BRANCH_HAS_OPEN_PURCHASE_ORDERS",
                        "Không thể ngừng hoạt động chi nhánh còn đơn nhập chưa hoàn tất",
                        409,
                    )

                if has_pending_outbound(self.db, branch_id):
                    raise AppException(
                        "BRANCH_HAS_PENDING_TRANSFERS",
                        "Không thể ngừng hoạt động kho nguồn còn phiếu điều chuyển chờ xuất",
                        409,
                    )

                if has_in_transit_transfer(self.db, branch_id):
                    raise AppException(
                        "BRANCH_HAS_IN_TRANSIT_TRANSFERS",
                        "Không thể ngừng hoạt động chi nhánh còn phiếu điều chuyển đang vận chuyển",
                        409,
                    )

                if has_pending_adjustment(self.db, branch_id):
                    raise AppException(
                        "BRANCH_HAS_PENDING_ADJUSTMENTS",
                        "Không thể ngừng hoạt động chi nhánh còn phiếu kiểm kê chờ duyệt",
                        409,
                    )

                if has_unsettled_returns(self.db, branch_id):
                    raise AppException(
                        "BRANCH_HAS_UNSETTLED_RETURNS",
                        "Không thể ngừng hoạt động chi nhánh còn yêu cầu trả hàng hoặc hoàn tiền chưa xử lý",
                        409,
                    )

            self.branches.update_branch(
                branch=branch,
                fields=fields,
            )

            result = self.get_branch(branch_id)

            self.db.commit()

            return result

        except IntegrityError as exc:
            self.db.rollback()
            self._handle_integrity_error(exc)

        except Exception:
            self.db.rollback()
            raise