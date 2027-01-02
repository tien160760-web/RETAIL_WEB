"""Disposable CI-only verification of the real PostgreSQL runtime role."""
import argparse
import os

import psycopg
from psycopg.errors import InsufficientPrivilege


def main():
    args = argparse.ArgumentParser(description=__doc__)
    args.add_argument("--insert", action="store_true")
    insert = args.parse_args().insert
    # Guard writes against mistakenly targeting any non-CI database.
    if os.environ.get("PGDATABASE") not in {"retail_ci", "retail_ci_restore"}:
        raise SystemExit("Only isolated CI database names are accepted")
    if os.environ.get("PGHOST") != "127.0.0.1" or os.environ.get("PGUSER") != "retail_app":
        raise SystemExit("This rehearsal requires the local CI retail_app role")
    with psycopg.connect("", autocommit=True) as db:
        assert db.execute("SELECT current_user").fetchone() == ("retail_app",)
        flags = db.execute("""
            SELECT rolsuper, rolcreatedb, rolcreaterole, rolbypassrls
            FROM pg_roles WHERE rolname = current_user
        """).fetchone()
        assert flags == (False, False, False, False)
        assert db.execute("""
            SELECT has_schema_privilege(current_user, 'public', 'CREATE'),
                   has_database_privilege(current_user, current_database(), 'TEMP')
        """).fetchone() == (False, False)

        if insert:
            db.execute("""
                INSERT INTO categories(category_name, slug)
                VALUES ('CI ROLE PROBE', 'ci-role-probe')
            """)
            db.execute("""
                UPDATE categories SET description = 'CI persistence rehearsal'
                WHERE slug = 'ci-role-probe'
            """)
        assert db.execute("""
            SELECT category_name,description FROM categories WHERE slug='ci-role-probe'
        """).fetchone() == ("CI ROLE PROBE", "CI persistence rehearsal")
        db.execute("""
            SELECT count(*) FROM vw_branch_daily_sales_report
        """)
        db.execute("""
            SELECT count(*) FROM vw_branch_inventory_status
        """)
        for statement in (
            "SELECT version_num FROM alembic_version",
            "CREATE TABLE public.ci_forbidden_table (id integer)",
            "CREATE TEMP TABLE ci_forbidden_temp (id integer)",
            "CREATE ROLE ci_forbidden_role",
            "SET ROLE retail_migrator",
        ):
            try:
                db.execute(statement)
            except InsufficientPrivilege:
                pass
            else:
                raise AssertionError("Expected privilege denial: " + statement)

    # Actual application uses its ordinary session and configured runtime role.
    from fastapi.testclient import TestClient
    from app.main import app

    with TestClient(app) as client:
        response = client.get("/api/v1/categories")
        assert response.status_code == 200, response.status_code
        assert any(row["slug"] == "ci-role-probe" for row in response.json())
    print("Runtime role, retained row, reporting views, denied privileges and API read: PASS")


if __name__ == "__main__":
    main()
