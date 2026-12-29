from datetime import datetime, time, timedelta, timezone

from sqlalchemy import select
from sqlalchemy.orm import joinedload

from app.core.exceptions import AppException
from app.models import InventoryLevel, Product, ProductVariant, StockMovement
from app.repositories.purchase_orders import branches
from app.repositories.purchasing import paginate, search

VN = timezone(timedelta(hours=7))


def scoped_query(db, actor, model, branch_id=None, variant_id=None, q=""):
    scope = branches(db, actor, "INVENTORY_VIEW", branch_id=branch_id,
                     history=model is StockMovement)
    stmt = select(model).where(model.branch_id.in_(scope)).options(
        joinedload(model.variant).joinedload(ProductVariant.product), joinedload(model.branch))
    if variant_id:
        stmt = stmt.where(model.variant_id == variant_id)
    if q:
        stmt = stmt.join(model.variant).join(ProductVariant.product).where(
            search(q, ProductVariant.sku, Product.product_name))
    return stmt


def levels(db, actor, filters):
    level = InventoryLevel
    stmt = scoped_query(db, actor, level, filters.branch_id, filters.variant_id, filters.q)
    if filters.product_id:
        stmt = stmt.where(level.variant.has(product_id=filters.product_id))
    available = level.on_hand_qty - level.reserved_qty
    if filters.stock_status == "out_of_stock":
        stmt = stmt.where(available <= 0)
    elif filters.stock_status == "low_stock":
        stmt = stmt.where(available > 0, available <= level.reorder_level)
    elif filters.stock_status == "in_stock":
        stmt = stmt.where(available > level.reorder_level)
    return paginate(db, stmt.order_by(level.branch_id, level.variant_id), filters)


def lookup(db, actor, variant_id):
    stmt = scoped_query(db, actor, InventoryLevel, variant_id=variant_id)
    rows = db.scalars(stmt.order_by(InventoryLevel.branch_id)).all()
    if not rows:
        raise AppException("STOCK_NOT_FOUND", "Không có tồn kho trong phạm vi truy cập", 404)
    return dict(variant_id=variant_id, branches=rows, total_on_hand=sum(i.on_hand_qty for i in rows),
                total_reserved=sum(i.reserved_qty for i in rows),
                total_available=sum(i.available_qty for i in rows))


def movements(db, actor, filters):
    stmt = scoped_query(db, actor, StockMovement, filters.branch_id, filters.variant_id, filters.q)
    stmt = stmt.options(joinedload(StockMovement.creator))
    if filters.movement_type:
        stmt = stmt.where(StockMovement.movement_type == filters.movement_type)
    if filters.date_from:
        stmt = stmt.where(StockMovement.created_at >= datetime.combine(filters.date_from, time.min, VN))
    if filters.date_to:
        stmt = stmt.where(StockMovement.created_at <= datetime.combine(filters.date_to, time.max, VN))
    return paginate(db, stmt.order_by(StockMovement.created_at.desc(), StockMovement.movement_id.desc()), filters)
