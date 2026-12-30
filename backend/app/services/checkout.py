from decimal import Decimal
from hashlib import sha256
from uuid import UUID, uuid4

from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app.core.exceptions import AppException
from app.models import (
    Branch, CustomerAddress, InventoryLevel, Order, OrderItem, OrderStatusHistory,
    Payment, Product, ProductVariant, Role, User, UserRole,
)
from app.repositories.cart_repository import cart_lines, customer_cart, sellable_variants
from app.schemas.sales import CheckoutInput, OrderDetail, Preview, PreviewLine
from app.services.orders import PAYMENT_WINDOW, detail
from app.services.pricing import price_cart, release_coupon, use_coupon
from app.services.stock import lock_stock, reserve
from app.services.transaction import transaction


def _address(db: Session, customer: int, address_id: int) -> CustomerAddress:
    address = db.scalar(select(CustomerAddress).where(
        CustomerAddress.address_id == address_id, CustomerAddress.user_id == customer
    ).with_for_update(read=True))
    if address is None:
        raise AppException("ADDRESS_NOT_FOUND", "Không tìm thấy địa chỉ nhận hàng", 404)
    return address


def _lines(db: Session, branch: int, items: dict[int, int], *, lock: bool) -> list[OrderItem]:
    active = select(Branch.is_active).where(Branch.branch_id == branch)
    if lock:
        active = active.with_for_update(read=True)
    if not db.scalar(active):
        raise AppException("INVALID_BRANCH", "Chi nhánh không hoạt động")
    lines = priced_lines(db, items, lock=lock)
    if lock:
        reserve(db, branch, items)
    return lines


def priced_lines(db: Session, items: dict[int, int], *, lock=False) -> list[OrderItem]:
    """Use current catalog prices, also before the customer chooses a branch."""
    if not items:
        raise AppException("EMPTY_ITEMS", "Giỏ hàng trống")
    variants = sellable_variants(items)
    if lock:
        variants = variants.with_for_update(read=True, of=(ProductVariant, Product))
    rows = db.scalars(variants.execution_options(populate_existing=True)).all()
    if len(rows) != len(items):
        raise AppException("UNAVAILABLE", "Sản phẩm không mở bán", 409)
    return [
        OrderItem(variant_id=v.variant_id, quantity=items[v.variant_id],
                  unit_price=v.price, unit_cost=v.cost_price,
                  line_total=v.price * items[v.variant_id])
        for v in rows
    ]


def quote(db, lines, method, code, *, lock=False):
    subtotal = sum((line.line_total for line in lines), Decimal("0.00"))
    totals, coupon = price_cart(db, subtotal, code, lock=lock)
    if method == "ONLINE_PAYMENT" and totals.total_amount == 0:
        raise AppException("ZERO_PAYMENT", "Chọn COD cho đơn không cần thu tiền", 409)
    return totals, coupon


def preview(db: Session, customer: int, data: CheckoutInput) -> Preview:
    _address(db, customer, data.address_id)
    cart = cart_lines(db, customer_cart(db, customer))
    items = {i.variant_id: i.quantity for i in cart}
    lines = _lines(db, data.branch_id, items, lock=False)
    totals, _ = quote(db, lines, data.payment_method, data.coupon_code)
    levels = {i.variant_id: i.available_qty for i in db.scalars(
        select(InventoryLevel).where(InventoryLevel.branch_id == data.branch_id,
                                     InventoryLevel.variant_id.in_(items))
    )}
    result = [
        PreviewLine(variant_id=i.variant_id, quantity=i.quantity, unit_price=i.unit_price,
                    line_total=i.line_total, available_qty=levels.get(i.variant_id, 0))
        for i in lines
    ]
    return Preview(**totals.model_dump(), branch_id=data.branch_id, items=result,
                   in_stock=all(i.available_qty >= i.quantity for i in result))


