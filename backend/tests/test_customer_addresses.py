"""Integration tests for UC03 - Customer Address Management."""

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
from fastapi.testclient import TestClient
from sqlalchemy import create_engine, func, select, text
from sqlalchemy.engine import make_url
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import sessionmaker
from sqlalchemy.pool import NullPool

from app.core.config import settings
from app.core.database import get_db
from app.core.security import create_access_token, hash_password
from app.main import app

from app.models.rbac import (
    CustomerAddress,
    Role,
    User,
    UserRole,
)

from app.repositories.address_repository import AddressRepository
from app.repositories.user_repository import UserRepository
from app.schemas.address_schema import AddressCreateRequest
from app.services.address_service import AddressService


BACKEND_DIR = Path(__file__).resolve().parents[1]

ADDRESS_URL = "/api/v1/auth/me/addresses"

ADDRESS = {
    "recipient_name": "Nguyen Van An",
    "recipient_phone": "0901234567",
    "address_line": "123 Nguyen Trai",
    "ward": "Thanh Xuan",
    "district": "Thanh Xuan",
    "city": "Ha Noi",
    "is_default": False,
}

ROLES = (
    "ADMIN",
    "BRANCH_MANAGER",
    "WAREHOUSE_STAFF",
    "SALES_STAFF",
    "CUSTOMER",
)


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
        raise ValueError("UC03 integration tests require PostgreSQL")

    if base_url.drivername == "postgresql":
        base_url = base_url.set(
            drivername="postgresql+psycopg"
        )

    if base_url.drivername != "postgresql+psycopg":
        raise ValueError("Use the synchronous psycopg driver")

    schema = f"retail_uc03_test_{uuid4().hex}"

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
    return hash_password(secrets.token_urlsafe(18))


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


@pytest.fixture
def customer(create_user):
    return create_user("CUSTOMER")


@pytest.fixture
def client(sessions, customer, monkeypatch):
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
        test_client.headers.update(customer["headers"])
        yield test_client


@pytest.fixture
def create_address(client):
    def create(**changes):
        response = client.post(
            ADDRESS_URL,
            json={**ADDRESS, **changes},
        )

        assert response.status_code == 201, response.text

        return response.json()

    return create


# ============================================================
# TC01 - Authentication
# ============================================================

def test_missing_token(client):
    del client.headers["Authorization"]

    response = client.get(ADDRESS_URL)

    assert response.status_code == 401


# ============================================================
# TC03 - Empty address list
# ============================================================

def test_empty_address_list(client):
    response = client.get(ADDRESS_URL)

    assert response.status_code == 200

    data = response.json()

    assert data["items"] == []
    assert data["total"] == 0
    assert data["page"] == 1
    assert data["page_size"] == 20


# ============================================================
# TC04 - First address becomes default
# ============================================================

def test_first_address_is_default(create_address, customer):
    address = create_address(is_default=False)

    assert address["is_default"] is True
    assert address["user_id"] == customer["user_id"]


# ============================================================
# TC05 - Second address keeps existing default
# ============================================================

def test_second_address_keeps_default(client, create_address):
    first = create_address()

    second = create_address(
        address_line="Second address"
    )

    assert first["is_default"] is True
    assert second["is_default"] is False

    response = client.get(ADDRESS_URL)

    assert response.status_code == 200

    data = response.json()

    assert data["total"] == 2
    assert data["items"][0]["address_id"] == first["address_id"]

    assert sum(
        item["is_default"] for item in data["items"]
    ) == 1


# ============================================================
# TC06 - Switch default address
# ============================================================

def test_switch_default_address(client, create_address):
    first = create_address()

    second = create_address(
        address_line="Second address"
    )

    response = client.put(
        f"{ADDRESS_URL}/{second['address_id']}",
        json={"is_default": True},
    )

    assert response.status_code == 200, response.text
    assert response.json()["is_default"] is True

    listing = client.get(ADDRESS_URL).json()

    addresses = {
        item["address_id"]: item["is_default"]
        for item in listing["items"]
    }

    assert addresses[first["address_id"]] is False
    assert addresses[second["address_id"]] is True


