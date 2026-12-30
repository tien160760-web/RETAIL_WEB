from typing import Annotated
from uuid import UUID

from fastapi import APIRouter, Header

from app.api.v1.endpoints.sales_common import Customer, Db, ResourceId, errors
from app.schemas.sales import CheckoutInput, OrderDetail, Preview
from app.services import checkout, orders


router = APIRouter(tags=["Đơn hàng của tôi"], responses=errors(401, 403, 404, 422))


@router.post("/orders/checkout-preview", responses=errors(400, 409), summary="Xem trước toàn bộ giỏ")
def preview(data: CheckoutInput, db: Db, user: Customer) -> Preview:
    return checkout.preview(db, user.user_id, data)


@router.post("/orders", responses=errors(400, 409), summary="Đặt hàng và giữ tồn")
def submit(data: CheckoutInput, db: Db, user: Customer,
           request_id: Annotated[UUID, Header(alias="Idempotency-Key")]) -> OrderDetail:
    return checkout.submit(db, user.user_id, data, request_id)


@router.get("/orders/{id}", summary="Xem chi tiết đơn của tôi")
def order_detail(id: ResourceId, db: Db, user: Customer) -> OrderDetail:
    return orders.detail(orders.get_order(db, id, customer=user.user_id))
