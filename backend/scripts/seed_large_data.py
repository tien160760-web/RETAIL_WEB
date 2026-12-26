"""Run only against a disposable database ending in _benchmark at revision 013+."""
import os

from sqlalchemy import create_engine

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


if __name__ == "__main__":
    engine = create_engine(os.environ["DATABASE_URL"])
    with engine.begin() as db:
        if not db.exec_driver_sql("SELECT current_database()").scalar_one().endswith("_benchmark"):
            raise RuntimeError("Expected a disposable *_benchmark database")
        for table in ("branches", "users", "categories", "products", "product_variants",
                      "orders", "order_items", "inventory_levels", "stock_movements"):
            if db.exec_driver_sql(f"SELECT EXISTS(SELECT FROM {table})").scalar_one():
                raise RuntimeError(f"Expected an empty table: {table}")
        db.execution_options(no_parameters=True).exec_driver_sql(SEED)
