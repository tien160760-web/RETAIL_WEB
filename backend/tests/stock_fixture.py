import os
import re
import subprocess
import sys
import unittest
from pathlib import Path
from uuid import uuid4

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
        schema = f"stock_test_{uuid4().hex}"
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
                   SELECT code, code FROM unnest(ARRAY['TRANSFER_CREATE',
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
            ):
                connection.exec_driver_sql(statement)

    def setUp(self):
        with self.engine.begin() as connection:
            connection.exec_driver_sql("TRUNCATE stock_movements, inventory_levels RESTART IDENTITY")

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
