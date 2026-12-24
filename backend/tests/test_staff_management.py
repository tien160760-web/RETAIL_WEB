"""Integration tests for UC04 - Staff Management and RBAC."""

import os
import re
import secrets
import subprocess
import sys

from concurrent.futures import ThreadPoolExecutor
from pathlib import Path
from threading import Barrier
from uuid import uuid4

import pytest

from dotenv import dotenv_values
from fastapi import Depends, FastAPI
from fastapi.testclient import TestClient
from sqlalchemy import create_engine, event, func, select, text
from sqlalchemy.engine import make_url
from sqlalchemy.orm import sessionmaker
from sqlalchemy.pool import NullPool

from app.core.config import settings
from app.core.database import get_db
from app.core.dependencies import require_branch_access
from app.core.security import (
    create_access_token,
    hash_password,
    verify_password,
)
from app.main import app

from app.models.rbac import (
    Branch,
    Role,
    User,
    UserRole,
    UserBranchAccess,
)

from app.repositories.user_repository import UserRepository
from app.schemas.staff_schema import (
    StaffAccessRequest,
    StaffCreateRequest,
)
from app.services.staff_service import StaffService


BACKEND_DIR = Path(__file__).resolve().parents[1]

STAFF_URL = "/api/v1/staff"
LOGIN_URL = "/api/v1/auth/login"
PROFILE_URL = "/api/v1/auth/me"

ROLES = (
    "ADMIN",
    "BRANCH_MANAGER",
    "WAREHOUSE_STAFF",
    "SALES_STAFF",
    "CUSTOMER",
)

STAFF_ROLES = (
    "BRANCH_MANAGER",
    "WAREHOUSE_STAFF",
    "SALES_STAFF",
)

TEST_PASSWORD = secrets.token_urlsafe(18)
# ============================================================
# PostgreSQL test database
# ============================================================

@pytest.fixture(scope="module")
def test_engine():
    env = dotenv_values(BACKEND_DIR / ".env")

    database_url = (
        os.environ.get("RETAIL_TEST_DATABASE_URL")
        or env.get("RETAIL_TEST_DATABASE_URL")
    )

    if not database_url:
        pytest.skip("RETAIL_TEST_DATABASE_URL is not configured")

    base_url = make_url(database_url)

    if base_url.get_backend_name() != "postgresql":
        raise ValueError("UC04 integration tests require PostgreSQL")

    if base_url.drivername == "postgresql":
        base_url = base_url.set(
            drivername="postgresql+psycopg"
        )

    if base_url.drivername != "postgresql+psycopg":
        raise ValueError("Use the synchronous psycopg driver")

    schema = f"retail_uc04_test_{uuid4().hex}"

    admin_engine = create_engine(
        base_url,
        poolclass=NullPool,
    )

    engine = None
    schema_created = False

    try:
        with admin_engine.begin() as connection:
            connection.exec_driver_sql(
                f'CREATE SCHEMA "{schema}"'
            )

        schema_created = True

        query = dict(base_url.query)
        query["options"] = (
            f"-csearch_path={schema} "
            "-clock_timeout=10000 "
            "-cstatement_timeout=60000"
        )

        isolated_url = base_url.set(query=query)

        engine = create_engine(
            isolated_url,
            poolclass=NullPool,
        )

        # Verify isolation before running migrations.
        with engine.connect() as connection:
            current_schema = connection.scalar(
                text("SELECT current_schema()")
            )

            if current_schema != schema:
                raise RuntimeError("Test schema isolation failed")

        migration_env = os.environ.copy()

        migration_env["DATABASE_URL"] = (
            isolated_url.render_as_string(hide_password=False)
        )
        migration_env["SECRET_KEY"] = secrets.token_urlsafe(48)

        result = subprocess.run(
            [
                sys.executable,
                "-m",
                "alembic",
                "upgrade",
                "013",
            ],
            cwd=BACKEND_DIR,
            env=migration_env,
            capture_output=True,
            text=True,
            check=False,
            timeout=120,
        )

        if result.returncode != 0:
            output = result.stdout + result.stderr

            output = re.sub(
                r"(?i)postgres(?:ql)?(?:\+\w+)?://[^\s'\"<>]+",
                "[REDACTED_DATABASE_URL]",
                output,
            )

            raise RuntimeError(
                f"Migration failed:\n{output}"
            )

        with engine.connect() as connection:
            revision = connection.scalar(
                text("SELECT version_num FROM alembic_version")
            )

            assert revision == "013"

        yield engine

    finally:
        if engine is not None:
            engine.dispose()

        try:
            if schema_created:
                with admin_engine.begin() as connection:
                    connection.exec_driver_sql(
                        f'DROP SCHEMA IF EXISTS "{schema}" CASCADE'
                    )
        finally:
            admin_engine.dispose()


# ============================================================
# Test fixtures
# ============================================================

@pytest.fixture(scope="module")
def sessions(test_engine):
    factory = sessionmaker(
        bind=test_engine,
        autoflush=False,
        expire_on_commit=False,
    )

    with factory.begin() as db:
        existing_roles = set(
            db.scalars(select(Role.role_name))
        )

        for role_name in ROLES:
            if role_name not in existing_roles:
                db.add(Role(role_name=role_name))

    return factory


@pytest.fixture(scope="module")
def password_hash():
    return hash_password(TEST_PASSWORD)


@pytest.fixture
def create_user(sessions, password_hash, monkeypatch):
    # Use a temporary signing key for test tokens.
    monkeypatch.setattr(
        settings,
        "SECRET_KEY",
        secrets.token_urlsafe(48),
    )

    def create(role_name="CUSTOMER"):
        username = f"test_{uuid4().hex}"

        with sessions.begin() as db:
            role = db.scalar(
                select(Role).where(
                    Role.role_name == role_name
                )
            )

            assert role is not None

            user = User(
                username=username,
                email=f"{username}@example.com",
                full_name="Integration Test User",
                password_hash=password_hash,
                is_active=True,
            )

            db.add(user)
            db.flush()

            db.add(
                UserRole(
                    user_id=user.user_id,
                    role_id=role.role_id,
                )
            )

            user_id = user.user_id

        token = create_access_token(
            {"sub": str(user_id)}
        )

        return {
            "user_id": user_id,
            "headers": {
                "Authorization": f"Bearer {token}"
            },
        }

    return create
# ============================================================
# UC04 - Branch fixtures
# ============================================================

@pytest.fixture
def branches(sessions):
    """Create two active branches and one inactive branch."""

    suffix = uuid4().hex[:12]

    with sessions.begin() as db:
        records = [
            Branch(
                branch_code=f"UC04_HN_{suffix}",
                branch_name="UC04 Hanoi",
                address="Ha Noi",
                is_active=True,
            ),
            Branch(
                branch_code=f"UC04_HCM_{suffix}",
                branch_name="UC04 Ho Chi Minh",
                address="Ho Chi Minh",
                is_active=True,
            ),
            Branch(
                branch_code=f"UC04_OFF_{suffix}",
                branch_name="UC04 Inactive",
                address="Da Nang",
                is_active=False,
            ),
        ]

        db.add_all(records)
        db.flush()

        return {
            "first": records[0].branch_id,
            "second": records[1].branch_id,
            "inactive": records[2].branch_id,
        }


# ============================================================
# UC04 - User fixtures
# ============================================================

@pytest.fixture
def admin(create_user):
    return create_user("ADMIN")


@pytest.fixture
def customer(create_user):
    return create_user("CUSTOMER")


@pytest.fixture
def staff(create_user, sessions, branches):
    """Create a sales employee with access to the first branch."""

    employee = create_user("SALES_STAFF")

    with sessions.begin() as db:
        db.add(
            UserBranchAccess(
                user_id=employee["user_id"],
                branch_id=branches["first"],
            )
        )

        user = db.get(User, employee["user_id"])

        employee["username"] = user.username
        employee["email"] = user.email

    return employee


# ============================================================
# UC04 - FastAPI test client
# ============================================================

@pytest.fixture
def client(sessions, monkeypatch):
    """Override database dependency with the isolated schema."""

    def override_db():
        with sessions() as db:
            yield db

    monkeypatch.setitem(
        app.dependency_overrides,
        get_db,
        override_db,
    )

    with TestClient(
        app,
        raise_server_exceptions=True,
    ) as test_client:
        yield test_client


# ============================================================
# UC04 - Staff request payload
# ============================================================

@pytest.fixture
def staff_payload(branches):
    """Generate a unique staff creation payload."""

    def build(**changes):
        suffix = uuid4().hex[:16]

        payload = {
            "username": f"staff_{suffix}",
            "email": f"staff_{suffix}@example.com",
            "password": TEST_PASSWORD,
            "full_name": "Integration Test Staff",
            "phone": "0901234567",
            "roles": ["SALES_STAFF"],
            "branch_ids": [branches["first"]],
        }

        payload.update(changes)

        return payload

    return build

# ============================================================
# TC00 - Test environment verification
# ============================================================

def test_database_isolation(test_engine):
    """Verify PostgreSQL schema isolation."""

    with test_engine.connect() as connection:
        schema = connection.scalar(
            text("SELECT current_schema()")
        )

        revision = connection.scalar(
            text("SELECT version_num FROM alembic_version")
        )

    assert schema.startswith("retail_uc04_test_")
    assert revision == "013"


