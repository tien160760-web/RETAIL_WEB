from sqlalchemy import func, or_, select
from sqlalchemy.orm import Session

from app.core.exceptions import AppException
from app.models import Coupon
from app.repositories.cart_repository import cart_lines, customer_cart
from app.schemas.coupons import (
    AvailablePage, CouponCreate, CouponPage, CouponQuote, CouponResponse, CouponUpdate,
)
from app.services.checkout import priced_lines, quote
from app.services.pricing import COUPON_KEY
from app.services.transaction import transaction


def get_coupon(db: Session, coupon_id: int, *, lock=False) -> Coupon:
    query = select(Coupon).where(Coupon.coupon_id == coupon_id)
    if lock:
        query = query.with_for_update().execution_options(populate_existing=True)
    coupon = db.scalar(query)
    if coupon is None:
        raise AppException("COUPON_NOT_FOUND", "Mã giảm giá không tồn tại", 404)
    return coupon


def list_coupons(db: Session, page: int, page_size: int, *, available: bool) -> CouponPage | AvailablePage:
    query = select(Coupon)
    if available:
        now = db.scalar(select(func.clock_timestamp()))
        ambiguous = select(COUPON_KEY).group_by(COUPON_KEY).having(func.count() > 1)
        query = query.where(
            COUPON_KEY.not_in(ambiguous),
            Coupon.is_active, Coupon.start_date <= now, Coupon.end_date > now,
            or_(Coupon.usage_limit.is_(None), Coupon.used_count < Coupon.usage_limit),
        )
    total = db.scalar(select(func.count()).select_from(query.subquery()))
    items = db.scalars(query.order_by(Coupon.coupon_id.desc()).offset((page - 1) * page_size).limit(page_size))
    response = AvailablePage if available else CouponPage
    return response(items=list(items), total=total, page=page, page_size=page_size)


def _check_rules(coupon: Coupon) -> None:
    if coupon.start_date >= coupon.end_date:
        raise AppException("COUPON_DATES", "Ngày kết thúc phải sau ngày bắt đầu")
    if coupon.discount_type == "PERCENTAGE" and coupon.discount_value > 100:
        raise AppException("COUPON_PERCENTAGE", "Mức giảm không được vượt 100%")
    if coupon.usage_limit is not None and coupon.usage_limit < coupon.used_count:
        raise AppException("COUPON_LIMIT", "Giới hạn thấp hơn số lượt đã dùng", 409)


def _check_unique_code(db: Session, coupon: Coupon) -> None:
    duplicate = select(Coupon.coupon_id).where(COUPON_KEY == coupon.code.strip().upper())
    if coupon.coupon_id is not None:
        duplicate = duplicate.where(Coupon.coupon_id != coupon.coupon_id)
    if db.scalar(duplicate) is not None:
        raise AppException("COUPON_DUPLICATE", "Mã giảm giá đã tồn tại", 409)


def save_coupon(db: Session, data: CouponCreate | CouponUpdate, coupon_id: int | None = None) -> CouponResponse:
    # Normalized codes and the unique index guard simultaneous creates.
    with transaction(db, "COUPON_DUPLICATE", "Mã giảm giá đã tồn tại"):
        if coupon_id is None:
            coupon = Coupon(**data.model_dump(), used_count=0)
            check_code = True
        else:
            coupon = get_coupon(db, coupon_id, lock=True)
            changes = data.model_dump(exclude_unset=True)
            # A form can echo the normalized code when disabling a legacy row.
            # Preserve its spelling so the UPDATE cannot collide with another ID.
            if changes.get("code") == coupon.code.strip().upper():
                changes.pop("code")
            check_code = "code" in changes or changes.get("is_active") is True
            for field, value in changes.items():
                setattr(coupon, field, value)
        _check_rules(coupon)
        if check_code:
            _check_unique_code(db, coupon)
        db.add(coupon)
        db.flush()
        db.refresh(coupon)
        return CouponResponse.model_validate(coupon)


def validate_cart(db: Session, customer: int, code: str) -> CouponQuote:
    lines = cart_lines(db, customer_cart(db, customer))
    quantities = {line.variant_id: line.quantity for line in lines}
    totals, _ = quote(db, priced_lines(db, quantities), method=None, code=code)
    return CouponQuote(coupon_code=code, **totals.model_dump())
