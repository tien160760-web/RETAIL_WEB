from fastapi import APIRouter

from app.api.v1.endpoints.sales_common import Customer, Db, Page, PageSize, ResourceId, errors
from app.schemas.reviews import MyReview, MyReviews, ProductReviews, ReviewCreate
from app.services import reviews


router = APIRouter(tags=["Đánh giá sản phẩm"], responses=errors(422))


@router.get("/products/{id}/reviews", responses=errors(404), summary="Đánh giá công khai của sản phẩm")
def public(id: ResourceId, db: Db, page: Page = 1, page_size: PageSize = 20) -> ProductReviews:
    return reviews.product_reviews(db, id, page, page_size)


@router.post("/products/{id}/reviews", status_code=201, responses=errors(401, 403, 404, 409),
             summary="Đánh giá sản phẩm đã nhận")
def create(id: ResourceId, data: ReviewCreate, db: Db, user: Customer) -> MyReview:
    return reviews.submit_review(db, user.user_id, id, data)


@router.get("/users/me/reviews", responses=errors(401, 403), summary="Lịch sử đánh giá của tôi")
def mine(db: Db, user: Customer, page: Page = 1, page_size: PageSize = 20) -> MyReviews:
    return reviews.my_reviews(db, user.user_id, page, page_size)
