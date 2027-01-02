from typing import Annotated

from fastapi import APIRouter, Depends

from app.api.v1.endpoints.sales_common import Customer, Db, Page, PageSize, ResourceId, errors
from app.core.dependencies import require_role
from app.models import Order, User
from app.schemas.sales import (
    CancelOrder, OrderDetail, OrderPage, ShipmentCreate, ShipmentResponse, ShipmentUpdate,
)
from app.services import fulfillment, orders


router = APIRouter(tags=["Xử lý đơn và giao hàng"], responses=errors(401, 403, 422))
SalesStaff = Annotated[User, Depends(require_role("SALES_STAFF"))]


@router.get("/staff/orders", summary="Danh sách đơn thuộc chi nhánh")
def branch_orders(db: Db, user: SalesStaff, page: Page = 1, page_size: PageSize = 20) -> OrderPage:
    return orders.list_orders(db, Order.branch_id == fulfillment.sales_branch(db, user), page, page_size)


@router.get("/staff/orders/{id}", responses=errors(404), summary="Chi tiết đơn tại chi nhánh")
def branch_detail(id: ResourceId, db: Db, user: SalesStaff) -> OrderDetail:
    return orders.detail(db, orders.get_order(db, id, branch=fulfillment.sales_branch(db, user)))


@router.patch("/staff/orders/{id}/confirm", responses=errors(404, 409), summary="Xác nhận đơn")
def confirm(id: ResourceId, db: Db, user: SalesStaff) -> OrderDetail:
    return fulfillment.process(db, user, id, confirm=True)


@router.patch("/staff/orders/{id}/prepare", responses=errors(404, 409), summary="Chuẩn bị hàng")
def prepare(id: ResourceId, db: Db, user: SalesStaff) -> OrderDetail:
    return fulfillment.process(db, user, id, confirm=False)


@router.post("/shipments", status_code=201, responses=errors(404, 409), summary="Lập vận đơn")
def create(data: ShipmentCreate, db: Db, user: SalesStaff) -> ShipmentResponse:
    return fulfillment.create_shipment(db, user, data)


@router.patch("/shipments/{id}", responses=errors(404, 409), summary="Cập nhật giao hàng")
def update(id: ResourceId, data: ShipmentUpdate, db: Db, user: SalesStaff) -> ShipmentResponse:
    return fulfillment.update_shipment(db, user, id, data)


@router.post("/orders/{id}/cancel", responses=errors(404, 409), summary="Hủy đơn của tôi")
def cancel(id: ResourceId, data: CancelOrder, db: Db, user: Customer) -> OrderDetail:
    return fulfillment.cancel(db, user, id, data.reason, staff=False)


@router.post("/staff/orders/{id}/cancel", responses=errors(404, 409), summary="Hủy đơn tại chi nhánh")
def staff_cancel(id: ResourceId, data: CancelOrder, db: Db, user: SalesStaff) -> OrderDetail:
    return fulfillment.cancel(db, user, id, data.reason, staff=True)
