-- Disposable benchmark database only. Restore both indexes by rolling back.
ANALYZE stock_movements;
ANALYZE orders;
BEGIN;
DROP INDEX ix_movement_reference, idx_orders_customer_created;
\echo before
EXPLAIN (ANALYZE, BUFFERS)
SELECT * FROM stock_movements WHERE reference_type='benchmark' AND reference_id=50100;
EXPLAIN (ANALYZE, BUFFERS)
SELECT order_id,created_at FROM orders WHERE customer_user_id=42 ORDER BY created_at DESC LIMIT 10;
EXPLAIN (ANALYZE, BUFFERS)
SELECT * FROM stock_movements WHERE reference_type='benchmark' AND reference_id=50100;
EXPLAIN (ANALYZE, BUFFERS)
SELECT order_id,created_at FROM orders WHERE customer_user_id=42 ORDER BY created_at DESC LIMIT 10;
EXPLAIN (ANALYZE, BUFFERS)
SELECT * FROM stock_movements WHERE reference_type='benchmark' AND reference_id=50100;
EXPLAIN (ANALYZE, BUFFERS)
SELECT order_id,created_at FROM orders WHERE customer_user_id=42 ORDER BY created_at DESC LIMIT 10;
ROLLBACK;
\echo after
EXPLAIN (ANALYZE, BUFFERS)
SELECT * FROM stock_movements WHERE reference_type='benchmark' AND reference_id=50100;
EXPLAIN (ANALYZE, BUFFERS)
SELECT order_id,created_at FROM orders WHERE customer_user_id=42 ORDER BY created_at DESC LIMIT 10;
EXPLAIN (ANALYZE, BUFFERS)
SELECT * FROM stock_movements WHERE reference_type='benchmark' AND reference_id=50100;
EXPLAIN (ANALYZE, BUFFERS)
SELECT order_id,created_at FROM orders WHERE customer_user_id=42 ORDER BY created_at DESC LIMIT 10;
EXPLAIN (ANALYZE, BUFFERS)
SELECT * FROM stock_movements WHERE reference_type='benchmark' AND reference_id=50100;
EXPLAIN (ANALYZE, BUFFERS)
SELECT order_id,created_at FROM orders WHERE customer_user_id=42 ORDER BY created_at DESC LIMIT 10;