def test_required_roles_exist(sessions):
    """Verify all required RBAC roles exist."""

    with sessions() as db:
        roles = set(
            db.scalars(select(Role.role_name))
        )

    assert set(ROLES).issubset(roles)


def test_branch_fixtures(sessions, branches):
    """Verify active and inactive branches."""

    with sessions() as db:
        first = db.get(Branch, branches["first"])
        second = db.get(Branch, branches["second"])
        inactive = db.get(Branch, branches["inactive"])

        assert first is not None
        assert second is not None
        assert inactive is not None

        assert first.is_active is True
        assert second.is_active is True
        assert inactive.is_active is False


def test_admin_authentication(client, admin):
    """Verify ADMIN authentication."""

    response = client.get(
        PROFILE_URL,
        headers=admin["headers"],
    )

    assert response.status_code == 200, response.text

    data = response.json()

    assert data["user_id"] == admin["user_id"]
    assert data["roles"] == ["ADMIN"]
    assert data["is_active"] is True

    assert "password" not in data
    assert "password_hash" not in data


def test_customer_authentication(client, customer):
    """Verify CUSTOMER authentication."""

    response = client.get(
        PROFILE_URL,
        headers=customer["headers"],
    )

    assert response.status_code == 200, response.text

    data = response.json()

    assert data["user_id"] == customer["user_id"]
    assert data["roles"] == ["CUSTOMER"]
    assert data["is_active"] is True


def test_staff_authentication(client, staff, branches):
    """Verify staff authentication and branch assignment."""

    response = client.get(
        PROFILE_URL,
        headers=staff["headers"],
    )

    assert response.status_code == 200, response.text

    data = response.json()

    assert data["user_id"] == staff["user_id"]
    assert data["roles"] == ["SALES_STAFF"]

    assert data["branch_ids"] == [
        branches["first"]
    ]

    assert data["is_active"] is True

    # ============================================================
# TC01 - TC03 - TC17
# Authentication and RBAC matrix
# ============================================================

@pytest.mark.parametrize(
    "actor_role",
    [
        "ANONYMOUS",
        "INVALID_TOKEN",
        "ADMIN",
        "CUSTOMER",
        "BRANCH_MANAGER",
        "WAREHOUSE_STAFF",
        "SALES_STAFF",
    ],
)
@pytest.mark.parametrize(
    "method",
    [
        "GET",
        "POST",
        "PATCH",
        "PUT",
    ],
)
def test_staff_rbac_matrix(
    client,
    sessions,
    create_user,
    staff,
    branches,
    staff_payload,
    actor_role,
    method,
):
    """Verify authentication and authorization for all staff APIs."""

    # --------------------------------------------------------
    # 1. Prepare authentication headers
    # --------------------------------------------------------

    if actor_role == "ANONYMOUS":
        headers = {}
        expected_status = 401

    elif actor_role == "INVALID_TOKEN":
        headers = {
            "Authorization": "Bearer invalid-test-token"
        }
        expected_status = 401

    else:
        actor = create_user(actor_role)
        headers = actor["headers"]

        if actor_role == "ADMIN":
            expected_status = 201 if method == "POST" else 200
        else:
            expected_status = 403

        # Gán một chi nhánh hợp lệ cho nhân viên
        # để kiểm tra quyền truy cập theo vai trò.
        if actor_role in STAFF_ROLES:
            with sessions.begin() as db:
                db.add(
                    UserBranchAccess(
                        user_id=actor["user_id"],
                        branch_id=branches["first"],
                    )
                )

    # --------------------------------------------------------
    # 2. Prepare target staff and request
    # --------------------------------------------------------

    staff_id = staff["user_id"]

    if method == "GET":
        response = client.get(
            STAFF_URL,
            headers=headers,
            params={
                "page": 1,
                "page_size": 20,
                "search": staff["username"],
            },
        )

    elif method == "POST":
        payload = staff_payload()

        response = client.post(
            STAFF_URL,
            headers=headers,
            json=payload,
        )

    elif method == "PATCH":
        response = client.patch(
            f"{STAFF_URL}/{staff_id}",
            headers=headers,
            json={
                "full_name": "Updated RBAC Staff",
            },
        )

    elif method == "PUT":
        response = client.put(
            f"{STAFF_URL}/{staff_id}/access",
            headers=headers,
            json={
                "roles": ["WAREHOUSE_STAFF"],
                "branch_ids": [branches["second"]],
            },
        )

    # --------------------------------------------------------
    # 3. Verify HTTP status
    # --------------------------------------------------------

    assert response.status_code == expected_status, response.text

    data = response.json()

    # --------------------------------------------------------
    # 4. Verify unauthorized and forbidden responses
    # --------------------------------------------------------

    if expected_status in (401, 403):
        assert data["success"] is False

        assert data["error"]["code"] == (
            f"HTTP_{expected_status}"
        )

        assert "items" not in data
        assert "password" not in data
        assert "password_hash" not in data

        # Verify rejected operations did not modify database.
        with sessions() as db:

            if method == "POST":
                existing = db.scalar(
                    select(User).where(
                        User.username == payload["username"]
                    )
                )

                assert existing is None

            if method in ("PATCH", "PUT"):
                target = db.get(User, staff_id)

                assert target is not None
                assert target.full_name == "Integration Test User"
                assert target.is_active is True

                roles = {
                    item.role.role_name
                    for item in target.user_roles
                }

                branch_ids = {
                    item.branch_id
                    for item in target.branch_accesses
                }

                assert roles == {"SALES_STAFF"}
                assert branch_ids == {branches["first"]}

        return

    # --------------------------------------------------------
    # 5. Verify successful ADMIN operations
    # --------------------------------------------------------

    if method == "GET":
        assert data["total"] == 1
        assert len(data["items"]) == 1

        item = data["items"][0]

        assert item["user_id"] == staff_id
        assert "password" not in item
        assert "password_hash" not in item

    elif method == "POST":
        assert data["username"] == payload["username"]
        assert data["email"] == payload["email"]
        assert data["is_active"] is True
        assert data["roles"] == ["SALES_STAFF"]
        assert data["branch_ids"] == [branches["first"]]

    elif method == "PATCH":
        assert data["user_id"] == staff_id
        assert data["full_name"] == "Updated RBAC Staff"
        assert data["roles"] == ["SALES_STAFF"]
        assert data["branch_ids"] == [branches["first"]]

    elif method == "PUT":
        assert data["user_id"] == staff_id
        assert data["roles"] == ["WAREHOUSE_STAFF"]
        assert data["branch_ids"] == [branches["second"]]

    # No sensitive information in successful responses.
    assert "password" not in data
    assert "password_hash" not in data


# ============================================================
# UC04 - CREATE STAFF
# ============================================================


def test_create_staff_success(
    client,
    sessions,
    admin,
    branches,
    staff_payload,
):
    payload = staff_payload(
        roles=["WAREHOUSE_STAFF"],
        branch_ids=[branches["first"]],
    )
    response = client.post(
        STAFF_URL,
        headers=admin["headers"],
        json=payload,
    )

    assert response.status_code == 201, response.text

    data = response.json()

    assert data["user_id"] > 0
    assert data["username"] == payload["username"]
    assert data["email"] == payload["email"]
    assert data["full_name"] == payload["full_name"]
    assert data["phone"] == payload["phone"]
    assert data["is_active"] is True
    assert data["created_at"] is not None

    assert sorted(data["roles"]) == sorted(payload["roles"])
    assert sorted(data["branch_ids"]) == sorted(payload["branch_ids"])

    # Không trả mật khẩu trong response
    assert "password" not in data
    assert "password_hash" not in data
    assert payload["password"] not in response.text

    # Kiểm tra dữ liệu thực tế trong database
    with sessions() as db:
        user = db.get(User, data["user_id"])

        assert user is not None
        assert user.username == payload["username"]
        assert user.email == payload["email"]
        assert user.full_name == payload["full_name"]
        assert user.phone == payload["phone"]
        assert user.is_active is True

        # Kiểm tra mật khẩu đã được hash
        assert user.password_hash != payload["password"]
        assert verify_password(
            payload["password"],
            user.password_hash,
        )

        # Kiểm tra vai trò được gán
        assert sorted(
            assignment.role.role_name
            for assignment in user.user_roles
        ) == sorted(payload["roles"])

        # Kiểm tra chi nhánh được gán
        assert sorted(
            access.branch_id
            for access in user.branch_accesses
        ) == sorted(payload["branch_ids"])

        # Kiểm tra người thực hiện phân quyền
        assert all(
            assignment.assigned_by == admin["user_id"]
            for assignment in user.user_roles
        )

        assert all(
            access.assigned_by == admin["user_id"]
            for access in user.branch_accesses
        )


