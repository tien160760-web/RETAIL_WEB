from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app.core.exceptions import AppException
from app.models import Branch, Order, Payment, Shipment, StockMovement, User
from app.schemas.sales import OrderDetail, ShipmentCreate, ShipmentResponse, ShipmentUpdate
from app.services.checkout import cancel_locked
from app.services.orders import change_status, detail, get_order
from app.services.stock import lock_stock, require_access
from app.services.transaction import transaction


def sales_branch(db: Session, actor: User, permission: str = "ORDER_PROCESS") -> int:
    if len(actor.user_roles) != 1 or len(actor.branch_accesses) != 1:
        raise AppException("FORBIDDEN", "Phân công nhân viên không hợp lệ", 403)
    branch = actor.branch_accesses[0].branch_id
    if not db.scalar(select(Branch.is_active).where(Branch.branch_id == branch).with_for_update(read=True)):
        raise AppException("FORBIDDEN", "Chi nhánh đã ngừng hoạt động", 403)
    require_access(db, actor.user_id, branch, permission)
    return branch


def process(db: Session, actor: User, order_id: int, *, confirm: bool) -> OrderDetail:
    with transaction(db):
        order = get_order(db, order_id, branch=sales_branch(db, actor), lock=True)
        expected = "PENDING_CONFIRMATION" if confirm else "CONFIRMED"
        if order.payment_method == "ONLINE_PAYMENT" and order.payment_status != "PAID":
            raise AppException("PAYMENT_REQUIRED", "Đơn trực tuyến chưa thanh toán", 409)
        if order.order_status != expected:
            raise AppException("ORDER_STATE", "Trạng thái đơn không cho phép xử lý", 409)
        order.processed_by_staff_id = actor.user_id
        change_status(db, order, "CONFIRMED" if confirm else "PREPARING", actor.user_id)
        return detail(db, order)


def cancel(db: Session, actor: User, order_id: int, reason: str, *, staff: bool) -> OrderDetail:
    with transaction(db):
        allowed = {"PENDING_PAYMENT", "PENDING_CONFIRMATION"}
        if staff:
            branch = sales_branch(db, actor, "ORDER_CANCEL_STAFF")
            order = get_order(db, order_id, branch=branch, lock=True)
            allowed.update({"CONFIRMED", "PREPARING"})
        else:
            order = get_order(db, order_id, customer=actor.user_id, lock=True)
        shipment = order.shipment
        if order.order_status not in allowed or (shipment and shipment.shipping_status != "WAITING_PICKUP"):
            raise AppException("CANNOT_CANCEL", "Đơn không còn được phép hủy", 409)
        if shipment:
            # The uncollected label is void. Its tracking number remains in history.
            order.shipment = None
        cancel_locked(db, order, reason, actor.user_id)
        return detail(db, order)


def create_shipment(db: Session, actor: User, data: ShipmentCreate) -> ShipmentResponse:
    with transaction(db, "TRACKING_CONFLICT", "Mã vận đơn đã tồn tại"):
        branch = sales_branch(db, actor, "SHIPMENT_MANAGE")
        order = get_order(db, data.order_id, branch=branch, lock=True)
        if order.order_status != "PREPARING" or order.shipment is not None:
            raise AppException("ORDER_STATE", "Đơn không thể lập vận đơn", 409)
        shipment = Shipment(**data.model_dump(), shipping_status="WAITING_PICKUP", updated_by=actor.user_id)
        db.add(shipment)
        change_status(db, order, "PREPARING", actor.user_id, f"WAITING_PICKUP: {data.tracking_number}")
        db.flush()
        return ShipmentResponse.model_validate(shipment)


def _dispatch(db: Session, order: Order, actor: int) -> None:
    levels = lock_stock(db, order.branch_id, [line.variant_id for line in order.items])
    for line in order.items:
        stock = levels[line.variant_id]
        if stock.reserved_qty < line.quantity:
            raise AppException("RESERVATION_CONFLICT", "Số lượng đang giữ không đủ", 409)
        stock.reserved_qty -= line.quantity
        stock.on_hand_qty -= line.quantity
        db.add(StockMovement(
            branch_id=order.branch_id, variant_id=line.variant_id, movement_type="SALE_OUT",
            reference_type="ORDER", reference_id=order.order_id, qty_change=-line.quantity,
            balance_after=stock.on_hand_qty, created_by=actor,
        ))


_NEXT = {
    "WAITING_PICKUP": {"HANDED_TO_CARRIER"},
    "HANDED_TO_CARRIER": {"IN_TRANSIT"},
    "IN_TRANSIT": {"DELIVERED", "DELIVERY_FAILED"},
    "DELIVERY_FAILED": {"IN_TRANSIT"},
}


def update_shipment(db: Session, actor: User, shipment_id: int, data: ShipmentUpdate) -> ShipmentResponse:
    with transaction(db):
        branch = sales_branch(db, actor, "SHIPMENT_MANAGE")
        # All writers lock the order first, then re-read the label after any wait.
        order_id = db.scalar(select(Shipment.order_id).where(Shipment.shipment_id == shipment_id))
        if order_id is None:
            raise AppException("SHIPMENT_NOT_FOUND", "Không tìm thấy vận đơn", 404)
        order = get_order(db, order_id, branch=branch, lock=True)
        shipment = order.shipment
        target = data.shipping_status
        expected = "PREPARING" if target == "HANDED_TO_CARRIER" else "SHIPPING"
        if (not shipment or shipment.shipment_id != shipment_id or order.order_status != expected
                or target not in _NEXT.get(shipment.shipping_status, set())):
            raise AppException("SHIPMENT_STATE", "Không thể chuyển trạng thái giao hàng", 409)
        if order.payment_method == "ONLINE_PAYMENT" and order.payment_status != "PAID":
            raise AppException("PAYMENT_REQUIRED", "Đơn trực tuyến chưa thanh toán", 409)
        collect = target == "DELIVERED" and order.payment_method == "COD" and order.total_amount > 0
        if data.cod_collected != collect:
            raise AppException("COD_COLLECTION", "Cần xác nhận đúng thời điểm thu tiền COD", 409)
        now = db.scalar(select(func.clock_timestamp()))
        if target == "HANDED_TO_CARRIER":
            _dispatch(db, order, actor.user_id)
            shipment.shipped_at = now
        if target == "DELIVERED":
            shipment.delivered_at = now
            if order.payment_method == "COD":
                if order.payment_status != "UNPAID" or any(p.status == "SUCCESS" for p in order.payments):
                    raise AppException("PAYMENT_CONFLICT", "Đơn đã thu tiền", 409)
                if collect:
                    db.add(Payment(order_id=order_id, payment_method="COD", amount=order.total_amount,
                                   status="SUCCESS", paid_at=now, transaction_ref=f"COD-{order_id}"))
                order.payment_status = "PAID"
        shipment.shipping_status = target
        shipment.updated_by = actor.user_id
        status = "COMPLETED" if target == "DELIVERED" else "SHIPPING"
        note = f"{target}: {data.note}" if data.note else target
        change_status(db, order, status, actor.user_id, note)
        return ShipmentResponse.model_validate(shipment)
