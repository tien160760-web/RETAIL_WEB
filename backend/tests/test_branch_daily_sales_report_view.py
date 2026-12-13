import os
import re
import subprocess
import sys
import unittest
import uuid
from pathlib import Path

from sqlalchemy import create_engine, text
from sqlalchemy.engine import Connection, make_url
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


class BranchDailySalesReportPostgresTests(unittest.TestCase):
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

        cls.schema = f"sales_report_test_{uuid.uuid4().hex}"
        cls.admin_engine = create_engine(base_url, poolclass=NullPool)
        try:
            with cls.admin_engine.begin() as connection:
                connection.exec_driver_sql(f'CREATE SCHEMA "{cls.schema}"')

            query = dict(base_url.query)
            query["options"] = f"-csearch_path={cls.schema}"
            cls.isolated_url = base_url.set(query=query)
            cls.test_engine = create_engine(cls.isolated_url, poolclass=NullPool)
            cls._run_alembic("upgrade", "011")
            with cls.test_engine.connect() as connection:
                revision = connection.scalar(
                    text("SELECT version_num FROM alembic_version")
                )
            if revision != "011":
                raise AssertionError(f"Expected Alembic revision 011, got {revision}")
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
        env["DATABASE_URL"] = cls.isolated_url.render_as_string(
            hide_password=False
        )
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
                INSERT INTO branches (
                    branch_id, branch_code, branch_name, address, is_active
                )
                VALUES
                    (1, 'TEST-1', 'Test branch 1', 'Test address 1', TRUE),
                    (2, 'TEST-2', 'Test branch 2', 'Test address 2', TRUE)
                """
            )
        )
        connection.execute(
            text(
                """
                INSERT INTO users (
                    user_id, username, email, password_hash, full_name, is_active
                ) VALUES (
                    1, 'sales-report-test', 'sales-report@example.test',
                    'test-hash', 'Sales Report Test', TRUE
                )
                """
            )
        )
        connection.execute(
            text(
                """
                INSERT INTO categories (category_id, category_name, slug)
                VALUES (1, 'Sales report test', 'sales-report-test')
                """
            )
        )
        connection.execute(
            text(
                """
                INSERT INTO products (
                    product_id, category_id, product_name, slug, base_price
                ) VALUES (1, 1, 'Sales report test', 'sales-report-test', 20)
                """
            )
        )
        connection.execute(
            text(
                """
                INSERT INTO product_variants (
                    variant_id, product_id, sku, price, cost_price
                ) VALUES
                    (1, 1, 'SALES-REPORT-1', 20, 10),
                    (2, 1, 'SALES-REPORT-2', 20, 10),
                    (3, 1, 'SALES-REPORT-3', 20, 10)
                """
            )
        )

    def _insert_order(
        self,
        connection: Connection,
        order_id: int,
        *,
        branch_id: int = 1,
        created_at: str = "2026-05-01 12:00:00+00",
        order_status: str = "COMPLETED",
        payment_status: str = "PAID",
        quantities: tuple[int, ...] = (1,),
        subtotal_amount: int = 100,
        discount_amount: int = 10,
        shipping_fee: int = 0,
    ) -> None:
        connection.execute(
            text(
                """
                INSERT INTO orders (
                    order_id, order_number, customer_user_id, branch_id,
                    recipient_name, recipient_phone, shipping_address,
                    subtotal_amount, discount_amount, shipping_fee, total_amount,
                    payment_method, payment_status, order_status, created_at
                ) VALUES (
                    :order_id, :order_number, 1, :branch_id,
                    'Test customer', '0000000000', 'Test address',
                    :subtotal_amount, :discount_amount, :shipping_fee,
                    :subtotal_amount - :discount_amount + :shipping_fee,
                    'CASH', :payment_status, :order_status, :created_at
                )
                """
            ),
            {
                "order_id": order_id,
                "order_number": f"SALES-REPORT-{order_id}",
                "branch_id": branch_id,
                "subtotal_amount": subtotal_amount,
                "discount_amount": discount_amount,
                "shipping_fee": shipping_fee,
                "payment_status": payment_status,
                "order_status": order_status,
                "created_at": created_at,
            },
        )
        for item_index, quantity in enumerate(quantities):
            connection.execute(
                text(
                    """
                    INSERT INTO order_items (
                        order_item_id, order_id, variant_id, quantity,
                        unit_price, unit_cost, line_total
                    ) VALUES (
                        :item_id, :order_id, :variant_id, :quantity, 20, 10,
                        :quantity * 20
                    )
                    """
                ),
                {
                    "item_id": order_id * 10 + item_index,
                    "order_id": order_id,
                    "variant_id": item_index + 1,
                    "quantity": quantity,
                },
            )

    def test_upgraded_view_avoids_fanout_and_handles_shipping_and_discounts(self) -> None:
        self._insert_order(
            self.connection,
            1,
            quantities=(1, 2, 3),
            shipping_fee=5,
        )
        self._insert_order(
            self.connection,
            2,
            quantities=(1,),
            shipping_fee=5,
        )
        report = self.connection.execute(
            text(
                """
                SELECT total_orders, total_items_sold, gross_sales,
                       total_discounts, net_revenue, total_cogs, gross_profit
                FROM vw_branch_daily_sales_report
                """
            )
        ).mappings().one()

        self.assertEqual(report["total_orders"], 2)
        self.assertEqual(report["total_items_sold"], 7)
        self.assertEqual(report["gross_sales"], 200)
        self.assertEqual(report["total_discounts"], 20)
        self.assertEqual(report["net_revenue"], 180)
        self.assertEqual(report["total_cogs"], 70)
        self.assertEqual(report["gross_profit"], 110)

    def test_only_completed_and_paid_orders_are_reported(self) -> None:
        self._insert_order(self.connection, 1)
        self._insert_order(self.connection, 2, order_status="PENDING")
        self._insert_order(self.connection, 3, order_status="CANCELLED")
        self._insert_order(self.connection, 4, payment_status="UNPAID")
        report = self.connection.execute(
            text(
                """
                SELECT total_orders, total_items_sold, net_revenue
                FROM vw_branch_daily_sales_report
                """
            )
        ).mappings().one()

        self.assertEqual(report["total_orders"], 1)
        self.assertEqual(report["total_items_sold"], 1)
        self.assertEqual(report["net_revenue"], 90)

    def test_report_groups_by_branch_and_vietnam_local_date(self) -> None:
        self._insert_order(
            self.connection, 1, created_at="2026-04-30 23:30:00+00"
        )
        self._insert_order(
            self.connection, 2, created_at="2026-05-01 17:30:00+00"
        )
        self._insert_order(
            self.connection,
            3,
            branch_id=2,
            created_at="2026-05-01 17:30:00+00",
        )
        reports = self.connection.execute(
            text(
                """
                SELECT branch_id, report_date, total_orders, net_revenue
                FROM vw_branch_daily_sales_report
                ORDER BY branch_id, report_date
                """
            )
        ).mappings().all()

        self.assertEqual(
            [
                (
                    row["branch_id"],
                    row["report_date"].isoformat(),
                    row["total_orders"],
                    row["net_revenue"],
                )
                for row in reports
            ],
            [
                (1, "2026-05-01", 1, 90),
                (1, "2026-05-02", 1, 90),
                (2, "2026-05-02", 1, 90),
            ],
        )

    def test_branch_without_eligible_orders_has_no_report_row(self) -> None:
        self._insert_order(self.connection, 1, order_status="PENDING")
        reports = self.connection.execute(
            text("SELECT * FROM vw_branch_daily_sales_report WHERE branch_id = 1")
        ).all()

        self.assertEqual(reports, [])

    def test_downgrade_to_010_restores_revision_008_view(self) -> None:
        self.transaction.rollback()
        self.connection.close()
        self._run_alembic("downgrade", "010")
        try:
            with self.test_engine.connect() as connection:
                transaction = connection.begin()
                try:
                    self._insert_reference_data(connection)
                    revision = connection.scalar(
                        text("SELECT version_num FROM alembic_version")
                    )
                    self.assertEqual(revision, "010")
                    self._insert_order(connection, 1, quantities=(1, 2, 3))
                    report = connection.execute(
                        text(
                            """
                            SELECT total_orders, total_items_sold, gross_sales,
                                   gross_profit
                            FROM vw_branch_daily_sales_report
                            """
                        )
                    ).mappings().one()
                finally:
                    transaction.rollback()

            self.assertEqual(report["total_orders"], 1)
            self.assertEqual(report["total_items_sold"], 6)
            self.assertEqual(report["gross_sales"], 300)
            self.assertEqual(report["gross_profit"], 50)
        finally:
            self._run_alembic("upgrade", "011")


if __name__ == "__main__":
    unittest.main()
