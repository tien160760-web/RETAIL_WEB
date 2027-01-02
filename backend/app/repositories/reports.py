from fastapi import HTTPException
from sqlalchemy import text

from app.core.dependencies import require_active_branch_access, require_branch_access
from app.core.exceptions import AppException
from app.repositories.branch_repository import BranchRepository
from app.repositories.purchasing import authorized_roles


def scope(db, actor, filters, *, historical=False):
    roles = {item.role.role_name for item in actor.user_roles}
    branch = filters.branch_id
    if "ADMIN" in roles:
        if "ADMIN" not in authorized_roles(db, actor.user_id, "REPORT_VIEW_ALL"):
            raise AppException("FORBIDDEN", "Thiếu quyền báo cáo", 403)
    elif roles == {"BRANCH_MANAGER"} and len(actor.branch_accesses) == 1:
        authorized_roles(db, actor.user_id, "REPORT_VIEW_BRANCH")
        branch = branch or actor.branch_accesses[0].branch_id
    else:
        raise AppException("FORBIDDEN", "Không có quyền báo cáo", 403)
    if branch is not None:
        require_branch_access(branch, actor)
        if historical and "ADMIN" in roles:
            # An administrator may query history of a closed branch. Scoped
            # staff and current stock retain the active-branch requirement.
            if BranchRepository(db).get_by_id(branch) is None:
                raise HTTPException(404, "Không tìm thấy chi nhánh")
        else:
            require_active_branch_access(branch, actor, db)
    return {**filters.model_dump(), "branch_id": branch}


# Match view 011's sale date and eligibility. Reduce refunds before joining
# either order lines or daily totals. Never join payment attempts to sales.
SALES = """
WITH refunds_by_order AS (
    SELECT order_id, sum(amount) AS amount FROM refunds
    WHERE status='COMPLETED' GROUP BY order_id
), sales AS (
    SELECT o.order_id, o.branch_id,
           (o.created_at AT TIME ZONE 'Asia/Ho_Chi_Minh')::date AS report_date,
           o.total_amount - o.shipping_fee AS merchandise,
           coalesce(r.amount, 0) AS refunded
    FROM orders o
    LEFT JOIN refunds_by_order r USING(order_id)
    WHERE (CAST(:branch_id AS integer) IS NULL OR o.branch_id=:branch_id)
      AND o.order_status='COMPLETED' AND o.payment_status='PAID'
      AND (o.created_at AT TIME ZONE 'Asia/Ho_Chi_Minh')::date
          BETWEEN :date_from AND :date_to
)
"""

DAILY = SALES + """
, adjustments AS (
    SELECT branch_id, report_date, sum(least(merchandise, refunded)) AS deduction,
           count(*) FILTER (WHERE refunded > 0 AND refunded >= merchandise) AS fully_refunded
    FROM sales s
    WHERE EXISTS (SELECT FROM order_items i WHERE i.order_id=s.order_id)
    GROUP BY branch_id, report_date
), daily AS (
SELECT branch_id, branch_name, report_date, net_revenue - deduction AS net_revenue,
       total_orders - fully_refunded AS total_orders,
       round((net_revenue - deduction)/(total_orders - fully_refunded), 2) AS average_order_value
FROM vw_branch_daily_sales_report JOIN adjustments USING(branch_id, report_date)
WHERE total_orders > fully_refunded
)
"""

ORDERS = DAILY + "SELECT * FROM daily ORDER BY report_date, branch_id"

# Payouts are an independent cash-flow metric, including cancelled orders.
REVENUE = DAILY + """
, payouts AS (
    SELECT o.branch_id, b.branch_name,
           (r.refunded_at AT TIME ZONE 'Asia/Ho_Chi_Minh')::date AS report_date,
           sum(r.amount) AS refunds_paid
    FROM refunds r JOIN orders o USING(order_id) JOIN branches b USING(branch_id)
    WHERE r.status='COMPLETED'
      AND (CAST(:branch_id AS integer) IS NULL OR o.branch_id=:branch_id)
      AND (r.refunded_at AT TIME ZONE 'Asia/Ho_Chi_Minh')::date BETWEEN :date_from AND :date_to
    GROUP BY 1,2,3
)
SELECT branch_id, report_date, coalesce(d.branch_name,p.branch_name) AS branch_name,
       coalesce(net_revenue,0.00) AS net_revenue, coalesce(refunds_paid,0.00) AS refunds_paid
FROM daily d FULL JOIN payouts p USING(branch_id,report_date)
ORDER BY report_date, branch_id
"""

PRODUCTS = SALES + """
, received_returns AS (
    -- COMPLETED means receipt was recorded, independently of refund
    -- status. Subtract actual received quantities, not requested or restocked.
    -- Aggregate by line before joining to avoid multiplying sold quantities.
    SELECT r.order_id, ri.order_item_id, sum(ri.received_qty) AS received_qty
    FROM returns r JOIN return_items ri USING(return_id)
    JOIN sales s ON s.order_id=r.order_id
    WHERE r.status='COMPLETED'
    GROUP BY r.order_id, ri.order_item_id
), units AS (
    SELECT branch_id, product_id,
           sum(greatest(i.quantity-coalesce(rr.received_qty,0),0)) AS units_sold
    FROM sales s JOIN order_items i USING(order_id)
    JOIN product_variants USING(variant_id)
    LEFT JOIN received_returns rr ON rr.order_id=i.order_id AND rr.order_item_id=i.order_item_id
    WHERE refunded=0 OR refunded < merchandise
    GROUP BY branch_id, product_id
), candidates AS (
    SELECT branch_id, product_id FROM units
    UNION
    SELECT v.branch_id, v.product_id FROM vw_branch_inventory_status v
    JOIN branches b USING(branch_id)
    WHERE b.is_active AND on_hand_qty > 0
      AND (CAST(:branch_id AS integer) IS NULL OR v.branch_id=:branch_id)
), ranked AS (
    SELECT branch_id, branch_name, product_id, product_name,
           coalesce(units_sold,0) AS units_sold,
           row_number() OVER (PARTITION BY branch_id ORDER BY
               CASE WHEN :ranking='slow' THEN 1 ELSE -1 END * coalesce(units_sold,0),
               product_id) AS position
    FROM candidates JOIN branches USING(branch_id) JOIN products USING(product_id)
    LEFT JOIN units USING(branch_id,product_id)
    WHERE (:ranking='slow' OR units_sold>0)
)
SELECT * FROM ranked WHERE position<=:limit ORDER BY branch_id, position
"""

INVENTORY = """
SELECT v.branch_id,v.branch_name,variant_id,sku,product_name,on_hand_qty,
       reserved_qty,available_qty,stock_status
FROM vw_branch_inventory_status v JOIN branches b USING(branch_id)
WHERE b.is_active AND (CAST(:branch_id AS integer) IS NULL OR v.branch_id=:branch_id)
  AND (CAST(:variant_id AS integer) IS NULL OR variant_id=:variant_id)
ORDER BY branch_id, variant_id LIMIT :limit OFFSET :offset
"""


def rows(db, actor, filters, query):
    params = scope(db, actor, filters, historical=query in (REVENUE, ORDERS, PRODUCTS))
    return db.execute(text(query), params).mappings().all()
