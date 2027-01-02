import os
import subprocess
import sys
import unittest
import uuid
from contextlib import redirect_stdout
from io import StringIO
from pathlib import Path

from sqlalchemy import create_engine, text
from sqlalchemy.engine import make_url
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


EXPECTED_STAFF_PERMISSIONS = {
    "BRANCH_MANAGER": {
        "SUPPLIER_MANAGE", "PO_CREATE", "PO_RECEIVE", "INVENTORY_VIEW",
        "TRANSFER_CREATE", "TRANSFER_APPROVE", "TRANSFER_RECEIVE",
        "INVENTORY_ADJUST_CREATE", "INVENTORY_ADJUST_APPROVE",
        "ORDER_PROCESS", "SHIPMENT_MANAGE", "ORDER_CANCEL_STAFF",
        "RETURN_PROCESS", "REPORT_VIEW_BRANCH",
    },
    "WAREHOUSE_STAFF": {
        "PO_RECEIVE", "INVENTORY_VIEW", "TRANSFER_CREATE",
        "TRANSFER_RECEIVE", "INVENTORY_ADJUST_CREATE",
    },
    "SALES_STAFF": {
        "INVENTORY_VIEW", "ORDER_PROCESS", "SHIPMENT_MANAGE",
        "ORDER_CANCEL_STAFF", "RETURN_PROCESS",
    },
}
EXPECTED_ADMIN_PERMISSIONS = EXPECTED_STAFF_PERMISSIONS["BRANCH_MANAGER"] | {
    "USER_MANAGE", "BRANCH_MANAGE", "PRODUCT_MANAGE",
    "COUPON_MANAGE", "REPORT_VIEW_ALL",
}
EXPECTED_ROLE_PERMISSIONS = {
    "ADMIN": EXPECTED_ADMIN_PERMISSIONS,
    **EXPECTED_STAFF_PERMISSIONS,
    "CUSTOMER": {"CUSTOMER_SELF_MANAGE"},
}