@pytest.mark.parametrize(
    ("field", "expected_code"),
    [
        ("username", "USERNAME_ALREADY_EXISTS"),
        ("email", "EMAIL_ALREADY_EXISTS"),
    ],
)
def test_create_staff_duplicate(
    client,
    sessions,
    admin,
    staff,
    staff_payload,
    field,
    expected_code,
):
    payload = staff_payload(**{field: staff[field]})

    response = client.post(
        STAFF_URL,
        headers=admin["headers"],
        json=payload,
    )

    assert response.status_code == 409, response.text

    data = response.json()

    assert data["success"] is False
    assert data["error"]["code"] == expected_code

    # Kiểm tra không phát sinh tài khoản mới
    with sessions() as db:
        if field == "username":
            created_user = db.scalar(
                select(User).where(
                    User.email == payload["email"]
                )
            )
        else:
            created_user = db.scalar(
                select(User).where(
                    User.username == payload["username"]
                )
            )

        assert created_user is None

        original_user = db.get(User, staff["user_id"])

        assert original_user is not None
        assert original_user.username == staff["username"]
        assert original_user.email == staff["email"]


@pytest.mark.parametrize(
    ("changes", "expected_field"),
    [
        pytest.param(
            {"username": "ab"},
            "body.username",
            id="username-too-short",
        ),
        pytest.param(
            {"email": "invalid-email"},
            "body.email",
            id="invalid-email",
        ),
        pytest.param(
            {"password": "Test123"},
            "body.password",
            id="password-too-short",
        ),
        pytest.param(
            {"password": "a" * 70 + "ệ"},
            "body.password",
            id="password-over-72-bytes",
        ),
        pytest.param(
            {"full_name": ""},
            "body.full_name",
            id="empty-full-name",
        ),
        pytest.param(
            {"phone": "0" * 21},
            "body.phone",
            id="phone-too-long",
        ),
        pytest.param(
            {"is_active": False},
            "body.is_active",
            id="forbidden-is-active",
        ),
        pytest.param(
            {"roles": ["ADMIN"]},
            "body.roles.0",
            id="forbidden-admin-role",
        ),
        pytest.param(
            {"roles": ["CUSTOMER"]},
            "body.roles.0",
            id="forbidden-customer-role",
        ),
        pytest.param(
            {"roles": ["INVALID_ROLE"]},
            "body.roles.0",
            id="invalid-role",
        ),
        pytest.param(
            {"roles": []},
            "body.roles",
            id="empty-roles",
        ),
        pytest.param(
            {"roles": ["SALES_STAFF", "SALES_STAFF"]},
            "body.roles",
            id="duplicate-roles",
        ),
        pytest.param(
            {"roles": ["SALES_STAFF", "WAREHOUSE_STAFF"]},
            "body.roles",
            id="multiple-roles",
        ),
        pytest.param(
            {"branch_ids": []},
            "body.branch_ids",
            id="empty-branches",
        ),
        pytest.param(
            {"branch_ids": [1, 1]},
            "body.branch_ids",
            id="duplicate-branches",
        ),
        pytest.param(
            {"branch_ids": [1, 2]},
            "body.branch_ids",
            id="multiple-branches",
        ),
        pytest.param(
            {"branch_ids": [0]},
            "body.branch_ids.0",
            id="invalid-branch-id",
        ),
    ],
)
def test_create_staff_validation(
    client,
    sessions,
    admin,
    staff_payload,
    changes,
    expected_field,
):
    payload = staff_payload(**changes)

    response = client.post(
        STAFF_URL,
        headers=admin["headers"],
        json=payload,
    )

    assert response.status_code == 422, response.text

    data = response.json()

    assert data["success"] is False
    assert data["error"]["code"] == "VALIDATION_ERROR"

    details = data["error"]["details"]

    assert isinstance(details, list)
    assert any(
        detail["field"] == expected_field
        for detail in details
    )

    # Dữ liệu không hợp lệ không được lưu vào database
    with sessions() as db:
        user = db.scalar(
            select(User).where(
                User.email == payload["email"]
            )
        )

        assert user is None


def test_create_staff_missing_password(
    client,
    sessions,
    admin,
    staff_payload,
):
    payload = staff_payload()
    payload.pop("password")

    response = client.post(
        STAFF_URL,
        headers=admin["headers"],
        json=payload,
    )

    assert response.status_code == 422, response.text

    data = response.json()

    assert data["success"] is False
    assert data["error"]["code"] == "VALIDATION_ERROR"

    assert any(
        detail["field"] == "body.password"
        for detail in data["error"]["details"]
    )

    with sessions() as db:
        user = db.scalar(
            select(User).where(
                User.username == payload["username"]
            )
        )

        assert user is None


@pytest.mark.parametrize(
    "branch_case",
    ["nonexistent", "inactive"],
)
def test_create_staff_invalid_branch(
    client,
    sessions,
    admin,
    branches,
    staff_payload,
    branch_case,
):
    if branch_case == "nonexistent":
        branch_id = 2147483647
    else:
        branch_id = branches["inactive"]

    payload = staff_payload(
        branch_ids=[branch_id],
    )

    response = client.post(
        STAFF_URL,
        headers=admin["headers"],
        json=payload,
    )

    assert response.status_code == 400, response.text

    data = response.json()

    assert data["success"] is False
    assert data["error"]["code"] == "INVALID_BRANCH"

    # Kiểm tra không tạo tài khoản khi chi nhánh không hợp lệ
    with sessions() as db:
        user = db.scalar(
            select(User).where(
                User.username == payload["username"]
            )
        )

        assert user is None

        # ============================================================
# UC04 - LIST STAFF
# ============================================================


@pytest.fixture
def staff_list_data(
    client,
    sessions,
    admin,
    branches,
    staff_payload,
):
    marker = uuid4().hex[:12]

    configurations = [
        {
            "username": f"sales_{marker}",
            "email": f"first_{marker}@example.com",
            "full_name": f"Alpha Employee {marker}",
            "roles": ["SALES_STAFF"],
            "branch_ids": [branches["first"]],
        },
        {
            "username": f"warehouse_{marker}",
            "email": f"second_{marker}@example.com",
            "full_name": f"Beta Employee {marker}",
            "roles": ["WAREHOUSE_STAFF"],
            "branch_ids": [branches["second"]],
        },
        {
            "username": f"manager_{marker}",
            "email": f"third_{marker}@example.com",
            "full_name": f"Gamma Employee {marker}",
            "roles": ["BRANCH_MANAGER"],
            "branch_ids": [branches["second"]],
        },
    ]

    users = []

    for configuration in configurations:
        payload = staff_payload(**configuration)

        response = client.post(
            STAFF_URL,
            headers=admin["headers"],
            json=payload,
        )

        assert response.status_code == 201, response.text

        users.append(response.json())

    # Khóa nhân viên thứ ba để kiểm thử bộ lọc trạng thái
    with sessions.begin() as db:
        user = db.get(User, users[2]["user_id"])

        assert user is not None

        user.is_active = False

    return {
        "marker": marker,
        "first": users[0],
        "second": users[1],
        "third": users[2],
    }
@pytest.mark.parametrize(
    ("search_field", "target"),
    [
        ("username", "first"),
        ("email", "second"),
        ("full_name", "third"),
    ],
)


def test_list_staff_search(
    client,
    admin,
    staff_list_data,
    search_field,
    target,
):
    expected_user = staff_list_data[target]

    response = client.get(
        STAFF_URL,
        headers=admin["headers"],
        params={
            "search": expected_user[search_field],
        },
    )

    assert response.status_code == 200, response.text

    data = response.json()

    assert data["total"] == 1
    assert len(data["items"]) == 1
    assert data["page"] == 1
    assert data["page_size"] == 20

    item = data["items"][0]

    assert item["user_id"] == expected_user["user_id"]
    assert item["username"] == expected_user["username"]
    assert item["email"] == expected_user["email"]
    assert item["full_name"] == expected_user["full_name"]

    assert "password" not in item
    assert "password_hash" not in item


def test_list_staff_search_no_result(
    client,
    admin,
):
    response = client.get(
        STAFF_URL,
        headers=admin["headers"],
        params={
            "search": f"nonexistent_{uuid4().hex}",
        },
    )

    assert response.status_code == 200, response.text

    data = response.json()

    assert data["items"] == []
    assert data["total"] == 0
    assert data["page"] == 1
    assert data["page_size"] == 20

@pytest.mark.parametrize(
    ("branch_key", "expected_users"),
    [
        ("first", ["first"]),
        ("second", ["second", "third"]),
    ],
)
def test_list_staff_filter_branch(
    client,
    admin,
    branches,
    staff_list_data,
    branch_key,
    expected_users,
):
    branch_id = branches[branch_key]

    response = client.get(
        STAFF_URL,
        headers=admin["headers"],
        params={
            "branch_id": branch_id,
        },
    )

    assert response.status_code == 200, response.text

    data = response.json()

    expected_ids = {
        staff_list_data[key]["user_id"]
        for key in expected_users
    }

    actual_ids = {
        item["user_id"]
        for item in data["items"]
    }

    assert data["total"] == len(expected_ids)
    assert len(data["items"]) == len(expected_ids)
    assert actual_ids == expected_ids

    for item in data["items"]:
        assert item["branch_ids"] == [branch_id]
        assert len(item["roles"]) == 1
