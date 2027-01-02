from fastapi import APIRouter, Depends

from app.api.v1.endpoints.sales_common import Customer, Db, Page, PageSize, ResourceId, errors
from app.core.dependencies import require_role
from app.schemas.coupons import (
    AvailablePage, CouponCheck, CouponCreate, CouponPage, CouponQuote, CouponResponse, CouponUpdate,
)
from app.services import coupons


admin_router = APIRouter(prefix="/admin/coupons", tags=["Quản lý mã giảm giá"],
                         dependencies=[Depends(require_role("ADMIN"))], responses=errors(401, 403, 422))
router = APIRouter(prefix="/coupons", tags=["Áp dụng mã giảm giá"], responses=errors(401, 403, 422))


@admin_router.get("", summary="Danh sách mã giảm giá")
def list_coupons(db: Db, page: Page = 1, page_size: PageSize = 20) -> CouponPage:
    return coupons.list_coupons(db, page, page_size, available=False)


@admin_router.post("", status_code=201, responses=errors(400, 409), summary="Tạo mã giảm giá")
def create(data: CouponCreate, db: Db) -> CouponResponse:
    return coupons.save_coupon(db, data)


@admin_router.get("/{id}", responses=errors(404), summary="Chi tiết mã giảm giá")
def detail(id: ResourceId, db: Db) -> CouponResponse:
    return CouponResponse.model_validate(coupons.get_coupon(db, id))


@admin_router.patch("/{id}", responses=errors(400, 404, 409), summary="Sửa hoặc ngừng áp dụng mã")
def update(id: ResourceId, data: CouponUpdate, db: Db) -> CouponResponse:
    return coupons.save_coupon(db, data, id)


@router.get("/available", summary="Danh sách mã còn hiệu lực")
def available(db: Db, user: Customer, page: Page = 1, page_size: PageSize = 20) -> AvailablePage:
    return coupons.list_coupons(db, page, page_size, available=True)


@router.post("/validate", responses=errors(400, 404, 409), summary="Tính mức giảm trên giỏ của tôi")
def validate(data: CouponCheck, db: Db, user: Customer) -> CouponQuote:
    return coupons.validate_cart(db, user.user_id, data.coupon_code)
