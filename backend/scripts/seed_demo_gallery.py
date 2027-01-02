"""Optional demo extension. Run after seed_storefront, only on a disposable *_demo DB."""
import argparse
from urllib.parse import urlsplit

from pydantic import HttpUrl
from sqlalchemy import create_engine, select, text
from sqlalchemy.orm import Session

from app.models import Branch, Category, InventoryLevel, Product, ProductImage, ProductVariant
from scripts.seed_storefront import (
    BRANCHES, CATALOG, IMAGE_ROOT, _category_id, _seed_opening_balances,
)

# SKU, slug, name, option, price, two finishes, description
EXTRAS = {
    ("demo-dong-ho", "Đồng hồ thể thao"): (
        ("TIDE", "dong-ho-tide", "Đồng hồ Tide", "40 mm", 1290000, ("Xanh biển", "Cam"),
         "Mặt tròn, dây silicone mềm và vạch phút tương phản cho buổi chạy sáng."),
        ("LUNA", "dong-ho-luna", "Đồng hồ Luna", "36 mm", 1490000, ("Tím", "Hồng"),
         "Mặt số nhỏ gọn, kim sáng màu và dây thay nhanh cho cổ tay nhỏ."),
    ),
    ("demo-loa", "Loa di động"): (
        ("ECHO", "loa-echo", "Loa di động Echo", "12 W", 690000, ("Xanh ngọc", "Vàng"),
         "Loa nhỏ có quai xách, lưới dệt và nút điều khiển nổi."),
        ("DUNE", "loa-dune", "Loa di động Dune", "20 W", 990000, ("Cam", "Xanh đậm"),
         "Hai củ loa và tay cầm lớn, phù hợp cho những chuyến đi ngắn."),
    ),
    ("demo-balo", "Balo laptop"): (
        ("PINE", "balo-pine", "Balo laptop Pine", "14 inch", 590000, ("Xanh rêu", "Kem"),
         "Thân vải, túi khóa kéo phía trước và ngăn máy tính 14 inch."),
        ("ROAM", "balo-roam", "Balo laptop Roam", "16 inch", 790000, ("Đỏ gạch", "Xám"),
         "Ngăn máy tính 16 inch, túi phụ rộng và hai quai đeo có đệm."),
    ),
    ("demo-den-ban", "Đèn bàn"): (
        ("NOVA", "den-ban-nova", "Đèn bàn Nova", "8 W", 450000, ("Vàng", "Xanh biển"),
         "Chụp đèn tròn và tay đèn gập giúp tập trung ánh sáng trên bàn đọc."),
        ("MINT", "den-ban-mint", "Đèn bàn Mint", "12 W", 650000, ("Xanh ngọc", "Hồng"),
         "Đèn đọc sách chân đế tròn, hai khớp xoay và chụp kim loại."),
    ),
}


def add_images(session, product_id, code, origin, original=None):
    for index in range(3):
        url = f"{origin}/demo-gallery/{code}-{index}.svg"
        if index == 0 and original is not None:
            original.image_url = url
        else:
            session.add(ProductImage(product_id=product_id, image_url=url,
                                     is_primary=index == 0, display_order=index))


def enrich_defaults(session, origin):
    # Replace only the single exact CDN fixture. Leave custom galleries untouched.
    for (group, _, _), fixtures in CATALOG.items():
        for item in fixtures:
            product = session.scalar(select(Product).where(
                Product.slug == item.slug, Product.product_name == item.name
            ).with_for_update())
            if product is None:
                continue
            images = session.scalars(select(ProductImage).where(
                ProductImage.product_id == product.product_id
            ).with_for_update()).all()
            if len(images) != 1:
                continue
            image = images[0]
            if (image.is_primary and image.display_order == 0 and image.variant_id is None
                    and image.image_url == f"{IMAGE_ROOT}/{group}/{item.slug}/1.webp"):
                add_images(session, product.product_id, item.sku_prefix, origin, image)


def extend(session, origin):
    session.execute(text(
        "SELECT pg_advisory_xact_lock(hashtext(current_schema()), hashtext('storefront_seed'))"
    ))
    root = session.scalar(select(Category.category_id).where(Category.slug == "thiet-bi-cong-nghe"))
    branches = session.scalars(select(Branch.branch_id).where(
        Branch.branch_code.in_([entry[0] for entry in BRANCHES])
    ).order_by(Branch.branch_code)).all()
    if root is None or len(branches) != len(BRANCHES):
        raise ValueError("Run seed_storefront first")
    enrich_defaults(session, origin)
    stock = []
    for (slug, name), products in EXTRAS.items():
        category_id = _category_id(session, slug, name, root)
        for code, key, title, size, price, colors, description in products:
            if session.scalar(select(Product.product_id).where(Product.slug == key)) is not None:
                continue  # Never rebuild an existing product, its gallery or its stock.
            product = Product(category_id=category_id, product_name=title, slug=key,
                              base_price=price, description=description)
            session.add(product)
            session.flush()
            add_images(session, product.product_id, code, origin)
            for index, color in enumerate(colors):
                variant = ProductVariant(product_id=product.product_id, sku=f"DEMO-{code}-{index+1}",
                                         color=color, size=size, price=price, cost_price=price * 4 // 5)
                session.add(variant)
                session.flush()
                for pos, branch_id in enumerate(branches):
                    stock.append(dict(branch_id=branch_id, variant_id=variant.variant_id,
                                      on_hand_qty=(12, 7, 4)[(pos + index) % 3],
                                      reserved_qty=0, reorder_level=5))
    if stock:
        session.execute(InventoryLevel.__table__.insert(), stock)
        _seed_opening_balances(session, stock)


def seed_gallery(database_url, origin):
    url = urlsplit(origin)
    if (url.path not in ("", "/") or url.username is not None or url.query or url.fragment
            or not url.hostname or url.scheme not in ("http", "https")):
        raise ValueError("Expected public frontend origin without credentials, path or query")
    origin = str(HttpUrl(origin)).rstrip("/")
    engine = create_engine(database_url)
    try:
        with Session(engine) as session, session.begin():
            if not session.scalar(text("SELECT current_database()")).endswith("_demo"):
                raise ValueError("Expected a disposable *_demo database")
            extend(session, origin)
    finally:
        engine.dispose()


if __name__ == "__main__":
    from app.core.config import settings

    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--origin", required=True, help="Browser-facing VM1 origin including scheme")
    seed_gallery(settings.DATABASE_URL, parser.parse_args().origin)
