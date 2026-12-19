import os
import re
import subprocess
import sys
import unittest
import uuid
from pathlib import Path

from sqlalchemy import create_engine, text
from sqlalchemy.engine import Connection, make_url
from sqlalchemy.exc import IntegrityError
from sqlalchemy.pool import NullPool
from pydantic_settings import BaseSettings, SettingsConfigDict


BACKEND_DIR = Path(__file__).resolve().parents[1]
TEST_DATABASE_URL_ENV = "RETAIL_TEST_DATABASE_URL"


class IntegrationTestSettings(BaseSettings):
    RETAIL_TEST_DATABASE_URL: str | None = None
    model_config = SettingsConfigDict(
        env_file=BACKEND_DIR / ".env",
        env_file_encoding="utf-8",
        extra="ignore",
    )


class DataIntegrityMigration012PostgresTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls) -> None:
        database_url = os.environ.get(TEST_DATABASE_URL_ENV)
        if not database_url:
            database_url = IntegrationTestSettings().RETAIL_TEST_DATABASE_URL
        if not database_url:
            raise unittest.SkipTest(
                f"Configure {TEST_DATABASE_URL_ENV} in backend/.env or the process environment"
            )

        base_url = make_url(database_url)
        if base_url.get_backend_name() != "postgresql":
            raise ValueError(f"{TEST_DATABASE_URL_ENV} must use PostgreSQL")
        if base_url.drivername == "postgresql":
            base_url = base_url.set(drivername="postgresql+psycopg")
        elif base_url.drivername != "postgresql+psycopg":
            raise ValueError(
                f"{TEST_DATABASE_URL_ENV} must use the synchronous psycopg driver"
            )

        cls.schema = f"data_integrity_test_{uuid.uuid4().hex}"
        cls.admin_engine = create_engine(base_url, poolclass=NullPool)
        try:
            with cls.admin_engine.begin() as connection:
                connection.exec_driver_sql(f'CREATE SCHEMA "{cls.schema}"')

            query = dict(base_url.query)
            query["options"] = f"-csearch_path={cls.schema}"
            cls.isolated_url = base_url.set(query=query)
            cls.test_engine = create_engine(cls.isolated_url, poolclass=NullPool)
            cls._run_alembic("upgrade", "012")
            with cls.test_engine.connect() as connection:
                revision = connection.scalar(
                    text("SELECT version_num FROM alembic_version")
                )
            if revision != "012":
                raise AssertionError(f"Expected Alembic revision 012, got {revision}")
        except Exception:
            if hasattr(cls, "test_engine"):
                cls.test_engine.dispose()
            with cls.admin_engine.begin() as connection:
                connection.exec_driver_sql(
                    f'DROP SCHEMA IF EXISTS "{cls.schema}" CASCADE'
                )
            cls.admin_engine.dispose()
            raise

    @classmethod
    def tearDownClass(cls) -> None:
        if hasattr(cls, "admin_engine"):
            with cls.admin_engine.begin() as connection:
                connection.exec_driver_sql(
                    f'DROP SCHEMA IF EXISTS "{cls.schema}" CASCADE'
                )
            cls.test_engine.dispose()
            cls.admin_engine.dispose()

    @classmethod
    def _run_alembic(cls, action: str, revision: str) -> None:
        env = os.environ.copy()
        env["DATABASE_URL"] = cls.isolated_url.render_as_string(hide_password=False)
        env["SECRET_KEY"] = "integration-test-only"
        result = subprocess.run(
            [sys.executable, "-m", "alembic", action, revision],
            cwd=BACKEND_DIR,
            env=env,
            capture_output=True,
            text=True,
            check=False,
        )
        if result.returncode:
            output = result.stdout + result.stderr
            output = re.sub(
                r"(?i)postgres(?:ql)?(?:\+\w+)?://[^\s'\"<>]+",
                "[REDACTED_POSTGRESQL_URL]",
                output,
            )
            raise RuntimeError(
                f"Alembic {action} {revision} failed with exit code "
                f"{result.returncode}; verify the PostgreSQL test database "
                f"and migration logs.\n{output}"
            )

    def setUp(self) -> None:
        self.connection = self.test_engine.connect()
        self.transaction = self.connection.begin()
        self.addCleanup(self._cleanup_test_transaction)
        self._insert_reference_data(self.connection)

    def _cleanup_test_transaction(self) -> None:
        if self.transaction.is_active:
            self.transaction.rollback()
        self.connection.close()

    @staticmethod
    def _insert_reference_data(connection: Connection) -> None:
        connection.execute(
            text(
                """
                INSERT INTO users (
                    user_id, username, email, password_hash, full_name, is_active
                ) VALUES
                    (1, 'integrity-user-1', 'integrity-1@example.test', 'test-hash', 'Integrity User 1', TRUE),
                    (2, 'integrity-user-2', 'integrity-2@example.test', 'test-hash', 'Integrity User 2', TRUE)
                """
            )
        )
        connection.execute(
            text(
                """
                INSERT INTO branches (
                    branch_id, branch_code, branch_name, address, is_active
                ) VALUES
                    (1, 'INTEGRITY-1', 'Integrity branch 1', 'Address 1', TRUE),
                    (2, 'INTEGRITY-2', 'Integrity branch 2', 'Address 2', TRUE)
                """
            )
        )
        connection.execute(
            text(
                """
                INSERT INTO categories (category_id, category_name, slug)
                VALUES (1, 'Integrity category', 'integrity-category')
                """
            )
        )
        connection.execute(
            text(
                """
                INSERT INTO products (
                    product_id, category_id, product_name, slug, base_price
                ) VALUES (1, 1, 'Integrity product', 'integrity-product', 10)
                """
            )
        )
        connection.execute(
            text(
                """
                INSERT INTO product_variants (
                    variant_id, product_id, sku, price, cost_price
                ) VALUES (1, 1, 'INTEGRITY-VARIANT-1', 10, 5)
                """
            )
        )
        connection.execute(
            text(
                """
                INSERT INTO suppliers (
                    supplier_id, supplier_code, supplier_name, phone
                ) VALUES (1, 'INTEGRITY-SUP-1', 'Integrity Supplier', '0000000000')
                """
            )
        )

    def _insert_order(self, connection: Connection, order_id: int = 1) -> None:
        connection.execute(
            text(
                """
                INSERT INTO orders (
                    order_id, order_number, customer_user_id, branch_id,
                    recipient_name, recipient_phone, shipping_address,
                    subtotal_amount, discount_amount, shipping_fee, total_amount,
                    payment_method, payment_status, order_status
                ) VALUES (
                    :order_id, :order_number, 1, 1,
                    'Integrity Customer', '0000000000', 'Integrity Address',
                    100, 10, 5, 95,
                    'COD', 'UNPAID', 'PENDING_CONFIRMATION'
                )
                """
            ),
            {"order_id": order_id, "order_number": f"INTEGRITY-{order_id}"},
        )

    def assertIntegrityViolation(
        self,
        sql: str,
        expected_constraint: str,
        params: dict | None = None,
    ) -> None:
        try:
            with self.connection.begin_nested():
                self.connection.execute(text(sql), params or {})
        except IntegrityError as error:
            actual_constraint = error.orig.diag.constraint_name
            self.assertEqual(actual_constraint, expected_constraint)
            return
        self.fail(f"Expected PostgreSQL IntegrityError from {expected_constraint}")

    def test_financial_and_status_checks_reject_invalid_values(self) -> None:
        valid_order = """
            INSERT INTO orders (
                order_id, order_number, customer_user_id, branch_id,
                recipient_name, recipient_phone, shipping_address,
                subtotal_amount, discount_amount, shipping_fee, total_amount,
                payment_method, payment_status, order_status
            ) VALUES (
                1, 'INTEGRITY-ORDER', 1, 1,
                'Customer', '0000000000', 'Address',
                100, 10, 5, 95,
                'COD', 'UNPAID', 'PENDING_CONFIRMATION'
            )
        """
        self.connection.execute(text(valid_order))

        invalid_statements = (
            ("UPDATE orders SET subtotal_amount = -1 WHERE order_id = 1", "chk_orders_amounts_non_negative"),
            ("UPDATE orders SET discount_amount = -1 WHERE order_id = 1", "chk_orders_amounts_non_negative"),
            ("UPDATE orders SET shipping_fee = -1 WHERE order_id = 1", "chk_orders_amounts_non_negative"),
            ("UPDATE orders SET total_amount = -1 WHERE order_id = 1", "chk_orders_amounts_non_negative"),
            ("UPDATE orders SET discount_amount = 101 WHERE order_id = 1", "chk_orders_amounts_non_negative"),
            ("UPDATE orders SET total_amount = 94 WHERE order_id = 1", "chk_orders_total_formula"),
            ("UPDATE orders SET payment_method = 'CASH' WHERE order_id = 1", "chk_orders_payment_method"),
            ("UPDATE orders SET payment_status = 'UNKNOWN' WHERE order_id = 1", "chk_orders_payment_status"),
            ("UPDATE orders SET order_status = 'PENDING' WHERE order_id = 1", "chk_orders_order_status"),
        )
        for sql, expected_constraint in invalid_statements:
            self.assertIntegrityViolation(sql, expected_constraint)

        self.assertIntegrityViolation(
            """
            INSERT INTO order_items (
                order_item_id, order_id, variant_id, quantity,
                unit_price, unit_cost, line_total
            ) VALUES (1, 1, 1, 1, -1, 0, 0)
            """,
            "chk_order_items_amounts_non_negative",
        )
        self.assertIntegrityViolation(
            """
            INSERT INTO payments (
                payment_id, order_id, payment_method, amount, status
            ) VALUES (1, 1, 'COD', 0, 'PENDING')
            """,
            "chk_payments_amount_positive",
        )
        self.assertIntegrityViolation(
            """
            INSERT INTO payments (
                payment_id, order_id, payment_method, amount, status
            ) VALUES (2, 1, 'COD', 10, 'UNKNOWN')
            """,
            "chk_payments_status_valid",
        )
        self.assertIntegrityViolation(
            """
            INSERT INTO refunds (
                refund_id, order_id, amount, refund_method, status
            ) VALUES (1, 1, 0, 'ORIGINAL_METHOD', 'PENDING')
            """,
            "chk_refunds_amount_positive",
        )
        self.assertIntegrityViolation(
            """
            INSERT INTO refunds (
                refund_id, order_id, amount, refund_method, status
            ) VALUES (2, 1, 10, 'ORIGINAL_METHOD', 'UNKNOWN')
            """,
            "chk_refunds_status_valid",
        )

    def test_coupon_and_operational_status_checks(self) -> None:
        self._insert_order(self.connection)
        coupon_valid = """
            INSERT INTO coupons (
                coupon_id, code, discount_type, discount_value,
                min_order_amount, max_discount_amount, usage_limit, used_count,
                start_date, end_date
            ) VALUES (
                1, 'INTEGRITY-COUPON', 'PERCENTAGE', 10,
                0, 50, 10, 0,
                now(), now() + interval '1 day'
            )
        """
        self.connection.execute(text(coupon_valid))
        coupon_updates = (
            ("UPDATE coupons SET min_order_amount = -1 WHERE coupon_id = 1", "chk_coupons_amounts_valid"),
            ("UPDATE coupons SET used_count = -1 WHERE coupon_id = 1", "chk_coupons_amounts_valid"),
            ("UPDATE coupons SET max_discount_amount = -1 WHERE coupon_id = 1", "chk_coupons_max_discount_valid"),
            ("UPDATE coupons SET usage_limit = 0 WHERE coupon_id = 1", "chk_coupons_usage_valid"),
            ("UPDATE coupons SET used_count = 11 WHERE coupon_id = 1", "chk_coupons_usage_valid"),
            ("UPDATE coupons SET discount_type = 'UNKNOWN' WHERE coupon_id = 1", "chk_coupons_discount_type_valid"),
            ("UPDATE coupons SET discount_value = 101 WHERE coupon_id = 1", "chk_coupons_percentage_limit"),
        )
        for sql, expected_constraint in coupon_updates:
            self.assertIntegrityViolation(sql, expected_constraint)

        status_inserts = (
            ("""
            INSERT INTO purchase_orders (
                po_id, po_number, supplier_id, branch_id, created_by, total_amount, status
            ) VALUES (1, 'PO-BAD', 1, 1, 1, 0, 'UNKNOWN')
            """, "chk_purchase_orders_status_valid"),
            ("""
            INSERT INTO stock_transfers (
                transfer_id, transfer_number, from_branch_id, to_branch_id,
                requested_by, status
            ) VALUES (1, 'ST-BAD', 1, 2, 1, 'UNKNOWN')
            """, "chk_stock_transfers_status_valid"),
            ("""
            INSERT INTO inventory_adjustments (
                adjustment_id, adjustment_number, branch_id, created_by,
                status, reason
            ) VALUES (1, 'IA-BAD', 1, 1, 'UNKNOWN', 'Test')
            """, "chk_inventory_adjustments_status_valid"),
            ("""
            INSERT INTO shipments (
                shipment_id, order_id, shipping_status
            ) VALUES (1, 1, 'UNKNOWN')
            """, "chk_shipments_shipping_status_valid"),
            ("""
            INSERT INTO returns (
                return_id, return_number, order_id, customer_user_id,
                return_branch_id, reason, status
            ) VALUES (1, 'RET-BAD', 1, 1, 1, 'Test', 'UNKNOWN')
            """, "chk_returns_status_valid"),
        )
        for sql, expected_constraint in status_inserts:
            self.assertIntegrityViolation(sql, expected_constraint)

    def test_restrict_foreign_keys_for_referenced_business_records(self) -> None:
        self._insert_order(self.connection)
        self.connection.execute(
            text(
                """
                INSERT INTO order_items (
                    order_item_id, order_id, variant_id, quantity,
                    unit_price, unit_cost, line_total
                ) VALUES (1, 1, 1, 1, 100, 50, 100)
                """
            )
        )
        self.connection.execute(
            text(
                """
                INSERT INTO purchase_orders (
                    po_id, po_number, supplier_id, branch_id, created_by,
                    total_amount, status
                ) VALUES (1, 'PO-1', 1, 2, 2, 0, 'PENDING_RECEIPT')
                """
            )
        )
        self.connection.execute(
            text(
                """
                INSERT INTO purchase_order_items (
                    po_item_id, po_id, variant_id, ordered_qty,
                    received_qty, unit_cost, line_total
                ) VALUES (1, 1, 1, 1, 0, 5, 5)
                """
            )
        )
        for sql, expected_constraint in (
            ("DELETE FROM users WHERE user_id = 1", "orders_customer_user_id_fkey"),
            ("DELETE FROM branches WHERE branch_id = 1", "orders_branch_id_fkey"),
            ("DELETE FROM suppliers WHERE supplier_id = 1", "purchase_orders_supplier_id_fkey"),
            ("DELETE FROM orders WHERE order_id = 1", "order_items_order_id_fkey"),
            ("DELETE FROM purchase_orders WHERE po_id = 1", "purchase_order_items_po_id_fkey"),
        ):
            self.assertIntegrityViolation(sql, expected_constraint)

    def test_cascade_foreign_keys_for_lifecycle_rows(self) -> None:
        self.connection.execute(
            text(
                """
                INSERT INTO roles (role_id, role_name)
                VALUES (1, 'Integrity role')
                """
            )
        )
        self.connection.execute(
            text(
                """
                INSERT INTO permissions (permission_id, permission_code, permission_name)
                VALUES (1, 'INTEGRITY_PERMISSION', 'Integrity permission')
                """
            )
        )
        self.connection.execute(
            text(
                """
                INSERT INTO user_roles (user_id, role_id) VALUES (1, 1);
                INSERT INTO role_permissions (role_id, permission_id) VALUES (1, 1);
                INSERT INTO user_branch_access (user_id, branch_id) VALUES (1, 1);
                INSERT INTO customer_addresses (
                    address_id, user_id, recipient_name, recipient_phone,
                    address_line, city
                ) VALUES (1, 1, 'Customer', '0000000000', 'Address', 'City');
                INSERT INTO carts (cart_id, user_id) VALUES (1, 1);
                INSERT INTO cart_items (cart_item_id, cart_id, variant_id, quantity)
                VALUES (1, 1, 1, 1);
                """
            )
        )
        self.connection.execute(text("DELETE FROM users WHERE user_id = 1"))
        for table in (
            "user_roles",
            "user_branch_access",
            "customer_addresses",
            "cart_items",
            "carts",
        ):
            count = self.connection.scalar(
                text(f"SELECT COUNT(*) FROM {table}")
            )
            self.assertEqual(count, 0)

        self.connection.execute(text("DELETE FROM roles WHERE role_id = 1"))
        self.assertEqual(
            self.connection.scalar(text("SELECT COUNT(*) FROM role_permissions")),
            0,
        )

        self.connection.execute(
            text(
                """
                INSERT INTO users (
                    user_id, username, email, password_hash, full_name, is_active
                ) VALUES (
                    1, 'integrity-user-1', 'integrity-1@example.test',
                    'test-hash', 'Integrity User 1', TRUE
                )
                """
            )
        )
        self._insert_order(self.connection)
        self.connection.execute(
            text(
                """
                INSERT INTO order_status_history (
                    history_id, order_id, status
                ) VALUES (1, 1, 'PENDING_CONFIRMATION')
                """
            )
        )
        self.connection.execute(text("DELETE FROM orders WHERE order_id = 1"))
        self.assertEqual(
            self.connection.scalar(
                text("SELECT COUNT(*) FROM order_status_history")
            ),
            0,
        )

    def test_set_null_foreign_keys(self) -> None:
        self.connection.execute(
            text("UPDATE branches SET manager_user_id = 1 WHERE branch_id = 1")
        )
        self._insert_order(self.connection)
        self.connection.execute(
            text(
                """
                UPDATE orders
                SET customer_user_id = 2,
                    processed_by_staff_id = 1,
                    cancelled_by = 1
                WHERE order_id = 1
                """
            )
        )
        self.connection.execute(
            text(
                """
                INSERT INTO stock_transfers (
                    transfer_id, transfer_number, from_branch_id, to_branch_id,
                    requested_by, approved_by, status
                ) VALUES (1, 'ST-SET-NULL', 1, 2, 2, 1, 'PENDING')
                """
            )
        )
        self.connection.execute(text("DELETE FROM users WHERE user_id = 1"))
        values = self.connection.execute(
            text(
                """
                SELECT
                    (SELECT manager_user_id FROM branches WHERE branch_id = 1),
                    (SELECT processed_by_staff_id FROM orders WHERE order_id = 1),
                    (SELECT cancelled_by FROM orders WHERE order_id = 1),
                    (SELECT approved_by FROM stock_transfers WHERE transfer_id = 1)
                """
            )
        ).one()
        self.assertEqual(tuple(values), (None, None, None, None))

    def test_updated_at_trigger_updates_timestamp(self) -> None:
        self.connection.execute(
            text(
                """
                INSERT INTO inventory_levels (
                    inventory_id, branch_id, variant_id, on_hand_qty,
                    reserved_qty, reorder_level, updated_at
                ) VALUES (
                    1, 1, 1, 10, 0, 5, '2000-01-01 00:00:00+00'
                )
                """
            )
        )
        before = self.connection.scalar(
            text(
                "SELECT updated_at FROM inventory_levels "
                "WHERE inventory_id = 1"
            )
        )
        self.connection.execute(
            text(
                "UPDATE inventory_levels "
                "SET reorder_level = 6 WHERE inventory_id = 1"
            )
        )
        after = self.connection.scalar(
            text(
                "SELECT updated_at FROM inventory_levels "
                "WHERE inventory_id = 1"
            )
        )
        self.assertGreater(after, before)

    def test_downgrade_removes_trigger_and_checks(self) -> None:
        self.transaction.rollback()
        self.connection.close()
        self._run_alembic("downgrade", "011")
        try:
            with self.test_engine.connect() as connection:
                revision = connection.scalar(
                    text("SELECT version_num FROM alembic_version")
                )
                self.assertEqual(revision, "011")
                function_exists = connection.scalar(
                    text(
                        """
                        SELECT COUNT(*)
                        FROM pg_proc
                        WHERE proname = 'set_updated_at'
                          AND pronamespace = current_schema()::regnamespace
                        """
                    )
                )
                self.assertEqual(function_exists, 0)
                check_count = connection.scalar(
                    text(
                        """
                        SELECT COUNT(*)
                        FROM pg_constraint
                        WHERE connamespace = current_schema()::regnamespace
                          AND
                        conname IN (
                            'chk_orders_amounts_non_negative',
                            'chk_orders_total_formula',
                            'chk_orders_payment_method',
                            'chk_orders_payment_status',
                            'chk_orders_order_status',
                            'chk_order_items_amounts_non_negative',
                            'chk_payments_amount_positive',
                            'chk_payments_status_valid',
                            'chk_refunds_amount_positive',
                            'chk_refunds_status_valid',
                            'chk_coupons_amounts_valid',
                            'chk_coupons_max_discount_valid',
                            'chk_coupons_usage_valid',
                            'chk_coupons_discount_type_valid',
                            'chk_coupons_percentage_limit',
                            'chk_purchase_orders_status_valid',
                            'chk_stock_transfers_status_valid',
                            'chk_inventory_adjustments_status_valid',
                            'chk_shipments_shipping_status_valid',
                            'chk_returns_status_valid'
                        )
                        """
                    )
                )
                self.assertEqual(check_count, 0)
                trigger_count = connection.scalar(
                    text(
                        """
                        SELECT COUNT(*)
                        FROM pg_trigger AS t
                        JOIN pg_class AS c
                          ON c.oid = t.tgrelid
                        JOIN pg_namespace AS n
                          ON n.oid = c.relnamespace
                        WHERE NOT t.tgisinternal
                          AND t.tgname LIKE '%_set_updated_at'
                          AND n.nspname = current_schema()
                        """
                    )
                )
                self.assertEqual(trigger_count, 0)
                fk_types = connection.execute(
                    text(
                        """
                        SELECT conname, confdeltype
                        FROM pg_constraint
                        WHERE connamespace = current_schema()::regnamespace
                          AND conname IN (
                            'order_status_history_order_id_fkey',
                            'payments_order_id_fkey'
                        )
                        """
                    )
                ).mappings().all()
                fk_policy_by_name = {
                    row["conname"]: row["confdeltype"]
                    for row in fk_types
                }
                self.assertEqual(
                    fk_policy_by_name["order_status_history_order_id_fkey"],
                    "a",
                )
                self.assertEqual(
                    fk_policy_by_name["payments_order_id_fkey"],
                    "a",
                )
        finally:
            self._run_alembic("upgrade", "012")


if __name__ == "__main__":
    unittest.main()
