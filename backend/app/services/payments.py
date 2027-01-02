from uuid import uuid4

from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app.core.exceptions import AppException
from app.models import Branch, Order, Payment
from app.schemas.sales import PaymentResponse, PaymentResult
from app.services.orders import PAYMENT_WINDOW, change_status, get_order
from app.services.transaction import transaction


def _check_payable(db: Session, order: Order) -> None:
    if (order.payment_method != "ONLINE_PAYMENT" or order.order_status != "PENDING_PAYMENT"
            or order.payment_status != "UNPAID" or any(p.status == "SUCCESS" for p in order.payments)):
        raise AppException("NOT_PAYABLE", "Đơn không thể thanh toán trực tuyến", 409)
    # Recheck after locking the order, including legacy orders at inactive branches.
    active = db.scalar(
        select(Branch.is_active).where(Branch.branch_id == order.branch_id).with_for_update(read=True)
    )
    if not active:
        raise AppException("BRANCH_INACTIVE", "Chi nhánh đã ngừng hoạt động", 409)
    # Read the actual clock after obtaining both locks, not the transaction start time.
    if db.scalar(select(func.clock_timestamp())) >= order.created_at + PAYMENT_WINDOW:
        raise AppException("PAYMENT_EXPIRED", "Đã hết hạn thanh toán", 409)


def start(db: Session, customer: int, order_id: int) -> PaymentResponse:
    with transaction(db):
        order = get_order(db, order_id, customer=customer, lock=True)
        _check_payable(db, order)
        payment = next((p for p in order.payments if p.status == "PENDING"), None)
        if payment is None:
            payment = Payment(order_id=order_id, payment_method=order.payment_method,
                              amount=order.total_amount, transaction_ref=f"SIM-{uuid4().hex}")
            db.add(payment)
            db.flush()
        return PaymentResponse.model_validate(payment)


def callback(db: Session, customer: int, data: PaymentResult) -> PaymentResponse:
    """Authenticated simulation for the buyer, never a real gateway webhook."""
    with transaction(db):
        order = get_order(db, data.order_id, customer=customer, lock=True)
        payment = next((p for p in order.payments if p.transaction_ref == data.transaction_ref), None)
        if payment is None or payment.payment_method != "ONLINE_PAYMENT":
            raise AppException("PAYMENT_NOT_FOUND", "Không tìm thấy giao dịch trực tuyến", 404)
        if data.amount != payment.amount or data.amount != order.total_amount:
            raise AppException("AMOUNT_MISMATCH", "Số tiền không khớp", 409)
        if payment.status == data.status:
            return PaymentResponse.model_validate(payment)
        if payment.status != "PENDING":
            raise AppException("PAYMENT_CONFLICT", "Giao dịch đã có kết quả khác", 409)
        _check_payable(db, order)
        payment.status = data.status
        if data.status == "SUCCESS":
            payment.paid_at = db.scalar(select(func.clock_timestamp()))
            order.payment_status = "PAID"
            change_status(db, order, "PENDING_CONFIRMATION", customer)
        db.flush()
        return PaymentResponse.model_validate(payment)
