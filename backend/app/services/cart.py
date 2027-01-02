from decimal import Decimal

from sqlalchemy import func
from sqlalchemy.orm import Session

from app.core.exceptions import AppException
from app.models import Cart, CartItem
from app.repositories.cart_repository import cart_lines, customer_cart, max_available, sellable_variants
from app.schemas.sales import CartAdd, CartLine, CartResponse
from app.services.transaction import transaction


def view_cart(db: Session, customer: int) -> CartResponse:
    lines = cart_lines(db, customer_cart(db, customer))
    ids = [line.variant_id for line in lines]
    visible = {v.variant_id for v in db.scalars(sellable_variants(ids))}
    stock = max_available(db, ids)
    items = [
        CartLine(
            cart_item_id=line.cart_item_id, variant_id=line.variant_id,
            product_id=line.variant.product_id, product_name=line.variant.product.product_name,
            sku=line.variant.sku, quantity=line.quantity, unit_price=line.variant.price,
            line_total=line.quantity * line.variant.price,
            available=line.variant_id in visible and stock.get(line.variant_id, 0) >= line.quantity,
        )
        for line in lines
    ]
    return CartResponse(items=items, subtotal_amount=sum(
        (item.line_total for item in items), Decimal("0.00")
    ))


def _check_quantity(db: Session, variant: int, quantity: int) -> None:
    if db.scalar(sellable_variants([variant])) is None:
        raise AppException("UNAVAILABLE", "Sản phẩm không mở bán", 409)
    if max_available(db, [variant]).get(variant, 0) < quantity:
        raise AppException("OUT_OF_STOCK", "Không đủ hàng tại một chi nhánh", 409)


def add_item(db: Session, customer: int, data: CartAdd) -> CartResponse:
    with transaction(db):
        cart = customer_cart(db, customer, lock=True)
        line = next((i for i in cart_lines(db, cart) if i.variant_id == data.variant_id), None)
        quantity = data.quantity + (line.quantity if line else 0)
        _check_quantity(db, data.variant_id, quantity)
        if cart is None:
            cart = Cart(user_id=customer)
            db.add(cart)
        if line is None:
            db.add(CartItem(cart=cart, variant_id=data.variant_id, quantity=quantity))
        else:
            line.quantity = quantity
        cart.updated_at = func.now()
        db.flush()
        return view_cart(db, customer)


def edit_cart(db: Session, customer: int, item_id: int | None = None,
              quantity: int | None = None) -> CartResponse:
    """Without an item ID clear the cart. Without a quantity remove the selected line."""
    with transaction(db):
        cart = customer_cart(db, customer, lock=True)
        lines = cart_lines(db, cart)
        if item_id is not None:
            lines = [i for i in lines if i.cart_item_id == item_id]
            if not lines:
                raise AppException("CART_ITEM_NOT_FOUND", "Không tìm thấy dòng giỏ hàng", 404)
        for line in lines:
            if quantity is None:
                db.delete(line)
            else:
                _check_quantity(db, line.variant_id, quantity)
                line.quantity = quantity
        if cart:
            cart.updated_at = func.now()
        db.flush()
        return view_cart(db, customer)
