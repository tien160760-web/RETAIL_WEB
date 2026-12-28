from collections.abc import Callable, Sequence
from typing import TypeVar
from uuid import UUID, NAMESPACE_URL, uuid5

from sqlalchemy import select
from sqlalchemy.dialects.postgresql import insert
from sqlalchemy.orm import Session

from app.core.exceptions import AppException
from app.models import (
    InventoryLevel,
    PurchaseOrder,
    PurchaseOrderItem,
    PurchaseReceipt,
    PurchaseReceiptItem,
    StockMovement,
)
from app.repositories.purchase_orders import branches


T = TypeVar("T")


def receive_purchase_order(
    session: Session,
    *,
    po_id: int,
    received_by: int,
    request_id: UUID,
    items: Sequence[tuple[int, int]],
    note: str | None = None,
    variants: dict[int, int] | None = None,
    snapshot: Callable[[int], T] | None = None,
) -> int | T:
    """Return the ID or a response captured under the transaction locks."""
    def finish(receipt_id: int) -> int | T:
        session.flush()
        result = snapshot(receipt_id) if snapshot else receipt_id
        session.commit()
        return result

    try:
        if not isinstance(request_id, UUID):
            raise AppException("INVALID_REQUEST_ID", "Cần UUID của lần nhận hàng")
        quantities = dict(items)
        if not quantities or len(quantities) != len(items) or any(
            type(qty) is not int or qty <= 0 for qty in quantities.values()
        ):
            raise AppException(
                "INVALID_RECEIPT_ITEMS",
                "Phiếu nhập cần có ít nhất một dòng, mỗi dòng có mã riêng và số lượng nguyên dương",
            )

        # Reject out-of-scope requests before taking the PO lock. A draft may
        # change branches while waiting, so verify its locked value as well.
        branch_id = session.scalar(select(PurchaseOrder.branch_id).where(PurchaseOrder.po_id == po_id))
        if branch_id is None:
            raise AppException("PURCHASE_ORDER_NOT_FOUND", "Không tìm thấy đơn đặt mua", 404)
        branches(session, received_by, "PO_RECEIVE", branch_id=branch_id, history=True)
        order = session.scalar(
            select(PurchaseOrder)
            .where(PurchaseOrder.po_id == po_id)
            .with_for_update()
            .execution_options(populate_existing=True)
        )
        if order is None:
            raise AppException("PURCHASE_ORDER_NOT_FOUND", "Không tìm thấy đơn đặt mua", 404)
        # A completed request can be replayed as a historical read. Recheck
        # current scope after locking the PO in case its branch changed.
        branches(session, received_by, "PO_RECEIVE", branch_id=order.branch_id, history=True)
        # The PO lock serializes retries, including the final receipt.
        key = uuid5(NAMESPACE_URL, f"retail:po:{po_id}:receipt:{request_id}")
        number = f"PR-{key.hex}"
        previous = session.scalar(
            select(PurchaseReceipt).where(PurchaseReceipt.receipt_number == number)
            .execution_options(populate_existing=True)
        )
        if previous is not None:
            lines = {line.po_item_id: line.received_qty for line in previous.items}
            if (previous.po_id != po_id or previous.received_by != received_by
                    or lines != quantities or previous.note != note
                    or (variants is not None and variants != {
                        line.po_item_id: line.variant_id for line in previous.items
                    })):
                raise AppException("RECEIPT_CONFLICT", "Mã yêu cầu đã dùng cho phiếu khác", 409)
            return finish(previous.receipt_id)

        # Only new receipts require an active branch, locked through commit.
        branches(session, received_by, "PO_RECEIVE", branch_id=order.branch_id, lock_branch=True)
        if order.status not in {"PENDING_RECEIPT", "PARTIALLY_RECEIVED"}:
            raise AppException(
                "PURCHASE_ORDER_NOT_RECEIVABLE",
                "Đơn đặt mua không ở trạng thái chờ nhận hàng",
                409,
            )

        order_items = session.scalars(
            select(PurchaseOrderItem)
            .where(PurchaseOrderItem.po_id == po_id)
            .order_by(PurchaseOrderItem.po_item_id)
            .with_for_update()
            .execution_options(populate_existing=True)
        ).all()
        received_items = [item for item in order_items if item.po_item_id in quantities]
        if variants is not None and variants != {i.po_item_id: i.variant_id for i in received_items}:
            raise AppException("INVALID_RECEIPT_ITEMS", "Biến thể không khớp với dòng đặt mua", 422)
        if len(received_items) != len(quantities):
            raise AppException(
                "INVALID_RECEIPT_ITEMS", "Có dòng không thuộc đơn đặt mua"
            )
        for item in received_items:
            if item.received_qty + quantities[item.po_item_id] > item.ordered_qty:
                raise AppException(
                    "RECEIPT_QUANTITY_EXCEEDED",
                    "Số lượng nhận vượt số lượng còn lại của dòng đặt mua",
                    409,
                    details={"po_item_id": item.po_item_id},
                )

        receipt = PurchaseReceipt(
            receipt_number=number,
            note=note,
            po_id=po_id,
            branch_id=order.branch_id,
            received_by=received_by,
            items=[
                PurchaseReceiptItem(
                    po_item_id=item.po_item_id,
                    variant_id=item.variant_id,
                    received_qty=quantities[item.po_item_id],
                    unit_cost=item.unit_cost,
                )
                for item in received_items
            ],
        )
        session.add(receipt)
        session.flush()
        receipt_id = receipt.receipt_id

        movements = []
        # Upsert can wait on a competing insert, so it follows the same order as the locks.
        for item in sorted(received_items, key=lambda item: item.variant_id):
            session.execute(
                insert(InventoryLevel)
                .values(branch_id=order.branch_id, variant_id=item.variant_id)
                .on_conflict_do_nothing(index_elements=["branch_id", "variant_id"])
            )
            inventory = session.execute(
                select(InventoryLevel)
                .where(
                    InventoryLevel.branch_id == order.branch_id,
                    InventoryLevel.variant_id == item.variant_id,
                )
                .with_for_update()
                .execution_options(populate_existing=True)
            ).scalar_one()
            quantity = quantities[item.po_item_id]
            inventory.on_hand_qty += quantity
            movements.append(StockMovement(
                branch_id=order.branch_id,
                variant_id=item.variant_id,
                movement_type="PO_RECEIPT",
                reference_type="purchase_receipts",
                reference_id=receipt_id,
                qty_change=quantity,
                balance_after=inventory.on_hand_qty,
                created_by=received_by,
            ))
        session.flush()
        session.add_all(movements)
        session.flush()

        for item in received_items:
            item.received_qty += quantities[item.po_item_id]
        order.status = (
            "COMPLETED"
            if all(item.received_qty == item.ordered_qty for item in order_items)
            else "PARTIALLY_RECEIVED"
        )
        return finish(receipt_id)
    except Exception:
        session.rollback()
        raise
