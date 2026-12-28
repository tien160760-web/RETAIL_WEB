from uuid import uuid4

from app.core.exceptions import AppException
from app.models import PurchaseOrder, PurchaseOrderItem
from app.repositories import purchase_orders as repo
from app.schemas.purchase_orders import OrderOut
from app.services.transaction import transaction


def check_state(order, *allowed):
    if order.status not in allowed or any(i.received_qty for i in order.items):
        raise AppException("PO_STATE", "Trạng thái đơn nhập không phù hợp", 409)


def save(db, actor, payload, po_id=None):
    with transaction(db):
        if po_id is None:
            order = PurchaseOrder(po_number=f"PO-{uuid4().hex}", status="DRAFT", created_by=actor)
        else:
            order = repo.get_order(db, actor, po_id, lock=True)
            check_state(order, "DRAFT")
        for key, value in payload.model_dump(exclude_unset=True, exclude={"items"}).items():
            setattr(order, key, value)
        if po_id is None or "branch_id" in payload.model_fields_set:
            repo.branches(db, actor, "PO_CREATE", branch_id=order.branch_id, lock_branch=True)
        if payload.items:
            if po_id is not None:
                order.items.clear()
                db.flush()
            order.items = [
                PurchaseOrderItem(**item.model_dump(), line_total=item.ordered_qty * item.unit_cost)
                for item in payload.items
            ]
        order.total_amount = sum(line.line_total for line in order.items)
        with db.no_autoflush:
            repo.check_active(db, order)
        db.add(order)
        db.flush()
        return OrderOut.model_validate(repo.get_order(db, actor, order.po_id))


def transition(db, actor, po_id, *, cancel=False, reason=None):
    with transaction(db):
        order = repo.get_order(db, actor, po_id, lock=True)
        if cancel:
            check_state(order, "DRAFT", "PENDING_RECEIPT")
            order.status = "CANCELLED"
            if reason:
                order.note = ((order.note or "") + "\nHủy: " + reason).strip()
        else:
            check_state(order, "DRAFT")
            repo.check_active(db, order)
            order.status = "PENDING_RECEIPT"
        db.flush()
        return OrderOut.model_validate(repo.get_order(db, actor, po_id))
