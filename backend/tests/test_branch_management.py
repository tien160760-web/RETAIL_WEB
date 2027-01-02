"""Integration tests for UC26 - Branch Management."""

import os
import re
import secrets
import subprocess
import sys

from concurrent.futures import ThreadPoolExecutor
from decimal import Decimal
from pathlib import Path
from queue import Queue
from threading import Barrier, Event
from time import monotonic, sleep
from uuid import uuid4

import jwt
import pytest

from dotenv import dotenv_values
from fastapi import Depends, FastAPI
from fastapi.testclient import TestClient
from sqlalchemy import create_engine, event, func, select, text
from sqlalchemy.engine import make_url
from sqlalchemy.orm import sessionmaker
from sqlalchemy.pool import NullPool

from app.repositories.user_repository import UserRepository
from app.core.config import settings
from app.core.database import get_db
from app.core.dependencies import (
    require_branch_access,
    require_active_branch_access,
)
from app.core.security import (
    create_access_token,
    hash_password,
)
from app.main import app

from app.models.rbac import (
    Branch,
    Role,
    User,
    UserRole,
    UserBranchAccess,
)

from app.models.catalog import (
    Category,
    Product,
    ProductVariant,
    Supplier,
)

from app.models.inventory import (
    InventoryLevel,
    PurchaseOrder,
    PurchaseOrderItem,
    PurchaseReceipt,
    PurchaseReceiptItem,
    StockMovement,
)

from app.models.sales import (
    Order,
    OrderItem,
    OrderStatusHistory,
    Payment,
)

from app.repositories.branch_repository import BranchRepository
from app.schemas.branch_schema import (
    BranchCreateRequest,
    BranchUpdateRequest,
)
from app.services.branch_service import BranchService


BACKEND_DIR = Path(__file__).resolve().parents[1]

BRANCH_URL = "/api/v1/branches"
STAFF_URL = "/api/v1/staff"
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
        raise ValueError("UC26 integration tests require PostgreSQL")

    if base_url.drivername == "postgresql":
        base_url = base_url.set(
            drivername="postgresql+psycopg"
        )

    if base_url.drivername != "postgresql+psycopg":
        raise ValueError("Use the synchronous psycopg driver")

    schema = f"retail_uc26_test_{uuid4().hex}"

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
# 	UC26 - Branch fixtures
# ============================================================