class RbacSeedPostgresTests(unittest.TestCase):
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
        if base_url.drivername not in ("postgresql", "postgresql+psycopg"):
            raise ValueError(f"{TEST_DATABASE_URL_ENV} must use PostgreSQL with psycopg")
        base_url = base_url.set(drivername="postgresql+psycopg")

        schema = f"rbac_seed_test_{uuid.uuid4().hex}"
        admin_engine = create_engine(base_url, poolclass=NullPool)
        cls.addClassCleanup(admin_engine.dispose)
        with admin_engine.begin() as connection:
            connection.exec_driver_sql(f'CREATE SCHEMA "{schema}"')

        def drop_schema() -> None:
            with admin_engine.begin() as connection:
                connection.exec_driver_sql(f'DROP SCHEMA "{schema}" CASCADE')

        cls.addClassCleanup(drop_schema)
        isolated_url = base_url.update_query_dict({"options": f"-csearch_path={schema}"})
        cls.isolated_url = isolated_url.render_as_string(hide_password=False)
        cls.engine = create_engine(isolated_url, poolclass=NullPool)
        cls.addClassCleanup(cls.engine.dispose)
        subprocess.run(
            [sys.executable, "-m", "alembic", "upgrade", "head"],
            cwd=BACKEND_DIR,
            env={**os.environ, "DATABASE_URL": cls.isolated_url},
            check=True,
        )

    def _seed(self, password: str) -> None:
        from scripts.seed_dev import seed_development_data

        passwords = dict.fromkeys(("ADMIN", "BRANCH_MANAGER", "STAFF", "CUSTOMER"), password)
        with redirect_stdout(StringIO()):
            seed_development_data(self.isolated_url, passwords)

    def _assert_base_prices(self) -> None:
        with self.engine.connect() as connection:
            mismatches = connection.execute(text("""
                SELECT p.slug
                FROM products AS p
                LEFT JOIN product_variants AS pv ON pv.product_id = p.product_id
                GROUP BY p.product_id
                HAVING p.base_price IS DISTINCT FROM MIN(pv.price)
            """)).scalars().all()
        self.assertEqual(mismatches, [])

    def test_seed_rbac_matrix_and_preserves_existing_data_on_rerun(self) -> None:
        self._seed("first-test-password")
        with self.engine.begin() as connection:
            permission_codes = connection.execute(
                text("SELECT permission_code FROM permissions")
            ).scalars().all()
            role_grants = connection.execute(text("""
                SELECT r.role_name, p.permission_code
                FROM role_permissions AS rp
                JOIN roles AS r USING (role_id)
                JOIN permissions AS p USING (permission_id)
            """)).all()
            branch_grants = connection.execute(text("""
                SELECT u.username, b.branch_code
                FROM user_branch_access AS uba
                JOIN users AS u USING (user_id)
                JOIN branches AS b USING (branch_id)
            """)).all()

        self._assert_base_prices()
        with self.engine.begin() as connection:
            connection.execute(text("""
                UPDATE permissions SET permission_name = 'Custom name',
                    description = 'Custom description'
                WHERE permission_code = 'USER_MANAGE'
            """))
            connection.execute(text("""
                INSERT INTO role_permissions (role_id, permission_id)
                SELECT r.role_id, p.permission_id
                FROM roles AS r CROSS JOIN permissions AS p
                WHERE r.role_name = 'BRANCH_MANAGER' AND p.permission_code = 'PRODUCT_MANAGE'
            """))
            # Hide the cheapest demo phone variant so an active-only MIN would be wrong.
            connection.execute(text("""
                UPDATE product_variants SET is_active = FALSE
                WHERE sku = 'DEMO-PHONE-BLK-128'
            """))

        tables = ("permissions", "role_permissions", "user_branch_access")
        with self.engine.connect() as connection:
            counts_before = [
                connection.scalar(text(f"SELECT COUNT(*) FROM {table}")) for table in tables
            ]
            users_before = connection.execute(
                text("SELECT username, password_hash FROM users ORDER BY username")
            ).all()

        self._seed("different-test-password")
        with self.engine.connect() as db:
            self.assertEqual(db.exec_driver_sql("SELECT count(*) FROM purchase_orders").scalar(), 4)
            self.assertEqual(db.exec_driver_sql("SELECT count(*) FROM purchase_receipts").scalar(), 1)
            self.assertEqual(db.exec_driver_sql("""
                SELECT l.inventory_id FROM inventory_levels l
                LEFT JOIN stock_movements m USING(branch_id,variant_id)
                GROUP BY l.inventory_id HAVING l.on_hand_qty IS DISTINCT FROM sum(m.qty_change)
            """).all(), [])
        self._assert_base_prices()
        with self.engine.connect() as connection:
            counts_after = [
                connection.scalar(text(f"SELECT COUNT(*) FROM {table}")) for table in tables
            ]
            users_after = connection.execute(
                text("SELECT username, password_hash FROM users ORDER BY username")
            ).all()
            custom_permission = connection.execute(text("""
                SELECT permission_name, description FROM permissions
                WHERE permission_code = 'USER_MANAGE'
            """)).one_or_none()
            custom_grant = connection.scalar(text("""
                SELECT COUNT(*) FROM role_permissions AS rp
                JOIN roles AS r USING (role_id)
                JOIN permissions AS p USING (permission_id)
                WHERE r.role_name = 'BRANCH_MANAGER' AND p.permission_code = 'PRODUCT_MANAGE'
            """))

        with self.subTest("permission codes"):
            self.assertCountEqual(permission_codes, set().union(*EXPECTED_ROLE_PERMISSIONS.values()))
        with self.subTest("role grants"):
            self.assertCountEqual(role_grants, [
                (role, code) for role, codes in EXPECTED_ROLE_PERMISSIONS.items() for code in codes
            ])
        with self.subTest("branch grants"):
            self.assertCountEqual(branch_grants, [
                ("dev-manager-hanoi", "DEMO-HN"),
                ("dev-manager-hcm", "DEMO-HCM"),
                ("dev-warehouse", "DEMO-HN"),
                ("dev-sales", "DEMO-HN"),
            ])
        with self.subTest("rerun"):
            self.assertEqual(counts_after, counts_before)
            self.assertEqual(len(users_before), 6)
            self.assertTrue(users_after == users_before, "Seed changed existing user hashes")
            self.assertEqual(custom_permission, ("Custom name", "Custom description"))
            self.assertEqual(custom_grant, 1)
