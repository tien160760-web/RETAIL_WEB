-- SQLAlchemy text() parameters: branch_id, date_from, date_to (inclusive).
-- Offline audit for one branch, including historical data after closure. Never expose as an API without ACL.
WITH eligible AS (
    SELECT o.branch_id, (o.created_at AT TIME ZONE 'Asia/Ho_Chi_Minh')::date AS day,
           o.subtotal_amount - o.discount_amount AS merchandise,
           coalesce((SELECT sum(r.amount) FROM refunds r
                     WHERE r.order_id=o.order_id AND r.status='COMPLETED'), 0) AS refunded
    FROM orders o JOIN branches b USING (branch_id)
    WHERE o.branch_id=:branch_id
      AND o.order_status='COMPLETED' AND o.payment_status='PAID'
      AND EXISTS (SELECT 1 FROM order_items i WHERE i.order_id=o.order_id)
      AND o.created_at >= (CAST(:date_from AS date)::timestamp AT TIME ZONE 'Asia/Ho_Chi_Minh')
      AND o.created_at < ((CAST(:date_to AS date)+1)::timestamp AT TIME ZONE 'Asia/Ho_Chi_Minh')
), events AS (
    SELECT branch_id, day, merchandise-refunded AS revenue, 1 AS orders, 0.00 AS payout
    FROM eligible WHERE refunded=0 OR refunded<merchandise
    UNION ALL
    SELECT o.branch_id, (r.refunded_at AT TIME ZONE 'Asia/Ho_Chi_Minh')::date,
           0.00, 0, r.amount
    FROM refunds r JOIN orders o USING (order_id) JOIN branches b USING (branch_id)
    WHERE o.branch_id=:branch_id AND r.status='COMPLETED'
      AND r.refunded_at >= (CAST(:date_from AS date)::timestamp AT TIME ZONE 'Asia/Ho_Chi_Minh')
      AND r.refunded_at < ((CAST(:date_to AS date)+1)::timestamp AT TIME ZONE 'Asia/Ho_Chi_Minh')
)
SELECT branch_id, day AS report_date, sum(revenue) AS net_revenue, sum(payout) AS refunds_paid,
       sum(orders) AS total_orders, round(sum(revenue)/nullif(sum(orders),0),2) AS average_order_value
FROM events GROUP BY branch_id, day ORDER BY day;