@pytest.fixture
def branches(sessions):
    """Create two active branches and one inactive branch."""

    suffix = uuid4().hex[:12].upper()

    with sessions.begin() as db:
        records = [
            Branch(
                branch_code=f"UC26_HN_{suffix}",
                branch_name="UC26 Hanoi",
                address="Ha Noi",
                is_active=True,
            ),
            Branch(
                branch_code=f"UC26_HCM_{suffix}",
                branch_name="UC26 Ho Chi Minh",
                address="Ho Chi Minh",
                is_active=True,
            ),
            Branch(
                branch_code=f"UC26_OFF_{suffix}",
                branch_name="UC26 Inactive",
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
# 	UC26 - User fixtures
# ============================================================

@pytest.fixture
def admin(create_user):
    return create_user("ADMIN")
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
# 	UC26 - Additional fixtures
# ============================================================


@pytest.fixture
def branch_payload():
    """Generate a unique branch creation payload."""

    def build(**changes):
        suffix = uuid4().hex[:12].upper()

        payload = {
            "branch_code": f"UC26_{suffix}",
            "branch_name": f"Test Branch {suffix}",
            "address": "123 Nguyen Trai, Ha Noi",
            "phone": "0901234567",
            "is_active": True,
        }

        payload.update(changes)

        return payload

    return build


@pytest.fixture
def admin_client(client, admin):
    """Create an authenticated ADMIN client."""

    client.headers.update(admin["headers"])

    return client


@pytest.fixture
def manager(create_user, sessions, branches):
    """Create a manager assigned to the first branch."""

    employee = create_user("BRANCH_MANAGER")

    with sessions.begin() as db:
        db.add(
            UserBranchAccess(
                user_id=employee["user_id"],
                branch_id=branches["first"],
            )
        )

        user = db.get(User, employee["user_id"])

        employee["full_name"] = user.full_name
        employee["branch_id"] = branches["first"]

    return employee


@pytest.fixture
def assigned_manager(admin_client, manager, branches):
    """Assign a manager through the branch API."""

    response = admin_client.patch(
        f"{BRANCH_URL}/{branches['first']}",
        json={
            "manager_user_id": manager["user_id"],
        },
    )

    assert response.status_code == 200, response.text

    return manager


@pytest.fixture
def create_branch(admin_client, branch_payload):
    """Create a branch through the API."""

    def create(**changes):
        payload = branch_payload(**changes)

        response = admin_client.post(
            BRANCH_URL,
            json=payload,
        )

        assert response.status_code == 201, response.text

        return response.json()

    return create


# ============================================================
# Common assertion helpers
# ============================================================


def assert_api_error(response, status_code, error_code):
    """Verify the standard API error response."""

    assert response.status_code == status_code, response.text

    data = response.json()

    assert data["success"] is False
    assert data["error"]["code"] == error_code
    assert data["error"]["message"]


def get_branch_count(sessions):
    """Count committed branches."""

    with sessions() as db:
        return db.scalar(
            select(func.count()).select_from(Branch)
        )


def get_branch_snapshot(sessions, branch_id):
    """Read branch data using an independent session."""

    with sessions() as db:
        branch = db.get(Branch, branch_id)

        assert branch is not None

        return {
            "branch_id": branch.branch_id,
            "branch_code": branch.branch_code,
            "branch_name": branch.branch_name,
            "address": branch.address,
            "phone": branch.phone,
            "manager_user_id": branch.manager_user_id,
            "is_active": branch.is_active,
            "created_at": branch.created_at,
            "updated_at": branch.updated_at,
        }
        # ============================================================
# TC00 - Test environment verification
# ============================================================


def test_database_isolation(test_engine):
    with test_engine.connect() as connection:
        schema = connection.scalar(
            text("SELECT current_schema()")
        )

        revision = connection.scalar(
            text("SELECT version_num FROM alembic_version")
        )

    assert schema.startswith("retail_uc26_test_")
    assert revision == "013"


def test_required_roles_exist(sessions):
    with sessions() as db:
        roles = set(
            db.scalars(select(Role.role_name))
        )

    assert set(ROLES).issubset(roles)


def test_branch_fixtures(sessions, branches):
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


def test_manager_fixture(sessions, manager, branches):
    with sessions() as db:
        user = db.get(User, manager["user_id"])

        assert user is not None
        assert user.is_active is True

        roles = {
            assignment.role.role_name
            for assignment in user.user_roles
        }

        branch_ids = {
            access.branch_id
            for access in user.branch_accesses
        }

        assert roles == {"BRANCH_MANAGER"}
        assert branch_ids == {branches["first"]}

        branch = db.get(Branch, branches["first"])

        assert branch.manager_user_id is None

        # ============================================================
# TC01 - Authentication and RBAC
# ============================================================


@pytest.mark.parametrize(
    "actor_role",
    [
        "ANONYMOUS",
        "INVALID_TOKEN",
        "EXPIRED_TOKEN",
        "DISABLED_ADMIN",
        "CUSTOMER",
        "BRANCH_MANAGER",
        "WAREHOUSE_STAFF",
        "SALES_STAFF",
        "ADMIN",
    ],
)
@pytest.mark.parametrize(
    "operation",
    ["LIST", "DETAIL", "CREATE", "UPDATE"],
)
def test_branch_rbac_matrix(
    client,
    sessions,
    create_user,
    branches,
    branch_payload,
    actor_role,
    operation,
):
    branch_id = branches["first"]

    if actor_role == "ANONYMOUS":
        headers = {}
        expected_status = 401

    elif actor_role == "INVALID_TOKEN":
        headers = {
            "Authorization": "Bearer invalid-test-token"
        }
        expected_status = 401

    elif actor_role == "EXPIRED_TOKEN":
        actor = create_user("ADMIN")

        token = jwt.encode(
            {
                "sub": str(actor["user_id"]),
                "exp": 1,
            },
            settings.SECRET_KEY,
            algorithm="HS256",
        )

        headers = {
            "Authorization": f"Bearer {token}"
        }

        expected_status = 401

    elif actor_role == "DISABLED_ADMIN":
        actor = create_user("ADMIN")

        with sessions.begin() as db:
            user = db.get(User, actor["user_id"])
            user.is_active = False

        headers = actor["headers"]
        expected_status = 403

    else:
        actor = create_user(actor_role)
        headers = actor["headers"]

        if actor_role == "ADMIN":
            expected_status = (
                201 if operation == "CREATE" else 200
            )
        else:
            expected_status = 403

        if actor_role in STAFF_ROLES:
            with sessions.begin() as db:
                db.add(
                    UserBranchAccess(
                        user_id=actor["user_id"],
                        branch_id=branch_id,
                    )
                )

    payload = branch_payload()

    original = get_branch_snapshot(
        sessions,
        branch_id,
    )

    count_before = get_branch_count(sessions)

    updated_name = f"Updated {uuid4().hex[:12]}"

    if operation == "LIST":
        response = client.get(
            BRANCH_URL,
            headers=headers,
        )

    elif operation == "DETAIL":
        response = client.get(
            f"{BRANCH_URL}/{branch_id}",
            headers=headers,
        )

    elif operation == "CREATE":
        response = client.post(
            BRANCH_URL,
            headers=headers,
            json=payload,
        )

    else:
        response = client.patch(
            f"{BRANCH_URL}/{branch_id}",
            headers=headers,
            json={"branch_name": updated_name},
        )

    assert response.status_code == expected_status, response.text

    data = response.json()

    if expected_status in (401, 403):
        assert_api_error(
            response,
            expected_status,
            f"HTTP_{expected_status}",
        )

        assert "items" not in data
        assert "branch_id" not in data
        assert "manager_name" not in data

        assert get_branch_count(sessions) == count_before

        assert get_branch_snapshot(
            sessions,
            branch_id,
        ) == original

        if operation == "CREATE":
            with sessions() as db:
                existing = db.scalar(
                    select(Branch).where(
                        Branch.branch_code
                        == payload["branch_code"]
                    )
                )

                assert existing is None

        return

    if operation == "LIST":
        assert isinstance(data["items"], list)
        assert data["total"] == count_before
        assert data["page"] == 1
        assert data["page_size"] == 20

    elif operation == "DETAIL":
        assert data["branch_id"] == branch_id
        assert data["branch_name"] == original["branch_name"]

    elif operation == "CREATE":
        assert data["branch_code"] == payload["branch_code"]
        assert get_branch_count(sessions) == count_before + 1

    else:
        assert data["branch_name"] == updated_name

        updated = get_branch_snapshot(
            sessions,
            branch_id,
        )

        assert updated["branch_name"] == updated_name
        # ============================================================
# TC02 - Create branch
# ============================================================


def test_create_branch_success(
    admin_client,
    sessions,
    branch_payload,
):
    payload = branch_payload()

    response = admin_client.post(
        BRANCH_URL,
        json=payload,
    )

    assert response.status_code == 201, response.text

    data = response.json()

    assert data["branch_id"] > 0
    assert data["branch_code"] == payload["branch_code"]
    assert data["branch_name"] == payload["branch_name"]
    assert data["address"] == payload["address"]
    assert data["phone"] == payload["phone"]
    assert data["is_active"] is True
    assert data["manager_user_id"] is None
    assert data["manager_name"] is None
    assert data["created_at"]
    assert data["updated_at"]

    stored = get_branch_snapshot(
        sessions,
        data["branch_id"],
    )

    for field in payload:
        assert stored[field] == payload[field]


def test_create_branch_minimal(
    admin_client,
    branch_payload,
):
    payload = branch_payload()

    payload.pop("phone")
    payload.pop("is_active")

    response = admin_client.post(
        BRANCH_URL,
        json=payload,
    )

    assert response.status_code == 201, response.text

    data = response.json()

    assert data["phone"] is None
    assert data["is_active"] is True
    assert data["manager_user_id"] is None


def test_create_branch_normalization(
    admin_client,
    branch_payload,
):
    code = f"hn_{uuid4().hex[:12]}"

    payload = branch_payload(
        branch_code=f"  {code}  ",
        branch_name="  Ha Noi Branch  ",
        address="  Ha Noi  ",
        phone="  0901234567  ",
    )

    response = admin_client.post(
        BRANCH_URL,
        json=payload,
    )

    assert response.status_code == 201, response.text

    data = response.json()

    assert data["branch_code"] == code.upper()
    assert data["branch_name"] == "Ha Noi Branch"
    assert data["address"] == "Ha Noi"
    assert data["phone"] == "0901234567"


@pytest.mark.parametrize("is_active", [True, False])
def test_create_duplicate_branch_code(
    admin_client,
    create_branch,
    branch_payload,
    sessions,
    is_active,
):
    existing = create_branch(
        is_active=is_active,
    )

    count_before = get_branch_count(sessions)

    payload = branch_payload(
        branch_code=existing["branch_code"].lower(),
    )

    response = admin_client.post(
        BRANCH_URL,
        json=payload,
    )

    assert_api_error(
        response,
        409,
        "BRANCH_CODE_ALREADY_EXISTS",
    )

    assert get_branch_count(sessions) == count_before


@pytest.mark.parametrize(
    "missing_field",
    [
        "branch_code",
        "branch_name",
        "address",
    ],
)
def test_create_branch_missing_fields(
    admin_client,
    branch_payload,
    sessions,
    missing_field,
):
    payload = branch_payload()
    payload.pop(missing_field)

    count_before = get_branch_count(sessions)

    response = admin_client.post(
        BRANCH_URL,
        json=payload,
    )

    assert_api_error(
        response,
        422,
        "VALIDATION_ERROR",
    )

    assert get_branch_count(sessions) == count_before


@pytest.mark.parametrize(
    "changes",
    [
        {"branch_code": ""},
        {"branch_code": "   "},
        {"branch_code": None},
        {"branch_code": "HN@01"},
        {"branch_code": "HN 01"},
        {"branch_code": "A" * 51},
        {"branch_name": ""},
        {"branch_name": "   "},
        {"branch_name": None},
        {"branch_name": "A" * 256},
        {"address": ""},
        {"address": "   "},
        {"address": None},
        {"phone": ""},
        {"phone": "abc123"},
        {"phone": "++84912345678"},
        {"phone": "1" * 21},
        {"is_active": "true"},
        {"is_active": 1},
        {"is_active": None},
        {"branch_id": 123},
        {"manager_user_id": 123},
        {"manager_name": "Invalid"},
        {"created_at": "2026-12-25"},
        {"unexpected_field": "Invalid"},
    ],
)
def test_create_branch_validation(
    admin_client,
    branch_payload,
    sessions,
    changes,
):
    payload = branch_payload(**changes)

    count_before = get_branch_count(sessions)

    response = admin_client.post(
        BRANCH_URL,
        json=payload,
    )

    assert_api_error(
        response,
        422,
        "VALIDATION_ERROR",
    )

    assert get_branch_count(sessions) == count_before


@pytest.mark.parametrize(
    "phone",
    [
        None,
        "0901234567",
        "+84901234567",
        "02438234567",
    ],
)
def test_create_branch_valid_phone(
    admin_client,
    branch_payload,
    phone,
):
    response = admin_client.post(
        BRANCH_URL,
        json=branch_payload(phone=phone),
    )

    assert response.status_code == 201, response.text
    assert response.json()["phone"] == phone
    # ============================================================
# TC03 - Branch list, search, filter and pagination
# ============================================================


@pytest.fixture
def branch_list_data(create_branch):
    keyword = f"LIST{uuid4().hex[:10].upper()}"

    records = []

    for index in range(7):
        branch = create_branch(
            branch_code=f"{keyword}_{index}",
            branch_name=f"{keyword} Branch {index}",
            address=f"{keyword} Address {index}",
            phone=f"090000000{index}",
            is_active=index % 2 == 0,
        )

        records.append(branch)

    return {
        "keyword": keyword,
        "records": records,
    }


@pytest.mark.parametrize(
    "field",
    [
        "branch_code",
        "branch_name",
        "address",
        "phone",
    ],
)
def test_branch_search(
    admin_client,
    create_branch,
    field,
):
    suffix = uuid4().hex[:12].upper()

    payload = {
        "branch_code": f"CODE_{suffix}",
        "branch_name": f"Name_{suffix}",
        "address": f"Address_{suffix}",
        "phone": f"09{uuid4().int % 100000000:08d}",
    }

    branch = create_branch(**payload)

    response = admin_client.get(
        BRANCH_URL,
        params={
            "search": payload[field].lower(),
            "page_size": 100,
        },
    )

    assert response.status_code == 200, response.text

    data = response.json()

    ids = {
        item["branch_id"]
        for item in data["items"]
    }

    assert branch["branch_id"] in ids


def test_branch_search_no_result(admin_client):
    response = admin_client.get(
        BRANCH_URL,
        params={"search": uuid4().hex},
    )

    assert response.status_code == 200, response.text

    data = response.json()

    assert data["items"] == []
    assert data["total"] == 0


def test_branch_blank_search(admin_client):
    normal = admin_client.get(BRANCH_URL)

    blank = admin_client.get(
        BRANCH_URL,
        params={"search": "   "},
    )

    assert normal.status_code == 200
    assert blank.status_code == 200
    assert normal.json() == blank.json()


@pytest.mark.parametrize(
    "is_active, expected_total",
    [
        (True, 4),
        (False, 3),
    ],
)
def test_branch_filter_status(
    admin_client,
    branch_list_data,
    is_active,
    expected_total,
):
    response = admin_client.get(
        BRANCH_URL,
        params={
            "search": branch_list_data["keyword"],
            "is_active": is_active,
        },
    )

    assert response.status_code == 200, response.text

    data = response.json()

    assert data["total"] == expected_total
    assert len(data["items"]) == expected_total

    for item in data["items"]:
        assert item["is_active"] is is_active


def test_branch_pagination(
    admin_client,
    branch_list_data,
):
    collected_ids = []

    for page, expected_size in [
        (1, 3),
        (2, 3),
        (3, 1),
        (4, 0),
    ]:
        response = admin_client.get(
            BRANCH_URL,
            params={
                "search": branch_list_data["keyword"],
                "page": page,
                "page_size": 3,
            },
        )

        assert response.status_code == 200, response.text

        data = response.json()

        assert data["total"] == 7
        assert data["page"] == page
        assert data["page_size"] == 3
        assert len(data["items"]) == expected_size

        collected_ids.extend(
            item["branch_id"]
            for item in data["items"]
        )

    expected_ids = sorted(
        [
            item["branch_id"]
            for item in branch_list_data["records"]
        ],
        reverse=True,
    )

    assert collected_ids == expected_ids
    assert len(set(collected_ids)) == 7


def test_branch_combined_filters(
    admin_client,
    branch_list_data,
):
    response = admin_client.get(
        BRANCH_URL,
        params={
            "search": branch_list_data["keyword"],
            "is_active": True,
            "page": 2,
            "page_size": 2,
        },
    )

    assert response.status_code == 200, response.text

    data = response.json()

    assert data["total"] == 4
    assert len(data["items"]) == 2

    expected = sorted(
        [
            item["branch_id"]
            for item in branch_list_data["records"]
            if item["is_active"]
        ],
        reverse=True,
    )

    assert [
        item["branch_id"]
        for item in data["items"]
    ] == expected[2:4]


@pytest.mark.parametrize(
    "params",
    [
        {"page": 0},
        {"page": -1},
        {"page": "abc"},
        {"page": 2147483648},
        {"page_size": 0},
        {"page_size": -1},
        {"page_size": 101},
        {"page_size": "abc"},
        {"search": "A" * 256},
        {"is_active": "invalid"},
    ],
)
def test_branch_invalid_query(admin_client, params):
    response = admin_client.get(
        BRANCH_URL,
        params=params,
    )

    assert_api_error(
        response,
        422,
        "VALIDATION_ERROR",
    )
    # ============================================================
# TC04 - Branch detail
# ============================================================


@pytest.mark.parametrize(
    "branch_key",
    ["first", "second", "inactive"],
)
def test_get_branch_detail(
    admin_client,
    sessions,
    branches,
    branch_key,
):
    branch_id = branches[branch_key]

    response = admin_client.get(
        f"{BRANCH_URL}/{branch_id}"
    )

    assert response.status_code == 200, response.text

    data = response.json()

    stored = get_branch_snapshot(
        sessions,
        branch_id,
    )

    for field in [
        "branch_id",
        "branch_code",
        "branch_name",
        "address",
        "phone",
        "manager_user_id",
        "is_active",
    ]:
        assert data[field] == stored[field]

    assert data["manager_name"] is None
    assert data["created_at"]
    assert data["updated_at"]

    assert "password" not in data
    assert "password_hash" not in data
    assert "email" not in data


def test_get_branch_with_manager(
    admin_client,
    assigned_manager,
    branches,
):
    response = admin_client.get(
        f"{BRANCH_URL}/{branches['first']}"
    )

    assert response.status_code == 200, response.text

    data = response.json()

    assert data["manager_user_id"] == assigned_manager["user_id"]
    assert data["manager_name"] == assigned_manager["full_name"]


def test_get_nonexistent_branch(admin_client):
    response = admin_client.get(
        f"{BRANCH_URL}/2147483647"
    )

    assert_api_error(
        response,
        404,
        "BRANCH_NOT_FOUND",
    )


@pytest.mark.parametrize(
    "branch_id",
    [0, -1, "abc", 2147483648],
)
def test_get_invalid_branch_id(
    admin_client,
    branch_id,
):
    response = admin_client.get(
        f"{BRANCH_URL}/{branch_id}"
    )

    assert_api_error(
        response,
        422,
        "VALIDATION_ERROR",
    )
    # ============================================================
# TC05 - Update branch
# ============================================================


def test_update_branch_success(
    admin_client,
    sessions,
    branches,
):
    branch_id = branches["first"]

    changes = {
        "branch_code": f"UP_{uuid4().hex[:12]}",
        "branch_name": "Updated Branch",
        "address": "456 Nguyen Trai",
        "phone": "0987654321",
    }

    response = admin_client.patch(
        f"{BRANCH_URL}/{branch_id}",
        json=changes,
    )

    assert response.status_code == 200, response.text

    data = response.json()

    changes["branch_code"] = changes["branch_code"].upper()

    stored = get_branch_snapshot(
        sessions,
        branch_id,
    )

    for field, value in changes.items():
        assert data[field] == value
        assert stored[field] == value


def test_update_branch_partial(
    admin_client,
    sessions,
    branches,
):
    branch_id = branches["first"]

    before = get_branch_snapshot(
        sessions,
        branch_id,
    )

    response = admin_client.patch(
        f"{BRANCH_URL}/{branch_id}",
        json={"branch_name": "Only Name Changed"},
    )

    assert response.status_code == 200, response.text

    after = get_branch_snapshot(
        sessions,
        branch_id,
    )

    assert after["branch_name"] == "Only Name Changed"

    for field in [
        "branch_code",
        "address",
        "phone",
        "manager_user_id",
        "is_active",
        "created_at",
    ]:
        assert after[field] == before[field]


def test_update_branch_same_code(
    admin_client,
    create_branch,
):
    branch = create_branch()

    response = admin_client.patch(
        f"{BRANCH_URL}/{branch['branch_id']}",
        json={
            "branch_code": branch["branch_code"].lower(),
        },
    )

    assert response.status_code == 200, response.text

    assert response.json()["branch_code"] == branch["branch_code"]


def test_update_branch_duplicate_code(
    admin_client,
    sessions,
    branches,
):
    first = get_branch_snapshot(
        sessions,
        branches["first"],
    )

    second = get_branch_snapshot(
        sessions,
        branches["second"],
    )

    response = admin_client.patch(
        f"{BRANCH_URL}/{branches['first']}",
        json={
            "branch_code": second["branch_code"],
            "branch_name": "Must Not Be Saved",
        },
    )

    assert_api_error(
        response,
        409,
        "BRANCH_CODE_ALREADY_EXISTS",
    )

    assert get_branch_snapshot(
        sessions,
        branches["first"],
    ) == first


def test_update_branch_clear_phone(
    admin_client,
    sessions,
    create_branch,
):
    branch = create_branch()

    branch_id = branch["branch_id"]

    response = admin_client.patch(
        f"{BRANCH_URL}/{branch_id}",
        json={"phone": None},
    )

    assert response.status_code == 200, response.text
    assert response.json()["phone"] is None

    stored = get_branch_snapshot(sessions, branch_id)

    assert stored["phone"] is None


@pytest.mark.parametrize(
    "changes",
    [
        {},
        {"branch_code": None},
        {"branch_code": ""},
        {"branch_code": "HN@01"},
        {"branch_code": "A" * 51},
        {"branch_name": None},
        {"branch_name": "   "},
        {"branch_name": "A" * 256},
        {"address": None},
        {"address": "   "},
        {"phone": "abc"},
        {"phone": "1" * 21},
        {"is_active": None},
        {"is_active": "false"},
        {"is_active": 0},
        {"manager_user_id": 0},
        {"manager_user_id": -1},
        {"manager_user_id": True},
        {"manager_user_id": "1"},
        {"branch_id": 123},
        {"manager_name": "Invalid"},
        {"unknown_field": "Invalid"},
    ],
)
def test_update_branch_validation(
    admin_client,
    sessions,
    branches,
    changes,
):
    branch_id = branches["first"]

    before = get_branch_snapshot(sessions, branch_id)

    response = admin_client.patch(
        f"{BRANCH_URL}/{branch_id}",
        json=changes,
    )

    assert_api_error(
        response,
        422,
        "VALIDATION_ERROR",
    )

    assert get_branch_snapshot(
        sessions,
        branch_id,
    ) == before


def test_update_nonexistent_branch(admin_client):
    response = admin_client.patch(
        f"{BRANCH_URL}/2147483647",
        json={"branch_name": "Missing Branch"},
    )

    assert_api_error(
        response,
        404,
        "BRANCH_NOT_FOUND",
    )
    # ============================================================
# TC06 - Branch manager assignment
# ============================================================


def test_assign_branch_manager(
    admin_client,
    sessions,
    manager,
    branches,
):
    branch_id = branches["first"]

    response = admin_client.patch(
        f"{BRANCH_URL}/{branch_id}",
        json={
            "manager_user_id": manager["user_id"],
        },
    )

    assert response.status_code == 200, response.text

    data = response.json()

    assert data["manager_user_id"] == manager["user_id"]
    assert data["manager_name"] == manager["full_name"]

    stored = get_branch_snapshot(
        sessions,
        branch_id,
    )

    assert stored["manager_user_id"] == manager["user_id"]


def test_remove_branch_manager(
    admin_client,
    sessions,
    assigned_manager,
    branches,
):
    branch_id = branches["first"]

    response = admin_client.patch(
        f"{BRANCH_URL}/{branch_id}",
        json={"manager_user_id": None},
    )

    assert response.status_code == 200, response.text

    data = response.json()

    assert data["manager_user_id"] is None
    assert data["manager_name"] is None

    stored = get_branch_snapshot(sessions, branch_id)

    assert stored["manager_user_id"] is None

    # Removing manager must preserve staff access.
    with sessions() as db:
        user = db.get(User, assigned_manager["user_id"])

        assert {
            item.branch_id
            for item in user.branch_accesses
        } == {branch_id}


def test_assign_nonexistent_manager(
    admin_client,
    branches,
):
    response = admin_client.patch(
        f"{BRANCH_URL}/{branches['first']}",
        json={"manager_user_id": 2147483647},
    )

    assert_api_error(
        response,
        422,
        "INVALID_BRANCH_MANAGER",
    )


@pytest.mark.parametrize(
    "role",
    [
        "ADMIN",
        "CUSTOMER",
        "WAREHOUSE_STAFF",
        "SALES_STAFF",
    ],
)
def test_assign_invalid_manager_role(
    admin_client,
    create_user,
    sessions,
    branches,
    role,
):
    user = create_user(role)

    if role in STAFF_ROLES:
        with sessions.begin() as db:
            db.add(
                UserBranchAccess(
                    user_id=user["user_id"],
                    branch_id=branches["first"],
                )
            )

    response = admin_client.patch(
        f"{BRANCH_URL}/{branches['first']}",
        json={
            "manager_user_id": user["user_id"],
        },
    )

    assert_api_error(
        response,
        422,
        "INVALID_BRANCH_MANAGER",
    )


def test_assign_disabled_manager(
    admin_client,
    manager,
    sessions,
    branches,
):
    with sessions.begin() as db:
        user = db.get(User, manager["user_id"])
        user.is_active = False

    response = admin_client.patch(
        f"{BRANCH_URL}/{branches['first']}",
        json={
            "manager_user_id": manager["user_id"],
        },
    )

    assert_api_error(
        response,
        422,
        "INVALID_BRANCH_MANAGER",
    )


def test_assign_manager_wrong_branch(
    admin_client,
    manager,
    branches,
):
    response = admin_client.patch(
        f"{BRANCH_URL}/{branches['second']}",
        json={
            "manager_user_id": manager["user_id"],
        },
    )

    assert_api_error(
        response,
        422,
        "MANAGER_BRANCH_MISMATCH",
    )


def test_manager_already_assigned(
    admin_client,
    assigned_manager,
    branches,
    sessions,
):
    response = admin_client.patch(
        f"{BRANCH_URL}/{branches['second']}",
        json={
            "manager_user_id": assigned_manager["user_id"],
        },
    )

    assert_api_error(
        response,
        409,
        "MANAGER_ALREADY_ASSIGNED",
    )

    second = get_branch_snapshot(
        sessions,
        branches["second"],
    )

    assert second["manager_user_id"] is None


def test_reassign_same_manager(
    admin_client,
    assigned_manager,
    branches,
):
    response = admin_client.patch(
        f"{BRANCH_URL}/{branches['first']}",
        json={
            "manager_user_id": assigned_manager["user_id"],
        },
    )

    assert response.status_code == 200, response.text


def test_manager_multiple_branch_access(
    admin_client,
    manager,
    sessions,
    branches,
):
    with sessions.begin() as db:
        db.add(
            UserBranchAccess(
                user_id=manager["user_id"],
                branch_id=branches["second"],
            )
        )

    response = admin_client.patch(
        f"{BRANCH_URL}/{branches['first']}",
        json={
            "manager_user_id": manager["user_id"],
        },
    )

    assert_api_error(
        response,
        422,
        "MANAGER_BRANCH_MISMATCH",
    )


def test_manager_multiple_roles(
    admin_client,
    manager,
    sessions,
    branches,
):
    with sessions.begin() as db:
        role = db.scalar(
            select(Role).where(
                Role.role_name == "SALES_STAFF"
            )
        )

        db.add(
            UserRole(
                user_id=manager["user_id"],
                role_id=role.role_id,
            )
        )

    response = admin_client.patch(
        f"{BRANCH_URL}/{branches['first']}",
        json={
            "manager_user_id": manager["user_id"],
        },
    )

    assert_api_error(
        response,
        422,
        "INVALID_BRANCH_MANAGER",
    )
    # ============================================================
# TC07 - Branch status and operational access
# ============================================================


@pytest.fixture
def branch_access_client(sessions):
    branch_app = FastAPI()

    def override_db():
        with sessions() as db:
            yield db

    @branch_app.get("/history/{branch_id}")
    def history_probe(
        user=Depends(require_branch_access),
    ):
        return {"user_id": user.user_id}

    @branch_app.get("/operation/{branch_id}")
    def operation_probe(
        user=Depends(require_active_branch_access),
    ):
        return {"user_id": user.user_id}

    branch_app.dependency_overrides[get_db] = override_db

    with TestClient(
        branch_app,
        raise_server_exceptions=True,
    ) as test_client:
        yield test_client


def test_disable_and_enable_branch(
    admin_client,
    sessions,
    assigned_manager,
    branches,
):
    branch_id = branches["first"]

    before = get_branch_snapshot(
        sessions,
        branch_id,
    )

    for active in [False, True]:
        response = admin_client.patch(
            f"{BRANCH_URL}/{branch_id}",
            json={"is_active": active},
        )

        assert response.status_code == 200, response.text
        assert response.json()["is_active"] is active

        stored = get_branch_snapshot(
            sessions,
            branch_id,
        )

        assert stored["is_active"] is active

        for field in [
            "branch_id",
            "branch_code",
            "branch_name",
            "address",
            "phone",
            "manager_user_id",
            "created_at",
        ]:
            assert stored[field] == before[field]

        with sessions() as db:
            user = db.get(
                User,
                assigned_manager["user_id"],
            )

            assert user.is_active is True

            assert {
                item.branch_id
                for item in user.branch_accesses
            } == {branch_id}


def test_branch_access_after_deactivation(
    admin_client,
    branch_access_client,
    manager,
    branches,
):
    branch_id = branches["first"]

    headers = manager["headers"]

    operation_url = f"/operation/{branch_id}"
    history_url = f"/history/{branch_id}"

    # Initially allowed.
    response = branch_access_client.get(
        operation_url,
        headers=headers,
    )

    assert response.status_code == 200

    # Disable branch.
    response = admin_client.patch(
        f"{BRANCH_URL}/{branch_id}",
        json={"is_active": False},
    )

    assert response.status_code == 200

    # Existing token must not allow new operations.
    blocked = branch_access_client.get(
        operation_url,
        headers=headers,
    )

    assert blocked.status_code == 403

    # Historical access remains available.
    history = branch_access_client.get(
        history_url,
        headers=headers,
    )

    assert history.status_code == 200

    # ADMIN can still view the inactive branch.
    detail = admin_client.get(
        f"{BRANCH_URL}/{branch_id}"
    )

    assert detail.status_code == 200
    assert detail.json()["is_active"] is False

    # Reactivate branch.
    response = admin_client.patch(
        f"{BRANCH_URL}/{branch_id}",
        json={"is_active": True},
    )

    assert response.status_code == 200

    restored = branch_access_client.get(
        operation_url,
        headers=headers,
    )

    assert restored.status_code == 200


def test_operation_wrong_branch(
    branch_access_client,
    manager,
    branches,
):
    response = branch_access_client.get(
        f"/operation/{branches['second']}",
        headers=manager["headers"],
    )

    assert response.status_code == 403


def test_operation_nonexistent_branch(
    branch_access_client,
    admin,
):
    response = branch_access_client.get(
        "/operation/2147483647",
        headers=admin["headers"],
    )

    assert response.status_code == 404


def test_admin_operation_inactive_branch(
    branch_access_client,
    admin,
    branches,
):
    response = branch_access_client.get(
        f"/operation/{branches['inactive']}",
        headers=admin["headers"],
    )

    assert response.status_code == 403


# ============================================================
# TC08 - Staff and branch integration
# ============================================================


def test_block_disable_assigned_manager(
    admin_client,
    assigned_manager,
    sessions,
    branches,
):
    user_id = assigned_manager["user_id"]

    response = admin_client.patch(
        f"{STAFF_URL}/{user_id}",
        json={
            "full_name": "Must Not Be Saved",
            "is_active": False,
        },
    )

    assert_api_error(
        response,
        409,
        "STAFF_IS_BRANCH_MANAGER",
    )

    with sessions() as db:
        user = db.get(User, user_id)
        branch = db.get(Branch, branches["first"])

        assert user.is_active is True
        assert user.full_name == assigned_manager["full_name"]
        assert branch.manager_user_id == user_id


@pytest.mark.parametrize(
    "new_role, branch_key",
    [
        ("SALES_STAFF", "first"),
        ("WAREHOUSE_STAFF", "first"),
        ("BRANCH_MANAGER", "second"),
        ("SALES_STAFF", "second"),
    ],
)
def test_block_manager_access_change(
    admin_client,
    assigned_manager,
    sessions,
    branches,
    new_role,
    branch_key,
):
    user_id = assigned_manager["user_id"]

    response = admin_client.put(
        f"{STAFF_URL}/{user_id}/access",
        json={
            "roles": [new_role],
            "branch_ids": [branches[branch_key]],
        },
    )

    assert_api_error(
        response,
        409,
        "STAFF_IS_BRANCH_MANAGER",
    )

    with sessions() as db:
        user = db.get(User, user_id)
        branch = db.get(Branch, branches["first"])

        roles = {
            item.role.role_name
            for item in user.user_roles
        }

        branch_ids = {
            item.branch_id
            for item in user.branch_accesses
        }

        assert roles == {"BRANCH_MANAGER"}
        assert branch_ids == {branches["first"]}
        assert branch.manager_user_id == user_id


def test_allow_same_manager_access(
    admin_client,
    assigned_manager,
    branches,
):
    user_id = assigned_manager["user_id"]

    response = admin_client.put(
        f"{STAFF_URL}/{user_id}/access",
        json={
            "roles": ["BRANCH_MANAGER"],
            "branch_ids": [branches["first"]],
        },
    )

    assert response.status_code == 200, response.text

    data = response.json()

    assert data["roles"] == ["BRANCH_MANAGER"]
    assert data["branch_ids"] == [branches["first"]]


def test_allow_manager_profile_update(
    admin_client,
    assigned_manager,
    branches,
):
    user_id = assigned_manager["user_id"]

    response = admin_client.patch(
        f"{STAFF_URL}/{user_id}",
        json={
            "full_name": "Updated Manager Name",
            "phone": "0987654321",
        },
    )

    assert response.status_code == 200, response.text

    detail = admin_client.get(
        f"{BRANCH_URL}/{branches['first']}"
    )

    assert detail.status_code == 200

    assert detail.json()["manager_name"] == (
        "Updated Manager Name"
    )


@pytest.mark.parametrize(
    "operation",
    ["DISABLE", "CHANGE_ROLE", "TRANSFER"],
)
def test_allow_changes_after_manager_removal(
    admin_client,
    assigned_manager,
    branches,
    sessions,
    operation,
):
    user_id = assigned_manager["user_id"]

    removal = admin_client.patch(
        f"{BRANCH_URL}/{branches['first']}",
        json={"manager_user_id": None},
    )

    assert removal.status_code == 200, removal.text

    if operation == "DISABLE":
        response = admin_client.patch(
            f"{STAFF_URL}/{user_id}",
            json={"is_active": False},
        )

    elif operation == "CHANGE_ROLE":
        response = admin_client.put(
            f"{STAFF_URL}/{user_id}/access",
            json={
                "roles": ["SALES_STAFF"],
                "branch_ids": [branches["first"]],
            },
        )

    else:
        response = admin_client.put(
            f"{STAFF_URL}/{user_id}/access",
            json={
                "roles": ["BRANCH_MANAGER"],
                "branch_ids": [branches["second"]],
            },
        )

    assert response.status_code == 200, response.text

    with sessions() as db:
        branch = db.get(Branch, branches["first"])
        user = db.get(User, user_id)

        assert branch.manager_user_id is None

        if operation == "DISABLE":
            assert user.is_active is False

        elif operation == "CHANGE_ROLE":
            assert {
                item.role.role_name
                for item in user.user_roles
            } == {"SALES_STAFF"}

        else:
            assert {
                item.branch_id
                for item in user.branch_accesses
            } == {branches["second"]}


def test_reject_staff_inactive_branch(
    admin_client,
    create_user,
    branches,
):
    staff = create_user("SALES_STAFF")

    response = admin_client.put(
        f"{STAFF_URL}/{staff['user_id']}/access",
        json={
            "roles": ["SALES_STAFF"],
            "branch_ids": [branches["inactive"]],
        },
    )

    assert_api_error(
        response,
        400,
        "INVALID_BRANCH",
    )
    # ============================================================
# TC09 - Transaction and rollback
# ============================================================


def test_branch_rollback_create(
    sessions,
    branch_payload,
    monkeypatch,
):
    payload = branch_payload()

    count_before = get_branch_count(sessions)

    created = {}

    with sessions() as db:
        def fail_commit():
            db.flush()

            branch = db.scalar(
                select(Branch).where(
                    Branch.branch_code
                    == payload["branch_code"]
                )
            )

            assert branch is not None

            created["branch_id"] = branch.branch_id

            raise RuntimeError(
                "Injected branch create failure"
            )

        with monkeypatch.context() as patch:
            patch.setattr(db, "commit", fail_commit)

            with pytest.raises(
                RuntimeError,
                match="Injected branch create failure",
            ):
                BranchService(db).create_branch(
                    BranchCreateRequest(**payload)
                )

        assert "branch_id" in created
        assert not db.in_transaction()

    with sessions() as db:
        assert db.get(
            Branch,
            created["branch_id"],
        ) is None

    assert get_branch_count(sessions) == count_before


def test_branch_rollback_update(
    sessions,
    branches,
    monkeypatch,
):
    branch_id = branches["first"]

    before = get_branch_snapshot(
        sessions,
        branch_id,
    )

    with sessions() as db:
        def fail_commit():
            db.flush()

            branch = db.get(Branch, branch_id)

            assert branch.branch_name == "Rollback Branch"
            assert branch.is_active is False

            raise RuntimeError(
                "Injected branch update failure"
            )

        with monkeypatch.context() as patch:
            patch.setattr(db, "commit", fail_commit)

            with pytest.raises(
                RuntimeError,
                match="Injected branch update failure",
            ):
                BranchService(db).update_branch(
                    branch_id,
                    BranchUpdateRequest(
                        branch_name="Rollback Branch",
                        is_active=False,
                    ),
                )

        assert not db.in_transaction()

    after = get_branch_snapshot(
        sessions,
        branch_id,
    )

    assert after == before


def test_branch_rollback_manager_assignment(
    sessions,
    branches,
    manager,
    monkeypatch,
):
    branch_id = branches["first"]

    before = get_branch_snapshot(
        sessions,
        branch_id,
    )

    with sessions() as db:
        def fail_commit():
            db.flush()

            branch = db.get(Branch, branch_id)

            assert branch.manager_user_id == manager["user_id"]

            raise RuntimeError(
                "Injected manager assignment failure"
            )

        with monkeypatch.context() as patch:
            patch.setattr(db, "commit", fail_commit)

            with pytest.raises(
                RuntimeError,
                match="Injected manager assignment failure",
            ):
                BranchService(db).update_branch(
                    branch_id,
                    BranchUpdateRequest(
                        manager_user_id=manager["user_id"],
                    ),
                )

        assert not db.in_transaction()

    after = get_branch_snapshot(
        sessions,
        branch_id,
    )

    assert after == before
    # ============================================================
# TC10 - Concurrency
# ============================================================


def test_concurrent_duplicate_branch_code(
    client,
    sessions,
    test_engine,
    admin,
    branch_payload,
):
    code = f"CONCURRENT_{uuid4().hex[:12].upper()}"

    payloads = [
        branch_payload(
            branch_code=code,
            branch_name="Concurrent Branch A",
        ),
        branch_payload(
            branch_code=code.lower(),
            branch_name="Concurrent Branch B",
        ),
    ]

    count_before = get_branch_count(sessions)

    barrier = Barrier(2, timeout=30)

    insert_connections = []

    def synchronize_insert(mapper, connection, target):
        if connection.engine is not test_engine:
            return

        if target.branch_code != code:
            return

        insert_connections.append(connection)

        barrier.wait()

    def send_request(payload):
        request_client = TestClient(
            app,
            raise_server_exceptions=True,
        )

        try:
            return request_client.post(
                BRANCH_URL,
                headers=admin["headers"],
                json=payload,
            )

        finally:
            request_client.close()

    event.listen(
        Branch,
        "before_insert",
        synchronize_insert,
    )

    try:
        with ThreadPoolExecutor(max_workers=2) as executor:
            futures = [
                executor.submit(send_request, payload)
                for payload in payloads
            ]

            responses = [
                future.result(timeout=60)
                for future in futures
            ]

    finally:
        event.remove(
            Branch,
            "before_insert",
            synchronize_insert,
        )

    assert len(insert_connections) == 2
    assert insert_connections[0] is not insert_connections[1]

    statuses = sorted(
        response.status_code
        for response in responses
    )

    assert statuses == [201, 409]

    for response in responses:
        if response.status_code == 409:
            assert_api_error(
                response,
                409,
                "BRANCH_CODE_ALREADY_EXISTS",
            )

    with sessions() as db:
        records = list(
            db.scalars(
                select(Branch).where(
                    Branch.branch_code == code
                )
            )
        )

        assert len(records) == 1

        assert records[0].branch_name in {
            "Concurrent Branch A",
            "Concurrent Branch B",
        }

    assert get_branch_count(sessions) == count_before + 1

def test_concurrent_manager_assignment(
    client,
    sessions,
    admin,
    manager,
    branches,
    monkeypatch,
):
    barrier = Barrier(2, timeout=30)

    original = BranchRepository.get_manager_by_id

    def synchronized_get_manager(
        repository,
        user_id,
        *,
        for_update=False,
    ):
        if (
            user_id == manager["user_id"]
            and for_update
        ):
            barrier.wait()

        return original(
            repository,
            user_id,
            for_update=for_update,
        )

    monkeypatch.setattr(
        BranchRepository,
        "get_manager_by_id",
        synchronized_get_manager,
    )

    def assign(branch_id):
        request_client = TestClient(
            app,
            raise_server_exceptions=True,
        )

        try:
            return request_client.patch(
                f"{BRANCH_URL}/{branch_id}",
                headers=admin["headers"],
                json={
                    "manager_user_id": manager["user_id"],
                },
            )

        finally:
            request_client.close()

    with ThreadPoolExecutor(max_workers=2) as executor:
        first_future = executor.submit(
            assign,
            branches["first"],
        )

        second_future = executor.submit(
            assign,
            branches["second"],
        )

        first_response = first_future.result(timeout=60)
        second_response = second_future.result(timeout=60)

    assert first_response.status_code == 200, first_response.text

    assert second_response.status_code in (409, 422)

    expected_code = (
        "MANAGER_ALREADY_ASSIGNED"
        if second_response.status_code == 409
        else "MANAGER_BRANCH_MISMATCH"
    )

    assert_api_error(
        second_response,
        second_response.status_code,
        expected_code,
    )

    with sessions() as db:
        assigned = list(
            db.scalars(
                select(Branch).where(
                    Branch.manager_user_id == manager["user_id"]
                )
            )
        )

        assert len(assigned) == 1
        assert assigned[0].branch_id == branches["first"]

def test_concurrent_assign_and_disable_manager(
    client,
    sessions,
    admin,
    manager,
    branches,
    monkeypatch,
):
    barrier = Barrier(2, timeout=30)

    user_id = manager["user_id"]
    branch_id = branches["first"]

    original_manager = BranchRepository.get_manager_by_id
    original_staff = UserRepository.lock_by_id

    def synchronized_manager(
        repository,
        user_id,
        *,
        for_update=False,
    ):
        if user_id == manager["user_id"] and for_update:
            barrier.wait()

        return original_manager(
            repository,
            user_id,
            for_update=for_update,
        )

    def synchronized_staff(repository, target_user_id):
        if target_user_id == user_id:
            barrier.wait()

        return original_staff(
            repository,
            target_user_id,
        )

    monkeypatch.setattr(
        BranchRepository,
        "get_manager_by_id",
        synchronized_manager,
    )

    monkeypatch.setattr(
        UserRepository,
        "lock_by_id",
        synchronized_staff,
    )

    def send_patch(url, payload):
        request_client = TestClient(
            app,
            raise_server_exceptions=True,
        )

        try:
            return request_client.patch(
                url,
                headers=admin["headers"],
                json=payload,
            )

        finally:
            request_client.close()

    with ThreadPoolExecutor(max_workers=2) as executor:
        assign_future = executor.submit(
            send_patch,
            f"{BRANCH_URL}/{branch_id}",
            {"manager_user_id": user_id},
        )

        disable_future = executor.submit(
            send_patch,
            f"{STAFF_URL}/{user_id}",
            {"is_active": False},
        )

        assigned = assign_future.result(timeout=60)
        disabled = disable_future.result(timeout=60)

    with sessions() as db:
        user = db.get(User, user_id)
        branch = db.get(Branch, branch_id)

        if assigned.status_code == 200:
            assert_api_error(
                disabled,
                409,
                "STAFF_IS_BRANCH_MANAGER",
            )

            assert user.is_active is True
            assert branch.manager_user_id == user_id

        else:
            assert_api_error(
                assigned,
                422,
                "INVALID_BRANCH_MANAGER",
            )

            assert disabled.status_code == 200, disabled.text

            assert user.is_active is False
            assert branch.manager_user_id is None


# ============================================================
# TC10 - Additional concurrency helpers
# ============================================================


@pytest.fixture
def concurrent_admin_request(client, admin):
    """Send independent requests using the isolated test database."""

    def send(method, url, payload):
        request_client = TestClient(
            app,
            raise_server_exceptions=True,
        )

        try:
            return request_client.request(
                method,
                url,
                headers=admin["headers"],
                json=payload,
            )
        finally:
            request_client.close()

    return send


@pytest.fixture
def concurrent_staff_pair(
    create_user,
    sessions,
    branches,
):
    """Create two sales staff assigned to the second branch."""

    first = create_user("SALES_STAFF")
    second = create_user("SALES_STAFF")

    with sessions.begin() as db:
        db.add_all([
            UserBranchAccess(
                user_id=first["user_id"],
                branch_id=branches["second"],
            ),
            UserBranchAccess(
                user_id=second["user_id"],
                branch_id=branches["second"],
            ),
        ])

    return first, second


def assert_concurrent_staff_access(
    sessions,
    user_id,
    role_name,
    branch_id,
):
    """Verify committed staff access in an independent session."""

    with sessions() as db:
        user = db.get(User, user_id)

        assert user is not None
        assert user.is_active is True

        roles = {
            assignment.role.role_name
            for assignment in user.user_roles
        }

        branch_ids = {
            access.branch_id
            for access in user.branch_accesses
        }

        assert roles == {role_name}
        assert branch_ids == {branch_id}

        assert len(user.user_roles) == 1
        assert len(user.branch_accesses) == 1


def run_blocking_requests(
    monkeypatch,
    request_sender,
    holder_method,
    waiter_method,
    holder_request,
    waiter_request,
):
    """Verify that one PostgreSQL transaction blocks another."""

    holder_class, holder_name = holder_method
    waiter_class, waiter_name = waiter_method

    original_holder = getattr(
        holder_class,
        holder_name,
    )

    original_waiter = getattr(
        waiter_class,
        waiter_name,
    )

    holder_ready = Event()
    waiter_pid_queue = Queue()
    lock_observed = Event()

    def synchronized_holder(repository, *args, **kwargs):
        result = original_holder(
            repository,
            *args,
            **kwargs,
        )

        # The first transaction has acquired its row lock.
        holder_ready.set()

        waiter_pid = waiter_pid_queue.get(timeout=15)

        deadline = monotonic() + 5

        while monotonic() < deadline:
            is_blocking = repository.db.scalar(
                text(
                    "SELECT pg_backend_pid() "
                    "= ANY(pg_blocking_pids(:waiter_pid))"
                ),
                {"waiter_pid": waiter_pid},
            )

            if is_blocking:
                lock_observed.set()
                break

            sleep(0.05)

        assert lock_observed.is_set(), (
            "Expected PostgreSQL row lock was not observed"
        )

        return result

    def synchronized_waiter(repository, *args, **kwargs):
        waiter_pid = repository.db.scalar(
            text("SELECT pg_backend_pid()")
        )

        waiter_pid_queue.put(waiter_pid)

        return original_waiter(
            repository,
            *args,
            **kwargs,
        )

    monkeypatch.setattr(
        holder_class,
        holder_name,
        synchronized_holder,
    )

    monkeypatch.setattr(
        waiter_class,
        waiter_name,
        synchronized_waiter,
    )

    with ThreadPoolExecutor(max_workers=2) as executor:
        holder_future = executor.submit(
            request_sender,
            *holder_request,
        )

        if not holder_ready.wait(timeout=15):
            if holder_future.done():
                response = holder_future.result()
                pytest.fail(
                    f"Holder request did not acquire its lock: "
                    f"{response.status_code} {response.text}"
                )

            pytest.fail("Timed out waiting for holder transaction")

        waiter_future = executor.submit(
            request_sender,
            *waiter_request,
        )

        holder_response = holder_future.result(timeout=60)
        waiter_response = waiter_future.result(timeout=60)

    assert lock_observed.is_set()

    return holder_response, waiter_response


# ============================================================
# TC10.04 - Create staff and disable branch concurrently
# ============================================================


def test_concurrent_create_staff_and_disable_branch(
    concurrent_admin_request,
    sessions,
    branches,
    monkeypatch,
):
    """Staff creation must finish before branch deactivation."""

    branch_id = branches["first"]
    suffix = uuid4().hex[:12]

    payload = {
        "username": f"uc26_staff_{suffix}",
        "email": f"uc26_staff_{suffix}@example.com",
        "password": f"Aa1!{TEST_PASSWORD}",
        "full_name": "UC26 Concurrent Staff",
        "phone": "0901234567",
        "roles": ["SALES_STAFF"],
        "branch_ids": [branch_id],
    }

    created, disabled = run_blocking_requests(
        monkeypatch=monkeypatch,
        request_sender=concurrent_admin_request,
        holder_method=(
            UserRepository,
            "get_active_branch_ids",
        ),
        waiter_method=(
            BranchRepository,
            "get_by_id",
        ),
        holder_request=(
            "POST",
            STAFF_URL,
            payload,
        ),
        waiter_request=(
            "PATCH",
            f"{BRANCH_URL}/{branch_id}",
            {"is_active": False},
        ),
    )

    assert created.status_code == 201, created.text
    assert disabled.status_code == 200, disabled.text

    staff = created.json()

    assert staff["username"] == payload["username"]
    assert staff["roles"] == ["SALES_STAFF"]
    assert staff["branch_ids"] == [branch_id]

    assert disabled.json()["is_active"] is False

    assert_concurrent_staff_access(
        sessions,
        staff["user_id"],
        "SALES_STAFF",
        branch_id,
    )

    branch = get_branch_snapshot(
        sessions,
        branch_id,
    )

    assert branch["is_active"] is False

    # ============================================================
# TC10.05 - Disable branch before staff assignment
# ============================================================


def test_concurrent_assign_staff_and_disable_branch(
    concurrent_admin_request,
    concurrent_staff_pair,
    sessions,
    branches,
    monkeypatch,
):
    """Reject staff assignment after branch deactivation."""

    staff, _ = concurrent_staff_pair

    user_id = staff["user_id"]
    target_branch_id = branches["first"]
    original_branch_id = branches["second"]

    disabled, assigned = run_blocking_requests(
        monkeypatch=monkeypatch,
        request_sender=concurrent_admin_request,
        holder_method=(
            BranchRepository,
            "get_by_id",
        ),
        waiter_method=(
            UserRepository,
            "get_active_branch_ids",
        ),
        holder_request=(
            "PATCH",
            f"{BRANCH_URL}/{target_branch_id}",
            {"is_active": False},
        ),
        waiter_request=(
            "PUT",
            f"{STAFF_URL}/{user_id}/access",
            {
                "roles": ["SALES_STAFF"],
                "branch_ids": [target_branch_id],
            },
        ),
    )

    assert disabled.status_code == 200, disabled.text
    assert disabled.json()["is_active"] is False

    assert_api_error(
        assigned,
        400,
        "INVALID_BRANCH",
    )

    # Original staff access must remain unchanged.
    assert_concurrent_staff_access(
        sessions,
        user_id,
        "SALES_STAFF",
        original_branch_id,
    )

    branch = get_branch_snapshot(
        sessions,
        target_branch_id,
    )

    assert branch["is_active"] is False

    with sessions() as db:
        invalid_access = db.scalar(
            select(UserBranchAccess).where(
                UserBranchAccess.user_id == user_id,
                UserBranchAccess.branch_id == target_branch_id,
            )
        )

        assert invalid_access is None


        # ============================================================
# TC10.06 - Assign manager and change staff access
# ============================================================


def test_concurrent_assign_manager_and_change_access(
    concurrent_admin_request,
    sessions,
    manager,
    branches,
    monkeypatch,
):
    """Manager assignment must prevent conflicting role changes."""

    branch_id = branches["first"]
    user_id = manager["user_id"]

    assigned, changed = run_blocking_requests(
        monkeypatch=monkeypatch,
        request_sender=concurrent_admin_request,
        holder_method=(
            BranchRepository,
            "get_by_id",
        ),
        waiter_method=(
            UserRepository,
            "get_active_branch_ids",
        ),
        holder_request=(
            "PATCH",
            f"{BRANCH_URL}/{branch_id}",
            {
                "manager_user_id": user_id,
            },
        ),
        waiter_request=(
            "PUT",
            f"{STAFF_URL}/{user_id}/access",
            {
                "roles": ["SALES_STAFF"],
                "branch_ids": [branch_id],
            },
        ),
    )

    assert assigned.status_code == 200, assigned.text

    assert assigned.json()["manager_user_id"] == user_id

    assert_api_error(
        changed,
        409,
        "STAFF_IS_BRANCH_MANAGER",
    )

    # Manager must retain the valid role and branch.
    assert_concurrent_staff_access(
        sessions,
        user_id,
        "BRANCH_MANAGER",
        branch_id,
    )

    branch = get_branch_snapshot(
        sessions,
        branch_id,
    )

    assert branch["manager_user_id"] == user_id
    assert branch["is_active"] is True


    # ============================================================
# TC10.07 - Concurrent staff assignment to the same branch
# ============================================================


def test_concurrent_staff_assignment_same_branch(
    concurrent_admin_request,
    concurrent_staff_pair,
    sessions,
    branches,
    monkeypatch,
):
    """Shared locks must allow concurrent staff assignments."""

    first_staff, second_staff = concurrent_staff_pair

    target_branch_id = branches["first"]

    barrier = Barrier(2, timeout=15)

    connection_ids = []

    original = UserRepository.get_active_branch_ids

    def synchronized_get_active_branches(
        repository,
        branch_ids,
        *,
        for_share=False,
    ):
        result = original(
            repository,
            branch_ids,
            for_share=for_share,
        )

        if (
            for_share
            and set(branch_ids) == {target_branch_id}
        ):
            connection_id = repository.db.scalar(
                text("SELECT pg_backend_pid()")
            )

            connection_ids.append(connection_id)

            # Both requests must acquire their shared locks
            # before continuing with staff assignment.
            barrier.wait()

        return result

    monkeypatch.setattr(
        UserRepository,
        "get_active_branch_ids",
        synchronized_get_active_branches,
    )

    def assign_staff(user_id):
        return concurrent_admin_request(
            "PUT",
            f"{STAFF_URL}/{user_id}/access",
            {
                "roles": ["SALES_STAFF"],
                "branch_ids": [target_branch_id],
            },
        )

    with ThreadPoolExecutor(max_workers=2) as executor:
        first_future = executor.submit(
            assign_staff,
            first_staff["user_id"],
        )

        second_future = executor.submit(
            assign_staff,
            second_staff["user_id"],
        )

        first_response = first_future.result(timeout=60)
        second_response = second_future.result(timeout=60)

    assert len(connection_ids) == 2
    assert len(set(connection_ids)) == 2

    assert first_response.status_code == 200, first_response.text
    assert second_response.status_code == 200, second_response.text

    for response, staff in [
        (first_response, first_staff),
        (second_response, second_staff),
    ]:
        data = response.json()

        assert data["user_id"] == staff["user_id"]
        assert data["roles"] == ["SALES_STAFF"]
        assert data["branch_ids"] == [target_branch_id]

        assert_concurrent_staff_access(
            sessions,
            staff["user_id"],
            "SALES_STAFF",
            target_branch_id,
        )

    with sessions() as db:
        assignments = list(
            db.scalars(
                select(UserBranchAccess).where(
                    UserBranchAccess.branch_id == target_branch_id,
                    UserBranchAccess.user_id.in_([
                        first_staff["user_id"],
                        second_staff["user_id"],
                    ]),
                )
            )
        )

        assert len(assignments) == 2

    branch = get_branch_snapshot(
        sessions,
        target_branch_id,
    )

    assert branch["is_active"] is True


# ============================================================
# TC11 - Transaction history preservation
# ============================================================


@pytest.fixture
def branch_transaction_data(
    sessions,
    branches,
    assigned_manager,
    create_user,
):
    """Create purchase, inventory and sales history for a branch."""

    branch_id = branches["first"]

    manager_id = assigned_manager["user_id"]

    warehouse = create_user("WAREHOUSE_STAFF")
    sales = create_user("SALES_STAFF")
    customer = create_user("CUSTOMER")

    suffix = uuid4().hex[:12]

    unit_cost = Decimal("100000.00")
    unit_price = Decimal("150000.00")

    purchase_qty = 10
    sale_qty = 2
    remaining_qty = purchase_qty - sale_qty

    purchase_total = unit_cost * purchase_qty
    sale_total = unit_price * sale_qty

    with sessions.begin() as db:

        # ----------------------------------------------------
        # 1. Assign staff to the branch
        # ----------------------------------------------------

        db.add_all([
            UserBranchAccess(
                user_id=warehouse["user_id"],
                branch_id=branch_id,
            ),
            UserBranchAccess(
                user_id=sales["user_id"],
                branch_id=branch_id,
            ),
        ])

        # ----------------------------------------------------
        # 2. Create category and supplier
        # ----------------------------------------------------

        category = Category(
            category_name=f"UC26 Category {suffix}",
            slug=f"uc26-category-{suffix}",
            is_active=True,
        )

        supplier = Supplier(
            supplier_code=f"SUP_{suffix.upper()}",
            supplier_name=f"UC26 Supplier {suffix}",
            phone="0901234567",
            address="Ha Noi",
            is_active=True,
        )

        db.add_all([category, supplier])
        db.flush()

        # ----------------------------------------------------
        # 3. Create product
        # ----------------------------------------------------

        product = Product(
            category_id=category.category_id,
            product_name=f"UC26 T-Shirt {suffix}",
            slug=f"uc26-product-{suffix}",
            base_price=unit_price,
            is_active=True,
        )

        db.add(product)
        db.flush()

        # ----------------------------------------------------
        # 4. Create product variant
        # ----------------------------------------------------

        variant = ProductVariant(
            product_id=product.product_id,
            sku=f"UC26_SKU_{suffix.upper()}",
            color="Black",
            size="M",
            price=unit_price,
            cost_price=unit_cost,
            is_active=True,
        )

        db.add(variant)
        db.flush()

        # ----------------------------------------------------
        # 5. Create purchase order
        # ----------------------------------------------------

        purchase_order = PurchaseOrder(
            po_number=f"PO_{suffix.upper()}",
            supplier_id=supplier.supplier_id,
            branch_id=branch_id,
            created_by=manager_id,
            total_amount=purchase_total,
            status="COMPLETED",
            note="UC26 purchase history test",
        )

        db.add(purchase_order)
        db.flush()

        # ----------------------------------------------------
        # 6. Create purchase order item
        # ----------------------------------------------------

        purchase_item = PurchaseOrderItem(
            po_id=purchase_order.po_id,
            variant_id=variant.variant_id,
            ordered_qty=purchase_qty,
            received_qty=purchase_qty,
            unit_cost=unit_cost,
            line_total=purchase_total,
        )

        db.add(purchase_item)
        db.flush()

        # ----------------------------------------------------
        # 7. Create purchase receipt
        # ----------------------------------------------------

        receipt = PurchaseReceipt(
            receipt_number=f"GRN_{suffix.upper()}",
            po_id=purchase_order.po_id,
            branch_id=branch_id,
            received_by=warehouse["user_id"],
            note="UC26 receipt history test",
        )

        db.add(receipt)
        db.flush()

        # ----------------------------------------------------
        # 8. Create purchase receipt item
        # ----------------------------------------------------

        receipt_item = PurchaseReceiptItem(
            receipt_id=receipt.receipt_id,
            po_item_id=purchase_item.po_item_id,
            variant_id=variant.variant_id,
            received_qty=purchase_qty,
            unit_cost=unit_cost,
        )

        db.add(receipt_item)
        db.flush()

        # ----------------------------------------------------
        # 9. Create inbound stock movement
        # ----------------------------------------------------

        inbound = StockMovement(
            branch_id=branch_id,
            variant_id=variant.variant_id,
            movement_type="PO_RECEIPT",
            reference_type="purchase_receipts",
            reference_id=receipt.receipt_id,
            qty_change=purchase_qty,
            balance_after=purchase_qty,
            created_by=warehouse["user_id"],
        )

        db.add(inbound)
        db.flush()

        # ----------------------------------------------------
        # 10. Create completed sales order
        # ----------------------------------------------------

        order = Order(
            order_number=f"ORD_{suffix.upper()}",
            customer_user_id=customer["user_id"],
            branch_id=branch_id,
            processed_by_staff_id=sales["user_id"],
            recipient_name="UC26 Test Customer",
            recipient_phone="0909876543",
            shipping_address="123 Nguyen Trai, Ha Noi",
            subtotal_amount=sale_total,
            discount_amount=Decimal("0.00"),
            shipping_fee=Decimal("0.00"),
            total_amount=sale_total,
            payment_method="COD",
            payment_status="PAID",
            order_status="COMPLETED",
        )

        db.add(order)
        db.flush()

        # ----------------------------------------------------
        # 11. Create sales order item
        # ----------------------------------------------------

        order_item = OrderItem(
            order_id=order.order_id,
            variant_id=variant.variant_id,
            quantity=sale_qty,
            unit_price=unit_price,
            unit_cost=unit_cost,
            line_total=sale_total,
        )

        db.add(order_item)

        # ----------------------------------------------------
        # 12. Create order status history
        # ----------------------------------------------------

        db.add_all([
            OrderStatusHistory(
                order_id=order.order_id,
                status="CONFIRMED",
                changed_by=sales["user_id"],
                note="Order confirmed",
            ),
            OrderStatusHistory(
                order_id=order.order_id,
                status="COMPLETED",
                changed_by=sales["user_id"],
                note="Order completed",
            ),
        ])

        # ----------------------------------------------------
        # 13. Create payment
        # ----------------------------------------------------

        payment = Payment(
            order_id=order.order_id,
            payment_method="COD",
            amount=sale_total,
            status="SUCCESS",
            paid_at=func.now(),
        )

        db.add(payment)

        # ----------------------------------------------------
        # 14. Create outbound stock movement
        # ----------------------------------------------------

        outbound = StockMovement(
            branch_id=branch_id,
            variant_id=variant.variant_id,
            movement_type="SALE_OUT",
            reference_type="orders",
            reference_id=order.order_id,
            qty_change=-sale_qty,
            balance_after=remaining_qty,
            created_by=sales["user_id"],
        )

        db.add(outbound)

        # ----------------------------------------------------
        # 15. Create final inventory balance
        # ----------------------------------------------------

        inventory = InventoryLevel(
            branch_id=branch_id,
            variant_id=variant.variant_id,
            on_hand_qty=remaining_qty,
            reserved_qty=0,
            reorder_level=5,
        )

        db.add(inventory)
        db.flush()

        return {
            "branch_id": branch_id,
            "manager_id": manager_id,
            "warehouse_id": warehouse["user_id"],
            "sales_id": sales["user_id"],
            "customer_id": customer["user_id"],
            "supplier_id": supplier.supplier_id,
            "product_id": product.product_id,
            "variant_id": variant.variant_id,
            "po_id": purchase_order.po_id,
            "receipt_id": receipt.receipt_id,
            "order_id": order.order_id,
            "payment_id": payment.payment_id,
            "inventory_id": inventory.inventory_id,
            "purchase_total": purchase_total,
            "sale_total": sale_total,
            "remaining_qty": remaining_qty,
        }

def get_transaction_history_snapshot(
    sessions,
    branch_id: int,
):
    """Read all transaction records associated with a branch."""

    with sessions() as db:

        po_ids = select(
            PurchaseOrder.po_id
        ).where(
            PurchaseOrder.branch_id == branch_id
        )

        receipt_ids = select(
            PurchaseReceipt.receipt_id
        ).where(
            PurchaseReceipt.branch_id == branch_id
        )

        order_ids = select(
            Order.order_id
        ).where(
            Order.branch_id == branch_id
        )

        queries = {
            "user_branch_access": (
                UserBranchAccess,
                UserBranchAccess.branch_id == branch_id,
            ),

            "purchase_orders": (
                PurchaseOrder,
                PurchaseOrder.branch_id == branch_id,
            ),

            "purchase_order_items": (
                PurchaseOrderItem,
                PurchaseOrderItem.po_id.in_(po_ids),
            ),

            "purchase_receipts": (
                PurchaseReceipt,
                PurchaseReceipt.branch_id == branch_id,
            ),

            "purchase_receipt_items": (
                PurchaseReceiptItem,
                PurchaseReceiptItem.receipt_id.in_(receipt_ids),
            ),

            "inventory_levels": (
                InventoryLevel,
                InventoryLevel.branch_id == branch_id,
            ),

            "stock_movements": (
                StockMovement,
                StockMovement.branch_id == branch_id,
            ),

            "orders": (
                Order,
                Order.branch_id == branch_id,
            ),

            "order_items": (
                OrderItem,
                OrderItem.order_id.in_(order_ids),
            ),

            "order_status_history": (
                OrderStatusHistory,
                OrderStatusHistory.order_id.in_(order_ids),
            ),

            "payments": (
                Payment,
                Payment.order_id.in_(order_ids),
            ),
        }

        snapshot = {}

        for table_name, (model, condition) in queries.items():
            table = model.__table__

            stmt = (
                select(table)
                .where(condition)
                .order_by(*table.primary_key.columns)
            )

            rows = db.execute(stmt).mappings().all()

            snapshot[table_name] = [
                dict(row)
                for row in rows
            ]

        return snapshot
def test_transaction_history_fixture(
    sessions,
    branch_transaction_data,
):
    """Verify purchase, inventory and sales test data."""

    data = branch_transaction_data

    snapshot = get_transaction_history_snapshot(
        sessions,
        data["branch_id"],
    )

    # Verify record counts.
    expected_counts = {
        "user_branch_access": 3,
        "purchase_orders": 1,
        "purchase_order_items": 1,
        "purchase_receipts": 1,
        "purchase_receipt_items": 1,
        "inventory_levels": 1,
        "stock_movements": 2,
        "orders": 1,
        "order_items": 1,
        "order_status_history": 2,
        "payments": 1,
    }

    for table_name, expected_count in expected_counts.items():
        assert len(snapshot[table_name]) == expected_count, (
            f"Unexpected record count in {table_name}"
        )

    # Verify purchase order.
    purchase = snapshot["purchase_orders"][0]

    assert purchase["po_id"] == data["po_id"]
    assert purchase["status"] == "COMPLETED"
    assert purchase["total_amount"] == Decimal("1000000.00")

    # Verify purchase order item.
    purchase_item = snapshot["purchase_order_items"][0]

    assert purchase_item["ordered_qty"] == 10
    assert purchase_item["received_qty"] == 10
    assert purchase_item["unit_cost"] == Decimal("100000.00")

    # Verify purchase receipt.
    receipt = snapshot["purchase_receipts"][0]

    assert receipt["receipt_id"] == data["receipt_id"]
    assert receipt["received_by"] == data["warehouse_id"]

    receipt_item = snapshot["purchase_receipt_items"][0]

    assert receipt_item["received_qty"] == 10
    assert receipt_item["po_item_id"] == purchase_item["po_item_id"]

    # Verify sales order.
    order = snapshot["orders"][0]

    assert order["order_id"] == data["order_id"]
    assert order["order_status"] == "COMPLETED"
    assert order["payment_status"] == "PAID"
    assert order["total_amount"] == Decimal("300000.00")

    # Verify sales order item.
    order_item = snapshot["order_items"][0]

    assert order_item["quantity"] == 2
    assert order_item["unit_price"] == Decimal("150000.00")
    assert order_item["unit_cost"] == Decimal("100000.00")
    assert order_item["line_total"] == Decimal("300000.00")

    # Verify payment.
    payment = snapshot["payments"][0]

    assert payment["status"] == "SUCCESS"
    assert payment["amount"] == Decimal("300000.00")

    # Verify inventory.
    inventory = snapshot["inventory_levels"][0]

    assert inventory["on_hand_qty"] == 8
    assert inventory["reserved_qty"] == 0

    # Verify stock movements.
    movements = snapshot["stock_movements"]

    assert movements[0]["movement_type"] == "PO_RECEIPT"
    assert movements[0]["qty_change"] == 10
    assert movements[0]["balance_after"] == 10

    assert movements[1]["movement_type"] == "SALE_OUT"
    assert movements[1]["qty_change"] == -2
    assert movements[1]["balance_after"] == 8

    assert sum(
        movement["qty_change"]
        for movement in movements
    ) == inventory["on_hand_qty"]
def test_disable_branch_preserves_transaction_history(
    admin_client,
    sessions,
    branch_transaction_data,
):
    """Disabling a branch must preserve transaction history."""

    data = branch_transaction_data
    branch_id = data["branch_id"]

    # 1. Capture original branch data.
    branch_before = get_branch_snapshot(
        sessions,
        branch_id,
    )

    assert branch_before["is_active"] is True

    # 2. Capture original transaction history.
    history_before = get_transaction_history_snapshot(
        sessions,
        branch_id,
    )

    assert all(history_before.values())

    # 3. Disable the branch through the API.
    response = admin_client.patch(
        f"{BRANCH_URL}/{branch_id}",
        json={"is_active": False},
    )

    assert response.status_code == 200, response.text
    assert response.json()["is_active"] is False

    # 4. Read committed branch data.
    branch_after = get_branch_snapshot(
        sessions,
        branch_id,
    )

    assert branch_after["is_active"] is False

    # 5. Verify branch information is preserved.
    for field in [
        "branch_id",
        "branch_code",
        "branch_name",
        "address",
        "phone",
        "manager_user_id",
        "created_at",
    ]:
        assert branch_after[field] == branch_before[field], (
            f"Branch field changed unexpectedly: {field}"
        )

    # 6. Read transaction history from a new session.
    history_after = get_transaction_history_snapshot(
        sessions,
        branch_id,
    )

    # 7. Verify all transaction records.
    for table_name, original_rows in history_before.items():
        assert history_after[table_name] == original_rows, (
            f"Transaction history changed in {table_name}"
        )

    # 8. Verify inactive branch remains readable by ADMIN.
    detail = admin_client.get(
        f"{BRANCH_URL}/{branch_id}"
    )

    assert detail.status_code == 200, detail.text
    assert detail.json()["is_active"] is False
    assert detail.json()["manager_user_id"] == data["manager_id"]
def test_reactivate_branch_preserves_transaction_history(
    admin_client,
    sessions,
    branch_transaction_data,
):
    """Reactivating a branch must preserve transaction history."""

    data = branch_transaction_data
    branch_id = data["branch_id"]

    original = get_transaction_history_snapshot(
        sessions,
        branch_id,
    )

    assert all(original.values())

    # Disable branch.
    disabled = admin_client.patch(
        f"{BRANCH_URL}/{branch_id}",
        json={"is_active": False},
    )

    assert disabled.status_code == 200, disabled.text
    assert disabled.json()["is_active"] is False

    disabled_branch = get_branch_snapshot(
        sessions,
        branch_id,
    )

    assert disabled_branch["is_active"] is False

    after_disable = get_transaction_history_snapshot(
        sessions,
        branch_id,
    )

    assert after_disable == original

    # Reactivate branch.
    enabled = admin_client.patch(
        f"{BRANCH_URL}/{branch_id}",
        json={"is_active": True},
    )

    assert enabled.status_code == 200, enabled.text
    assert enabled.json()["is_active"] is True

    # Verify committed data.
    branch = get_branch_snapshot(
        sessions,
        branch_id,
    )

    assert branch["is_active"] is True
    assert branch["manager_user_id"] == data["manager_id"]

    after_enable = get_transaction_history_snapshot(
        sessions,
        branch_id,
    )

    for table_name, original_rows in original.items():
        assert after_enable[table_name] == original_rows, (
            f"History changed after reactivation: {table_name}"
        )

    inventory = after_enable["inventory_levels"][0]

    assert inventory["on_hand_qty"] == 8
    assert inventory["reserved_qty"] == 0

    order = after_enable["orders"][0]

    assert order["order_status"] == "COMPLETED"
    assert order["payment_status"] == "PAID"
    assert order["total_amount"] == Decimal("300000.00")

def test_disable_branch_rollback_preserves_history(
    sessions,
    branch_transaction_data,
    monkeypatch,
):
    """Rollback must preserve branch and transaction records."""

    branch_id = branch_transaction_data["branch_id"]

    branch_before = get_branch_snapshot(
        sessions,
        branch_id,
    )

    history_before = get_transaction_history_snapshot(
        sessions,
        branch_id,
    )

    assert branch_before["is_active"] is True
    assert all(history_before.values())

    with sessions() as db:

        def fail_commit():
            db.flush()

            branch = db.get(Branch, branch_id)

            assert branch is not None
            assert branch.is_active is False

            raise RuntimeError(
                "Injected branch deactivation failure"
            )

        with monkeypatch.context() as patch:
            patch.setattr(db, "commit", fail_commit)

            with pytest.raises(
                RuntimeError,
                match="Injected branch deactivation failure",
            ):
                BranchService(db).update_branch(
                    branch_id,
                    BranchUpdateRequest(
                        is_active=False,
                    ),
                )

        assert not db.in_transaction()

    # Verify rollback using independent sessions.
    branch_after = get_branch_snapshot(
        sessions,
        branch_id,
    )

    history_after = get_transaction_history_snapshot(
        sessions,
        branch_id,
    )

    assert branch_after == branch_before

    for table_name, original_rows in history_before.items():
        assert history_after[table_name] == original_rows, (
            f"Rollback failed to preserve {table_name}"
        )