@pytest.mark.parametrize(
    ("is_active", "expected_users"),
    [
        (True, ["first", "second"]),
        (False, ["third"]),
    ],
)
def test_list_staff_filter_active(
    client,
    admin,
    staff_list_data,
    is_active,
    expected_users,
):
    response = client.get(
        STAFF_URL,
        headers=admin["headers"],
        params={
            "search": staff_list_data["marker"],
            "is_active": is_active,
        },
    )

    assert response.status_code == 200, response.text

    data = response.json()

    expected_ids = {
        staff_list_data[key]["user_id"]
        for key in expected_users
    }

    actual_ids = {
        item["user_id"]
        for item in data["items"]
    }

    assert data["total"] == len(expected_ids)
    assert len(data["items"]) == len(expected_ids)
    assert actual_ids == expected_ids

    for item in data["items"]:
        assert item["is_active"] is is_active

def test_list_staff_combined_filters(
    client,
    admin,
    branches,
    staff_list_data,
):
    response = client.get(
        STAFF_URL,
        headers=admin["headers"],
        params={
            "search": staff_list_data["marker"],
            "branch_id": branches["second"],
            "is_active": True,
        },
    )

    assert response.status_code == 200, response.text

    data = response.json()

    assert data["total"] == 1
    assert len(data["items"]) == 1

    item = data["items"][0]

    assert item["user_id"] == staff_list_data["second"]["user_id"]
    assert item["is_active"] is True
    assert item["branch_ids"] == [branches["second"]]
    assert item["roles"] == ["WAREHOUSE_STAFF"]

def test_list_staff_pagination(
    client,
    admin,
    staff_list_data,
):
    marker = staff_list_data["marker"]

    response_page_1 = client.get(
        STAFF_URL,
        headers=admin["headers"],
        params={
            "search": marker,
            "page": 1,
            "page_size": 2,
        },
    )

    response_page_2 = client.get(
        STAFF_URL,
        headers=admin["headers"],
        params={
            "search": marker,
            "page": 2,
            "page_size": 2,
        },
    )

    assert response_page_1.status_code == 200, response_page_1.text
    assert response_page_2.status_code == 200, response_page_2.text

    page_1 = response_page_1.json()
    page_2 = response_page_2.json()

    assert page_1["page"] == 1
    assert page_2["page"] == 2

    assert page_1["page_size"] == 2
    assert page_2["page_size"] == 2

    assert page_1["total"] == 3
    assert page_2["total"] == 3

    assert len(page_1["items"]) == 2
    assert len(page_2["items"]) == 1

    ids_page_1 = {
        item["user_id"]
        for item in page_1["items"]
    }

    ids_page_2 = {
        item["user_id"]
        for item in page_2["items"]
    }

    expected_ids = {
        staff_list_data["first"]["user_id"],
        staff_list_data["second"]["user_id"],
        staff_list_data["third"]["user_id"],
    }

    # Không trùng nhân viên giữa hai trang
    assert ids_page_1.isdisjoint(ids_page_2)

    # Không thiếu nhân viên
    assert ids_page_1 | ids_page_2 == expected_ids


def test_list_staff_page_out_of_range(
    client,
    admin,
    staff_list_data,
):
    response = client.get(
        STAFF_URL,
        headers=admin["headers"],
        params={
            "search": staff_list_data["marker"],
            "page": 3,
            "page_size": 2,
        },
    )

    assert response.status_code == 200, response.text

    data = response.json()

    assert data["items"] == []
    assert data["total"] == 3
    assert data["page"] == 3
    assert data["page_size"] == 2
@pytest.mark.parametrize(
    ("params", "expected_field"),
    [
        pytest.param(
            {"page": 0},
            "query.page",
            id="page-zero",
        ),
        pytest.param(
            {"page": -1},
            "query.page",
            id="page-negative",
        ),
        pytest.param(
            {"page_size": 0},
            "query.page_size",
            id="page-size-zero",
        ),
        pytest.param(
            {"page_size": 101},
            "query.page_size",
            id="page-size-over-limit",
        ),
        pytest.param(
            {"branch_id": 0},
            "query.branch_id",
            id="branch-id-zero",
        ),
        pytest.param(
            {"branch_id": -1},
            "query.branch_id",
            id="branch-id-negative",
        ),
    ],
)
def test_list_staff_invalid_query(
    client,
    admin,
    params,
    expected_field,
):
    response = client.get(
        STAFF_URL,
        headers=admin["headers"],
        params=params,
    )

    assert response.status_code == 422, response.text

    data = response.json()

    assert data["success"] is False
    assert data["error"]["code"] == "VALIDATION_ERROR"

    details = data["error"]["details"]

    assert isinstance(details, list)
    assert any(
        detail["field"] == expected_field
        for detail in details
    )
# ============================================================
# UC04 - UPDATE STAFF
# ============================================================


def test_update_staff_success(
    client,
    sessions,
    admin,
    staff,
    branches,
):
    staff_id = staff["user_id"]

    payload = {
        "full_name": "Nguyễn Văn Kiểm Thử",
        "email": f"updated_{uuid4().hex}@example.com",
        "phone": "0987654321",
    }

    response = client.patch(
        f"{STAFF_URL}/{staff_id}",
        headers=admin["headers"],
        json=payload,
    )

    assert response.status_code == 200, response.text

    data = response.json()

    # Kiểm tra các trường được cập nhật
    assert data["user_id"] == staff_id
    assert data["full_name"] == payload["full_name"]
    assert data["email"] == payload["email"]
    assert data["phone"] == payload["phone"]

    # Kiểm tra các trường còn lại giữ nguyên
    assert data["username"] == staff["username"]
    assert data["is_active"] is True
    assert data["roles"] == ["SALES_STAFF"]
    assert data["branch_ids"] == [branches["first"]]

    assert "password" not in data
    assert "password_hash" not in data

    # Kiểm tra dữ liệu thực tế trong database
    with sessions() as db:
        user = db.get(User, staff_id)

        assert user is not None
        assert user.full_name == payload["full_name"]
        assert user.email == payload["email"]
        assert user.phone == payload["phone"]
        assert user.username == staff["username"]
        assert user.is_active is True

        assert verify_password(
            TEST_PASSWORD,
            user.password_hash,
        )


def test_update_staff_clear_phone(
    client,
    sessions,
    admin,
    staff,
):
    staff_id = staff["user_id"]

    # Chuẩn bị số điện thoại trước khi xóa
    with sessions.begin() as db:
        user = db.get(User, staff_id)

        assert user is not None

        user.phone = "0901234567"

    response = client.patch(
        f"{STAFF_URL}/{staff_id}",
        headers=admin["headers"],
        json={
            "phone": None,
        },
    )

    assert response.status_code == 200, response.text

    data = response.json()

    assert data["phone"] is None
    assert data["email"] == staff["email"]
    assert data["username"] == staff["username"]

    with sessions() as db:
        user = db.get(User, staff_id)

        assert user is not None
        assert user.phone is None


def test_update_staff_duplicate_email(
    client,
    sessions,
    admin,
    staff,
    create_user,
):
    staff_id = staff["user_id"]

    other_staff = create_user("WAREHOUSE_STAFF")

    with sessions() as db:
        other_user = db.get(
            User,
            other_staff["user_id"],
        )

        assert other_user is not None

        duplicate_email = other_user.email

    response = client.patch(
        f"{STAFF_URL}/{staff_id}",
        headers=admin["headers"],
        json={
            "email": duplicate_email,
            "full_name": "Should Not Be Saved",
        },
    )

    assert response.status_code == 409, response.text

    data = response.json()

    assert data["success"] is False
    assert data["error"]["code"] == "EMAIL_ALREADY_EXISTS"

    # Kiểm tra không cập nhật một phần dữ liệu
    with sessions() as db:
        user = db.get(User, staff_id)

        assert user is not None
        assert user.email == staff["email"]
        assert user.full_name == "Integration Test User"

        other_user = db.get(
            User,
            other_staff["user_id"],
        )

        assert other_user.email == duplicate_email


