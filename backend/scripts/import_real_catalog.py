"""Import attributed, public reference products only. Dry-run unless --apply."""
from __future__ import annotations

import argparse
import hashlib
import json
import re
from pathlib import Path
from urllib.parse import urlsplit

ROOT = Path(__file__).resolve().parents[2]
MANIFEST = ROOT / "backend/data/real_catalog.json"


def load_catalog() -> list[dict]:
    data = json.loads(MANIFEST.read_text(encoding="utf-8"))
    assert isinstance(data, list) and data, "No verified public products"
    seen, skus = set(), set()
    for item in data:
        slug, sku = item["slug"], item["sku"]
        if not re.fullmatch(r"[a-z0-9-]+", slug) or slug in seen or sku in skus:
            raise ValueError(f"Duplicate or invalid product identifier: {slug}")
        seen.add(slug)
        skus.add(sku)
        if type(item["reference_price_vnd"]) is not int or item["reference_price_vnd"] <= 0:
            raise ValueError(f"Invalid reference price: {slug}")
        if urlsplit(item["source_url"]).hostname != "cellphones.com.vn":
            raise ValueError(f"Unverified product source: {slug}")
        if len(item["images"]) < 2:
            raise ValueError(f"At least two verified photos required: {slug}")
        image_hashes = set()
        for image in item["images"]:
            if not re.fullmatch(r"/catalog-real/[a-z0-9-]+\.jpg", image["path"]):
                raise ValueError(f"Invalid local photo path: {slug}")
            if not image["author"] or not (re.fullmatch(r"CC (?:BY|BY-SA) [1-4]\.0", image["license"]) or image["license"] == "CC0"):
                raise ValueError(f"Missing attribution or supported license: {slug}")
            if urlsplit(image["source_url"]).hostname != "commons.wikimedia.org":
                raise ValueError(f"Invalid Commons attribution: {slug}")
            digest = hashlib.sha256((ROOT / "frontend/public" / image["path"].lstrip("/")).read_bytes()).hexdigest()
            if digest != image["sha256"] or digest in image_hashes:
                raise ValueError(f"Missing or duplicate photo: {slug}")
            image_hashes.add(digest)
    return data


def import_catalog(database_url: str, origin: str, data: list[dict]) -> tuple[int, int]:
    from sqlalchemy import create_engine, select, text
    from sqlalchemy.dialects.postgresql import insert
    from sqlalchemy.orm import Session
    from app.models import Category, Product, ProductImage, ProductVariant

    parsed = urlsplit(origin)
    if parsed.scheme not in ("http", "https") or not parsed.hostname or parsed.username or parsed.password or parsed.path not in ("", "/") or parsed.query or parsed.fragment:
        raise ValueError("Frontend origin must be an HTTP(S) origin, without path or credentials")
    origin = origin.rstrip("/")
    engine = create_engine(database_url)
    created = skipped = 0
    try:
        with Session(engine) as session, session.begin():
            session.execute(text("SELECT pg_advisory_xact_lock(hashtext(current_schema()), hashtext('real_catalog_import'))"))
            for item in data:
                slug = item["slug"]
                # Existing rows are never modified, including operator-supplied photos/prices.
                if session.scalar(select(Product.product_id).where(Product.slug == slug)) is not None:
                    skipped += 1
                    continue
                if session.scalar(select(ProductVariant.variant_id).where(ProductVariant.sku == item["sku"])) is not None:
                    raise ValueError(f"SKU already used: {item['sku']}")
                category_id = session.scalar(select(Category.category_id).where(Category.slug == item["category_slug"]))
                if category_id is None:
                    session.execute(insert(Category).values(slug=item["category_slug"], category_name=item["category"]).on_conflict_do_nothing(index_elements=[Category.slug]))
                    category_id = session.scalar(select(Category.category_id).where(Category.slug == item["category_slug"]))
                # The database requires a numeric cost. Its existing default is "0":
                # this is an unknown-cost sentinel, not an observed supplier cost.
                description = f"Giá tham khảo công khai ngày {item['observed_on']}: {item['reference_price_vnd']:,} ₫. Nguồn: {item['source_url']}. Danh mục học tập; không xác nhận tồn kho hoặc giá vốn. Ảnh: {origin}/catalog-real/attribution.html."
                product_id = session.scalar(insert(Product).values(slug=slug,category_id=category_id,product_name=item["name"],description=description,base_price=item["reference_price_vnd"],is_active=True).on_conflict_do_nothing(index_elements=[Product.slug]).returning(Product.product_id))
                if product_id is None:
                    skipped += 1
                    continue
                session.add(ProductVariant(product_id=product_id,sku=item["sku"],size=item["size"],color=None,price=item["reference_price_vnd"],is_active=True))
                for i, image in enumerate(item["images"]):
                    session.add(ProductImage(product_id=product_id,image_url=origin+image["path"],is_primary=(i == 0),display_order=i))
                session.flush()
                created += 1
            # No inventory rows, movements, suppliers, accounts, orders or sales are inserted.
    finally:
        engine.dispose()
    return created, skipped


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--apply", action="store_true", help="Explicitly apply to DATABASE_URL")
    parser.add_argument("--origin", help="Browser-accessible Next.js origin for locally served photos")
    args = parser.parse_args()
    data = load_catalog()
    print(f"Validated {len(data)} real products and {sum(len(x['images']) for x in data)} photos")
    if not args.apply:
        print("Dry-run only; no database connection")
        return
    if not args.origin:
        parser.error("--apply requires --origin")
    from app.core.config import settings
    created, skipped = import_catalog(settings.DATABASE_URL, args.origin, data)
    print(f"Imported {created}; preserved {skipped} existing products; no stock or orders created")


if __name__ == "__main__":
    main()
