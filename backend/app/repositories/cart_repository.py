from sqlalchemy import func, select, text
from sqlalchemy.orm import Session, joinedload

from app.models import Branch, Cart, CartItem, InventoryLevel, Product, ProductVariant, User
from app.repositories.category_repository import ACTIVE_CATEGORIES_CTE


def customer_cart(db: Session, customer: int, *, lock=False) -> Cart | None:
    if lock:
        # Serialize even the first two adds, before a cart row exists.
        db.execute(select(User.user_id).where(User.user_id == customer).with_for_update(key_share=True))
    return db.scalar(select(Cart).where(Cart.user_id == customer))


def cart_lines(db: Session, cart: Cart | None) -> list[CartItem]:
    if cart is None:
        return []
    return list(db.scalars(
        select(CartItem).where(CartItem.cart_id == cart.cart_id)
        .options(joinedload(CartItem.variant).joinedload(ProductVariant.product))
        .order_by(CartItem.cart_item_id)
    ))


def sellable_variants(ids):
    return (
        select(ProductVariant).join(Product)
        .where(ProductVariant.variant_id.in_(ids), ProductVariant.is_active, Product.is_active)
        .where(Product.category_id.in_(text(
            ACTIVE_CATEGORIES_CTE + "SELECT category_id FROM active_categories"
        )))
        .order_by(ProductVariant.variant_id)
    )


def max_available(db: Session, ids) -> dict[int, int]:
    # The entire order must be fulfilled by one active branch.
    return dict(db.execute(
        select(InventoryLevel.variant_id, func.max(InventoryLevel.on_hand_qty - InventoryLevel.reserved_qty))
        .join(Branch).where(Branch.is_active, InventoryLevel.variant_id.in_(ids))
        .group_by(InventoryLevel.variant_id)
    ).all())