def test_update_staff_disable_and_enable(
    client,
    sessions,
    admin,
    staff,
    branches,
):
    staff_id = staff["user_id"]

    login_payload = {
        "username": staff["username"],
        "password": TEST_PASSWORD,
    }

    # 1. Đăng nhập trước khi khóa tài khoản
    login_response = client.post(
        LOGIN_URL,
        json=login_payload,
    )

    assert login_response.status_code == 200

    old_token = login_response.json()["access_token"]

    old_headers = {
        "Authorization": f"Bearer {old_token}",
    }

    # 2. Kiểm tra token hoạt động bình thường
    profile_response = client.get(
        PROFILE_URL,
        headers=old_headers,
    )

    assert profile_response.status_code == 200
    assert profile_response.json()["user_id"] == staff_id

    # 3. ADMIN khóa tài khoản
    disable_response = client.patch(
        f"{STAFF_URL}/{staff_id}",
        headers=admin["headers"],
        json={
            "is_active": False,
        },
    )

    assert disable_response.status_code == 200

    disabled_data = disable_response.json()

    assert disabled_data["is_active"] is False

    with sessions() as db:
        user = db.get(User, staff_id)

        assert user is not None
        assert user.is_active is False

    # 4. Kiểm tra danh sách nhân viên bị khóa
    inactive_response = client.get(
        STAFF_URL,
        headers=admin["headers"],
        params={
            "search": staff["username"],
            "is_active": False,
        },
    )

    assert inactive_response.status_code == 200

    inactive_data = inactive_response.json()

    assert inactive_data["total"] == 1
    assert inactive_data["items"][0]["user_id"] == staff_id
    assert inactive_data["items"][0]["is_active"] is False

    # 5. Tài khoản bị khóa không được đăng nhập
    blocked_login = client.post(
        LOGIN_URL,
        json=login_payload,
    )

    assert blocked_login.status_code == 403

    blocked_data = blocked_login.json()

    assert blocked_data["success"] is False
    assert blocked_data["error"]["code"] == "HTTP_403"
    assert "access_token" not in blocked_data

    # 6. Token được cấp trước khi khóa cũng bị từ chối
    blocked_profile = client.get(
        PROFILE_URL,
        headers=old_headers,
    )

    assert blocked_profile.status_code == 403
    assert blocked_profile.json()["error"]["code"] == "HTTP_403"

    # 7. ADMIN mở khóa tài khoản
    enable_response = client.patch(
        f"{STAFF_URL}/{staff_id}",
        headers=admin["headers"],
        json={
            "is_active": True,
        },
    )

    assert enable_response.status_code == 200
    assert enable_response.json()["is_active"] is True

    with sessions() as db:
        user = db.get(User, staff_id)

        assert user is not None
        assert user.is_active is True

    # 8. Đăng nhập lại sau khi mở khóa
    new_login = client.post(
        LOGIN_URL,
        json=login_payload,
    )

    assert new_login.status_code == 200

    new_token = new_login.json()["access_token"]

    assert new_token

    # 9. Kiểm tra thông tin sau khi mở khóa
    new_profile = client.get(
        PROFILE_URL,
        headers={
            "Authorization": f"Bearer {new_token}",
        },
    )

    assert new_profile.status_code == 200

    profile_data = new_profile.json()

    assert profile_data["user_id"] == staff_id
    assert profile_data["is_active"] is True
    assert profile_data["roles"] == ["SALES_STAFF"]
    assert profile_data["branch_ids"] == [branches["first"]]


@pytest.mark.parametrize(
    ("payload", "expected_field"),
    [
        pytest.param(
            {},
            "body",
            id="empty-body",
        ),
        pytest.param(
            {"full_name": None},
            "body",
            id="null-full-name",
        ),
        pytest.param(
            {"email": None},
            "body",
            id="null-email",
        ),
        pytest.param(
            {"is_active": None},
            "body",
            id="null-is-active",
        ),
        pytest.param(
            {"full_name": ""},
            "body.full_name",
            id="empty-full-name",
        ),
        pytest.param(
            {"full_name": "A" * 101},
            "body.full_name",
            id="full-name-too-long",
        ),
        pytest.param(
            {"email": "invalid-email"},
            "body.email",
            id="invalid-email",
        ),
        pytest.param(
            {"phone": "0" * 21},
            "body.phone",
            id="phone-too-long",
        ),
        pytest.param(
            {"username": "new_username"},
            "body.username",
            id="forbidden-username",
        ),
        pytest.param(
            {"password": "NewPassword123"},
            "body.password",
            id="forbidden-password",
        ),
        pytest.param(
            {"roles": ["ADMIN"]},
            "body.roles",
            id="forbidden-roles",
        ),
        pytest.param(
            {"branch_ids": [1]},
            "body.branch_ids",
            id="forbidden-branch-ids",
        ),
    ],
)
def test_update_staff_validation(
    client,
    sessions,
    admin,
    staff,
    branches,
    payload,
    expected_field,
):
    staff_id = staff["user_id"]

    with sessions() as db:
        user = db.get(User, staff_id)

        assert user is not None

        original_password_hash = user.password_hash

    response = client.patch(
        f"{STAFF_URL}/{staff_id}",
        headers=admin["headers"],
        json=payload,
    )

    assert response.status_code == 422, response.text

    data = response.json()

    assert data["success"] is False
    assert data["error"]["code"] == "VALIDATION_ERROR"

    details = data["error"]["details"]

    assert isinstance(details, list)
    assert any(
        detail["field"] == expected_field
        for detail in details
    ), details

    # Kiểm tra dữ liệu không bị thay đổi
    with sessions() as db:
        user = db.get(User, staff_id)

        assert user is not None
        assert user.username == staff["username"]
        assert user.email == staff["email"]
        assert user.full_name == "Integration Test User"
        assert user.phone is None
        assert user.is_active is True
        assert user.password_hash == original_password_hash

        roles = {
            assignment.role.role_name
            for assignment in user.user_roles
        }

        branch_ids = {
            access.branch_id
            for access in user.branch_accesses
        }

        assert roles == {"SALES_STAFF"}
        assert branch_ids == {branches["first"]}

# ============================================================
# UC04 - UPDATE STAFF ACCESS
# ============================================================


@pytest.fixture
def staff_branch_client(sessions):
    """Test branch authorization using the real dependency."""

    branch_app = FastAPI()

    def override_db():
        with sessions() as db:
            yield db

    @branch_app.get("/branches/{branch_id}")
    def branch_probe(
        user=Depends(require_branch_access),
    ):
        return {
            "user_id": user.user_id,
        }

    branch_app.dependency_overrides[get_db] = override_db

    with TestClient(
        branch_app,
        raise_server_exceptions=True,
    ) as branch_client:
        yield branch_client


def test_staff_access_replacement(
    client,
    sessions,
    admin,
    staff,
    branches,
):
    staff_id = staff["user_id"]
    url = f"{STAFF_URL}/{staff_id}/access"

    # 1. Thay đổi vai trò tại chi nhánh hiện tại
    payload = {
        "roles": ["BRANCH_MANAGER"],
        "branch_ids": [branches["first"]],
    }

    response = client.put(
        url,
        headers=admin["headers"],
        json=payload,
    )

    assert response.status_code == 200, response.text

    data = response.json()

    assert data["user_id"] == staff_id
    assert data["username"] == staff["username"]
    assert data["email"] == staff["email"]
    assert data["is_active"] is True

    assert sorted(data["roles"]) == sorted(payload["roles"])

    assert sorted(data["branch_ids"]) == sorted(
        payload["branch_ids"]
    )

    assert "password" not in data
    assert "password_hash" not in data

    # 2. Kiểm tra dữ liệu trong database
    with sessions() as db:
        user = db.get(User, staff_id)

        assert user is not None

        assert len(user.user_roles) == 1
        assert len(user.branch_accesses) == 1

        assert user.user_roles[0].role.role_name == (
            "BRANCH_MANAGER"
        )

        assert user.branch_accesses[0].branch_id == (
            branches["first"]
        )

        assert all(
            assignment.assigned_by == admin["user_id"]
            for assignment in user.user_roles
        )

        assert all(
            access.assigned_by == admin["user_id"]
            for access in user.branch_accesses
        )

    # 3. Thay thế toàn bộ quyền cũ
    replacement = {
        "roles": ["WAREHOUSE_STAFF"],
        "branch_ids": [branches["second"]],
    }

    response = client.put(
        url,
        headers=admin["headers"],
        json=replacement,
    )

    assert response.status_code == 200, response.text

    data = response.json()

    assert data["roles"] == ["WAREHOUSE_STAFF"]
    assert data["branch_ids"] == [branches["second"]]

    # 4. Gửi lại cùng dữ liệu để kiểm tra tính idempotent
    repeated_response = client.put(
        url,
        headers=admin["headers"],
        json=replacement,
    )

    assert repeated_response.status_code == 200, (
        repeated_response.text
    )

    repeated_data = repeated_response.json()

    assert repeated_data["roles"] == data["roles"]

    assert repeated_data["branch_ids"] == data["branch_ids"]

    # 5. Kiểm tra không tồn tại quyền cũ hoặc dữ liệu trùng
    with sessions() as db:
        user = db.get(User, staff_id)

        assert user is not None

        assert len(user.user_roles) == 1
        assert len(user.branch_accesses) == 1

        assert user.user_roles[0].role.role_name == (
            "WAREHOUSE_STAFF"
        )

        assert user.branch_accesses[0].branch_id == (
            branches["second"]
        )

        assert user.user_roles[0].assigned_by == (
            admin["user_id"]
        )

        assert user.branch_accesses[0].assigned_by == (
            admin["user_id"]
        )

        # Thông tin cá nhân giữ nguyên
        assert user.username == staff["username"]
        assert user.email == staff["email"]
        assert user.full_name == "Integration Test User"
        assert user.is_active is True


