"""Seed a local storefront or the standalone RBAC catalog."""

import argparse
from decimal import Decimal
from typing import NamedTuple

from sqlalchemy import create_engine, select, text, tuple_
from sqlalchemy.dialects.postgresql import insert
from sqlalchemy.orm import Session

from app.core.permissions import ROLE_PERMISSION_MATRIX
from app.models import (
    Category, InventoryLevel, Product, ProductImage, ProductVariant, StockMovement, Supplier,
    UserBranchAccess,
)
from app.services.catalog import recalculate_product_base_price
from scripts.seed_dev import (
    _ensure_branch, _ensure_permissions, _ensure_role, _ensure_role_permissions,
    _ensure_user, _passwords_from_environment,
)


ROLE_DESCRIPTIONS = {
    "ADMIN": "Quản trị hệ thống",
    "BRANCH_MANAGER": "Quản lý chi nhánh",
    "WAREHOUSE_STAFF": "Nhân viên kho",
    "SALES_STAFF": "Nhân viên bán hàng",
    "CUSTOMER": "Khách hàng",
}
ACCOUNTS = (
    ("admin", "Quản trị hệ thống", "ADMIN", "ADMIN"),
    ("ql.hanoi", "Quản lý Hà Nội", "BRANCH_MANAGER", "BRANCH_MANAGER"),
    ("ql.hcm", "Quản lý TP. Hồ Chí Minh", "BRANCH_MANAGER", "BRANCH_MANAGER"),
    ("ql.danang", "Quản lý Đà Nẵng", "BRANCH_MANAGER", "BRANCH_MANAGER"),
    ("kho.hanoi", "Nhân viên kho Hà Nội", "WAREHOUSE_STAFF", "STAFF"),
    ("banhang.hanoi", "Nhân viên bán hàng Hà Nội", "SALES_STAFF", "STAFF"),
    ("khachhang01", "Khách hàng 01", "CUSTOMER", "CUSTOMER"),
    ("khachhang02", "Khách hàng 02", "CUSTOMER", "CUSTOMER"),
)
BRANCHES = (
    ("CN-HN-01", "Cầu Giấy", "Phố Duy Tân, Cầu Giấy, Hà Nội", "02400000001", "ql.hanoi"),
    ("CN-HCM-01", "Quận 1", "Đường Nguyễn Huệ, Quận 1, TP. Hồ Chí Minh", "02800000001", "ql.hcm"),
    ("CN-DN-01", "Hải Châu", "Đường Bạch Đằng, Hải Châu, Đà Nẵng", "02360000001", "ql.danang"),
)
BRANCH_ACCESS = (
    ("ql.hanoi", "CN-HN-01"),
    ("ql.hcm", "CN-HCM-01"),
    ("ql.danang", "CN-DN-01"),
    ("kho.hanoi", "CN-HN-01"),
    ("banhang.hanoi", "CN-HN-01"),
)
SUPPLIERS = (
    ("NCC-FPT", "FPT Trading", "Cầu Giấy, Hà Nội", "02400000002"),
    ("NCC-DGW", "Digiworld", "Quận 1, TP. Hồ Chí Minh", "02800000002"),
    ("NCC-PSD", "Petrosetco Distribution", "Quận 3, TP. Hồ Chí Minh", "02800000003"),
)
IMAGE_ROOT = "https://cdn.dummyjson.com/product-images"


class VariantFixture(NamedTuple):
    suffix: str
    color: str
    size: str
    price: int
    active: bool = True


class ProductFixture(NamedTuple):
    slug: str
    name: str
    sku_prefix: str
    variants: tuple[VariantFixture, ...]
    active: bool = True