# ============================================================
# TC07 - Partial update
# ============================================================

def test_partial_address_update(client, create_address):
    address = create_address()

    response = client.put(
        f"{ADDRESS_URL}/{address['address_id']}",
        json={"address_line": "152 Xuan Thuy"},
    )

    assert response.status_code == 200, response.text

    updated = response.json()

    assert updated["address_line"] == "152 Xuan Thuy"
    assert updated["recipient_name"] == address["recipient_name"]
    assert updated["recipient_phone"] == address["recipient_phone"]
    assert updated["city"] == address["city"]
    assert updated["is_default"] is True
    assert updated["created_at"] == address["created_at"]


def test_address_pagination(client, create_address):
    first = create_address()

    second = create_address(
        address_line="Second address"
    )

    page_one = client.get(
        ADDRESS_URL,
        params={"page": 1, "page_size": 1},
    )

    page_two = client.get(
        ADDRESS_URL,
        params={"page": 2, "page_size": 1},
    )

    assert page_one.status_code == 200
    assert page_two.status_code == 200

    assert page_one.json()["total"] == 2
    assert page_two.json()["total"] == 2

    assert (
        page_one.json()["items"][0]["address_id"]
        == first["address_id"]
    )

    assert (
        page_two.json()["items"][0]["address_id"]
        == second["address_id"]
    )


# ============================================================
# TC08 - Validation
# ============================================================

@pytest.mark.parametrize(
    "phone",
    [
        "abcdf",
        "09012abc67",
        "12345",
        "090123456789",
        "0000000000",
        "+840901234567",
        "",
        "     ",
    ],
)
def test_invalid_phone(client, create_address, phone):
    address = create_address()

    response = client.post(
        ADDRESS_URL,
        json={**ADDRESS, "recipient_phone": phone},
    )

    assert response.status_code == 422, response.text

    response = client.put(
        f"{ADDRESS_URL}/{address['address_id']}",
        json={"recipient_phone": phone},
    )

    assert response.status_code == 422, response.text

    listing = client.get(ADDRESS_URL).json()

    assert listing["total"] == 1

    assert (
        listing["items"][0]["recipient_phone"]
        == ADDRESS["recipient_phone"]
    )


@pytest.mark.parametrize(
    "phone",
    [
        "0901234567",
        "0858850509",
        "+84901234567",
    ],
)
def test_valid_phone(create_address, phone):
    address = create_address(recipient_phone=phone)

    assert address["recipient_phone"] == phone


@pytest.mark.parametrize(
    "changes",
    [
        {"recipient_name": ""},
        {"recipient_name": "   "},
        {"address_line": "   "},
        {"city": None},
        {"recipient_name": "A" * 101},
        {"city": "A" * 101},
        {"is_default": None},
    ],
)
def test_address_validation(client, changes):
    response = client.post(
        ADDRESS_URL,
        json={**ADDRESS, **changes},
    )

    assert response.status_code == 422, response.text

    listing = client.get(ADDRESS_URL).json()

    assert listing["total"] == 0


def test_reject_user_id_injection(
    client,
    create_address,
    create_user,
):
    other = create_user()
    address = create_address()

    response = client.post(
        ADDRESS_URL,
        json={
            **ADDRESS,
            "user_id": other["user_id"],
        },
    )

    assert response.status_code == 422

    response = client.put(
        f"{ADDRESS_URL}/{address['address_id']}",
        json={"user_id": other["user_id"]},
    )

    assert response.status_code == 422

    assert client.get(ADDRESS_URL).json()["total"] == 1


# ============================================================
# TC09 - TC10 - Address ownership
# ============================================================