def test_staff_access_existing_token(
    client,
    staff_branch_client,
    admin,
    staff,
    branches,
):
    staff_id = staff["user_id"]

    first_branch = branches["first"]
    second_branch = branches["second"]

    # 1. Đăng nhập bằng tài khoản nhân viên
    login_response = client.post(
        LOGIN_URL,
        json={
            "username": staff["username"],
            "password": TEST_PASSWORD,
        },
    )

    assert login_response.status_code == 200

    login_data = login_response.json()

    assert login_data["roles"] == ["SALES_STAFF"]
    assert login_data["branch_ids"] == [first_branch]

    token = login_data["access_token"]

    staff_headers = {
        "Authorization": f"Bearer {token}",
    }

    # 2. Nhân viên được truy cập chi nhánh thứ nhất
    first_response = staff_branch_client.get(
        f"/branches/{first_branch}",
        headers=staff_headers,
    )

    assert first_response.status_code == 200
    assert first_response.json()["user_id"] == staff_id

    # 3. Nhân viên chưa được truy cập chi nhánh thứ hai
    second_response = staff_branch_client.get(
        f"/branches/{second_branch}",
        headers=staff_headers,
    )

    assert second_response.status_code == 403

    # 4. ADMIN thay đổi vai trò và chi nhánh
    update_response = client.put(
        f"{STAFF_URL}/{staff_id}/access",
        headers=admin["headers"],
        json={
            "roles": ["WAREHOUSE_STAFF"],
            "branch_ids": [second_branch],
        },
    )

    assert update_response.status_code == 200, (
        update_response.text
    )

    # 5. Sử dụng lại token cũ để lấy thông tin mới
    profile_response = client.get(
        PROFILE_URL,
        headers=staff_headers,
    )

    assert profile_response.status_code == 200

    profile_data = profile_response.json()

    assert profile_data["user_id"] == staff_id

    assert profile_data["roles"] == [
        "WAREHOUSE_STAFF"
    ]

    assert profile_data["branch_ids"] == [
        second_branch
    ]

    # 6. Token cũ không còn được truy cập chi nhánh thứ nhất
    revoked_response = staff_branch_client.get(
        f"/branches/{first_branch}",
        headers=staff_headers,
    )

    assert revoked_response.status_code == 403

    # 7. Token cũ được truy cập chi nhánh mới
    granted_response = staff_branch_client.get(
        f"/branches/{second_branch}",
        headers=staff_headers,
    )

    assert granted_response.status_code == 200
    assert granted_response.json()["user_id"] == staff_id

    # 8. Nhân viên vẫn không có quyền quản lý nhân viên
    staff_response = client.get(
        STAFF_URL,
        headers=staff_headers,
    )

    assert staff_response.status_code == 403


@pytest.mark.parametrize(
    "branch_case",
    ["nonexistent", "inactive"],
)
def test_staff_access_invalid_branch(
    client,
    sessions,
    admin,
    staff,
    branches,
    branch_case,
):
    staff_id = staff["user_id"]

    if branch_case == "nonexistent":
        invalid_branch = 2147483647
    else:
        invalid_branch = branches["inactive"]

    # Kiểm tra chi nhánh không tồn tại hoặc đã ngừng hoạt động
    payload = {
        "roles": ["WAREHOUSE_STAFF"],
        "branch_ids": [invalid_branch],
    }

    response = client.put(
        f"{STAFF_URL}/{staff_id}/access",
        headers=admin["headers"],
        json=payload,
    )

    assert response.status_code == 400, response.text

    data = response.json()

    assert data["success"] is False
    assert data["error"]["code"] == "INVALID_BRANCH"

    # Kiểm tra quyền cũ không bị mất
    with sessions() as db:
        user = db.get(User, staff_id)

        assert user is not None

        assert len(user.user_roles) == 1
        assert len(user.branch_accesses) == 1

        roles = {
            assignment.role.role_name
            for assignment in user.user_roles
        }

        branch_ids = {
            access.branch_id
            for access in user.branch_accesses
        }

        assert roles == {"SALES_STAFF"}
        assert branch_ids == {branches["first"]}

        assert user.is_active is True


@pytest.mark.parametrize(
    ("changes", "missing_field", "expected_field"),
    [
        pytest.param(
            {"roles": ["ADMIN"]},
            None,
            "body.roles.0",
            id="forbidden-admin-role",
        ),
        pytest.param(
            {"roles": ["CUSTOMER"]},
            None,
            "body.roles.0",
            id="forbidden-customer-role",
        ),
        pytest.param(
            {"roles": ["INVALID_ROLE"]},
            None,
            "body.roles.0",
            id="invalid-role",
        ),
        pytest.param(
            {"roles": []},
            None,
            "body.roles",
            id="empty-roles",
        ),
        pytest.param(
            {"roles": ["SALES_STAFF", "SALES_STAFF"]},
            None,
            "body.roles",
            id="duplicate-roles",
        ),
        pytest.param(
            {"roles": ["SALES_STAFF", "WAREHOUSE_STAFF"]},
            None,
            "body.roles",
            id="multiple-roles",
        ),
        pytest.param(
            {},
            "roles",
            "body.roles",
            id="missing-roles",
        ),
        pytest.param(
            {},
            "branch_ids",
            "body.branch_ids",
            id="missing-branches",
        ),
        pytest.param(
            {"branch_ids": []},
            None,
            "body.branch_ids",
            id="empty-branches",
        ),
        pytest.param(
            {"branch_ids": [1, 1]},
            None,
            "body.branch_ids",
            id="duplicate-branches",
        ),
        pytest.param(
            {"branch_ids": [1, 2]},
            None,
            "body.branch_ids",
            id="multiple-branches",
        ),
        pytest.param(
            {"branch_ids": [0]},
            None,
            "body.branch_ids.0",
            id="zero-branch-id",
        ),
        pytest.param(
            {"branch_ids": ["1"]},
            None,
            "body.branch_ids.0",
            id="string-branch-id",
        ),
        pytest.param(
            {"is_active": False},
            None,
            "body.is_active",
            id="forbidden-is-active",
        ),
    ],
)
def test_staff_access_validation(
    client,
    sessions,
    admin,
    staff,
    branches,
    changes,
    missing_field,
    expected_field,
):
    staff_id = staff["user_id"]

    payload = {
        "roles": ["WAREHOUSE_STAFF"],
        "branch_ids": [branches["second"]],
    }

    payload.update(changes)

    if missing_field is not None:
        payload.pop(missing_field)

    response = client.put(
        f"{STAFF_URL}/{staff_id}/access",
        headers=admin["headers"],
        json=payload,
    )

    assert response.status_code == 422, response.text

    data = response.json()

    assert data["success"] is False

    assert data["error"]["code"] == "VALIDATION_ERROR"

    details = data["error"]["details"]

    assert isinstance(details, list)

    assert any(
        detail["field"] == expected_field
        for detail in details
    ), details

    # Kiểm tra không thay đổi quyền khi validation thất bại
    with sessions() as db:
        user = db.get(User, staff_id)

        assert user is not None

        assert len(user.user_roles) == 1
        assert len(user.branch_accesses) == 1

        roles = {
            assignment.role.role_name
            for assignment in user.user_roles
        }

        branch_ids = {
            access.branch_id
            for access in user.branch_accesses
        }

        assert roles == {"SALES_STAFF"}
        assert branch_ids == {branches["first"]}

        assert user.username == staff["username"]
        assert user.email == staff["email"]
        assert user.is_active is True
        # ============================================================
# UC04 - PROTECTED ACCOUNTS
# ============================================================


@pytest.fixture(
    params=[
        "SELF_ADMIN",
        "OTHER_ADMIN",
        "CUSTOMER",
        "ADMIN_WITH_STAFF_ROLE",
    ]
)
def protected_account(
    request,
    sessions,
    admin,
    customer,
    create_user,
    branches,
):
    account_type = request.param

    if account_type == "SELF_ADMIN":
        account = admin

    elif account_type == "OTHER_ADMIN":
        account = create_user("ADMIN")

    elif account_type == "CUSTOMER":
        account = customer

    elif account_type == "ADMIN_WITH_STAFF_ROLE":
        account = create_user("ADMIN")

        with sessions.begin() as db:
            sales_role = db.scalar(
                select(Role).where(
                    Role.role_name == "SALES_STAFF"
                )
            )

            assert sales_role is not None

            db.add(
                UserRole(
                    user_id=account["user_id"],
                    role_id=sales_role.role_id,
                    assigned_by=admin["user_id"],
                )
            )

            db.add(
                UserBranchAccess(
                    user_id=account["user_id"],
                    branch_id=branches["first"],
                    assigned_by=admin["user_id"],
                )
            )

    else:
        raise ValueError(
            f"Unknown account type: {account_type}"
        )

    # Lưu trạng thái ban đầu để đối chiếu sau khi test
    with sessions() as db:
        user = db.get(User, account["user_id"])

        assert user is not None

        return {
            "account_type": account_type,
            "user_id": user.user_id,
            "username": user.username,
            "email": user.email,
            "full_name": user.full_name,
            "phone": user.phone,
            "is_active": user.is_active,
            "roles": {
                assignment.role.role_name
                for assignment in user.user_roles
            },
            "branch_ids": {
                access.branch_id
                for access in user.branch_accesses
            },
        }


def assert_protected_account_unchanged(
    sessions,
    protected_account,
):
    """Verify that protected account data remains unchanged."""

    with sessions() as db:
        user = db.get(
            User,
            protected_account["user_id"],
        )

        assert user is not None

        assert user.username == protected_account["username"]
        assert user.email == protected_account["email"]
        assert user.full_name == protected_account["full_name"]
        assert user.phone == protected_account["phone"]

        assert user.is_active is protected_account["is_active"]

        actual_roles = {
            assignment.role.role_name
            for assignment in user.user_roles
        }

        actual_branches = {
            access.branch_id
            for access in user.branch_accesses
        }

        assert actual_roles == protected_account["roles"]

        assert actual_branches == (
            protected_account["branch_ids"]
        )