CATALOG = {
    ("smartphones", "dien-thoai", "Điện thoại"): (
        ProductFixture("iphone-13-pro", "Apple iPhone 13 Pro", "IP13P", (
            VariantFixture("128-GR", "Xám", "128 GB", 13490000, False),
            VariantFixture("256-BL", "Xanh Sierra", "256 GB", 15490000),
            VariantFixture("512-SL", "Bạc", "512 GB", 17990000),
        )),
        ProductFixture("iphone-x", "Apple iPhone X", "IPX", (
            VariantFixture("64-GR", "Xám", "64 GB", 4490000),
            VariantFixture("64-SL", "Bạc", "64 GB", 4490000),
            VariantFixture("256-SL", "Bạc", "256 GB", 5490000),
        )),
        ProductFixture("iphone-6", "Apple iPhone 6", "IP6", (
            VariantFixture("16-GR", "Xám", "16 GB", 1190000),
            VariantFixture("64-SL", "Bạc", "64 GB", 1490000),
            VariantFixture("128-GD", "Vàng", "128 GB", 1790000),
        ), False),
        ProductFixture("samsung-galaxy-s10", "Samsung Galaxy S10", "SGS10", (
            VariantFixture("128-BK", "Đen", "128 GB", 4990000),
            VariantFixture("128-WH", "Trắng", "128 GB", 4990000),
            VariantFixture("512-GR", "Xanh lục", "512 GB", 5990000),
        )),
        ProductFixture("samsung-galaxy-s8", "Samsung Galaxy S8", "SGS8", (
            VariantFixture("64-BK", "Đen", "64 GB", 2790000),
            VariantFixture("64-GR", "Xám", "64 GB", 2790000),
            VariantFixture("64-SL", "Bạc", "64 GB", 2790000),
        )),
        ProductFixture("oppo-a57", "OPPO A57", "OPA57", (
            VariantFixture("64-BK", "Đen", "64 GB", 2990000),
            VariantFixture("64-GR", "Xanh lục", "64 GB", 2990000),
            VariantFixture("128-BK", "Đen", "128 GB", 3490000),
        )),
        ProductFixture("realme-c35", "realme C35", "RMC35", (
            VariantFixture("64-BK", "Đen", "64 GB", 2690000),
            VariantFixture("64-GR", "Xanh lục", "64 GB", 2690000),
            VariantFixture("128-BK", "Đen", "128 GB", 3090000),
        )),
    ),
    ("laptops", "may-tinh-xach-tay", "Máy tính xách tay"): (
        ProductFixture("apple-macbook-pro-14-inch-space-grey", "MacBook Pro 14 inch", "MBP14", (
            VariantFixture("M1P-16-512", "Xám", "M1 Pro / 16 GB / 512 GB", 25990000),
            VariantFixture("M1P-16-1T", "Xám", "M1 Pro / 16 GB / 1 TB", 28990000),
            VariantFixture("M1P-32-1T", "Xám", "M1 Pro / 32 GB / 1 TB", 33990000),
            VariantFixture("M1M-32-1T", "Xám", "M1 Max / 32 GB / 1 TB", 37990000),
        )),
        ProductFixture("asus-zenbook-pro-dual-screen-laptop", "ASUS Zenbook Pro Duo", "AZPD", (
            VariantFixture("I7-16-512", "Xanh đậm", "Core i7 / 16 GB / 512 GB", 27990000),
            VariantFixture("I7-16-1T", "Xanh đậm", "Core i7 / 16 GB / 1 TB", 29990000),
            VariantFixture("I9-32-1T", "Xanh đậm", "Core i9 / 32 GB / 1 TB", 36990000),
            VariantFixture("I9-32-2T", "Xanh đậm", "Core i9 / 32 GB / 2 TB", 39990000),
        )),
        ProductFixture("huawei-matebook-x-pro", "Huawei MateBook X Pro", "HMXP", (
            VariantFixture("I5-8-256", "Xám", "Core i5 / 8 GB / 256 GB", 10990000),
            VariantFixture("I7-8-512", "Xám", "Core i7 / 8 GB / 512 GB", 12990000),
            VariantFixture("I7-16-512", "Xám", "Core i7 / 16 GB / 512 GB", 14990000),
            VariantFixture("I7-16-1T", "Xám", "Core i7 / 16 GB / 1 TB", 16990000),
        )),
        ProductFixture("lenovo-yoga-920", "Lenovo Yoga 920", "LY920", (
            VariantFixture("I5-8-256", "Bạc", "Core i5 / 8 GB / 256 GB", 6890000),
            VariantFixture("I7-8-256", "Bạc", "Core i7 / 8 GB / 256 GB", 7790000),
            VariantFixture("I7-16-512", "Bạc", "Core i7 / 16 GB / 512 GB", 8990000),
            VariantFixture("I7-16-1T", "Bạc", "Core i7 / 16 GB / 1 TB", 9990000),
        )),
        ProductFixture("new-dell-xps-13-9300-laptop", "Dell XPS 13 9300", "DX9300", (
            VariantFixture("I5-8-256", "Bạc", "Core i5 / 8 GB / 256 GB", 10990000),
            VariantFixture("I7-8-512", "Bạc", "Core i7 / 8 GB / 512 GB", 12990000),
            VariantFixture("I7-16-512", "Bạc", "Core i7 / 16 GB / 512 GB", 14990000),
            VariantFixture("I7-16-1T", "Bạc", "Core i7 / 16 GB / 1 TB", 16990000),
        )),
    ),
    ("mobile-accessories", "phu-kien-cong-nghe", "Phụ kiện công nghệ"): (
        ProductFixture("apple-airpods-max-silver", "Apple AirPods Max", "APMAX", (
            VariantFixture("SL", "Bạc", "Tiêu chuẩn", 10990000),
        )),
        ProductFixture("beats-flex-wireless-earphones", "Tai nghe Beats Flex", "BTFLEX", (
            VariantFixture("BK", "Đen", "Tiêu chuẩn", 1390000),
        )),
        ProductFixture("apple-magsafe-battery-pack", "Pin dự phòng Apple MagSafe", "AMBP", (
            VariantFixture("WH", "Trắng", "Tiêu chuẩn", 1990000),
        )),
        ProductFixture("iphone-12-silicone-case-with-magsafe-plum", "Ốp lưng Apple MagSafe iPhone 12", "IP12CASE", (
            VariantFixture("PL", "Tím mận", "iPhone 12 / 12 Pro", 890000),
        )),
    ),
}


