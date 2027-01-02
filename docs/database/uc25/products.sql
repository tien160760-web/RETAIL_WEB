-- One active branch, same date parameters as reconcile.sql. Rank ordered units.
WITH sold AS (
    SELECT v.product_id, sum(i.quantity) AS units
    FROM order_items i JOIN product_variants v USING (variant_id)
    JOIN orders o USING (order_id)
    WHERE o.branch_id=:branch_id AND o.order_status='COMPLETED' AND o.payment_status='PAID'
      AND (o.created_at AT TIME ZONE 'Asia/Ho_Chi_Minh')::date
          BETWEEN CAST(:date_from AS date) AND CAST(:date_to AS date)
      AND NOT EXISTS (
          SELECT FROM refunds r WHERE r.order_id=o.order_id AND r.status='COMPLETED'
          HAVING sum(r.amount) >= o.subtotal_amount-o.discount_amount
      )
    GROUP BY v.product_id
)
SELECT p.product_id, coalesce(s.units,0) AS units_sold
FROM products p LEFT JOIN sold s USING (product_id)
WHERE s.units>0 OR (:ranking='slow' AND EXISTS (
    SELECT FROM inventory_levels l JOIN product_variants v USING (variant_id)
    WHERE l.branch_id=:branch_id AND v.product_id=p.product_id AND l.on_hand_qty>0
))
ORDER BY CASE WHEN :ranking='best' THEN -coalesce(s.units,0) ELSE coalesce(s.units,0) END,
         p.product_id LIMIT :limit;
