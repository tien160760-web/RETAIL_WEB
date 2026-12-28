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

-- The benchmark creates opening balances for every inventory row.
DO $$
BEGIN
 IF EXISTS (
    WITH ledger AS (
      SELECT branch_id, variant_id, sum(qty_change) AS balance
      FROM stock_movements GROUP BY branch_id, variant_id
    )
    SELECT 1 FROM inventory_levels FULL JOIN ledger USING(branch_id, variant_id)
    WHERE on_hand_qty IS DISTINCT FROM balance
 ) THEN RAISE EXCEPTION 'Inventory and ledger differ'; END IF;
END $$;