def _seed_rbac(session: Session):
    roles = {
        role: _ensure_role(session, role, ROLE_DESCRIPTIONS[role])
        for role in ROLE_PERMISSION_MATRIX
    }
    _ensure_role_permissions(session, roles, _ensure_permissions(session))
    return roles


def _seed_branches(session: Session, roles, passwords: dict[str, str]):
    users = {
        username: _ensure_user(
            session, username=username, email=f"{username}@storefront.example.test",
            full_name=name, role=roles[role], password=passwords[group],
        )
        for username, name, role, group in ACCOUNTS
    }
    branches = {
        code: _ensure_branch(
            session, branch_code=code, branch_name=f"Chi nhánh {name}", address=address,
            phone=phone, manager=users[manager],
        )
        for code, name, address, phone, manager in BRANCHES
    }
    grants = [
        {"user_id": users[username].user_id, "branch_id": branches[code].branch_id}
        for username, code in BRANCH_ACCESS
    ]
    session.execute(insert(UserBranchAccess).values(grants).on_conflict_do_nothing(
        index_elements=[UserBranchAccess.user_id, UserBranchAccess.branch_id],
    ))
    session.execute(insert(Supplier).values([
        {"supplier_code": code, "supplier_name": name, "address": address, "phone": phone}
        for code, name, address, phone in SUPPLIERS
    ]).on_conflict_do_nothing(index_elements=[Supplier.supplier_code]))
    return [branch.branch_id for branch in branches.values()]


def _category_id(session: Session, slug: str, name: str, parent_id: int | None = None) -> int:
    session.execute(insert(Category).values(
        slug=slug, category_name=name, parent_id=parent_id,
    ).on_conflict_do_nothing(index_elements=[Category.slug]))
    category = session.scalars(select(Category).where(Category.slug == slug)).one()
    if category.parent_id != parent_id:
        raise ValueError(f"Storefront category {slug!r} already has a different parent")
    return category.category_id


