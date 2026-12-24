import os
import re
import subprocess
import sys
import unittest
import uuid
from pathlib import Path

from pydantic_settings import BaseSettings, SettingsConfigDict
from sqlalchemy import create_engine, text
from sqlalchemy.engine import Connection, make_url
from sqlalchemy.exc import IntegrityError
from sqlalchemy.pool import NullPool


BACKEND_DIR = Path(__file__).resolve().parents[1]
TEST_DATABASE_URL_ENV = "RETAIL_TEST_DATABASE_URL"
INDEX_NAME = "uq_customer_addresses_one_default_per_user"


class IntegrationTestSettings(BaseSettings):
    RETAIL_TEST_DATABASE_URL: str | None = None
    model_config = SettingsConfigDict(
        env_file=BACKEND_DIR / ".env",
        env_file_encoding="utf-8",
        extra="ignore",
    )


class CustomerAddressDefaultMigration013PostgresTests(unittest.TestCase):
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

        cls.schema = f"addr_default_test_{uuid.uuid4().hex}"
        cls.admin_engine = create_engine(base_url, poolclass=NullPool)
        try:
            with cls.admin_engine.begin() as connection:
                connection.exec_driver_sql(f'CREATE SCHEMA "{cls.schema}"')

            query = dict(base_url.query)
            query["options"] = f"-csearch_path={cls.schema}"
            cls.isolated_url = base_url.set(query=query)
            cls.test_engine = create_engine(cls.isolated_url, poolclass=NullPool)
            cls._run_alembic("upgrade", "013")
            with cls.test_engine.connect() as connection:
                revision = connection.scalar(
                    text("SELECT version_num FROM alembic_version")
                )
            if revision != "013":
                raise AssertionError(f"Expected Alembic revision 013, got {revision}")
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
        self.connection.execute(
            text(
                """
                INSERT INTO users (
                    user_id, username, email, password_hash, full_name, is_active
                ) VALUES
                    (1, 'addr-user-1', 'addr-1@example.test', 'test-hash', 'Addr User 1', TRUE),
                    (2, 'addr-user-2', 'addr-2@example.test', 'test-hash', 'Addr User 2', TRUE)
                """
            )
        )

    def _cleanup_test_transaction(self) -> None:
        if self.transaction.is_active:
            self.transaction.rollback()
        self.connection.close()

    @staticmethod
    def _insert_address(
        connection: Connection,
        address_id: int,
        user_id: int,
        *,
        is_default: bool,
    ) -> None:
        connection.execute(
            text(
                """
                INSERT INTO customer_addresses (
                    address_id, user_id, recipient_name, recipient_phone,
                    address_line, city, is_default
                ) VALUES (
                    :address_id, :user_id, 'Customer', '0900000000',
                    :address_line, 'Hanoi', :is_default
                )
                """
            ),
            {
                "address_id": address_id,
                "user_id": user_id,
                "address_line": f"Address {address_id}",
                "is_default": is_default,
            },
        )

    def assertUniqueDefaultViolation(self, callback) -> None:
        try:
            with self.connection.begin_nested():
                callback()
        except IntegrityError as error:
            self.assertEqual(error.orig.diag.constraint_name, INDEX_NAME)
            return
        self.fail(f"Expected PostgreSQL IntegrityError from {INDEX_NAME}")

    def test_allows_multiple_non_default_and_one_default_per_user(self) -> None:
        self._insert_address(self.connection, 1, 1, is_default=False)
        self._insert_address(self.connection, 2, 1, is_default=False)
        self._insert_address(self.connection, 3, 1, is_default=True)
        self._insert_address(self.connection, 4, 2, is_default=True)

        default_counts = self.connection.execute(
            text(
                """
                SELECT user_id, COUNT(*)
                FROM customer_addresses
                WHERE is_default IS TRUE
                GROUP BY user_id
                ORDER BY user_id
                """
            )
        ).all()
        self.assertEqual(default_counts, [(1, 1), (2, 1)])

    def test_rejects_second_default_address_for_same_user_on_insert_and_update(self) -> None:
        self._insert_address(self.connection, 1, 1, is_default=True)
        self._insert_address(self.connection, 2, 1, is_default=False)

        self.assertUniqueDefaultViolation(
            lambda: self._insert_address(self.connection, 3, 1, is_default=True)
        )
        self.assertUniqueDefaultViolation(
            lambda: self.connection.execute(
                text("UPDATE customer_addresses SET is_default = TRUE WHERE address_id = 2")
            )
        )

    def test_allows_switching_default_after_unsetting_previous_default(self) -> None:
        self._insert_address(self.connection, 1, 1, is_default=True)
        self._insert_address(self.connection, 2, 1, is_default=False)

        self.connection.execute(
            text("UPDATE customer_addresses SET is_default = FALSE WHERE address_id = 1")
        )
        self.connection.execute(
            text("UPDATE customer_addresses SET is_default = TRUE WHERE address_id = 2")
        )

        default_id = self.connection.scalar(
            text(
                """
                SELECT address_id
                FROM customer_addresses
                WHERE user_id = 1 AND is_default IS TRUE
                """
            )
        )
        self.assertEqual(default_id, 2)

    def test_downgrade_to_012_removes_partial_unique_index(self) -> None:
        self.transaction.rollback()
        self.connection.close()
        self._run_alembic("downgrade", "012")
        try:
            with self.test_engine.connect() as connection:
                revision = connection.scalar(
                    text("SELECT version_num FROM alembic_version")
                )
                self.assertEqual(revision, "012")
                exists = connection.scalar(
                    text(
                        """
                        SELECT COUNT(*)
                        FROM pg_indexes
                        WHERE schemaname = current_schema()
                          AND indexname = :index_name
                        """
                    ),
                    {"index_name": INDEX_NAME},
                )
                self.assertEqual(exists, 0)
        finally:
            self._run_alembic("upgrade", "013")


if __name__ == "__main__":
    unittest.main()
