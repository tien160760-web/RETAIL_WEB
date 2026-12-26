from pathlib import Path

from sqlalchemy.exc import IntegrityError

from v2_fixture import ApiCase


class RetailSchemaTests(ApiCase):
    def test_po_draft_and_line_total(self):
        with self.engine.begin() as db:
            db.exec_driver_sql("UPDATE purchase_orders SET status='DRAFT' WHERE po_id=1")
        with self.assertRaises(IntegrityError) as error:
            with self.engine.begin() as db:
                db.exec_driver_sql("UPDATE purchase_order_items SET line_total=0 WHERE po_id=1")
        self.assertEqual(error.exception.orig.diag.constraint_name, "chk_po_items_cost_valid")

    def test_hidden_variant_price_checked_at_commit(self):
        with self.assertRaises(IntegrityError) as error:
            with self.engine.begin() as db:
                db.exec_driver_sql("UPDATE product_variants SET price=1,is_active=false WHERE variant_id=2")
        self.assertEqual(error.exception.orig.sqlstate, "23514")
        self.assertEqual(self.rows("SELECT min(price) FROM product_variants"), [(10,)])

    def test_unified_head_and_query_indexes(self):
        self.assertEqual(self.rows("SELECT version_num FROM alembic_version"), [("017",)])
        self.assertEqual(self.rows("""
            SELECT count(*) FROM pg_indexes WHERE schemaname=current_schema()
            AND indexname IN ('ix_open_orders_time','ix_movement_reference')
        """), [(2,)])

    def test_reports_and_ledger_discrepancy(self):
        path = Path(__file__).resolve().parents[2] / "docs/database/reports.sql"
        self.assertTrue(path.is_file(), "Missing report suite")
        queries = [q.strip() for q in path.read_text(encoding="utf-8").split(";") if q.strip()]
        self.assertEqual(len(queries), 8)
        results = [self.rows(q) for q in queries]
        self.assertEqual(results[6], [])
        with self.engine.begin() as db:
            db.exec_driver_sql("UPDATE inventory_levels SET on_hand_qty=9 WHERE branch_id=1")
        self.assertEqual(self.rows(queries[6]), [(1, 1, 9, 4)])
