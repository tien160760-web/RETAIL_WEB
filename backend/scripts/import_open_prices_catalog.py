"""Import a licensed, attributed snapshot of real retail products, not business transactions."""
from __future__ import annotations

import argparse
from datetime import date
from decimal import Decimal, ROUND_HALF_UP
import json
from pathlib import Path
import re
from urllib.parse import urlsplit

DATA = Path(__file__).resolve().parents[1] / "data/open_prices_catalog"
RATE = Decimal("25959.0")
AWS = "openfoodfacts-images.s3.eu-west-3.amazonaws.com"
OFF = "images.openfoodfacts.org"


def load_catalog(directory: Path = DATA) -> tuple[dict, list[dict]]:
    metadata = json.loads((directory / "metadata.json").read_text(encoding="utf-8"))
    rows = [item for file in sorted(directory.glob("part-*.json"))
            for item in json.loads(file.read_text(encoding="utf-8"))]
    if metadata["data_license"] != "ODbL-1.0" or metadata["image_license"] != "CC-BY-SA-4.0":
        raise ValueError("Unexpected license")
    if metadata["original_currency"] != "USD" or Decimal(metadata["rate_vnd_per_usd"]) != RATE:
        raise ValueError("Unexpected currency conversion")
    if metadata["retailer_observed"] != "Safeway" or metadata["country"] != "US":
        raise ValueError("Unexpected retail source")
    if len(rows) != metadata["count"] or len(rows) < 500:
        raise ValueError("Incomplete catalog snapshot")
    codes, ids = set(), set()
    for row in rows:
        code = row["code"]
        if not re.fullmatch(r"\d{13}", code) or code in codes or row["price_id"] in ids:
            raise ValueError("Invalid or duplicate source identifier")
        codes.add(code)
        ids.add(row["price_id"])
        if not 1 <= len(row["name"]) <= 255 or len(row["quantity"]) > 50:
            raise ValueError("Invalid product fields")
        if not re.fullmatch(r"off-[a-z]+", row["category_slug"]) or not 1 <= len(row["category"]) <= 150:
            raise ValueError("Invalid category")
        if date.fromisoformat(row["observed_on"]) > date.fromisoformat(metadata["retrieved_on"]):
            raise ValueError("Price observation after snapshot")
        usd = Decimal(row["price_usd"])
        expected = int((usd * RATE).quantize(Decimal("1"), rounding=ROUND_HALF_UP))
        if not usd.is_finite() or usd <= 0 or type(row["reference_price_vnd"]) is not int or row["reference_price_vnd"] != expected:
            raise ValueError("Invalid reported price/conversion")
        if len(row["images"]) != 3 or len(set(row["images"])) != 3:
            raise ValueError("Expected front image and two different original image IDs")
        folder = f"{code[:3]}/{code[3:6]}/{code[6:9]}/{code[9:]}"
        for i, url in enumerate(row["images"]):
            p = urlsplit(url)
            if p.scheme != "https" or p.username or p.password or p.port or p.query or p.fragment:
                raise ValueError("Invalid image URL")
            if i == 0:
                good = p.hostname == OFF and re.fullmatch(rf"/images/products/{folder}/front_[a-z]{{2}}\.\d+\.400\.jpg", p.path)
            else:
                good = p.hostname == AWS and re.fullmatch(rf"/data/{folder}/\d+\.400\.jpg", p.path)
            if not good:
                raise ValueError("Image is not linked to the same barcode")
    if sum(len(row["images"]) for row in rows) != metadata["images"]:
        raise ValueError("Image count mismatch")
    return metadata, rows


def description(row: dict) -> str:
    return (
        f"Giá tham khảo tại Safeway (Mỹ): {row['price_usd']} USD, ngày {row['observed_on']}; "
        f"quy đổi theo tỷ giá tham chiếu US Treasury 30/09/2026: 1 USD = 25.959 VND. "
        f"Open Prices (ODbL 1.0), mã giá {row['price_id']}: https://prices.openfoodfacts.org/. "
        f"Ảnh Open Food Facts contributors, CC BY-SA 4.0: "
        f"https://world.openfoodfacts.org/product/{row['code']}; "
        "https://creativecommons.org/licenses/by-sa/4.0/. "
        "Không xác nhận giá bán hiện tại tại Việt Nam, tồn kho hoặc giá vốn."
    )


def import_catalog(database_url: str, rows: list[dict]) -> tuple[int, int]:
    from sqlalchemy import create_engine, select, text
    from sqlalchemy.dialects.postgresql import insert
    from sqlalchemy.orm import Session
    from app.models import Category, Product, ProductVariant, ProductImage
    engine = create_engine(database_url, hide_parameters=True)
    if engine.dialect.name != "postgresql":
        engine.dispose()
        raise ValueError("PostgreSQL required")
    try:
        with Session(engine) as session, session.begin():
            session.execute(text("SELECT pg_advisory_xact_lock(hashtext(current_schema()), hashtext('real_catalog_import'))"))
            by_slug = {"off-" + r["code"]: r for r in rows}
            existing = set(session.scalars(select(Product.slug).where(Product.slug.in_(by_slug))))
            new = [(slug, r) for slug, r in by_slug.items() if slug not in existing]
            if not new:
                return 0, len(existing)
            skus = ["OFF-" + r["code"] for _, r in new]
            if session.scalar(select(ProductVariant.sku).where(ProductVariant.sku.in_(skus)).limit(1)):
                raise ValueError("An imported SKU already exists; no products written")
            categories = {r["category_slug"]: r["category"] for _, r in new}
            session.execute(insert(Category).values([{"slug": slug, "category_name": name}
                            for slug, name in categories.items()]).on_conflict_do_nothing(index_elements=[Category.slug]))
            category_ids = dict(session.execute(select(Category.slug, Category.category_id).where(Category.slug.in_(categories))).all())
            count = 0
            # Keep statements small, one atomic transaction; never update operator-owned rows.
            for start in range(0, len(new), 200):
                batch = new[start:start+200]
                vals = [{"slug": slug, "category_id": category_ids[r["category_slug"]],
                         "product_name": r["name"], "base_price": r["reference_price_vnd"],
                         "description": description(r), "is_active": True} for slug, r in batch]
                inserted = session.execute(insert(Product).values(vals).on_conflict_do_nothing(
                           index_elements=[Product.slug]).returning(Product.slug, Product.product_id)).all()
                variants, images = [], []
                for slug, product_id in inserted:
                    r = by_slug[slug]
                    variants.append({"product_id": product_id, "sku": "OFF-"+r["code"], "size": r["quantity"] or None,
                                     "price": r["reference_price_vnd"], "is_active": True})
                    images.extend({"product_id": product_id, "image_url": u, "is_primary": i==0, "display_order": i}
                                  for i,u in enumerate(r["images"]))
                if variants:
                    session.execute(insert(ProductVariant), variants)
                    session.execute(insert(ProductImage), images)
                count += len(inserted)
            return count, len(rows)-count
    finally:
        engine.dispose()


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--apply", action="store_true", help="Write catalog to explicitly configured database")
    args = parser.parse_args()
    metadata, rows = load_catalog()
    print(f"Validated {len(rows)} distinct real barcodes and {metadata['images']} linked photos")
    if not args.apply:
        print("Dry run only; no database connection")
        return
    from app.core.config import settings
    created, preserved = import_catalog(settings.DATABASE_URL, rows)
    print(f"Imported {created}; preserved {preserved}; no stock/users/orders created")


if __name__ == "__main__":
    main()
