from datetime import datetime, timezone
from uuid import uuid4

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.core.exceptions import AppException
from app.models import InventoryAdjustment, InventoryAdjustmentItem, StockMovement
from app.repositories.purchase_orders import branches
from app.schemas.stock_operations import AdjustmentCreate, Decision
from app.services.stock import lock_stock
from app.services.transaction import transaction


def create_adjustment(db: Session, actor: int, data: AdjustmentCreate) -> int:
    with transaction(db):
        branches(db, actor, "INVENTORY_ADJUST_CREATE", branch_id=data.branch_id, lock_branch=True)
        levels = lock_stock(db, data.branch_id, [i.variant_id for i in data.items])
        row = InventoryAdjustment(
            adjustment_number=f"ADJ-{uuid4().hex}", branch_id=data.branch_id,
            reason=data.reason, created_by=actor,
        )
        for item in data.items:
            system = levels[item.variant_id].on_hand_qty
            row.items.append(InventoryAdjustmentItem(
                variant_id=item.variant_id, actual_qty=item.actual_qty,
                system_qty=system, diff_qty=item.actual_qty - system,
            ))
        db.add(row)
        db.flush()
        return row.adjustment_id


def decide_adjustment(db: Session, actor: int, key: int, data: Decision) -> None:
    with transaction(db):
        row = db.scalar(select(InventoryAdjustment).where(
            InventoryAdjustment.adjustment_id == key
        ).with_for_update().execution_options(populate_existing=True))
        if not row:
            raise AppException("ADJUSTMENT_NOT_FOUND", "Không tìm thấy phiếu", 404)
        branches(db, actor, "INVENTORY_ADJUST_APPROVE", branch_id=row.branch_id, lock_branch=True)
        if row.status != "PENDING_APPROVAL":
            raise AppException("ADJUSTMENT_STATE", "Phiếu đã được xử lý", 409)
        row.status = data.decision
        row.approved_by = actor
        row.approved_at = datetime.now(timezone.utc)
        if data.reason:
            row.reason += f"\n{data.decision}: {data.reason}"
        if data.decision == "REJECTED":
            return

        levels = lock_stock(db, row.branch_id, [i.variant_id for i in row.items])
        for item in row.items:
            level = levels[item.variant_id]
            if level.on_hand_qty != item.system_qty:
                raise AppException("STALE_STOCK", "Tồn kho đã thay đổi, cần kiểm kê lại", 409)
            if item.actual_qty < level.reserved_qty:
                raise AppException("RESERVED_STOCK", "Tồn thực tế thấp hơn lượng giữ", 409)
            if item.diff_qty:
                level.on_hand_qty = item.actual_qty
                db.add(StockMovement(
                    branch_id=row.branch_id, variant_id=item.variant_id,
                    movement_type="ADJUSTMENT", reference_type="inventory_adjustments",
                    reference_id=key, qty_change=item.diff_qty, balance_after=item.actual_qty,
                    created_by=actor,
                ))
