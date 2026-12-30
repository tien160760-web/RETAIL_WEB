from typing import Annotated
from uuid import UUID

from fastapi import APIRouter, Header

from app.api.v1.endpoints.sales_common import Customer, Db, Page, PageSize, ResourceId, errors
from app.models import Order
from app.schemas.sales import (
    CheckoutInput, OrderDetail, OrderPage, PaymentResponse, PaymentResult, Preview, Tracking,
)
from app.services import checkout, orders, payments


router = APIRouter(tags=["Đơn hàng của tôi"], responses=errors(401, 403, 422))


@router.post("/orders/checkout-preview", responses=errors(400, 404, 409), summary="Xem trước toàn bộ giỏ")
def preview(data: CheckoutInput, db: Db, user: Customer) -> Preview:
    return checkout.preview(db, user.user_id, data)


@router.post("/orders", responses=errors(400, 404, 409), summary="Đặt hàng và giữ tồn")
def submit(data: CheckoutInput, db: Db, user: Customer,
           request_id: Annotated[UUID, Header(alias="Idempotency-Key")]) -> OrderDetail:
    return checkout.submit(db, user.user_id, data, request_id)


@router.get("/orders/{id}", responses=errors(404), summary="Xem chi tiết đơn của tôi")
def order_detail(id: ResourceId, db: Db, user: Customer) -> OrderDetail:
    return orders.detail(db, orders.get_order(db, id, customer=user.user_id))


@router.get("/orders", summary="Lịch sử đơn của tôi")
def my_orders(db: Db, user: Customer, page: Page = 1, page_size: PageSize = 20) -> OrderPage:
    return orders.list_orders(db, Order.customer_user_id == user.user_id, page, page_size)


@router.get("/orders/{id}/tracking", responses=errors(404), summary="Theo dõi đơn hàng")
def tracking(id: ResourceId, db: Db, user: Customer) -> Tracking:
    return orders.tracking(orders.get_order(db, id, customer=user.user_id))


@router.post("/orders/{id}/payments", responses=errors(404, 409), summary="Tạo giao dịch trực tuyến")
def start_payment(id: ResourceId, db: Db, user: Customer) -> PaymentResponse:
    return payments.start(db, user.user_id, id)


@router.get("/orders/{id}/payments", responses=errors(404), summary="Lịch sử thanh toán")
def payment_history(id: ResourceId, db: Db, user: Customer) -> list[PaymentResponse]:
    order = orders.get_order(db, id, customer=user.user_id)
    return sorted(order.payments, key=lambda payment: payment.payment_id)


@router.post("/payments/callback", responses=errors(404, 409), summary="Mô phỏng kết quả thanh toán")
def callback(data: PaymentResult, db: Db, user: Customer) -> PaymentResponse:
    return payments.callback(db, user.user_id, data)