def _seed_product(session: Session, category_id: int, image_group: str, fixture: ProductFixture):
    session.execute(insert(Product).values(
        slug=fixture.slug, product_name=fixture.name, category_id=category_id,
        is_active=fixture.active, base_price=min(variant.price for variant in fixture.variants),
    ).on_conflict_do_nothing(index_elements=[Product.slug]))
    product = session.scalars(
        select(Product).where(Product.slug == fixture.slug).with_for_update()
    ).one()
    if product.category_id != category_id:
        raise ValueError(f"Storefront product {fixture.slug!r} already belongs to another category")

    rows = [
        {
            "product_id": product.product_id,
            "sku": f"{fixture.sku_prefix}-{variant.suffix}",
            "color": variant.color,
            "size": variant.size,
            "price": Decimal(variant.price),
            "cost_price": Decimal(variant.price * 4 // 5),
            "is_active": variant.active,
        }
        for variant in fixture.variants
    ]
    session.execute(insert(ProductVariant).values(rows).on_conflict_do_nothing(
        index_elements=[ProductVariant.sku],
    ))
    variants = session.scalars(
        select(ProductVariant).where(ProductVariant.sku.in_([row["sku"] for row in rows]))
        .order_by(ProductVariant.sku)
    ).all()
    if any(variant.product_id != product.product_id for variant in variants):
        raise ValueError(f"A storefront SKU for {fixture.slug!r} belongs to another product")
    recalculate_product_base_price(session, product_id=product.product_id)

    image_url = f"{IMAGE_ROOT}/{image_group}/{fixture.slug}/1.webp"
    existing_image = session.scalar(select(ProductImage.image_id).where(
        ProductImage.product_id == product.product_id,
        ProductImage.is_primary | (ProductImage.image_url == image_url),
    ).limit(1))
    if existing_image is None:
        session.add(ProductImage(
            product_id=product.product_id, image_url=image_url, is_primary=True, display_order=0,
        ))
    return [variant.variant_id for variant in variants]


def _seed_opening_balances(session: Session, stock: list[dict]) -> None:
    # Include untouched legacy storefront rows, never reconstruct an existing ledger.
    expected = [
        (row["branch_id"], row["variant_id"], row["on_hand_qty"])
        for row in stock if row["on_hand_qty"] > 0
    ]
    level = InventoryLevel
    levels = session.scalars(
        select(level).where(
            tuple_(level.branch_id, level.variant_id, level.on_hand_qty).in_(expected),
            level.reserved_qty == 0,
            level.reorder_level == 5,
        ).order_by(level.branch_id, level.variant_id).with_for_update()
    ).all()
    # Read history after locking so a concurrent stock update is visible.
    recorded = set(session.execute(
        select(StockMovement.branch_id, StockMovement.variant_id)
        .where(tuple_(StockMovement.branch_id, StockMovement.variant_id).in_(
            [(row.branch_id, row.variant_id) for row in levels]
        ))
        .distinct()
    ))
    session.add_all([
        StockMovement(
            branch_id=row.branch_id, variant_id=row.variant_id,
            movement_type="OPENING_BALANCE", reference_type="inventory_levels",
            reference_id=row.inventory_id, qty_change=row.on_hand_qty, balance_after=row.on_hand_qty,
        )
        for row in levels if (row.branch_id, row.variant_id) not in recorded
    ])


def seed_storefront_data(database_url: str, passwords: dict[str, str] | None = None) -> None:
    """Insert the storefront in one transaction. Omit passwords for RBAC-only data."""
    engine = create_engine(database_url)
    try:
        with Session(engine) as session, session.begin():
            # Images have no unique key. Serialize seed runs within this schema.
            session.execute(text(
                "SELECT pg_advisory_xact_lock(hashtext(current_schema()), hashtext('storefront_seed'))"
            ))
            roles = _seed_rbac(session)
            if passwords is None:
                return

            branch_ids = _seed_branches(session, roles, passwords)
            root_id = _category_id(session, "thiet-bi-cong-nghe", "Thiết bị công nghệ")
            variant_ids = []
            for (image_group, slug, name), products in CATALOG.items():
                category_id = _category_id(session, slug, name, root_id)
                for product in products:
                    variant_ids.extend(_seed_product(session, category_id, image_group, product))

            quantities = (14, 3, 0, 24, 9)
            stock = [
                {
                    "branch_id": branch_id, "variant_id": variant_id,
                    "on_hand_qty": quantities[(branch_index + variant_index) % len(quantities)],
                    "reserved_qty": 0, "reorder_level": 5,
                }
                for branch_index, branch_id in enumerate(branch_ids)
                for variant_index, variant_id in enumerate(variant_ids)
            ]
            session.execute(insert(InventoryLevel).values(stock).on_conflict_do_nothing(
                index_elements=[InventoryLevel.branch_id, InventoryLevel.variant_id],
            ))
            _seed_opening_balances(session, stock)
    finally:
        engine.dispose()


def main() -> None:
    from app.core.config import settings

    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--rbac-only", action="store_true", help="Seed roles and permissions only")
    args = parser.parse_args()
    passwords = None if args.rbac_only else _passwords_from_environment()
    seed_storefront_data(settings.DATABASE_URL, passwords)
    print("RBAC seed complete." if args.rbac_only else "Storefront seed complete.")


if __name__ == "__main__":
    main()
