from sqlalchemy import func, or_, select
from sqlalchemy.orm import Session

from app.core.exceptions import AppException
from app.models import Permission, Role, RolePermission, Supplier, User, UserRole
from app.schemas.purchasing import Paging


def authorized_roles(db: Session, actor: int, *permissions: str) -> set[str]:
    roles = set(db.scalars(
        select(Role.role_name).join(UserRole, UserRole.role_id == Role.role_id)
        .join(User, User.user_id == UserRole.user_id)
        .join(RolePermission, RolePermission.role_id == Role.role_id)
        .join(Permission, Permission.permission_id == RolePermission.permission_id)
        .where(User.user_id == actor, User.is_active, Permission.permission_code.in_(permissions))
    ))
    if not roles:
        raise AppException("FORBIDDEN", "Không có quyền thực hiện", 403)
    return roles


def search(term, *columns):
    return or_(*(col.icontains(term, autoescape=True) for col in columns))


def paginate(db, stmt, filters: Paging):
    count = db.scalar(select(func.count()).select_from(stmt.order_by(None).subquery()))
    rows = db.scalars(stmt.offset((filters.page - 1) * filters.page_size).limit(filters.page_size)).all()
    return dict(items=rows,
                page=filters.page, page_size=filters.page_size, total=count)


def supplier(db, supplier_id, *, lock=False):
    stmt = select(Supplier).where(Supplier.supplier_id == supplier_id)
    row = db.scalar(stmt.with_for_update() if lock else stmt)
    if row is None:
        raise AppException("SUPPLIER_NOT_FOUND", "Không tìm thấy nhà cung cấp", 404)
    return row


def suppliers(db, filters):
    stmt = select(Supplier).order_by(Supplier.supplier_id.desc())
    if filters.q:
        stmt = stmt.where(search(filters.q, Supplier.supplier_code, Supplier.supplier_name, Supplier.phone))
    if filters.is_active is not None:
        stmt = stmt.where(Supplier.is_active == filters.is_active)
    return paginate(db, stmt, filters)
