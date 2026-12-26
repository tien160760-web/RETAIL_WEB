-- Run in a disposable database after procurement_fixture.sql.
BEGIN;
UPDATE purchase_orders SET status='DRAFT' WHERE po_number='PO-01';
DO $$
BEGIN
    IF NOT EXISTS (SELECT FROM purchase_orders WHERE status='DRAFT') THEN
        RAISE EXCEPTION 'Expected fixture';
    END IF;
    BEGIN
        UPDATE purchase_order_items SET line_total=0 WHERE po_id=1;
        RAISE EXCEPTION 'Accepted a mismatched amount';
    EXCEPTION WHEN check_violation THEN NULL;
    END;
    BEGIN
        UPDATE purchase_orders SET status='UNKNOWN' WHERE po_id=1;
        RAISE EXCEPTION 'Accepted an invalid status';
    EXCEPTION WHEN check_violation THEN NULL;
    END;
END $$;
ROLLBACK;
