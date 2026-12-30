from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app.core.exceptions import AppException
from app.models import Order, OrderItem, ProductReview, ProductVariant, Shipment
from app.repositories.catalog_repository import CatalogRepository
from app.schemas.reviews import MyReview, MyReviews, ProductReviews, ReviewCreate
from app.services.transaction import transaction


def submit_review(db: Session, customer: int, product: int, data: ReviewCreate) -> MyReview:
    with transaction(db, "ALREADY_REVIEWED", "Dòng hàng đã được đánh giá"):
        purchase = db.execute(
            select(Order.order_status, Shipment.shipping_status)
            .select_from(OrderItem).join(Order).join(ProductVariant)
            .outerjoin(Shipment, Shipment.order_id == Order.order_id)
            .where(OrderItem.order_item_id == data.order_item_id,
                   Order.customer_user_id == customer, ProductVariant.product_id == product)
            .with_for_update(of=OrderItem)
        ).one_or_none()
        if purchase is None:
            raise AppException("PURCHASE_NOT_FOUND", "Không tìm thấy dòng hàng đã mua", 404)
        if purchase.order_status != "COMPLETED" or purchase.shipping_status != "DELIVERED":
            raise AppException("NOT_DELIVERED", "Chỉ đánh giá sau khi nhận hàng", 409)
        if db.scalar(select(ProductReview.review_id).where(ProductReview.order_item_id == data.order_item_id)):
            raise AppException("ALREADY_REVIEWED", "Dòng hàng đã được đánh giá", 409)
        review = ProductReview(user_id=customer, product_id=product, **data.model_dump())
        db.add(review)
        db.flush()
        return MyReview.model_validate(review)


def _page(db: Session, scope, page: int, page_size: int):
    total = db.scalar(select(func.count()).select_from(ProductReview).where(scope))
    rows = db.scalars(
        select(ProductReview).where(scope)
        .order_by(ProductReview.created_at.desc(), ProductReview.review_id.desc())
        .offset((page - 1) * page_size).limit(page_size)
    )
    return dict(items=list(rows), page=page, page_size=page_size, total=total)


def product_reviews(db: Session, product: int, page: int, page_size: int) -> ProductReviews:
    if CatalogRepository(db).detail(product, admin=False) is None:
        raise AppException("PRODUCT_NOT_FOUND", "Không tìm thấy sản phẩm", 404)
    return ProductReviews(**_page(db, ProductReview.product_id == product, page, page_size))


def my_reviews(db: Session, customer: int, page: int, page_size: int) -> MyReviews:
    return MyReviews(**_page(db, ProductReview.user_id == customer, page, page_size))