def test_address_ownership(client, create_address, create_user):
    address = create_address()

    other = create_user()

    path = f"{ADDRESS_URL}/{address['address_id']}"

    response = client.get(
        ADDRESS_URL,
        headers=other["headers"],
    )

    assert response.status_code == 200
    assert response.json()["total"] == 0

    response = client.put(
        path,
        headers=other["headers"],
        json={"city": "Changed"},
    )

    assert response.status_code == 404

    response = client.delete(
        path,
        headers=other["headers"],
    )

    assert response.status_code == 404

    listing = client.get(ADDRESS_URL).json()

    assert listing["total"] == 1
    assert listing["items"][0]["city"] == address["city"]


# ============================================================
# TC11 - Delete address
# ============================================================

def test_delete_address(client, create_address):
    first = create_address()

    second = create_address(
        address_line="Second address"
    )

    path = f"{ADDRESS_URL}/{second['address_id']}"

    response = client.delete(path)

    assert response.status_code == 204
    assert response.content == b""

    assert client.delete(path).status_code == 404

    listing = client.get(ADDRESS_URL).json()

    assert listing["total"] == 1
    assert listing["items"][0]["address_id"] == first["address_id"]
    assert listing["items"][0]["is_default"] is True


def test_delete_default_address(client, create_address):
    first = create_address()

    second = create_address(
        address_line="Second address"
    )

    response = client.delete(
        f"{ADDRESS_URL}/{first['address_id']}"
    )

    assert response.status_code == 204

    listing = client.get(ADDRESS_URL).json()

    assert listing["total"] == 1

    assert (
        listing["items"][0]["address_id"]
        == second["address_id"]
    )

    assert listing["items"][0]["is_default"] is True


def test_cannot_unset_default(client, create_address):
    address = create_address()

    response = client.put(
        f"{ADDRESS_URL}/{address['address_id']}",
        json={"is_default": False},
    )

    assert response.status_code == 400

    assert (
        response.json()["error"]["code"]
        == "DEFAULT_ADDRESS_REQUIRED"
    )

    listing = client.get(ADDRESS_URL).json()

    assert listing["items"][0]["is_default"] is True


# ============================================================
# TC12 - Role-based access control
# ============================================================

@pytest.mark.parametrize(
    "role",
    [
        "ADMIN",
        "BRANCH_MANAGER",
        "WAREHOUSE_STAFF",
        "SALES_STAFF",
    ],
)
@pytest.mark.parametrize(
    "method",
    ["GET", "POST", "PUT", "DELETE"],
)
def test_non_customer_access(
    client,
    create_user,
    create_address,
    role,
    method,
):
    address = create_address()

    employee = create_user(role)

    path = ADDRESS_URL
    payload = None

    if method == "POST":
        payload = ADDRESS

    if method in ("PUT", "DELETE"):
        path = f"{ADDRESS_URL}/{address['address_id']}"

    if method == "PUT":
        payload = {"city": "Changed"}

    response = client.request(
        method,
        path,
        headers=employee["headers"],
        json=payload,
    )

    assert response.status_code == 403, response.text

    listing = client.get(ADDRESS_URL).json()

    assert listing["total"] == 1
    assert listing["items"][0]["city"] == ADDRESS["city"]


# ============================================================
# TC13 - Concurrent requests
# ============================================================

def test_concurrent_first_addresses(
    sessions,
    customer,
    monkeypatch,
):
    user_id = customer["user_id"]

    barrier = Barrier(2)

    original_lock = UserRepository.lock_by_id

    def synchronized_lock(repository, target_user_id):
        barrier.wait(timeout=10)

        return original_lock(
            repository,
            target_user_id,
        )

    monkeypatch.setattr(
        UserRepository,
        "lock_by_id",
        synchronized_lock,
    )

    def create_one(address_line):
        with sessions() as db:
            payload = AddressCreateRequest(
                **{
                    **ADDRESS,
                    "address_line": address_line,
                }
            )

            address = AddressService(db).create(
                user_id,
                payload,
            )

            return address.address_id

    with ThreadPoolExecutor(max_workers=2) as executor:
        futures = [
            executor.submit(create_one, "Address A"),
            executor.submit(create_one, "Address B"),
        ]

        ids = [
            future.result(timeout=20)
            for future in futures
        ]

    assert len(set(ids)) == 2

    with sessions() as db:
        addresses = list(
            db.scalars(
                select(CustomerAddress).where(
                    CustomerAddress.user_id == user_id
                )
            )
        )

        assert len(addresses) == 2

        assert sum(
            address.is_default for address in addresses
        ) == 1

