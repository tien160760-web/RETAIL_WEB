from scripts.bootstrap_admin import validate_admin
import pytest


def test_valid_first_admin():
    assert validate_admin(' Owner.Admin ', 'owner@example.com', ' Owner ', 'a' * 12) == ('Owner.Admin', 'owner@example.com', 'Owner')


@pytest.mark.parametrize('username,email,full_name,password', [
    ('ab', 'owner@example.com', 'Owner', 'a' * 12),
    ('a b c', 'owner@example.com', 'Owner', 'a' * 12),
    ('owner', 'invalid', 'Owner', 'a' * 12),
    ('owner', 'owner@example.com', '', 'a' * 12),
    ('owner', 'owner@example.com', 'Owner', 'a' * 11),
    ('owner', 'owner@example.com', 'Owner', 'á' * 37),
])
def test_invalid_first_admin(username, email, full_name, password):
    with pytest.raises(ValueError):
        validate_admin(username, email, full_name, password)


def test_bootstrap_empty_postgres_and_no_overwrite():
    """An isolated schema only. Never run against the default application DSN."""
    import os
    import subprocess
    import sys
    import uuid
    from pathlib import Path
    from sqlalchemy import create_engine, text
    from sqlalchemy.engine import make_url
    from sqlalchemy.pool import NullPool
    from scripts.bootstrap_admin import bootstrap_admin

    url = os.environ.get('RETAIL_TEST_DATABASE_URL')
    if not url:
        pytest.skip('Requires explicit RETAIL_TEST_DATABASE_URL for PostgreSQL test')
    base = make_url(url)
    if base.drivername not in ('postgresql', 'postgresql+psycopg'):
        pytest.fail('RETAIL_TEST_DATABASE_URL must use PostgreSQL')
    base = base.set(drivername='postgresql+psycopg')
    schema = 'bootstrap_admin_test_' + uuid.uuid4().hex
    admin_engine = create_engine(base, poolclass=NullPool)
    with admin_engine.begin() as c:
        c.exec_driver_sql(f'CREATE SCHEMA "{schema}"')
    try:
        isolated = base.update_query_dict({'options': f'-csearch_path={schema}'})
        isolated_url = isolated.render_as_string(hide_password=False)
        subprocess.run([sys.executable, '-m', 'alembic', 'upgrade', 'head'], cwd=Path(__file__).resolve().parents[1],
                       env={**os.environ, 'DATABASE_URL': isolated_url, 'SECRET_KEY': 'isolated-bootstrap-test-key'}, check=True)
        kwargs = dict(username='owner-admin', email='owner@example.com', full_name='Owner', password='ValidPassword123')
        assert bootstrap_admin(isolated_url, **kwargs)
        engine = create_engine(isolated, poolclass=NullPool)
        try:
            with engine.connect() as c:
                assert c.scalar(text('SELECT count(*) FROM users')) == 1
                assert c.scalar(text('SELECT count(*) FROM roles')) == 5
                assert c.scalar(text('SELECT count(*) FROM products')) == 0
                assert c.scalar(text('SELECT count(*) FROM orders')) == 0
                assert c.scalar(text('SELECT count(*) FROM inventory_levels')) == 0
                old_hash = c.scalar(text('SELECT password_hash FROM users'))
            assert not bootstrap_admin(isolated_url, **{**kwargs, 'password': 'AnotherPassword456'})
            with pytest.raises(ValueError):
                bootstrap_admin(isolated_url, **{**kwargs, 'username': 'second-admin', 'email': 'second@example.com'})
            with engine.connect() as c:
                assert c.scalar(text('SELECT count(*) FROM users')) == 1
                assert c.scalar(text('SELECT password_hash FROM users')) == old_hash
                assert c.scalar(text("SELECT count(*) FROM user_roles ur JOIN roles r USING(role_id) WHERE r.role_name='ADMIN'")) == 1
        finally:
            engine.dispose()
    finally:
        with admin_engine.begin() as c:
            c.exec_driver_sql(f'DROP SCHEMA "{schema}" CASCADE')
        admin_engine.dispose()
