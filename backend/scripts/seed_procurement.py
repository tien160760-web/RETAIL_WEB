"""Development-only procurement examples. Called inside seed_dev's transaction."""
from decimal import Decimal

from sqlalchemy import select

from app.models import (
    InventoryLevel, PurchaseOrder, PurchaseOrderItem, PurchaseReceipt,
    PurchaseReceiptItem, StockMovement, Supplier,
)


def seed_procurement(db, branches, users, variants):
    for code, active in (("DEMO-SUP", True), ("DEMO-OLD", False)):
        supplier = db.scalar(select(Supplier).where(Supplier.supplier_code == code))
        if supplier is None:
            db.add(Supplier(supplier_code=code, supplier_name=f"Demo {code}",
                            phone="0900000000", is_active=active))
    db.flush()
    supplier = db.scalar(select(Supplier).where(Supplier.supplier_code == "DEMO-SUP"))
    for location, status in (("hanoi", "DRAFT"), ("hcm", "PENDING_RECEIPT"),
                             ("hanoi", "PARTIALLY_RECEIVED"), ("hanoi", "PENDING_RECEIPT")):
        number = f"DEMO-{location}-{status}"
        if db.scalar(select(PurchaseOrder.po_id).where(PurchaseOrder.po_number == number)):
            continue
        branch = branches[location].branch_id
        lines = []
        for key, cost in (("phone_black", Decimal("9000000")), ("case_clear", Decimal("80000"))):
            lines.append(PurchaseOrderItem(variant_id=variants[key].variant_id, ordered_qty=3,
                                           unit_cost=cost, line_total=3 * cost))
        order = PurchaseOrder(po_number=number, supplier_id=supplier.supplier_id, branch_id=branch,
                              created_by=users["manager_" + location].user_id, items=lines,
                              total_amount=sum(i.line_total for i in lines), status=status)
        db.add(order)
        db.flush()
        if status != "PARTIALLY_RECEIVED":
            continue
        line = lines[0]
        actor = users["warehouse"].user_id
        level = db.scalar(select(InventoryLevel).where(
            InventoryLevel.branch_id == branch, InventoryLevel.variant_id == line.variant_id
        ).with_for_update())
        receipt = PurchaseReceipt(
            receipt_number="DEMO-RECEIPT", po_id=order.po_id, branch_id=branch, received_by=actor,
            items=[PurchaseReceiptItem(po_item_id=line.po_item_id, variant_id=line.variant_id,
                                       unit_cost=line.unit_cost, received_qty=1)])
        db.add(receipt)
        line.received_qty = 1
        level.on_hand_qty += 1
        db.flush()
        db.add(StockMovement(branch_id=branch, variant_id=line.variant_id,
                             movement_type="PO_RECEIPT", reference_type="purchase_receipts",
                             reference_id=receipt.receipt_id, qty_change=1,
                             balance_after=level.on_hand_qty, created_by=actor))