def test_staff_protection_list(
    client,
    admin,
    protected_account,
):
    response = client.get(
        STAFF_URL,
        headers=admin["headers"],
        params={
            "search": protected_account["username"],
        },
    )

    assert response.status_code == 200, response.text

    data = response.json()

    # Tài khoản được bảo vệ không xuất hiện trong danh sách
    assert data["items"] == []
    assert data["total"] == 0


def test_staff_protection_patch(
    client,
    sessions,
    admin,
    protected_account,
):
    user_id = protected_account["user_id"]

    response = client.patch(
        f"{STAFF_URL}/{user_id}",
        headers=admin["headers"],
        json={
            "full_name": "Unauthorized Modification",
            "is_active": False,
        },
    )

    assert response.status_code == 404, response.text

    data = response.json()

    assert data["success"] is False

    assert data["error"]["code"] == (
        "STAFF_NOT_FOUND"
    )

    # Tài khoản không bị đổi tên hoặc khóa
    assert_protected_account_unchanged(
        sessions,
        protected_account,
    )


def test_staff_protection_put(
    client,
    sessions,
    admin,
    protected_account,
    branches,
):
    user_id = protected_account["user_id"]

    response = client.put(
        f"{STAFF_URL}/{user_id}/access",
        headers=admin["headers"],
        json={
            "roles": ["WAREHOUSE_STAFF"],
            "branch_ids": [branches["second"]],
        },
    )

    assert response.status_code == 404, response.text

    data = response.json()

    assert data["success"] is False

    assert data["error"]["code"] == (
        "STAFF_NOT_FOUND"
    )

    # Tài khoản không bị thay đổi vai trò và chi nhánh
    assert_protected_account_unchanged(
        sessions,
        protected_account,
    )


@pytest.mark.parametrize(
    "method",
    ["PATCH", "PUT"],
)
def test_staff_protection_nonexistent_user(
    client,
    sessions,
    admin,
    branches,
    method,
):
    nonexistent_id = 2147483647

    # Xác nhận ID thực sự không tồn tại
    with sessions() as db:
        assert db.get(User, nonexistent_id) is None

    if method == "PATCH":
        response = client.patch(
            f"{STAFF_URL}/{nonexistent_id}",
            headers=admin["headers"],
            json={
                "full_name": "Nonexistent Staff",
            },
        )

    else:
        response = client.put(
            f"{STAFF_URL}/{nonexistent_id}/access",
            headers=admin["headers"],
            json={
                "roles": ["SALES_STAFF"],
                "branch_ids": [branches["first"]],
            },
        )

    assert response.status_code == 404, response.text

    data = response.json()

    assert data["success"] is False

    assert data["error"]["code"] == (
        "STAFF_NOT_FOUND"
    )

    # Không tự động tạo tài khoản mới
    with sessions() as db:
        assert db.get(User, nonexistent_id) is None

# ============================================================
# UC04 - TRANSACTION ROLLBACK
# ============================================================


def test_staff_rollback_create(
    sessions,
    admin,
    branches,
    staff_payload,
    monkeypatch,
):
    payload = staff_payload(
        roles=["SALES_STAFF"],
        branch_ids=[branches["first"]],
    )

    created = {}

    with sessions() as db:
        # Lưu số lượng dữ liệu trước khi tạo
        users_before = db.scalar(
            select(func.count()).select_from(User)
        )

        roles_before = db.scalar(
            select(func.count()).select_from(UserRole)
        )

        branches_before = db.scalar(
            select(func.count()).select_from(UserBranchAccess)
        )

        def fail_commit():
            db.flush()

            # Xác nhận dữ liệu đã được ghi trong transaction
            user = db.scalar(
                select(User).where(
                    User.username == payload["username"]
                )
            )

            assert user is not None

            created["user_id"] = user.user_id

            assert len(user.user_roles) == 1
            assert len(user.branch_accesses) == 1

            assert user.user_roles[0].role.role_name == (
                "SALES_STAFF"
            )

            assert user.branch_accesses[0].branch_id == (
                branches["first"]
            )

            raise RuntimeError(
                "Injected create commit failure"
            )

        with monkeypatch.context() as patch:
            patch.setattr(db, "commit", fail_commit)

            with pytest.raises(
                RuntimeError,
                match="Injected create commit failure",
            ):
                StaffService(db).create(
                    StaffCreateRequest(**payload),
                    admin["user_id"],
                )

        # Xác nhận đã đi đến bước commit
        assert "user_id" in created

        # Service phải kết thúc transaction lỗi
        assert not db.in_transaction()

        db.expire_all()

        # Kiểm tra rollback ngay trên session hiện tại
        user = db.scalar(
            select(User).where(
                User.username == payload["username"]
            )
        )

        assert user is None

    # Kiểm tra lại bằng một session độc lập
    with sessions() as db:
        assert db.get(
            User,
            created["user_id"],
        ) is None

        assert db.scalar(
            select(func.count()).select_from(User)
        ) == users_before

        assert db.scalar(
            select(func.count()).select_from(UserRole)
        ) == roles_before

        assert db.scalar(
            select(func.count()).select_from(UserBranchAccess)
        ) == branches_before

        # Không tồn tại phân quyền mồ côi
        assert db.scalar(
            select(func.count())
            .select_from(UserRole)
            .where(
                UserRole.user_id == created["user_id"]
            )
        ) == 0

        # Không tồn tại phân chi nhánh mồ côi
        assert db.scalar(
            select(func.count())
            .select_from(UserBranchAccess)
            .where(
                UserBranchAccess.user_id == created["user_id"]
            )
        ) == 0


def test_staff_rollback_update(
    client,
    sessions,
    admin,
    staff,
    branches,
    monkeypatch,
):
    staff_id = staff["user_id"]

    payload = {
        "full_name": "Rollback Test Employee",
        "email": f"rollback_{uuid4().hex}@example.com",
        "phone": "0987654321",
        "is_active": False,
    }

    with sessions() as db:
        original = db.get(User, staff_id)

        assert original is not None

        original_name = original.full_name
        original_email = original.email
        original_phone = original.phone
        original_active = original.is_active

        def override_db():
            yield db

        def fail_commit():
            db.flush()

            # Đọc trực tiếp các giá trị trong transaction
            updated = db.execute(
                select(
                    User.full_name,
                    User.email,
                    User.phone,
                    User.is_active,
                ).where(
                    User.user_id == staff_id
                )
            ).one()

            assert updated.full_name == payload["full_name"]
            assert updated.email == payload["email"]
            assert updated.phone == payload["phone"]
            assert updated.is_active is False

            raise RuntimeError(
                "Injected update commit failure"
            )

        with monkeypatch.context() as patch:
            patch.setitem(
                app.dependency_overrides,
                get_db,
                override_db,
            )

            patch.setattr(db, "commit", fail_commit)

            with pytest.raises(
                RuntimeError,
                match="Injected update commit failure",
            ):
                client.patch(
                    f"{STAFF_URL}/{staff_id}",
                    headers=admin["headers"],
                    json=payload,
                )

        assert not db.in_transaction()

        db.expire_all()

        restored = db.get(User, staff_id)

        assert restored is not None
        assert restored.full_name == original_name
        assert restored.email == original_email
        assert restored.phone == original_phone
        assert restored.is_active is original_active

    # Kiểm tra lại bằng session độc lập
    with sessions() as db:
        user = db.get(User, staff_id)

        assert user is not None
        assert user.full_name == original_name
        assert user.email == original_email
        assert user.phone == original_phone
        assert user.is_active is True

        assert {
            assignment.role.role_name
            for assignment in user.user_roles
        } == {"SALES_STAFF"}

        assert {
            access.branch_id
            for access in user.branch_accesses
        } == {branches["first"]}


