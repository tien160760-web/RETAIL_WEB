"""Run only against a disposable database ending in _benchmark at revision 013+."""
import argparse
import csv
import json
import os
from pathlib import Path

from sqlalchemy import create_engine, text

SEED = """
INSERT INTO branches(branch_id,branch_code,branch_name,address)
SELECT i,'B'||i,'Branch '||i,'Test' FROM generate_series(1,10) i;

INSERT INTO users(user_id,username,email,password_hash,full_name,is_active)
SELECT i,'bench'||i,'b'||i||'@example.invalid','!', 'Synthetic',false
FROM generate_series(1,500) i;

INSERT INTO categories(category_id,category_name,slug) VALUES (1,'Benchmark','benchmark');
INSERT INTO products(product_id,category_id,product_name,slug,base_price)
SELECT i,1,'Product '||i,'p-'||i,100 FROM generate_series(1,500) i;
INSERT INTO product_variants(variant_id,product_id,sku,price,cost_price,is_active)
SELECT i,(i+1)/2,'SKU-'||i,100+10*(i%2),60,i%2=1 FROM generate_series(1,1000) i;

INSERT INTO inventory_levels(branch_id,variant_id,on_hand_qty,reorder_level)
SELECT b,v,10,3 FROM generate_series(1,10) b CROSS JOIN generate_series(1,1000) v;

INSERT INTO stock_movements(branch_id,variant_id,movement_type,reference_type,
                            reference_id,qty_change,balance_after,created_at)
SELECT b,v,'OPENING_BALANCE','benchmark',((b-1)*1000+v)*10+n,1,n,
       timestamptz '2025-01-01 00:00+07' + (n*30+v%20)*interval '1 day'
FROM generate_series(1,10) b CROSS JOIN generate_series(1,1000) v
CROSS JOIN generate_series(1,10) n;

INSERT INTO orders(order_id,order_number,customer_user_id,branch_id,recipient_name,
                   recipient_phone,shipping_address,subtotal_amount,total_amount,
                   payment_method,payment_status,order_status,created_at)
SELECT i,'BENCH-'||i,1+i%500,1+(i*17+i/31)%10,'Test','000','Test',
       310+i%2*10,310+i%2*10,'COD',
       CASE WHEN i%50=0 THEN 'UNPAID' ELSE 'PAID' END,
       CASE WHEN i%50=0 THEN 'PENDING_CONFIRMATION' ELSE 'COMPLETED' END,
       timestamptz '2026-01-01 00:00+07' + i*interval '30 minutes'
FROM generate_series(1,15000) i;

INSERT INTO order_items(order_id,variant_id,quantity,unit_price,unit_cost,line_total)
SELECT i,v,1,100+10*(v%2),60,100+10*(v%2)
FROM generate_series(1,15000) i CROSS JOIN generate_series(0,2) j
CROSS JOIN LATERAL (SELECT 1+((i*13+j+999)%1000) AS v) x;

DO $$
DECLARE t text;
BEGIN
    FOREACH t IN ARRAY ARRAY['branches','users','categories','products','product_variants','orders']
    LOOP
        EXECUTE format('SELECT setval(pg_get_serial_sequence(%L,%L), max(%I)) FROM %I',
                       t, CASE t WHEN 'branches' THEN 'branch_id' WHEN 'categories' THEN 'category_id'
                       WHEN 'product_variants' THEN 'variant_id' ELSE left(t,-1)||'_id' END,
                       CASE t WHEN 'branches' THEN 'branch_id' WHEN 'categories' THEN 'category_id'
                       WHEN 'product_variants' THEN 'variant_id' ELSE left(t,-1)||'_id' END,t);
    END LOOP;
    IF EXISTS (SELECT 1 FROM products p JOIN product_variants v USING(product_id)
               GROUP BY p.product_id HAVING p.base_price <> min(v.price)) THEN
        RAISE EXCEPTION 'Invalid base price';
    END IF;
END $$;
"""


# Stable IDs match the category column in fashion.csv.
CATEGORIES = [
    ("Đầm", "dam", "Phối cùng giày bệt và túi nhỏ cho buổi hẹn cuối tuần."),
    ("Áo sơ mi", "ao-so-mi", "Kết hợp với quần tây để đi làm hoặc xắn tay áo và phối cùng jeans."),
    ("Giày", "giay", "Phối với quần dài trên mắt cá để làm nổi bật dáng giày."),
    ("Áo thun", "ao-thun", "Mặc riêng với quần jeans hoặc làm lớp trong cho áo khoác nhẹ."),
    ("Quần jeans", "quan-jeans", "Kết hợp với áo thun sáng màu và giày thể thao khi xuống phố."),
    ("Túi xách", "tui-xach", "Phối cùng trang phục đơn sắc để tạo điểm nhấn cho tổng thể."),
    ("Áo khoác", "ao-khoac", "Mặc ngoài áo thun trơn, phối với jeans và giày thấp cổ."),
    ("Chân váy", "chan-vay", "Sơ vin áo kiểu hoặc sơ mi để tạo điểm nhấn ở eo."),
    ("Áo kiểu", "ao-kieu", "Phối cùng chân váy hoặc quần suông cho ngày đi làm."),
    ("Quần dài", "quan-dai", "Kết hợp với sơ mi và giày cùng tông cho diện mạo gọn gàng."),
]


