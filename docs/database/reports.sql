-- 1. Chi tiết 50 đơn mới nhất, lấy vận đơn và lần thanh toán mới nhất để tránh nhân dòng.
SELECT o.order_number,u.user_id,b.branch_code,s.tracking_number,p.status AS payment_status,
       i.variant_id,i.quantity,i.line_total
FROM (SELECT * FROM orders ORDER BY created_at DESC,order_id DESC LIMIT 50) o
JOIN users u ON u.user_id=o.customer_user_id JOIN branches b USING(branch_id)
JOIN order_items i USING(order_id)
LEFT JOIN LATERAL (SELECT tracking_number FROM shipments WHERE order_id=o.order_id
                   ORDER BY shipment_id DESC LIMIT 1) s ON true
LEFT JOIN LATERAL (SELECT status FROM payments WHERE order_id=o.order_id
                   ORDER BY created_at DESC,payment_id DESC LIMIT 1) p ON true
ORDER BY o.created_at DESC,o.order_id DESC,i.variant_id;

-- 2. Tháng có doanh thu dương theo ngày Việt Nam.
SELECT branch_id,date_trunc('month',report_date::timestamp) AS month,
       sum(net_revenue),sum(total_cogs),sum(gross_profit)
FROM vw_branch_daily_sales_report GROUP BY 1,2 HAVING sum(net_revenue)>0;

-- 3. Biến thể còn tồn nhưng không bán thành công 30 ngày qua.
SELECT v.sku FROM product_variants v
WHERE EXISTS (SELECT FROM inventory_levels l WHERE l.variant_id=v.variant_id AND l.on_hand_qty>0)
AND NOT EXISTS (SELECT FROM order_items i JOIN orders o USING(order_id)
 WHERE i.variant_id=v.variant_id AND o.created_at>=now()-interval '30 days'
 AND o.order_status='COMPLETED' AND o.payment_status='PAID');

-- 4. Doanh thu lũy kế và tồn khả dụng hiện tại, gom riêng từng nguồn.
WITH sales AS (SELECT branch_id,sum(net_revenue) AS revenue FROM vw_branch_daily_sales_report GROUP BY 1),
stock AS (SELECT branch_id,sum(on_hand_qty-reserved_qty) AS available FROM inventory_levels GROUP BY 1)
SELECT branch_code,coalesce(revenue,0),coalesce(available,0)
FROM branches LEFT JOIN sales USING(branch_id) LEFT JOIN stock USING(branch_id);

-- 5. Ba hạng bán chạy theo số lượng, giữ đồng hạng.
WITH ranked AS (
 SELECT branch_id,variant_id,sum(quantity) AS units,
 rank() OVER (PARTITION BY branch_id ORDER BY sum(quantity) DESC) AS position
 FROM orders JOIN order_items USING(order_id)
 WHERE order_status='COMPLETED' AND payment_status='PAID' GROUP BY 1,2
) SELECT * FROM ranked WHERE position<=3 ORDER BY branch_id,position,variant_id;

-- 6. Thay ba ID/giá và offset theo bộ lọc giao diện.
SELECT p.product_id,v.variant_id,v.sku,v.price FROM products p
JOIN product_variants v USING(product_id) JOIN inventory_levels l USING(variant_id)
WHERE p.category_id=1 AND l.branch_id=1 AND v.price BETWEEN 50 AND 200
AND p.is_active AND v.is_active AND l.on_hand_qty>l.reserved_qty
ORDER BY v.price,v.variant_id LIMIT 20 OFFSET 0;

-- 7. Sổ có số dư đầu kỳ. Kết quả rỗng nếu khớp.
WITH ledger AS (SELECT branch_id,variant_id,sum(qty_change) AS balance
 FROM stock_movements GROUP BY 1,2)
SELECT branch_id,variant_id,on_hand_qty,balance FROM inventory_levels
FULL JOIN ledger USING(branch_id,variant_id)
WHERE coalesce(on_hand_qty,0)<>coalesce(balance,0);

-- 8. Cảnh báo kèm nhà cung cấp của lần nhận gần nhất tại cùng chi nhánh.
SELECT l.branch_id,l.variant_id,l.on_hand_qty-l.reserved_qty AS available,l.reorder_level,last_po.supplier_name
FROM inventory_levels l LEFT JOIN LATERAL (
 SELECT s.supplier_name FROM purchase_receipt_items i JOIN purchase_receipts r USING(receipt_id)
 JOIN purchase_orders po USING(po_id) JOIN suppliers s USING(supplier_id)
 WHERE i.variant_id=l.variant_id AND r.branch_id=l.branch_id
 ORDER BY r.received_at DESC,r.receipt_id DESC LIMIT 1
) last_po ON true WHERE l.on_hand_qty-l.reserved_qty<=l.reorder_level;