def test_staff_rollback_access(
    sessions,
    admin,
    staff,
    branches,
    monkeypatch,
):
    staff_id = staff["user_id"]

    payload = StaffAccessRequest(
        roles=["WAREHOUSE_STAFF"],
        branch_ids=[branches["second"]],
    )

    with sessions() as db:
        user = db.get(User, staff_id)

        assert user is not None

        # Xác nhận trạng thái ban đầu
        original_roles = {
            (
                assignment.role.role_name,
                assignment.assigned_by,
            )
            for assignment in user.user_roles
        }

        original_branches = {
            (
                access.branch_id,
                access.assigned_by,
            )
            for access in user.branch_accesses
        }

        assert {
            role_name
            for role_name, _ in original_roles
        } == {"SALES_STAFF"}

        assert {
            branch_id
            for branch_id, _ in original_branches
        } == {branches["first"]}

        def fail_commit():
            db.flush()

            # Xác nhận quyền cũ đã được thay thế
            changed_roles = set(
                db.scalars(
                    select(Role.role_name)
                    .join(
                        UserRole,
                        UserRole.role_id == Role.role_id,
                    )
                    .where(
                        UserRole.user_id == staff_id
                    )
                )
            )

            changed_branches = set(
                db.scalars(
                    select(UserBranchAccess.branch_id)
                    .where(
                        UserBranchAccess.user_id == staff_id
                    )
                )
            )

            assert changed_roles == {"WAREHOUSE_STAFF"}

            assert changed_branches == {
                branches["second"]
            }

            raise RuntimeError(
                "Injected access commit failure"
            )

        with monkeypatch.context() as patch:
            patch.setattr(db, "commit", fail_commit)

            with pytest.raises(
                RuntimeError,
                match="Injected access commit failure",
            ):
                StaffService(db).set_access(
                    staff_id,
                    payload,
                    admin["user_id"],
                )

        assert not db.in_transaction()

        db.expire_all()

        restored = db.get(User, staff_id)

        assert restored is not None

        assert {
            (
                assignment.role.role_name,
                assignment.assigned_by,
            )
            for assignment in restored.user_roles
        } == original_roles

        assert {
            (
                access.branch_id,
                access.assigned_by,
            )
            for access in restored.branch_accesses
        } == original_branches

    # Kiểm tra lại bằng session độc lập
    with sessions() as db:
        user = db.get(User, staff_id)

        assert user is not None

        assert len(user.user_roles) == 1
        assert len(user.branch_accesses) == 1

        assert {
            (
                assignment.role.role_name,
                assignment.assigned_by,
            )
            for assignment in user.user_roles
        } == original_roles

        assert {
            (
                access.branch_id,
                access.assigned_by,
            )
            for access in user.branch_accesses
        } == original_branches

        assert user.username == staff["username"]
        assert user.email == staff["email"]
        assert user.is_active is True

        # ============================================================
# UC04 - CONCURRENT REQUESTS
# ============================================================


@pytest.mark.parametrize(
    ("conflict_field", "expected_statuses"),
    [
        pytest.param(
            "username",
            [201, 409],
            id="duplicate-username",
        ),
        pytest.param(
            "email",
            [201, 409],
            id="duplicate-email",
        ),
        pytest.param(
            None,
            [201, 201],
            id="different-accounts",
        ),
    ],
)
def test_staff_concurrent_create(
    client,
    sessions,
    test_engine,
    admin,
    branches,
    staff_payload,
    conflict_field,
    expected_statuses,
):
    # 1. Chuẩn bị hai tài khoản độc lập
    payload_a = staff_payload(
        full_name="Concurrent Employee A",
        phone="0901111111",
        roles=["SALES_STAFF"],
        branch_ids=[branches["first"]],
    )

    payload_b = staff_payload(
        full_name="Concurrent Employee B",
        phone="0902222222",
        roles=["WAREHOUSE_STAFF"],
        branch_ids=[branches["second"]],
    )

    # 2. Tạo tình huống xung đột dữ liệu
    if conflict_field == "username":
        payload_b["username"] = payload_a["username"]

    elif conflict_field == "email":
        payload_b["email"] = payload_a["email"]

    payloads = [payload_a, payload_b]

    target_usernames = {
        payload_a["username"],
        payload_b["username"],
    }

    target_emails = {
        payload_a["email"],
        payload_b["email"],
    }

    # 3. Lưu số lượng dữ liệu trước khi kiểm thử
    with sessions() as db:
        users_before = db.scalar(
            select(func.count()).select_from(User)
        )

        roles_before = db.scalar(
            select(func.count()).select_from(UserRole)
        )

        branches_before = db.scalar(
            select(func.count()).select_from(UserBranchAccess)
        )

    # 4. Đồng bộ hai transaction trước khi INSERT
    barrier = Barrier(2, timeout=30)

    insert_connections = []

    def synchronize_insert(mapper, connection, target):
        if connection.engine is not test_engine:
            return

        if target.username not in target_usernames:
            return

        if target.email not in target_emails:
            return

        insert_connections.append(connection)

        barrier.wait()

    # 5. Hàm gửi request tạo nhân viên
    def send_request(payload):
        request_client = TestClient(
            app,
            raise_server_exceptions=True,
        )

        try:
            response = request_client.post(
                STAFF_URL,
                headers=admin["headers"],
                json=payload,
            )

            return response

        finally:
            request_client.close()

    # 6. Đăng ký listener trước khi chạy đồng thời
    event.listen(
        User,
        "before_insert",
        synchronize_insert,
    )

    try:
        with ThreadPoolExecutor(max_workers=2) as executor:
            future_a = executor.submit(
                send_request,
                payload_a,
            )

            future_b = executor.submit(
                send_request,
                payload_b,
            )

            responses = [
                future_a.result(timeout=90),
                future_b.result(timeout=90),
            ]

    finally:
        # Luôn gỡ listener sau khi kiểm thử
        event.remove(
            User,
            "before_insert",
            synchronize_insert,
        )

    # 7. Xác nhận cả hai transaction đã đến bước INSERT
    assert len(insert_connections) == 2

    assert insert_connections[0] is not insert_connections[1]

    # 8. Kiểm tra HTTP status
    actual_statuses = sorted(
        response.status_code
        for response in responses
    )

    assert actual_statuses == expected_statuses, [
        (response.status_code, response.text)
        for response in responses
    ]

    successful_requests = []

    for payload, response in zip(payloads, responses):
        data = response.json()

        if response.status_code == 201:
            successful_requests.append(
                (payload, data)
            )

            assert data["username"] == payload["username"]
            assert data["email"] == payload["email"]
            assert data["full_name"] == payload["full_name"]
            assert data["phone"] == payload["phone"]
            assert data["is_active"] is True

            assert data["roles"] == payload["roles"]

            assert data["branch_ids"] == (
                payload["branch_ids"]
            )

            assert "password" not in data
            assert "password_hash" not in data

        elif response.status_code == 409:
            assert data["success"] is False
            assert data["error"]["code"]
            assert data["error"]["message"]

    expected_created = expected_statuses.count(201)

    assert len(successful_requests) == expected_created

    # 9. Kiểm tra dữ liệu thực tế trong database
    with sessions() as db:
        matching_users = list(
            db.scalars(
                select(User).where(
                    (
                        User.username.in_(target_usernames)
                    )
                    |
                    (
                        User.email.in_(target_emails)
                    )
                )
            )
        )

        assert len(matching_users) == expected_created

        # Kiểm tra mỗi tài khoản thành công
        for payload, data in successful_requests:
            user = db.get(
                User,
                data["user_id"],
            )

            assert user is not None

            assert user.username == payload["username"]
            assert user.email == payload["email"]
            assert user.full_name == payload["full_name"]
            assert user.phone == payload["phone"]

            assert user.is_active is True

            assert verify_password(
                payload["password"],
                user.password_hash,
            )

            # Không bị trộn vai trò giữa hai request
            assert len(user.user_roles) == 1

            assert {
                assignment.role.role_name
                for assignment in user.user_roles
            } == set(payload["roles"])

            # Không bị trộn chi nhánh giữa hai request
            assert len(user.branch_accesses) == 1

            assert {
                access.branch_id
                for access in user.branch_accesses
            } == set(payload["branch_ids"])

            # Kiểm tra người thực hiện phân quyền
            assert all(
                assignment.assigned_by == admin["user_id"]
                for assignment in user.user_roles
            )

            assert all(
                access.assigned_by == admin["user_id"]
                for access in user.branch_accesses
            )

        # 10. Kiểm tra không phát sinh dữ liệu dư thừa
        users_after = db.scalar(
            select(func.count()).select_from(User)
        )

        roles_after = db.scalar(
            select(func.count()).select_from(UserRole)
        )

        branches_after = db.scalar(
            select(func.count()).select_from(UserBranchAccess)
        )

        assert users_after == (
            users_before + expected_created
        )

        assert roles_after == (
            roles_before + expected_created
        )

        assert branches_after == (
            branches_before + expected_created
        )

        # ============================================================
# UC04 - Kiểm tra tài khoản có phân quyền cũ không hợp lệ
# ============================================================


@pytest.mark.parametrize(
    "invalid_case",
    [
        "multiple_roles",
        "multiple_branches",
    ],
)
def test_staff_legacy_invalid_access(
    sessions,
    staff,
    branches,
    staff_branch_client,
    invalid_case,
):
    """Từ chối truy cập chi nhánh khi phân quyền không hợp lệ."""

    staff_id = staff["user_id"]

    # Giả lập dữ liệu phân quyền cũ.
    with sessions.begin() as db:
        if invalid_case == "multiple_roles":
            warehouse_role = db.scalar(
                select(Role).where(
                    Role.role_name == "WAREHOUSE_STAFF"
                )
            )

            assert warehouse_role is not None

            db.add(
                UserRole(
                    user_id=staff_id,
                    role_id=warehouse_role.role_id,
                )
            )

        elif invalid_case == "multiple_branches":
            db.add(
                UserBranchAccess(
                    user_id=staff_id,
                    branch_id=branches["second"],
                )
            )

    # Không được phép truy cập chi nhánh ban đầu.
    first_response = staff_branch_client.get(
        f"/branches/{branches['first']}",
        headers=staff["headers"],
    )

    assert first_response.status_code == 403, (
        first_response.text
    )

    # Không được phép truy cập chi nhánh thứ hai.
    second_response = staff_branch_client.get(
        f"/branches/{branches['second']}",
        headers=staff["headers"],
    )

    assert second_response.status_code == 403, (
        second_response.text
    )