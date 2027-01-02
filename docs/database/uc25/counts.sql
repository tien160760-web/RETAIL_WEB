SELECT format('SELECT %L, count(*) FROM %I',tablename,tablename)
FROM pg_tables WHERE schemaname='public' ORDER BY tablename
\gexec
SELECT min(created_at), max(created_at), sum(total_amount) FROM orders;
SELECT sum(qty_change) FROM stock_movements;
SELECT sum(on_hand_qty),sum(reserved_qty) FROM inventory_levels;
SELECT sum(net_revenue) FROM vw_branch_daily_sales_report;
