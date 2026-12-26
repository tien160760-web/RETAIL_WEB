EXPLAIN (ANALYZE, BUFFERS)
SELECT * FROM stock_movements WHERE reference_type='benchmark' AND reference_id=50100;
EXPLAIN (ANALYZE, BUFFERS)
SELECT order_id,created_at FROM orders WHERE order_status NOT IN ('COMPLETED','CANCELLED')
ORDER BY created_at,order_id LIMIT 30;