def submit(db: Session, customer: int, data: CheckoutInput, request_id: UUID) -> OrderDetail:
    with transaction(db):
        cart = customer_cart(db, customer, lock=True)
        # Customer lock serializes retries. Store the key and payload digests in the
        # existing unique number so replays survive cart clearing and address edits.
        key = sha256(f"{customer}:{request_id}".encode()).hexdigest()[:30]
        prefix = f"ON-{key}-"
        number = prefix + sha256(data.model_dump_json().encode()).hexdigest()[:16]
        existing = db.scalar(select(Order).where(
            Order.customer_user_id == customer, Order.order_number.startswith(prefix)
        ))
        if existing:
            if existing.order_number != number:
                raise AppException("IDEMPOTENCY_CONFLICT", "Khóa đặt hàng đã dùng cho dữ liệu khác", 409)
            return detail(db, existing)

        address = _address(db, customer, data.address_id)
        parts = (address.address_line, address.ward, address.district, address.city)
        lines = cart_lines(db, cart)
        order = _place_order(
            db, customer=customer, branch=data.branch_id, items={i.variant_id: i.quantity for i in lines},
            name=address.recipient_name, phone=address.recipient_phone,
            address=", ".join(part for part in parts if part), number=number,
            method=data.payment_method, code=data.coupon_code,
        )
        for line in lines:
            db.delete(line)
        cart.updated_at = func.now()
        db.flush()
        return detail(db, order)


def place_order(db: Session, *, customer: int, branch: int, items: dict[int, int],
                name: str, phone: str, address: str) -> int:
    """Existing direct checkout entry point for a fresh session."""
    with db.begin():
        return _place_order(db, customer=customer, branch=branch, items=items, name=name,
                            phone=phone, address=address, number=f"ON-{uuid4().hex}",
                            method="ONLINE_PAYMENT", code=None).order_id


def _place_order(db: Session, *, customer: int, branch: int, items: dict[int, int],
                 name: str, phone: str, address: str, number: str, method: str, code: str | None) -> Order:
    if not db.scalar(
        select(User.is_active).join(UserRole, UserRole.user_id == User.user_id)
        .join(Role, Role.role_id == UserRole.role_id)
        .where(User.user_id == customer, Role.role_name == "CUSTOMER")
    ):
        raise AppException("INVALID_CUSTOMER", "Cần tài khoản khách hàng đang hoạt động", 403)
    lines = _lines(db, branch, items, lock=True)
    totals, coupon = quote(db, lines, method, code, lock=True)
    status = "PENDING_CONFIRMATION" if method == "COD" else "PENDING_PAYMENT"
    order = Order(
        order_number=number, customer_user_id=customer, branch_id=branch,
        recipient_name=name, recipient_phone=phone, shipping_address=address,
        **totals.model_dump(), payment_method=method, coupon=coupon,
        order_status=status, payment_status="UNPAID", items=lines,
        status_history=[OrderStatusHistory(status=status, changed_by=customer)],
    )
    db.add(order)
    db.flush()
    if coupon:
        use_coupon(db, coupon, order)
    return order


def cancel_locked(db: Session, order: Order, reason: str, actor: int | None) -> None:
    levels = lock_stock(db, order.branch_id, [i.variant_id for i in order.items])
    for item in order.items:
        level = levels[item.variant_id]
        if level.reserved_qty < item.quantity:
            raise AppException("RESERVATION_CONFLICT", "Số lượng đang giữ không đủ", 409)
        level.reserved_qty -= item.quantity
    release_coupon(db, order)
    for payment in order.payments:
        if payment.status == "PENDING":
            payment.status = "FAILED"
    if order.payment_status == "PAID":
        order.payment_status = "REFUND_PENDING"
    order.order_status = "CANCELLED"
    order.cancel_reason = reason
    order.cancelled_by = actor
    db.add(OrderStatusHistory(order_id=order.order_id, status="CANCELLED", note=reason, changed_by=actor))


def expire_one(db: Session) -> bool:
    """One transaction per order avoids holding stock locks across orders."""
    with db.begin():
        order = db.scalar(
            select(Order).where(
                Order.payment_method == "ONLINE_PAYMENT",
                Order.order_status == "PENDING_PAYMENT", Order.payment_status == "UNPAID",
                Order.created_at <= func.now() - PAYMENT_WINDOW,
                ~Order.payments.any(Payment.status == "SUCCESS"),
            ).order_by(Order.created_at, Order.order_id).limit(1)
            .with_for_update(skip_locked=True).execution_options(populate_existing=True)
        )
        if order is None:
            return False
        cancel_locked(db, order, "Quá hạn thanh toán 20 phút", None)
        return True