# ============================================================
# TC13B - Kiểm thử thay đổi địa chỉ mặc định đồng thời
# ============================================================

def test_concurrent_default_address_switch(
    client,
    sessions,
    customer,
    create_address,
    monkeypatch,
):
    user_id = customer["user_id"]

    first = create_address(address_line="Address A")
    second = create_address(address_line="Address B")
    third = create_address(address_line="Address C")

    assert first["is_default"] is True
    assert second["is_default"] is False
    assert third["is_default"] is False

    barrier = Barrier(2)

    original_lock = UserRepository.lock_by_id

    def synchronized_lock(repository, target_user_id):
        barrier.wait(timeout=10)

        return original_lock(
            repository,
            target_user_id,
        )

    monkeypatch.setattr(
        UserRepository,
        "lock_by_id",
        synchronized_lock,
    )

    def switch_default(address_id):
        return client.put(
            f"{ADDRESS_URL}/{address_id}",
            json={"is_default": True},
        )

    with ThreadPoolExecutor(max_workers=2) as executor:
        futures = [
            executor.submit(
                switch_default,
                second["address_id"],
            ),
            executor.submit(
                switch_default,
                third["address_id"],
            ),
        ]

        responses = [
            future.result(timeout=20)
            for future in futures
        ]

    for response in responses:
        assert response.status_code == 200, response.text
        assert response.json()["is_default"] is True

    # Kiểm tra dữ liệu thực tế trong PostgreSQL
    with sessions() as db:
        addresses = list(
            db.scalars(
                select(CustomerAddress).where(
                    CustomerAddress.user_id == user_id
                )
            )
        )

        assert len(addresses) == 3

        default_ids = [
            address.address_id
            for address in addresses
            if address.is_default
        ]

        assert len(default_ids) == 1

        assert default_ids[0] in {
            second["address_id"],
            third["address_id"],
        }

        assert first["address_id"] not in default_ids

# ============================================================
# TC14 - Transaction rollback
# ============================================================

def test_rollback_default_switch(
    sessions,
    customer,
    create_address,
    monkeypatch,
):
    original_address = create_address()

    original_add = AddressRepository.add

    def failing_add(repository, address):
        original_add(repository, address)

        raise RuntimeError(
            "Simulated failure after inserting address"
        )

    monkeypatch.setattr(
        AddressRepository,
        "add",
        failing_add,
    )

    with sessions() as db:
        payload = AddressCreateRequest(
            **{
                **ADDRESS,
                "address_line": "Rollback test",
                "is_default": True,
            }
        )

        with pytest.raises(
            RuntimeError,
            match="Simulated failure",
        ):
            AddressService(db).create(
                customer["user_id"],
                payload,
            )

        assert not db.in_transaction()

    # Check committed data from an independent session.
    with sessions() as db:
        addresses = list(
            db.scalars(
                select(CustomerAddress).where(
                    CustomerAddress.user_id
                    == customer["user_id"]
                )
            )
        )

        assert len(addresses) == 1

        assert (
            addresses[0].address_id
            == original_address["address_id"]
        )

        assert addresses[0].is_default is True


# ============================================================
# Database integrity
# ============================================================

def test_database_default_constraint(
    sessions,
    customer,
    create_address,
):
    create_address()

    with sessions() as db:
        duplicate = CustomerAddress(
            user_id=customer["user_id"],
            **{
                **ADDRESS,
                "is_default": True,
            },
        )

        db.add(duplicate)

        try:
            with pytest.raises(IntegrityError) as exc:
                db.flush()

            assert getattr(
                exc.value.orig,
                "sqlstate",
                None,
            ) == "23505"

        finally:
            db.rollback()