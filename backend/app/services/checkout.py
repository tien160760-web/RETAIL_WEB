from datetime import timedelta
from uuid import uuid4

from sqlalchemy import func, select, text
from sqlalchemy.orm import Session

from app.core.exceptions import AppException
from app.models import (
    Branch, Order, OrderItem, OrderStatusHistory, Payment, Product, ProductVariant, Role, User, UserRole,
)
from app.repositories.category_repository import ACTIVE_CATEGORIES_CTE
from app.services.stock import lock_stock, reserve


def place_order(db: Session, *, customer: int, branch: int, items: dict[int, int],
                name: str, phone: str, address: str) -> int:
    """Use a fresh session and the authenticated customer's ID."""
    with db.begin():
        if not db.scalar(
            select(User.is_active).join(UserRole, UserRole.user_id == User.user_id)
            .join(Role, Role.role_id == UserRole.role_id)
            .where(User.user_id == customer, Role.role_name == "CUSTOMER")
        ):
            raise AppException("INVALID_CUSTOMER", "Cần tài khoản khách hàng đang hoạt động", 403)
        if not db.scalar(select(Branch.is_active).where(Branch.branch_id == branch).with_for_update(read=True)):
            raise AppException("INVALID_BRANCH", "Chi nhánh không hoạt động")
        variants = db.scalars(
            select(ProductVariant).join(Product)
            .where(ProductVariant.variant_id.in_(items), ProductVariant.is_active, Product.is_active)
            .where(Product.category_id.in_(text(
                ACTIVE_CATEGORIES_CTE + "SELECT category_id FROM active_categories"
            )))
            .order_by(ProductVariant.variant_id).with_for_update(read=True, of=ProductVariant)
            .execution_options(populate_existing=True)
        ).all()
        if len(variants) != len(items):
            raise AppException("UNAVAILABLE", "Sản phẩm không mở bán", 409)
        reserve(db, branch, items)
        lines = [
            OrderItem(variant_id=v.variant_id, quantity=items[v.variant_id],
                      unit_price=v.price, unit_cost=v.cost_price,
                      line_total=v.price * items[v.variant_id])
            for v in variants
        ]
        total = sum(line.line_total for line in lines)
        order = Order(
            order_number=f"ON-{uuid4().hex}", customer_user_id=customer, branch_id=branch,
            recipient_name=name, recipient_phone=phone, shipping_address=address,
            subtotal_amount=total, total_amount=total, payment_method="ONLINE_PAYMENT",
            order_status="PENDING_PAYMENT", payment_status="UNPAID", items=lines,
            status_history=[OrderStatusHistory(status="PENDING_PAYMENT", changed_by=customer)],
        )
        db.add(order)
        db.flush()
        return order.order_id


def expire_one(db: Session) -> bool:
    """One transaction per order avoids holding stock locks across orders."""
    with db.begin():
        order = db.scalar(
            select(Order).where(
                Order.order_status == "PENDING_PAYMENT", Order.payment_status == "UNPAID",
                Order.created_at <= func.now() - timedelta(minutes=20),
                ~Order.payments.any(Payment.status == "SUCCESS"),
            ).order_by(Order.created_at, Order.order_id).limit(1)
            .with_for_update(skip_locked=True).execution_options(populate_existing=True)
        )
        if order is None:
            return False
        levels = lock_stock(db, order.branch_id, [i.variant_id for i in order.items])
        for item in order.items:
            levels[item.variant_id].reserved_qty -= item.quantity
        order.order_status = "CANCELLED"
        order.cancel_reason = "Quá hạn thanh toán 20 phút"
        db.add(OrderStatusHistory(order_id=order.order_id, status="CANCELLED", note=order.cancel_reason))
        return True
