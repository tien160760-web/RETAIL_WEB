from sqlalchemy import select
from sqlalchemy.orm import joinedload, selectinload

from app.core.exceptions import AppException
from app.models import ProductVariant, PurchaseOrder, PurchaseReceipt, PurchaseReceiptItem, Supplier
from app.repositories.purchase_orders import READ, branches
from app.repositories.purchasing import paginate, search


def query(db, actor, branch_id=None):
    scope = branches(db, actor, *READ, branch_id=branch_id, history=True)
    return select(PurchaseReceipt).where(PurchaseReceipt.branch_id.in_(scope)).options(
        joinedload(PurchaseReceipt.branch), joinedload(PurchaseReceipt.receiver),
        joinedload(PurchaseReceipt.purchase_order).joinedload(PurchaseOrder.supplier),
        selectinload(PurchaseReceipt.items).joinedload(PurchaseReceiptItem.variant)
        .joinedload(ProductVariant.product),
    )


def get_receipt(db, actor, receipt_id):
    row = db.scalar(query(db, actor).where(PurchaseReceipt.receipt_id == receipt_id))
    if row is None:
        raise AppException("RECEIPT_NOT_FOUND", "Không tìm thấy phiếu nhận", 404)
    return row


def list_receipts(db, actor, filters):
    stmt = query(db, actor, filters.branch_id)
    if filters.po_id:
        stmt = stmt.where(PurchaseReceipt.po_id == filters.po_id)
    if filters.q:
        stmt = stmt.join(PurchaseReceipt.purchase_order).join(PurchaseOrder.supplier).where(
            search(filters.q, PurchaseReceipt.receipt_number, PurchaseOrder.po_number, Supplier.supplier_name))
    return paginate(db, stmt.order_by(PurchaseReceipt.receipt_id.desc()), filters)
