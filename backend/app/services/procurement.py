from collections.abc import Sequence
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
    Role,
    StockMovement,
    UserBranchAccess,
    UserRole,
)


def _check_receiving_access(session: Session, user_id: int, branch_id: int) -> None:
    roles = set(session.scalars(
        select(Role.role_name).join(UserRole).where(UserRole.user_id == user_id)
    ))
    if "ADMIN" in roles:
        return
    if not roles.intersection({"BRANCH_MANAGER", "WAREHOUSE_STAFF"}):
        raise AppException("RECEIPT_FORBIDDEN", "Bạn không có quyền lập phiếu nhập", 403)
    if session.get(UserBranchAccess, (user_id, branch_id), populate_existing=True) is None:
        raise AppException(
            "BRANCH_ACCESS_DENIED", "Bạn không có quyền nhập hàng tại chi nhánh này", 403
        )


def receive_purchase_order(
    session: Session,
    *,
    po_id: int,
    received_by: int,
    request_id: UUID,
    items: Sequence[tuple[int, int]],
) -> int:
    """Commit one receipt using a session dedicated to this operation and return its ID."""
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

        order = session.scalar(
            select(PurchaseOrder)
            .where(PurchaseOrder.po_id == po_id)
            .with_for_update()
            .execution_options(populate_existing=True)
        )
        if order is None:
            raise AppException("PURCHASE_ORDER_NOT_FOUND", "Không tìm thấy đơn đặt mua", 404)
        _check_receiving_access(session, received_by, order.branch_id)
        # The PO lock serializes retries, including the final receipt.
        key = uuid5(NAMESPACE_URL, f"retail:po:{po_id}:receipt:{request_id}")
        number = f"PR-{key.hex}"
        previous = session.scalar(
            select(PurchaseReceipt).where(PurchaseReceipt.receipt_number == number)
            .execution_options(populate_existing=True)
        )
        if previous is not None:
            lines = {line.po_item_id: line.received_qty for line in previous.items}
            if previous.po_id != po_id or previous.received_by != received_by or lines != quantities:
                raise AppException("RECEIPT_CONFLICT", "Mã yêu cầu đã dùng cho phiếu khác", 409)
            receipt_id = previous.receipt_id
            session.commit()
            return receipt_id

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
        session.commit()
        return receipt_id
    except Exception:
        session.rollback()
        raise
