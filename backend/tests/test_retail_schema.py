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


class FashionSeedTests(ApiCase):
    def setUp(self):
        # The large seed needs the empty migrated schema instead of the PO fixture.
        pass

    def test_large_seed_preserves_inventory_and_order_totals(self):
        from scripts.seed_large_data import SEED, apply_fashion_catalog

        checks = Path(__file__).resolve().parents[1] / "scripts/check_benchmark.sql"
        with self.engine.begin() as db:
            db.execution_options(no_parameters=True).exec_driver_sql(SEED)
            apply_fashion_catalog(db)
            db.exec_driver_sql(checks.read_text(encoding="utf-8"))
            with self.assertRaises(RuntimeError):
                apply_fashion_catalog(db)
        self.assertEqual(self.rows("""
            SELECT count(DISTINCT p.product_id), count(DISTINCT i.image_url),
                   count(v.variant_id), count(*) FILTER (WHERE v.is_active),
                   count(*) FILTER (WHERE v.price <> p.base_price)
            FROM products p JOIN product_variants v USING(product_id)
            JOIN product_images i ON i.product_id = p.product_id AND i.is_primary
        """), [(500, 500, 1000, 500, 0)])
        self.assertEqual(self.rows("SELECT sum(on_hand_qty) FROM inventory_levels"), [(100000,)])
