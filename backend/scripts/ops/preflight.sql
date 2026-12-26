\set ON_ERROR_STOP on
DO $$
BEGIN
 IF EXISTS (SELECT FROM branches WHERE address IS NULL)
 OR EXISTS (SELECT FROM product_variants WHERE price<0 OR cost_price<0)
 OR EXISTS (SELECT FROM products p JOIN product_variants v USING(product_id)
            GROUP BY p.product_id HAVING p.base_price <> min(v.price))
 OR EXISTS (SELECT FROM inventory_levels WHERE reserved_qty<0 OR on_hand_qty<reserved_qty)
 THEN RAISE EXCEPTION 'Preflight failed. Review legacy data.'; END IF;
END $$;
