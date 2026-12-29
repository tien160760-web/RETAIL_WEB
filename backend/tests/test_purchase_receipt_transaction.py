import os
import re
import subprocess
import sys
import unittest
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path
from queue import Queue
from threading import Event
from time import monotonic, sleep
from uuid import uuid4

from sqlalchemy import create_engine, event, text
from sqlalchemy.engine import make_url
from sqlalchemy.exc import DBAPIError
from sqlalchemy.orm import Session
from sqlalchemy.pool import NullPool
from pydantic_settings import BaseSettings, SettingsConfigDict

from app.core.exceptions import AppException


BACKEND_DIR = Path(__file__).resolve().parents[1]
TEST_DATABASE_URL_ENV = "RETAIL_TEST_DATABASE_URL"


class IntegrationTestSettings(BaseSettings):
    RETAIL_TEST_DATABASE_URL: str | None = None
    model_config = SettingsConfigDict(
        env_file=BACKEND_DIR / ".env",
        env_file_encoding="utf-8",
        extra="ignore",
    )


class StockFixture:
    @classmethod
    def setUpClass(cls):
        database_url = os.environ.get(TEST_DATABASE_URL_ENV)
        if not database_url:
            database_url = IntegrationTestSettings().RETAIL_TEST_DATABASE_URL
        if not database_url:
            raise unittest.SkipTest(
                f"Configure {TEST_DATABASE_URL_ENV} in backend/.env or the process environment"
            )

        base_url = make_url(database_url)
        if base_url.drivername not in {"postgresql", "postgresql+psycopg"}:
            raise ValueError(f"{TEST_DATABASE_URL_ENV} must use PostgreSQL with psycopg")
        base_url = base_url.set(drivername="postgresql+psycopg")
        schema = f"purchase_receipt_test_{uuid4().hex}"
        admin_engine = create_engine(base_url, poolclass=NullPool)
        cls.addClassCleanup(admin_engine.dispose)
        with admin_engine.begin() as connection:
            connection.exec_driver_sql(f'CREATE SCHEMA "{schema}"')

        def drop_schema():
            with admin_engine.begin() as connection:
                connection.exec_driver_sql(f'DROP SCHEMA "{schema}" CASCADE')

        cls.addClassCleanup(drop_schema)
        isolated_url = base_url.update_query_dict({"options": f"-csearch_path={schema}"})
        cls.engine = create_engine(isolated_url, poolclass=NullPool)
        cls.addClassCleanup(cls.engine.dispose)
        migration = subprocess.run(
            [sys.executable, "-m", "alembic", "upgrade", "head"],
            cwd=BACKEND_DIR,
            env={**os.environ, "DATABASE_URL": isolated_url.render_as_string(hide_password=False)},
            capture_output=True,
            text=True,
            timeout=60,
        )
        if migration.returncode:
            output = re.sub(
                r"(?i)postgres(?:ql)?(?:\+\w+)?://[^\s'\"<>]+",
                "[REDACTED_POSTGRESQL_URL]",
                migration.stdout + migration.stderr,
            )
            raise RuntimeError(f"Alembic upgrade head failed.\n{output}")

        with cls.engine.begin() as connection:
            for statement in (
                """INSERT INTO branches (branch_id, branch_code, branch_name, address)
                   VALUES (1, 'DEMO-HN', 'Hanoi', 'HN'), (2, 'DEMO-HCM', 'HCMC', 'HCM')""",
                """INSERT INTO users (user_id, username, email, password_hash, full_name)
                   VALUES (1, 'hn', 'hn@example.test', 'test-hash', 'Hanoi staff'),
                          (2, 'hcm', 'hcm@example.test', 'test-hash', 'HCMC staff'),
                          (3, 'admin', 'admin@example.test', 'test-hash', 'Admin'),
                          (4, 'sales', 'sales@example.test', 'test-hash', 'Sales staff')""",
                """INSERT INTO roles (role_name) VALUES ('ADMIN'), ('WAREHOUSE_STAFF'), ('SALES_STAFF')
                   ON CONFLICT (role_name) DO NOTHING""",
                """INSERT INTO user_roles (user_id, role_id)
                   SELECT assignments.user_id, roles.role_id
                   FROM (VALUES (1, 'WAREHOUSE_STAFF'), (2, 'WAREHOUSE_STAFF'),
                                (3, 'ADMIN'), (4, 'SALES_STAFF')) AS assignments(user_id, role_name)
                   JOIN roles USING (role_name)""",
                """INSERT INTO permissions (permission_code, permission_name)
                   SELECT code, code FROM unnest(ARRAY['PO_RECEIVE','TRANSFER_CREATE',
                   'TRANSFER_APPROVE','TRANSFER_RECEIVE']) code""",
                """INSERT INTO role_permissions SELECT role_id, permission_id FROM roles CROSS JOIN permissions
                   WHERE role_name = 'ADMIN' OR (role_name = 'WAREHOUSE_STAFF'
                   AND permission_code <> 'TRANSFER_APPROVE')""",
                "INSERT INTO user_branch_access (user_id, branch_id) VALUES (1, 1), (2, 2), (4, 2)",
                """INSERT INTO categories (category_id, category_name, slug)
                   VALUES (1, 'Test category', 'test-category')""",
                """INSERT INTO products (product_id, category_id, product_name, slug, base_price)
                   VALUES (1, 1, 'Test product', 'test-product', 10)""",
                """INSERT INTO product_variants (variant_id, product_id, sku, price, cost_price)
                   VALUES (1, 1, 'TEST-1', 10, 5), (2, 1, 'TEST-2', 10, 6)""",
                """INSERT INTO suppliers (supplier_id, supplier_code, supplier_name, phone)
                   VALUES (1, 'TEST-SUP', 'Test supplier', '0000000000')""",
            ):
                connection.exec_driver_sql(statement)

    def setUp(self):
        with self.engine.begin() as connection:
            connection.exec_driver_sql(
                """TRUNCATE purchase_receipt_items, purchase_receipts, purchase_order_items,
                            purchase_orders, stock_movements, inventory_levels RESTART IDENTITY"""
            )
            connection.exec_driver_sql(
                """INSERT INTO purchase_orders (po_id, po_number, supplier_id, branch_id, created_by)
                   VALUES (1, 'PO-1', 1, 2, 3), (2, 'PO-2', 1, 2, 3)"""
            )
            connection.exec_driver_sql(
                """INSERT INTO purchase_order_items (
                       po_item_id, po_id, variant_id, ordered_qty, unit_cost, line_total
                   ) VALUES (11, 1, 2, 5, 6, 30), (12, 1, 1, 3, 5, 15),
                            (21, 2, 1, 4, 5, 20)"""
            )

    def rows(self, query):
        with self.engine.connect() as connection:
            return connection.exec_driver_sql(query).all()

    def seed_inventory(self, on_hand, reserved=0):
        with self.engine.begin() as connection:
            connection.execute(
                text("""INSERT INTO inventory_levels (branch_id, variant_id, on_hand_qty, reserved_qty)
                        VALUES (2, 1, :on_hand, :reserved)"""),
                {"on_hand": on_hand, "reserved": reserved},
            )

