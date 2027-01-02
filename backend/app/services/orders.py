from datetime import timedelta

from sqlalchemy import func, select
from sqlalchemy.orm import Session, joinedload

from app.core.exceptions import AppException
from app.models import Order, OrderItem, OrderStatusHistory, ProductVariant
from app.schemas.sales import OrderDetail, OrderLine, OrderPage, OrderSummary, Tracking


PAYMENT_WINDOW = timedelta(minutes=20)


def get_order(db: Session, order_id: int, *, customer: int | None = None,
              branch: int | None = None, lock=False) -> Order:
    if (customer is None) == (branch is None):
        raise ValueError("Specify exactly one order scope")
    scope = Order.customer_user_id == customer if customer is not None else Order.branch_id == branch
    query = select(Order).where(Order.order_id == order_id, scope)
    # Keep related payment, shipment and history reads consistent until the response is built.
    query = query.with_for_update(read=not lock).execution_options(populate_existing=True)
    order = db.scalar(query)
    if order is None:
        raise AppException("ORDER_NOT_FOUND", "Không tìm thấy đơn hàng", 404)
    return order


def detail(db: Session, order: Order) -> OrderDetail:
    lines = db.scalars(
        select(OrderItem).where(OrderItem.order_id == order.order_id)
        .options(joinedload(OrderItem.variant).joinedload(ProductVariant.product))
        .order_by(OrderItem.order_item_id)
    )
    return OrderDetail(
        **OrderSummary.model_validate(order).model_dump(),
        recipient_name=order.recipient_name, recipient_phone=order.recipient_phone,
        shipping_address=order.shipping_address, cancel_reason=order.cancel_reason,
        coupon_id=order.coupon_id, shipment=order.shipment,
        items=[
            OrderLine(
                order_item_id=i.order_item_id, product_id=i.variant.product_id,
                product_name=i.variant.product.product_name, sku=i.variant.sku, variant_id=i.variant_id,
                quantity=i.quantity, unit_price=i.unit_price, line_total=i.line_total,
            )
            for i in lines
        ],
    )


def list_orders(db: Session, scope, page: int, page_size: int) -> OrderPage:
    total = db.scalar(select(func.count()).select_from(Order).where(scope))
    rows = db.scalars(select(Order).where(scope).order_by(Order.created_at.desc(), Order.order_id.desc())
                      .offset((page - 1) * page_size).limit(page_size))
    return OrderPage(items=list(rows), total=total, page=page, page_size=page_size)


def change_status(db: Session, order: Order, status: str, actor: int, note: str | None = None) -> None:
    order.order_status = status
    db.add(OrderStatusHistory(order_id=order.order_id, status=status, changed_by=actor, note=note))


def tracking(order: Order) -> Tracking:
    deadline = order.created_at + PAYMENT_WINDOW if order.order_status == "PENDING_PAYMENT" else None
    return Tracking(**OrderSummary.model_validate(order).model_dump(), shipment=order.shipment,
                    history=sorted(order.status_history, key=lambda row: row.history_id),
                    payment_deadline=deadline)
