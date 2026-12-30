from datetime import datetime, timezone
from uuid import uuid4

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.core.exceptions import AppException
from app.models import Branch, ProductVariant, StockMovement, StockTransfer, StockTransferItem
from app.services.stock import lock_stock, require_access, reserve
from app.services.transaction import transaction


def _transaction(db: Session):
    # HTTP authentication already began a transaction. Standalone #50 callers
    # use fresh sessions and rely on native SQLAlchemy integrity exceptions.
    return transaction(db) if db.in_transaction() else db.begin()


def _lock_branches(db: Session, source: int, target: int) -> bool:
    # FOR SHARE conflicts with deactivation but permits parallel transfers.
    states = dict(db.execute(
        select(Branch.branch_id, Branch.is_active)
        .where(Branch.branch_id.in_((source, target)))
        .order_by(Branch.branch_id).with_for_update(read=True)
    ).all())
    return states.get(target, False)


def request_transfer(db: Session, actor: int, source: int, target: int,
                     items: dict[int, int]) -> int:
    with _transaction(db):
        active = _lock_branches(db, source, target)
        require_access(db, actor, source, "TRANSFER_CREATE")
        if source == target or not active:
            raise AppException("INVALID_TARGET", "Chi nhánh đích không hợp lệ")
        variants = db.scalars(select(ProductVariant.variant_id).where(
            ProductVariant.variant_id.in_(items), ProductVariant.is_active
        ).order_by(ProductVariant.variant_id).with_for_update(read=True)).all()
        if len(variants) != len(items):
            raise AppException("INVALID_VARIANT", "Biến thể không hợp lệ")
        reserve(db, source, items)
        transfer = StockTransfer(
            transfer_number=f"TR-{uuid4().hex}", from_branch_id=source, to_branch_id=target,
            requested_by=actor, status="PENDING",
            items=[StockTransferItem(variant_id=v, shipped_qty=q) for v, q in items.items()],
        )
        db.add(transfer)
        db.flush()
        return transfer.transfer_id


def _locked(db, transfer_id, *expected):
    row = db.scalar(select(StockTransfer).where(StockTransfer.transfer_id == transfer_id)
                    .with_for_update().execution_options(populate_existing=True))
    if not row or row.status not in expected:
        raise AppException("TRANSFER_STATE", "Phiếu không ở trạng thái yêu cầu", 409)
    return row


def _move(db, transfer, level, qty, actor, kind):
    if level.on_hand_qty + qty > 2147483647:
        raise AppException("STOCK_OVERFLOW", "Số lượng tồn vượt giới hạn", 409)
    level.on_hand_qty += qty
    if qty:
        db.add(StockMovement(
            branch_id=level.branch_id, variant_id=level.variant_id, movement_type=kind,
            reference_type="stock_transfers", reference_id=transfer.transfer_id,
            qty_change=qty, balance_after=level.on_hand_qty, created_by=actor,
        ))


def ship_transfer(db: Session, actor: int, transfer_id: int) -> None:
    with _transaction(db):
        row = _locked(db, transfer_id, "PENDING")
        active = _lock_branches(db, row.from_branch_id, row.to_branch_id)
        require_access(db, actor, row.from_branch_id, "TRANSFER_APPROVE")
        if not active:
            raise AppException("INVALID_TARGET", "Chi nhánh đích đã ngừng hoạt động", 409)
        levels = lock_stock(db, row.from_branch_id, [i.variant_id for i in row.items])
        for item in row.items:
            level = levels[item.variant_id]
            level.reserved_qty -= item.shipped_qty
            _move(db, row, level, -item.shipped_qty, actor, "TRANSFER_OUT")
        row.status = "IN_TRANSIT"
        row.approved_by = actor
        row.shipped_at = datetime.now(timezone.utc)


def receive_transfer(db: Session, actor: int, transfer_id: int,
                     received: dict[int, int], reason: str = "") -> None:
    with _transaction(db):
        row = _locked(db, transfer_id, "IN_TRANSIT")
        _lock_branches(db, row.from_branch_id, row.to_branch_id)
        require_access(db, actor, row.to_branch_id, "TRANSFER_RECEIVE")
        sent = {i.variant_id: i.shipped_qty for i in row.items}
        if sent.keys() != received.keys() or any(
            type(q) is not int or not 0 <= q <= sent[v] for v, q in received.items()
        ):
            raise AppException("INVALID_RECEIPT", "Phải khai đủ dòng và không nhận vượt lượng xuất")
        if received != sent:
            if not reason.strip():
                raise AppException("MISSING_REASON", "Cần lý do nhận thiếu")
            row.note = ((row.note or "") + "\nNhận thiếu: " + reason.strip()).strip()
        levels = lock_stock(db, row.to_branch_id, sent, create=True)
        for item in row.items:
            item.received_qty = received[item.variant_id]
            _move(db, row, levels[item.variant_id], item.received_qty, actor, "TRANSFER_IN")
        row.status = "COMPLETED"
        row.received_by = actor
        row.received_at = datetime.now(timezone.utc)


def cancel_for_inactive_target(db: Session, actor: int, transfer_id: int,
                               *, returned: dict[int, int] | None = None) -> StockTransfer:
    """Release pending stock or confirm a physically counted return at source."""
    with _transaction(db):
        row = _locked(db, transfer_id, "PENDING", "IN_TRANSIT")
        active = _lock_branches(db, row.from_branch_id, row.to_branch_id)
        require_access(db, actor, row.from_branch_id, "TRANSFER_APPROVE")
        if active:
            raise AppException("TARGET_ACTIVE", "Chi nhánh đích vẫn hoạt động", 409)

        shipped = row.status == "IN_TRANSIT"
        sent = {item.variant_id: item.shipped_qty for item in row.items}
        if shipped:
            require_access(db, actor, row.from_branch_id, "TRANSFER_RECEIVE")
            if returned != sent or any(type(q) is not int for q in returned.values()):
                raise AppException("INVALID_RETURN", "Cần xác nhận đủ hàng hoàn về kho nguồn")
        elif returned is not None:
            raise AppException("INVALID_RETURN", "Phiếu chưa xuất không có hàng hoàn")

        levels = lock_stock(db, row.from_branch_id, sent)
        for variant, qty in sent.items():
            if shipped:
                _move(db, row, levels[variant], qty, actor, "TRANSFER_IN")
            else:
                levels[variant].reserved_qty -= qty
        row.status = "CANCELLED"
        action = "đã nhận lại đủ hàng tại nguồn" if shipped else "đã giải phóng tồn giữ"
        row.note = ((row.note or "") + f"\nĐích ngừng hoạt động, #{actor} {action}.").strip()
        # Both branches may be inactive by the time a post-commit GET runs.
        # Return the authorized result with its items already loaded.
        return row
