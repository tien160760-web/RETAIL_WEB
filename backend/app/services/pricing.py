from decimal import Decimal, ROUND_HALF_UP

from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app.core.exceptions import AppException
from app.models import Coupon, CouponUsage, Order
from app.schemas.sales import Totals


ZERO = Decimal("0.00")
# PostgreSQL btrim(text) only removes ordinary spaces. Match Python str.strip()
# on both ends of stored codes, independently of the database locale.
_COUPON_WHITESPACE = (
    "\t\n\v\f\r\x1c\x1d\x1e\x1f \x85\xa0\u1680"
    "\u2000\u2001\u2002\u2003\u2004\u2005\u2006\u2007\u2008\u2009\u200a"
    "\u2028\u2029\u202f\u205f\u3000"
)
# The existing UNIQUE(code) is case-sensitive. Use the same key for lookup,
# admin validation and the public list, including legacy rows.
COUPON_KEY = func.upper(func.btrim(Coupon.code, _COUPON_WHITESPACE))


def price_cart(db: Session, subtotal: Decimal, code: str | None, *, lock=False) -> tuple[Totals, Coupon | None]:
    if subtotal >= Decimal("10000000000000"):
        raise AppException("AMOUNT_TOO_LARGE", "Tổng tiền vượt giới hạn lưu trữ", 409)
    coupon = None
    discount = ZERO
    if code is not None:
        # Count inactive matches too: disabling one campaign must never silently
        # redirect its customers to a different discount.
        query = (select(Coupon).where(COUPON_KEY == code.strip().upper())
                 .order_by(Coupon.coupon_id).limit(2))
        if lock:
            query = query.with_for_update().execution_options(populate_existing=True)
        matches = db.scalars(query).all()
        if not matches:
            raise AppException("COUPON_NOT_FOUND", "Mã giảm giá không tồn tại", 404)
        if len(matches) > 1:
            raise AppException("COUPON_AMBIGUOUS", "Mã giảm giá trùng với chương trình khác", 409)
        coupon = matches[0]
        discount = coupon_discount(coupon, subtotal, db.scalar(select(func.clock_timestamp())))

    # No delivery tariff is configured. Use the existing orders.shipping_fee default.
    return Totals(subtotal_amount=subtotal, discount_amount=discount, shipping_fee=ZERO,
                  total_amount=subtotal - discount), coupon


def coupon_discount(coupon: Coupon, subtotal: Decimal, now) -> Decimal:
    if not coupon.is_active:
        raise AppException("COUPON_INACTIVE", "Mã giảm giá đã bị khóa", 409)
    if now < coupon.start_date:
        raise AppException("COUPON_NOT_STARTED", "Mã giảm giá chưa có hiệu lực", 409)
    if now >= coupon.end_date:
        raise AppException("COUPON_EXPIRED", "Mã giảm giá đã hết hạn", 409)
    if coupon.usage_limit is not None and coupon.used_count >= coupon.usage_limit:
        raise AppException("COUPON_EXHAUSTED", "Mã giảm giá đã hết lượt", 409)
    if subtotal < coupon.min_order_amount:
        raise AppException("COUPON_MINIMUM", "Chưa đạt giá trị đơn tối thiểu", 409)
    amount = coupon.discount_value
    if coupon.discount_type == "PERCENTAGE":
        amount = (subtotal * amount / 100).quantize(Decimal("0.01"), rounding=ROUND_HALF_UP)
    if coupon.max_discount_amount is not None:
        amount = min(amount, coupon.max_discount_amount)
    if amount == 0 or subtotal == 0:
        raise AppException("COUPON_NO_DISCOUNT", "Mã không tạo khoản giảm", 409)
    return min(subtotal, amount)


def use_coupon(db: Session, coupon: Coupon, order: Order) -> None:
    coupon.used_count += 1
    db.add(CouponUsage(coupon_id=coupon.coupon_id, user_id=order.customer_user_id,
                       order_id=order.order_id, discount_amount=order.discount_amount))


def release_coupon(db: Session, order: Order) -> None:
    if order.coupon_id is None:
        return
    coupon = db.scalar(select(Coupon).where(Coupon.coupon_id == order.coupon_id)
                       .with_for_update().execution_options(populate_existing=True))
    usage = db.scalar(select(CouponUsage).where(CouponUsage.order_id == order.order_id))
    if usage is not None:
        if usage.coupon_id != coupon.coupon_id or coupon.used_count < 1:
            raise AppException("COUPON_CONFLICT", "Lượt mã không khớp với đơn", 409)
        coupon.used_count -= 1
        db.delete(usage)
