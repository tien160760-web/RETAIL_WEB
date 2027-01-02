from fastapi import APIRouter
from sqlalchemy import select

from app.api.v1.endpoints.sales_common import Customer, Db, ResourceId, errors
from app.models import Branch
from app.schemas.sales import CartAdd, CartResponse, Quantity, ServingBranch
from app.services import cart


router = APIRouter(tags=["Giỏ hàng"], responses=errors(401, 403))


@router.get("/cart", summary="Xem giỏ hàng của tôi")
def view_cart(db: Db, user: Customer) -> CartResponse:
    return cart.view_cart(db, user.user_id)


@router.post("/cart/items", responses=errors(409, 422), summary="Thêm hoặc gộp biến thể")
def add_item(data: CartAdd, db: Db, user: Customer) -> CartResponse:
    return cart.add_item(db, user.user_id, data)


@router.patch("/cart/items/{id}", responses=errors(404, 409, 422), summary="Đổi số lượng")
def change_quantity(id: ResourceId, data: Quantity, db: Db, user: Customer) -> CartResponse:
    return cart.edit_cart(db, user.user_id, id, data.quantity)


@router.delete("/cart/items/{id}", responses=errors(404, 422), summary="Xóa dòng giỏ hàng")
def delete_item(id: ResourceId, db: Db, user: Customer) -> CartResponse:
    return cart.edit_cart(db, user.user_id, id)


@router.delete("/cart", summary="Xóa toàn bộ giỏ hàng")
def clear_cart(db: Db, user: Customer) -> CartResponse:
    return cart.edit_cart(db, user.user_id)


@router.get("/customer/branches", summary="Chọn chi nhánh đang phục vụ")
def serving_branches(db: Db, user: Customer) -> list[ServingBranch]:
    return db.scalars(select(Branch).where(Branch.is_active).order_by(Branch.branch_id)).all()
