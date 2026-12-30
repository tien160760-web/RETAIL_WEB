from sqlalchemy import select
from sqlalchemy.orm import Session

from app.core.exceptions import AppException
from app.models import Order
from app.schemas.sales import OrderDetail, OrderLine, OrderSummary


def get_order(db: Session, order_id: int, *, customer: int | None = None,
              branch: int | None = None, lock=False) -> Order:
    if (customer is None) == (branch is None):
        raise ValueError("Specify exactly one order scope")
    scope = Order.customer_user_id == customer if customer is not None else Order.branch_id == branch
    query = select(Order).where(Order.order_id == order_id, scope)
    if lock:
        query = query.with_for_update().execution_options(populate_existing=True)
    order = db.scalar(query)
    if order is None:
        raise AppException("ORDER_NOT_FOUND", "Không tìm thấy đơn hàng", 404)
    return order


def detail(order: Order) -> OrderDetail:
    return OrderDetail(
        **OrderSummary.model_validate(order).model_dump(),
        recipient_name=order.recipient_name, recipient_phone=order.recipient_phone,
        shipping_address=order.shipping_address, cancel_reason=order.cancel_reason,
        coupon_id=order.coupon_id,
        items=[
            OrderLine(
                order_item_id=i.order_item_id, product_id=i.variant.product_id,
                product_name=i.variant.product.product_name, sku=i.variant.sku, variant_id=i.variant_id,
                quantity=i.quantity, unit_price=i.unit_price, line_total=i.line_total,
            )
            for i in sorted(order.items, key=lambda line: line.order_item_id)
        ],
    )
