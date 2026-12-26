from datetime import datetime, timezone
from uuid import uuid4

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.core.exceptions import AppException
from app.models import Branch, StockMovement, StockTransfer, StockTransferItem
from app.services.stock import lock_stock, require_access, reserve


def request_transfer(db: Session, actor: int, source: int, target: int,
                     items: dict[int, int]) -> int:
    with db.begin():
        require_access(db, actor, source, "TRANSFER_CREATE")
        if source == target or not db.scalar(select(Branch.is_active).where(Branch.branch_id == target)):
            raise AppException("INVALID_TARGET", "Chi nhánh đích không hợp lệ")
        reserve(db, source, items)
        transfer = StockTransfer(
            transfer_number=f"TR-{uuid4().hex}", from_branch_id=source, to_branch_id=target,
            requested_by=actor, status="PENDING",
            items=[StockTransferItem(variant_id=v, shipped_qty=q) for v, q in items.items()],
        )
        db.add(transfer)
        db.flush()
        return transfer.transfer_id


def _locked(db, transfer_id, expected):
    row = db.scalar(select(StockTransfer).where(StockTransfer.transfer_id == transfer_id)
                    .with_for_update().execution_options(populate_existing=True))
    if not row or row.status != expected:
        raise AppException("TRANSFER_STATE", "Phiếu không ở trạng thái yêu cầu", 409)
    return row


def _move(db, transfer, level, qty, actor, kind):
    level.on_hand_qty += qty
    if qty:
        db.add(StockMovement(
            branch_id=level.branch_id, variant_id=level.variant_id, movement_type=kind,
            reference_type="stock_transfers", reference_id=transfer.transfer_id,
            qty_change=qty, balance_after=level.on_hand_qty, created_by=actor,
        ))


def ship_transfer(db: Session, actor: int, transfer_id: int) -> None:
    with db.begin():
        row = _locked(db, transfer_id, "PENDING")
        require_access(db, actor, row.from_branch_id, "TRANSFER_APPROVE")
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
    with db.begin():
        row = _locked(db, transfer_id, "IN_TRANSIT")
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
