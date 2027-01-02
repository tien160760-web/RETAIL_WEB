import os
import subprocess
import sys
import unittest
from pathlib import Path
from uuid import uuid4

from fastapi.testclient import TestClient
from sqlalchemy import create_engine
from sqlalchemy.engine import make_url
from sqlalchemy.orm import Session

from app.core.database import get_db
from app.core.dependencies import get_current_user
from app.core.permissions import ROLE_PERMISSION_MATRIX
from app.main import app
from app.models import User
from scripts.seed_dev import _ensure_permissions, _ensure_role, _ensure_role_permissions


class ApiCase(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        raw = os.getenv("RETAIL_TEST_DATABASE_URL")
        if not raw:
            raise unittest.SkipTest("Dedicated PostgreSQL test URL required")
        url = make_url(raw).set(drivername="postgresql+psycopg")
        schema = "procurement_" + uuid4().hex
        admin = create_engine(url)
        cls.addClassCleanup(admin.dispose)
        with admin.begin() as db:
            db.exec_driver_sql(f"CREATE SCHEMA {schema}")

        def cleanup():
            with admin.begin() as db:
                db.exec_driver_sql(f"DROP SCHEMA {schema} CASCADE")

        cls.addClassCleanup(cleanup)
        isolated = url.update_query_dict({"options": "-csearch_path=" + schema})
        cls.engine = create_engine(isolated)
        cls.addClassCleanup(cls.engine.dispose)
        subprocess.run([sys.executable, "-m", "alembic", "upgrade", "head"], check=True,
                       cwd=Path(__file__).resolve().parents[1],
                       env=dict(os.environ, DATABASE_URL=isolated.render_as_string(hide_password=False)))

    def setUp(self):
        with self.engine.begin() as db:
            db.exec_driver_sql("TRUNCATE branches, users, categories, suppliers, roles, permissions RESTART IDENTITY CASCADE")
            db.exec_driver_sql(Path(__file__).with_name("procurement_fixture.sql").read_text())
        with Session(self.engine) as db:
            roles = {r: _ensure_role(db, r, r) for r in ROLE_PERMISSION_MATRIX}
            db.flush()
            _ensure_role_permissions(db, roles, _ensure_permissions(db))
            db.commit()
        with self.engine.begin() as db:
            db.exec_driver_sql("""
                INSERT INTO user_roles(user_id,role_id)
                SELECT id,role_id FROM (VALUES (1,'BRANCH_MANAGER'),(2,'WAREHOUSE_STAFF'),
                    (3,'ADMIN'),(4,'SALES_STAFF')) a(id,role_name) JOIN roles USING(role_name);
                INSERT INTO user_branch_access(user_id,branch_id) VALUES (1,1),(2,1),(4,2);
            """)

        def session():
            with Session(self.engine, expire_on_commit=False, autoflush=False) as db:
                yield db

        self.actor = 1
        saved = app.dependency_overrides.copy()
        app.dependency_overrides[get_db] = session
        app.dependency_overrides[get_current_user] = lambda: User(user_id=self.actor)
        self.addCleanup(setattr, app, "dependency_overrides", saved)
        self.client = TestClient(app, base_url="http://testserver/api/v1/")
        self.addCleanup(self.client.close)

    def rows(self, sql):
        with self.engine.connect() as db:
            return db.exec_driver_sql(sql).all()