class PurchaseReceiptTransactionTests(StockFixture, unittest.TestCase):
    def receive(self, items, *, received_by=2, po_id=1, session=None, key=None):
        from app.services.procurement import receive_purchase_order

        if session is not None:
            return receive_purchase_order(session, po_id=po_id, received_by=received_by,
                                          request_id=key or uuid4(), items=items)
        with Session(self.engine, autoflush=False) as session:
            return receive_purchase_order(session, po_id=po_id, received_by=received_by,
                                          request_id=key or uuid4(), items=items)

    def snapshot(self):
        return {
            "receipts": self.rows("SELECT * FROM purchase_receipts ORDER BY receipt_id"),
            "lines": self.rows("SELECT * FROM purchase_receipt_items ORDER BY receipt_item_id"),
            "inventory": self.rows("SELECT * FROM inventory_levels ORDER BY inventory_id"),
            "movements": self.rows("SELECT * FROM stock_movements ORDER BY movement_id"),
            "order_lines": self.rows("SELECT * FROM purchase_order_items ORDER BY po_item_id"),
            "orders": self.rows("SELECT * FROM purchase_orders ORDER BY po_id"),
        }

    def test_inconsistent_po_line_total_rejected(self):
        with self.assertRaises(DBAPIError) as error:
            with self.engine.begin() as db:
                db.exec_driver_sql("UPDATE purchase_order_items SET line_total=line_total+1 WHERE po_item_id=11")
        self.assertEqual(error.exception.orig.sqlstate, "23514")

    def test_retry_after_completion_and_conflict(self):
        key = uuid4()
        result = self.receive([(11, 5), (12, 3)], key=key)
        before = self.snapshot()
        self.assertEqual(self.receive([(12, 3), (11, 5)], key=key), result)
        with self.assertRaises(AppException) as error:
            self.receive([(11, 1)], key=key)
        self.assertEqual(error.exception.code, "RECEIPT_CONFLICT")
        self.assertEqual(self.snapshot(), before)

    def test_overlapping_partial_retries_only_credit_once(self):
        key = uuid4()
        a, b = self.run_overlapping_receipts([(12, 1)], [(12, 1)], second_po_id=1, key=key)
        self.assertEqual(a.result(), b.result())
        self.assertEqual(self.rows("SELECT on_hand_qty FROM inventory_levels"), [(1,)])
        self.assertEqual(self.rows("SELECT qty_change FROM stock_movements"), [(1,)])
        self.assertNotEqual(self.receive([(12, 1)]), a.result())

    def test_complete_receipt_updates_all_tables(self):
        self.seed_inventory(on_hand=7, reserved=2)
        receipt_id = self.receive([(11, 5), (12, 3)])

        self.assertEqual(self.rows(
            "SELECT receipt_id, po_id, branch_id, received_by FROM purchase_receipts"
        ), [(receipt_id, 1, 2, 2)])
        self.assertEqual(self.rows(
            """SELECT receipt_id, po_item_id, variant_id, received_qty, unit_cost
               FROM purchase_receipt_items ORDER BY po_item_id"""
        ), [(receipt_id, 11, 2, 5, 6), (receipt_id, 12, 1, 3, 5)])
        self.assertEqual(self.rows(
            "SELECT variant_id, on_hand_qty, reserved_qty FROM inventory_levels ORDER BY variant_id"
        ), [(1, 10, 2), (2, 5, 0)])
        self.assertEqual(self.rows(
            """SELECT branch_id, variant_id, movement_type, reference_type, reference_id,
                      qty_change, balance_after, created_by FROM stock_movements ORDER BY variant_id"""
        ), [(2, 1, "PO_RECEIPT", "purchase_receipts", receipt_id, 3, 10, 2),
            (2, 2, "PO_RECEIPT", "purchase_receipts", receipt_id, 5, 5, 2)])
        self.assertEqual(self.rows(
            "SELECT received_qty FROM purchase_order_items WHERE po_id = 1 ORDER BY po_item_id"
        ), [(5,), (3,)])
        self.assertEqual(self.rows("SELECT status FROM purchase_orders WHERE po_id = 1"), [("COMPLETED",)])

    def test_partial_receipts_accumulate(self):
        first = self.receive([(11, 2), (12, 3)])
        self.assertEqual(self.rows("SELECT status FROM purchase_orders WHERE po_id = 1"), [("PARTIALLY_RECEIVED",)])
        self.assertEqual(self.rows("SELECT received_qty FROM purchase_order_items WHERE po_item_id = 11"), [(2,)])

        second = self.receive([(11, 3)])
        self.assertNotEqual(first, second)
        self.assertEqual(self.rows("SELECT status FROM purchase_orders WHERE po_id = 1"), [("COMPLETED",)])
        self.assertEqual(self.rows("SELECT received_qty FROM purchase_order_items WHERE po_item_id = 11"), [(5,)])
        self.assertEqual(self.rows(
            """SELECT i.variant_id, i.on_hand_qty, SUM(m.qty_change)
               FROM inventory_levels i JOIN stock_movements m USING (branch_id, variant_id)
               GROUP BY i.variant_id, i.on_hand_qty ORDER BY i.variant_id"""
        ), [(1, 3, 3), (2, 5, 5)])

    def test_creates_inventory_for_receiving_branch(self):
        with self.engine.begin() as connection:
            connection.exec_driver_sql(
                "INSERT INTO inventory_levels (branch_id, variant_id, on_hand_qty) VALUES (1, 1, 8)"
            )
        self.receive([(12, 2)])
        self.assertEqual(self.rows(
            "SELECT branch_id, on_hand_qty, reserved_qty FROM inventory_levels ORDER BY branch_id"
        ), [(1, 8, 0), (2, 2, 0)])
        self.assertEqual(self.rows("SELECT branch_id, qty_change, balance_after FROM stock_movements"), [(2, 2, 2)])

    def test_invalid_receipts_leave_every_table_unchanged(self):
        self.seed_inventory(on_hand=7)
        for items, po_id, status, code in (
            ([], 1, "PENDING_RECEIPT", "INVALID_RECEIPT_ITEMS"),
            ([(12, 0)], 1, "PENDING_RECEIPT", "INVALID_RECEIPT_ITEMS"),
            ([(12, -1)], 1, "PENDING_RECEIPT", "INVALID_RECEIPT_ITEMS"),
            ([(12, 1.5)], 1, "PENDING_RECEIPT", "INVALID_RECEIPT_ITEMS"),
            ([(12, 1), (12, 1)], 1, "PENDING_RECEIPT", "INVALID_RECEIPT_ITEMS"),
            ([(12, 1), (11, 6)], 1, "PENDING_RECEIPT", "RECEIPT_QUANTITY_EXCEEDED"),
            ([(12, 1), (21, 1)], 1, "PENDING_RECEIPT", "INVALID_RECEIPT_ITEMS"),
            ([(12, 1)], 99, "PENDING_RECEIPT", "PURCHASE_ORDER_NOT_FOUND"),
            ([(12, 1)], 1, "COMPLETED", "PURCHASE_ORDER_NOT_RECEIVABLE"),
            ([(12, 1)], 1, "CANCELLED", "PURCHASE_ORDER_NOT_RECEIVABLE"),
        ):
            with self.subTest(items=items, po_id=po_id, status=status):
                with self.engine.begin() as connection:
                    connection.execute(
                        text("UPDATE purchase_orders SET status = :status WHERE po_id = 1"),
                        {"status": status},
                    )
                before = self.snapshot()
                with self.assertRaises(AppException) as raised:
                    self.receive(items, po_id=po_id)
                self.assertEqual(raised.exception.code, code)
                self.assertEqual(self.snapshot(), before)

    def test_database_failure_while_writing_movements_rolls_back(self):
        self.seed_inventory(on_hand=7, reserved=2)
        before = self.snapshot()
        with self.engine.begin() as connection:
            connection.exec_driver_sql("""
                CREATE FUNCTION fail_receipt_movement() RETURNS trigger LANGUAGE plpgsql AS $$
                BEGIN
                    IF (SELECT on_hand_qty FROM inventory_levels WHERE branch_id = 2 AND variant_id = 1) = 10
                       AND (SELECT on_hand_qty FROM inventory_levels WHERE branch_id = 2 AND variant_id = 2) = 5
                       AND (SELECT count(*) FROM purchase_receipt_items WHERE receipt_id = NEW.reference_id) = 2
                       AND EXISTS (SELECT 1 FROM purchase_receipts WHERE receipt_id = NEW.reference_id)
                    THEN
                        RAISE EXCEPTION USING ERRCODE = 'P0001', MESSAGE = 'injected movement failure';
                    END IF;
                    RAISE EXCEPTION USING ERRCODE = 'P0002', MESSAGE = 'receipt or inventory not written yet';
                END;
                $$
            """)
            connection.exec_driver_sql("""
                CREATE TRIGGER fail_receipt_movement BEFORE INSERT ON stock_movements
                FOR EACH ROW EXECUTE FUNCTION fail_receipt_movement()
            """)

        def drop_failure_trigger():
            with self.engine.begin() as connection:
                connection.exec_driver_sql("DROP TRIGGER fail_receipt_movement ON stock_movements")
                connection.exec_driver_sql("DROP FUNCTION fail_receipt_movement()")

        self.addCleanup(drop_failure_trigger)
        with Session(self.engine, autoflush=False) as session:
            with self.assertRaises(DBAPIError) as raised:
                self.receive([(11, 5), (12, 3)], session=session)
            self.assertEqual(raised.exception.orig.sqlstate, "P0001")
            self.assertFalse(session.in_transaction())
        self.assertEqual(self.snapshot(), before)

    def run_overlapping_receipts(
        self, first_items, second_items, *, second_po_id, pause_between_variants=False, key=None,
    ):
        first_has_lock = Event()
        release_first = Event()
        backend_pids = Queue()
        inventory_inserts = 0

        def hold_first_receipt(conn, cursor, statement, parameters, context, executemany):
            nonlocal inventory_inserts
            statement = statement.lstrip()
            if pause_between_variants:
                if not statement.startswith("INSERT INTO inventory_levels"):
                    return
                inventory_inserts += 1
                should_pause = inventory_inserts == 2
            else:
                should_pause = statement.startswith("INSERT INTO stock_movements")
            if should_pause:
                first_has_lock.set()
                if not release_first.wait(timeout=15):
                    raise AssertionError("Timed out waiting to release the first receipt")

        def receive_concurrently(items, po_id, *, first=False):
            with Session(self.engine, autoflush=False) as session:
                session.execute(text("SET LOCAL statement_timeout = '15s'"))
                backend_pids.put(session.scalar(text("SELECT pg_backend_pid()")))
                if first:
                    event.listen(session.connection(), "before_cursor_execute", hold_first_receipt)
                return self.receive(items, po_id=po_id, session=session, key=key)

        with ThreadPoolExecutor(max_workers=2) as executor:
            winner = executor.submit(receive_concurrently, first_items, 1, first=True)
            try:
                first_pid = backend_pids.get(timeout=5)
                if not first_has_lock.wait(timeout=5):
                    if winner.done():
                        winner.result()
                    self.fail("First receipt did not reach the expected point in the transaction")
                loser = executor.submit(receive_concurrently, second_items, second_po_id)
                second_pid = backend_pids.get(timeout=5)
                deadline = monotonic() + 5
                with self.engine.connect() as observer:
                    while monotonic() < deadline:
                        blockers = observer.scalar(
                            text("SELECT pg_blocking_pids(:pid)"), {"pid": second_pid}
                        )
                        if first_pid in blockers:
                            break
                        if loser.done():
                            loser.result()
                            self.fail("Second receipt completed before the first committed")
                        sleep(0.02)
                    else:
                        self.fail("PostgreSQL did not report the second receipt waiting for the first")
            finally:
                release_first.set()
        return winner, loser

    def test_concurrent_receipt_waits_for_lock_then_rejects_excess(self):
        winner, loser = self.run_overlapping_receipts([(12, 3)], [(12, 3)], second_po_id=1)
        receipt_id = winner.result()
        with self.assertRaises(AppException) as raised:
            loser.result()
        self.assertEqual(raised.exception.code, "RECEIPT_QUANTITY_EXCEEDED")

        self.assertEqual(self.rows("SELECT receipt_id FROM purchase_receipts"), [(receipt_id,)])
        self.assertEqual(self.rows("SELECT receipt_id, received_qty FROM purchase_receipt_items"), [(receipt_id, 3)])
        self.assertEqual(self.rows(
            "SELECT received_qty, ordered_qty FROM purchase_order_items WHERE po_item_id = 12"
        ), [(3, 3)])
        self.assertEqual(self.rows("SELECT on_hand_qty FROM inventory_levels"), [(3,)])
        self.assertEqual(self.rows("SELECT qty_change, balance_after FROM stock_movements"), [(3, 3)])

    def test_distinct_orders_concurrently_receive_the_same_variants(self):
        with self.engine.begin() as connection:
            connection.exec_driver_sql(
                """INSERT INTO purchase_order_items (
                       po_item_id, po_id, variant_id, ordered_qty, unit_cost, line_total
                   ) VALUES (22, 2, 2, 2, 6, 12)"""
            )
        first, second = self.run_overlapping_receipts(
            [(11, 5), (12, 3)], [(21, 4), (22, 2)],
            second_po_id=2, pause_between_variants=True,
        )
        first_id, second_id = first.result(), second.result()
        self.assertEqual(self.rows(
            "SELECT variant_id, on_hand_qty FROM inventory_levels ORDER BY variant_id"
        ), [(1, 7), (2, 7)])
        self.assertEqual(self.rows(
            """SELECT reference_id, variant_id, qty_change, balance_after FROM stock_movements
               ORDER BY reference_id, variant_id"""
        ), [(first_id, 1, 3, 3), (first_id, 2, 5, 5),
            (second_id, 1, 4, 7), (second_id, 2, 2, 7)])
        self.assertEqual(self.rows(
            "SELECT status FROM purchase_orders ORDER BY po_id"
        ), [("COMPLETED",), ("COMPLETED",)])

    def test_receipt_requires_branch_access_except_for_admin(self):
        before = self.snapshot()
        for user_id in (1, 4):
            with self.subTest(received_by=user_id):
                with self.assertRaises(AppException) as raised:
                    self.receive([(12, 1)], received_by=user_id)
                self.assertEqual(raised.exception.status_code, 403)
                self.assertEqual(self.snapshot(), before)

        self.receive([(12, 1)], received_by=2)
        self.receive([(12, 2)], received_by=3)
        self.assertEqual(self.rows(
            "SELECT branch_id, received_by FROM purchase_receipts ORDER BY receipt_id"
        ), [(2, 2), (2, 3)])
