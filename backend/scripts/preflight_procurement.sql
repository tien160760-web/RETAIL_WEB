-- Run before upgrading an existing 012 or 013 database.
DO $$
BEGIN
    IF EXISTS (SELECT user_id FROM customer_addresses WHERE is_default
               GROUP BY user_id HAVING count(*) > 1) THEN
        RAISE EXCEPTION 'Resolve duplicate default addresses before 013';
    END IF;
    IF EXISTS (SELECT FROM purchase_order_items WHERE line_total <> ordered_qty * unit_cost) THEN
        RAISE EXCEPTION 'Resolve inconsistent PO line amounts before 016';
    END IF;
    IF EXISTS (SELECT FROM purchase_orders p LEFT JOIN purchase_order_items i USING(po_id)
               GROUP BY p.po_id HAVING p.total_amount <> coalesce(sum(i.line_total), 0)) THEN
        RAISE EXCEPTION 'Review inconsistent PO totals';
    END IF;
END $$;