def fashion_catalog():
    with Path(__file__).with_name("fashion.csv").open(encoding="utf-8", newline="") as source:
        rows = list(csv.DictReader(source))
    if len(rows) != 500:
        raise ValueError("Expected exactly 500 benchmark products")
    for product_id, row in enumerate(rows, start=1):
        row["id"] = product_id
        row["price"] = int(row["price"])
        row["category"] = int(row["category"])
        _, slug, tip = CATEGORIES[row["category"] - 1]
        row["slug"] = f"{slug}-{product_id}"
        row["description"] = f"{row['name']}. {tip}"
    return rows


def apply_fashion_catalog(db):
    """Enrich only a fresh large seed inside its transaction."""
    if not db.exec_driver_sql("""
        SELECT (SELECT count(*) FROM categories) = 1
           AND EXISTS (SELECT FROM categories WHERE category_id = 1 AND slug = 'benchmark')
           AND (SELECT count(*) FROM products) = 500
           AND (SELECT count(*) FROM products WHERE product_id BETWEEN 1 AND 500
                AND slug = 'p-' || product_id AND product_name = 'Product ' || product_id
                AND base_price = 100 AND description IS NULL AND category_id = 1) = 500
           AND (SELECT count(*) FROM product_variants) = 1000
           AND (SELECT count(*) FROM product_variants WHERE variant_id BETWEEN 1 AND 1000
                AND product_id = (variant_id+1)/2 AND sku = 'SKU-' || variant_id
                AND color IS NULL AND size IS NULL AND cost_price = 60
                AND price = 100 + 10 * mod(variant_id, 2)) = 1000
           AND NOT EXISTS (SELECT FROM product_images)
    """).scalar_one():
        raise RuntimeError("Expected an unmodified benchmark catalog")

    rows = fashion_catalog()
    db.execute(text("""
        INSERT INTO categories(category_id, category_name, slug) VALUES (:id, :name, :slug)
        ON CONFLICT (category_id) DO UPDATE
        SET category_name = excluded.category_name, slug = excluded.slug
    """), [{"id": i, "name": name, "slug": slug}
           for i, (name, slug, _) in enumerate(CATEGORIES, 1)])
    db.execute(text("""
        WITH catalog AS (
            SELECT * FROM jsonb_to_recordset(CAST(:rows AS jsonb)) AS r(
                id int, category int, name text, slug text, description text,
                color text, size text, second_size text, price int, image text)
        ), products_updated AS (
            UPDATE products p SET product_name = c.name, category_id = c.category,
                slug = c.slug, description = c.description, base_price = c.price
            FROM catalog c WHERE p.product_id = c.id
        ), variants_updated AS (
            UPDATE product_variants v SET color = c.color,
                size = CASE WHEN mod(v.variant_id,2) = 1 THEN c.size
                            ELSE nullif(c.second_size, '') END,
                price = c.price, cost_price = c.price * 0.6
            FROM catalog c WHERE v.product_id = c.id
        )
        INSERT INTO product_images(product_id, image_url, is_primary, display_order)
        SELECT id, image, true, 0 FROM catalog
    """), {"rows": json.dumps(rows)})
    db.exec_driver_sql("""
        SELECT setval(pg_get_serial_sequence('categories','category_id'), max(category_id))
        FROM categories
    """)


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("--fashion", action="store_true", help="Use the fashion demo catalog")
    args = parser.parse_args()
    engine = create_engine(os.environ["DATABASE_URL"])
    with engine.begin() as db:
        if not db.exec_driver_sql("SELECT current_database()").scalar_one().endswith("_benchmark"):
            raise RuntimeError("Expected a disposable *_benchmark database")
        for table in ("branches", "users", "categories", "products", "product_variants",
                      "orders", "order_items", "inventory_levels", "stock_movements"):
            if db.exec_driver_sql(f"SELECT EXISTS(SELECT FROM {table})").scalar_one():
                raise RuntimeError(f"Expected an empty table: {table}")
        db.execution_options(no_parameters=True).exec_driver_sql(SEED)
        if args.fashion:
            apply_fashion_catalog(db)
