DO $$
BEGIN
 IF (SELECT count(*) FROM stock_movements) < 100000
 OR (SELECT count(*) FROM inventory_levels) < 10000
 OR (SELECT count(*) FROM orders) < 15000
 OR (SELECT count(*) FROM order_items) < 40000
 OR EXISTS (SELECT 1 FROM orders o LEFT JOIN order_items i USING(order_id)
            GROUP BY o.order_id HAVING sum(i.line_total) IS DISTINCT FROM o.subtotal_amount)
 THEN RAISE EXCEPTION 'Benchmark volume or line totals invalid'; END IF;
END $$;
