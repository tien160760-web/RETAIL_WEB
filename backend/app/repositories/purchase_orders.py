from sqlalchemy import exists, select
from sqlalchemy.orm import joinedload, selectinload

from app.core.exceptions import AppException
from app.models import (
    Branch, Product, ProductVariant, PurchaseOrder, PurchaseOrderItem, Supplier, UserBranchAccess,
)
from app.repositories.purchasing import authorized_roles, paginate, search

READ = ("PO_CREATE", "PO_RECEIVE")


def branches(db, actor, *permissions, branch_id=None, lock_branch=False, history=False):
    roles = authorized_roles(db, actor, *permissions)
    stmt = select(Branch.branch_id)
    if not history:
        stmt = stmt.where(Branch.is_active)
    if "ADMIN" not in roles:
        stmt = stmt.join(UserBranchAccess, UserBranchAccess.branch_id == Branch.branch_id).where(
            UserBranchAccess.user_id == actor)
    if branch_id is not None:
        stmt = stmt.where(Branch.branch_id == branch_id)
        if lock_branch:
            stmt = stmt.with_for_update(read=True, of=Branch)
        if db.scalar(stmt) is None:
            raise AppException("BRANCH_ACCESS_DENIED", "Không có quyền tại chi nhánh", 403)
    return stmt


def has_open_orders(db, branch_id):
    # BranchService already holds FOR UPDATE on the branch. Do not lock PO
    # rows here: posting a receipt locks the PO before locking the branch.
    return db.scalar(select(exists().where(
        PurchaseOrder.branch_id == branch_id,
        PurchaseOrder.status.in_(("DRAFT", "PENDING_RECEIPT", "PARTIALLY_RECEIVED")),
    )))


def order_query(scope):
    return select(PurchaseOrder).where(PurchaseOrder.branch_id.in_(scope)).options(
        joinedload(PurchaseOrder.branch), joinedload(PurchaseOrder.creator),
        joinedload(PurchaseOrder.supplier),
        selectinload(PurchaseOrder.items).joinedload(PurchaseOrderItem.variant)
        .joinedload(ProductVariant.product),
    )


def list_orders(db, actor, filters):
    scope = branches(db, actor, *READ, branch_id=filters.branch_id, history=True)
    stmt = order_query(scope)
    if filters.status:
        stmt = stmt.where(PurchaseOrder.status == filters.status)
    if filters.supplier_id:
        stmt = stmt.where(PurchaseOrder.supplier_id == filters.supplier_id)
    if filters.q:
        stmt = stmt.join(PurchaseOrder.supplier).where(
            search(filters.q, PurchaseOrder.po_number, Supplier.supplier_name, Supplier.supplier_code))
    return paginate(db, stmt.order_by(PurchaseOrder.po_id.desc()), filters)


def get_order(db, actor, po_id, *, lock=False):
    scope = branches(db, actor, *(("PO_CREATE",) if lock else READ), history=not lock)
    stmt = order_query(scope).where(PurchaseOrder.po_id == po_id)
    if lock:
        stmt = stmt.with_for_update(of=PurchaseOrder)
    order = db.scalar(stmt.execution_options(populate_existing=True))
    if order is None:
        raise AppException("PO_NOT_FOUND", "Không tìm thấy đơn nhập", 404)
    if lock:
        branches(db, actor, "PO_CREATE", branch_id=order.branch_id, lock_branch=True)
    return order


def check_active(db, order):
    supplier = db.scalar(select(Supplier.supplier_id).where(
        Supplier.supplier_id == order.supplier_id, Supplier.is_active).with_for_update(read=True))
    if supplier is None:
        raise AppException("INVALID_SUPPLIER", "Nhà cung cấp không hoạt động", 409)
    ids = {line.variant_id for line in order.items}
    valid = db.scalars(select(ProductVariant.variant_id).join(ProductVariant.product).where(
        ProductVariant.variant_id.in_(ids), ProductVariant.is_active, Product.is_active)
        .order_by(ProductVariant.variant_id).with_for_update(read=True))
    if not ids or set(valid) != ids:
        raise AppException("INVALID_VARIANT", "Biến thể không hoạt động", 409)


def branch_choices(db, actor, filters):
    scope = branches(db, actor, *READ, "INVENTORY_VIEW")
    stmt = select(Branch).where(Branch.branch_id.in_(scope))
    if filters.q:
        stmt = stmt.where(search(filters.q, Branch.branch_code, Branch.branch_name))
    return paginate(db, stmt.order_by(Branch.branch_id), filters)
