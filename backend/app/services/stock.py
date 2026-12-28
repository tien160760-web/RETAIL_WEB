from sqlalchemy import select
from sqlalchemy.dialects.postgresql import insert
from sqlalchemy.orm import Session

from app.core.exceptions import AppException
from app.models import (
    Branch, InventoryLevel, Permission, Role, RolePermission, User, UserBranchAccess, UserRole,
)


def require_access(db: Session, actor: int, branch: int, permission: str) -> None:
    roles = set(db.scalars(
        select(Role.role_name).join(UserRole, UserRole.role_id == Role.role_id)
        .join(User, User.user_id == UserRole.user_id)
        .join(RolePermission, RolePermission.role_id == Role.role_id)
        .join(Permission, Permission.permission_id == RolePermission.permission_id)
        .where(User.user_id == actor, User.is_active, Permission.permission_code == permission)
    ))
    if not roles or not db.scalar(select(Branch.is_active).where(Branch.branch_id == branch)):
        raise AppException("FORBIDDEN", "Không có quyền thao tác tại chi nhánh", 403)
    if "ADMIN" not in roles and db.get(UserBranchAccess, (actor, branch), populate_existing=True) is None:
        raise AppException("BRANCH_ACCESS_DENIED", "Chưa được cấp quyền tại chi nhánh", 403)


def lock_stock(db: Session, branch: int, variants, *, create=False) -> dict[int, InventoryLevel]:
    ids = sorted(set(variants))
    if not ids:
        raise AppException("EMPTY_ITEMS", "Thiếu dòng hàng")
    if create:
        # Match PO receipts: lock each existing row before inserting a later variant.
        levels = {}
        for variant in ids:
            db.execute(insert(InventoryLevel).values(
                branch_id=branch, variant_id=variant
            ).on_conflict_do_nothing(index_elements=["branch_id", "variant_id"]))
            levels.update(lock_stock(db, branch, [variant]))
        return levels
    rows = db.scalars(
        select(InventoryLevel)
        .where(InventoryLevel.branch_id == branch, InventoryLevel.variant_id.in_(ids))
        .order_by(InventoryLevel.variant_id).with_for_update()
        .execution_options(populate_existing=True)
    )
    levels = {row.variant_id: row for row in rows}
    if len(levels) != len(ids):
        raise AppException("MISSING_STOCK", "Không có tồn kho", 409)
    return levels


def reserve(db: Session, branch: int, items: dict[int, int]) -> None:
    if any(type(q) is not int or q <= 0 for q in items.values()):
        raise AppException("INVALID_QUANTITY", "Số lượng phải là số nguyên dương")
    levels = lock_stock(db, branch, items)
    for variant, qty in items.items():
        if levels[variant].available_qty < qty:
            raise AppException("OUT_OF_STOCK", "Không đủ hàng", 409)
        levels[variant].reserved_qty += qty
