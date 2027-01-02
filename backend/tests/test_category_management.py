"""Integration tests for UC05–UC06 - Category Management."""

from concurrent.futures import ThreadPoolExecutor
from threading import Barrier
from uuid import uuid4

import jwt
import pytest

from sqlalchemy import func, select, text

from app.core.config import settings
from app.models.catalog import (
    Category,
    Product,
    ProductImage,
    ProductVariant,
)
from app.repositories.category_repository import CategoryRepository
from app.schemas.category_schema import (
    CategoryCreateRequest,
    CategoryUpdateRequest,
)
from app.services.category_service import CategoryService

from test_branch_management import (
    admin,
    admin_client,
    assigned_manager,
    assert_api_error,
    branch_transaction_data,
    branches,
    client,
    concurrent_admin_request,
    create_user,
    get_transaction_history_snapshot,
    manager,
    password_hash,
    run_blocking_requests,
    sessions,
    test_engine,
)


PUBLIC_URL = "/api/v1/categories"
ADMIN_URL = "/api/v1/admin/categories"

PRODUCT_URL = "/api/v1/products"
ADMIN_PRODUCT_URL = "/api/v1/admin/products"


# ============================================================
# Category fixtures
# ============================================================


@pytest.fixture
def category_payload():
    def build(**changes):
        suffix = uuid4().hex[:12]

        payload = {
            "category_name": f"Category {suffix}",
            "slug": f"category-{suffix}",
            "parent_id": None,
            "description": "Category integration test",
            "is_active": True,
        }

        payload.update(changes)

        return payload

    return build


@pytest.fixture
def create_category(
    client,
    admin,
    category_payload,
):
    def create(**changes):
        response = client.post(
            ADMIN_URL,
            headers=admin["headers"],
            json=category_payload(**changes),
        )

        assert response.status_code == 201, response.text

        return response.json()

    return create


@pytest.fixture
def category_tree(create_category):
    root = create_category()

    child = create_category(
        parent_id=root["category_id"],
    )

    grandchild = create_category(
        parent_id=child["category_id"],
    )

    inactive = create_category(
        parent_id=root["category_id"],
        is_active=False,
    )

    independent = create_category()

    return {
        "root": root,
        "child": child,
        "grandchild": grandchild,
        "inactive": inactive,
        "independent": independent,
    }


@pytest.fixture
def product_payload():
    def build(category_id, **changes):
        suffix = uuid4().hex[:12]

        payload = {
            "category_id": category_id,
            "product_name": f"Product {suffix}",
            "slug": f"product-{suffix}",
            "description": "Category product integration test",
            "base_price": 150000,
            "is_active": True,
            "images": [],
            "variants": [
                {
                    "sku": f"SKU-{suffix.upper()}",
                    "color": "Black",
                    "size": "M",
                    "price": 150000,
                    "is_active": True,
                    "images": [],
                }
            ],
        }

        payload.update(changes)

        return payload

    return build


@pytest.fixture
def create_product(
    client,
    admin,
    product_payload,
):
    def create(category_id, **changes):
        payload = product_payload(
            category_id,
            **changes,
        )

        response = client.post(
            ADMIN_PRODUCT_URL,
            headers=admin["headers"],
            json=payload,
        )

        assert response.status_code == 201, response.text

        return response.json()

    return create


# ============================================================
# Common assertion helpers
# ============================================================


def get_category_snapshot(sessions, category_id):
    with sessions() as db:
        row = db.execute(
            select(Category.__table__).where(
                Category.category_id == category_id
            )
        ).mappings().one_or_none()

        return dict(row) if row is not None else None


def get_category_count(sessions):
    with sessions() as db:
        return db.scalar(
            select(func.count()).select_from(Category)
        )


def get_product_count(sessions):
    with sessions() as db:
        return db.scalar(
            select(func.count()).select_from(Product)
        )


def get_public_category_ids(client):
    response = client.get(PUBLIC_URL)

    assert response.status_code == 200, response.text

    return {
        item["category_id"]
        for item in response.json()
    }


def get_product_update_payload(product, **changes):
    payload = {
        "category_id": product["category_id"],
        "product_name": product["product_name"],
        "slug": product["slug"],
        "description": product["description"],
        "base_price": product["base_price"],
        "is_active": product["is_active"],
        "variants": [
            {
                "variant_id": variant["variant_id"],
                "sku": variant["sku"],
                "color": variant["color"],
                "size": variant["size"],
                "price": variant["price"],
                "is_active": variant["is_active"],
            }
            for variant in product["variants"]
        ],
    }

    payload.update(changes)

    return payload
# ============================================================
# TC00 - Test environment
# ============================================================


def test_category_database_isolation(test_engine):
    with test_engine.connect() as connection:
        schema = connection.scalar(
            text("SELECT current_schema()")
        )

        revision = connection.scalar(
            text("SELECT version_num FROM alembic_version")
        )

    assert schema.startswith("retail_uc26_test_")
    assert revision == "013"


def test_category_tree_fixture(
    sessions,
    category_tree,
):
    root = category_tree["root"]
    child = category_tree["child"]
    grandchild = category_tree["grandchild"]

    assert root["parent_id"] is None

    assert child["parent_id"] == root["category_id"]

    assert grandchild["parent_id"] == child["category_id"]

    assert category_tree["inactive"]["is_active"] is False

    for category in category_tree.values():
        stored = get_category_snapshot(
            sessions,
            category["category_id"],
        )

        assert stored is not None
        assert stored["slug"] == category["slug"]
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
    [
        "PUBLIC_LIST",
        "ADMIN_LIST",
        "DETAIL",
        "CREATE",
        "UPDATE",
    ],
)
def test_category_rbac_matrix(
    client,
    sessions,
    create_user,
    create_category,
    category_payload,
    actor_role,
    operation,
):
    category = create_category()
    category_id = category["category_id"]

    original = get_category_snapshot(
        sessions,
        category_id,
    )

    count_before = get_category_count(sessions)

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
        from app.models.rbac import User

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

    if operation == "PUBLIC_LIST":
        expected_status = 200

        response = client.get(
            PUBLIC_URL,
            headers=headers,
        )

    elif operation == "ADMIN_LIST":
        response = client.get(
            ADMIN_URL,
            headers=headers,
        )

    elif operation == "DETAIL":
        response = client.get(
            f"{ADMIN_URL}/{category_id}",
            headers=headers,
        )

    elif operation == "CREATE":
        response = client.post(
            ADMIN_URL,
            headers=headers,
            json=category_payload(),
        )

    else:
        response = client.patch(
            f"{ADMIN_URL}/{category_id}",
            headers=headers,
            json={"description": "Updated by ADMIN"},
        )

    assert response.status_code == expected_status, response.text

    if expected_status in (401, 403):
        assert_api_error(
            response,
            expected_status,
            f"HTTP_{expected_status}",
        )

        assert get_category_count(sessions) == count_before

        assert get_category_snapshot(
            sessions,
            category_id,
        ) == original

        return

    data = response.json()

    if operation == "PUBLIC_LIST":
        assert isinstance(data, list)

        assert category_id in {
            item["category_id"]
            for item in data
        }

        for item in data:
            assert "description" not in item
            assert "product_count" not in item
            assert "created_at" not in item

    elif operation == "ADMIN_LIST":
        assert isinstance(data, list)

        assert category_id in {
            item["category_id"]
            for item in data
        }

    elif operation == "DETAIL":
        assert data["category_id"] == category_id

    elif operation == "CREATE":
        assert get_category_count(sessions) == count_before + 1

    else:
        assert data["description"] == "Updated by ADMIN"

        # ============================================================
# TC02 - Create category
# ============================================================


def test_create_category_success(
    admin_client,
    category_payload,
    sessions,
):
    payload = category_payload()

    response = admin_client.post(
        ADMIN_URL,
        json=payload,
    )

    assert response.status_code == 201, response.text

    data = response.json()

    assert data["category_id"] > 0
    assert data["product_count"] == 0
    assert data["created_at"]

    stored = get_category_snapshot(
        sessions,
        data["category_id"],
    )

    for field, value in payload.items():
        assert data[field] == value
        assert stored[field] == value


def test_create_category_minimal(
    admin_client,
    category_payload,
):
    payload = category_payload()

    response = admin_client.post(
        ADMIN_URL,
        json={
            "category_name": payload["category_name"],
            "slug": payload["slug"],
        },
    )

    assert response.status_code == 201, response.text

    data = response.json()

    assert data["parent_id"] is None
    assert data["description"] is None
    assert data["is_active"] is True
    assert data["product_count"] == 0


def test_create_child_category(create_category):
    parent = create_category()

    child = create_category(
        parent_id=parent["category_id"],
    )

    assert child["parent_id"] == parent["category_id"]


@pytest.mark.parametrize("is_active", [True, False])
def test_create_category_status(
    create_category,
    is_active,
):
    category = create_category(
        is_active=is_active,
    )

    assert category["is_active"] is is_active


def test_create_category_normalization(
    create_category,
):
    suffix = uuid4().hex[:12]

    category = create_category(
        category_name=f"  Điện thoại {suffix}   ",
        slug=f"  DIEN-THOAI-{suffix.upper()}  ",
        description="  Danh mục điện thoại  ",
    )

    assert category["category_name"] == f"Điện thoại {suffix}"
    assert category["slug"] == f"dien-thoai-{suffix}"
    assert category["description"] == "Danh mục điện thoại"


@pytest.mark.parametrize(
    "description",
    [None, "", "    ", "\t\n"],
)
def test_create_category_empty_description(
    create_category,
    description,
):
    category = create_category(
        description=description,
    )

    assert category["description"] is None


def test_create_category_max_length(
    create_category,
):
    suffix = uuid4().hex[:12]

    name = "A" * 138 + suffix
    slug = "a" * 168 + suffix

    category = create_category(
        category_name=name,
        slug=slug,
    )

    assert len(category["category_name"]) == 150
    assert len(category["slug"]) == 180
    # ============================================================
# TC03 - Validation and duplicate data
# ============================================================


@pytest.mark.parametrize(
    "field",
    ["category_name", "slug"],
)
def test_create_category_missing_field(
    admin_client,
    category_payload,
    sessions,
    field,
):
    payload = category_payload()
    payload.pop(field)

    count_before = get_category_count(sessions)

    response = admin_client.post(
        ADMIN_URL,
        json=payload,
    )

    assert_api_error(
        response,
        422,
        "VALIDATION_ERROR",
    )

    assert get_category_count(sessions) == count_before


@pytest.mark.parametrize(
    "changes",
    [
        {"category_name": ""},
        {"category_name": "   "},
        {"category_name": None},
        {"category_name": 123},
        {"category_name": "A" * 151},
        {"slug": ""},
        {"slug": "   "},
        {"slug": None},
        {"slug": 123},
        {"slug": "a" * 181},
        {"slug": "dien thoai"},
        {"slug": "dien_thoai"},
        {"slug": "dien--thoai"},
        {"slug": "-dien-thoai"},
        {"slug": "dien-thoai-"},
        {"slug": "điện-thoại"},
        {"slug": "dien@thoai"},
        {"slug": "dien/thoai"},
        {"parent_id": 0},
        {"parent_id": -1},
        {"parent_id": 2147483648},
        {"parent_id": True},
        {"parent_id": "1"},
        {"parent_id": 1.5},
        {"description": 123},
        {"description": True},
        {"description": []},
        {"is_active": None},
        {"is_active": "true"},
        {"is_active": "false"},
        {"is_active": 1},
        {"is_active": 0},
        {"category_id": 123},
        {"product_count": 10},
        {"created_at": "2026-12-25"},
        {"updated_at": "2026-12-25"},
        {"unknown_field": "Invalid"},
    ],
)
def test_create_category_validation(
    admin_client,
    category_payload,
    sessions,
    changes,
):
    count_before = get_category_count(sessions)

    response = admin_client.post(
        ADMIN_URL,
        json=category_payload(**changes),
    )

    assert_api_error(
        response,
        422,
        "VALIDATION_ERROR",
    )

    assert get_category_count(sessions) == count_before


@pytest.mark.parametrize("is_active", [True, False])
@pytest.mark.parametrize(
    "mode",
    ["EXACT", "UPPER", "LOWER", "WHITESPACE"],
)
def test_duplicate_category_name(
    admin_client,
    create_category,
    category_payload,
    sessions,
    is_active,
    mode,
):
    existing = create_category(
        is_active=is_active,
    )

    name = existing["category_name"]

    if mode == "UPPER":
        name = name.upper()

    elif mode == "LOWER":
        name = name.lower()

    elif mode == "WHITESPACE":
        name = f"  {name}  "

    count_before = get_category_count(sessions)

    response = admin_client.post(
        ADMIN_URL,
        json=category_payload(category_name=name),
    )

    assert_api_error(
        response,
        409,
        "CATEGORY_NAME_ALREADY_EXISTS",
    )

    assert get_category_count(sessions) == count_before


@pytest.mark.parametrize("is_active", [True, False])
@pytest.mark.parametrize(
    "mode",
    ["EXACT", "UPPER", "WHITESPACE"],
)
def test_duplicate_category_slug(
    admin_client,
    create_category,
    category_payload,
    sessions,
    is_active,
    mode,
):
    existing = create_category(
        is_active=is_active,
    )

    slug = existing["slug"]

    if mode == "UPPER":
        slug = slug.upper()

    elif mode == "WHITESPACE":
        slug = f"  {slug}  "

    count_before = get_category_count(sessions)

    response = admin_client.post(
        ADMIN_URL,
        json=category_payload(slug=slug),
    )

    assert_api_error(
        response,
        409,
        "CATEGORY_SLUG_ALREADY_EXISTS",
    )

    assert get_category_count(sessions) == count_before
    # ============================================================
# TC04 - Public and admin category lists
# ============================================================


def test_public_category_list(
    client,
    category_tree,
):
    response = client.get(PUBLIC_URL)

    assert response.status_code == 200, response.text

    data = response.json()

    assert isinstance(data, list)

    ids = {
        item["category_id"]
        for item in data
    }

    for key in ["root", "child", "grandchild", "independent"]:
        assert category_tree[key]["category_id"] in ids

    assert category_tree["inactive"]["category_id"] not in ids

    for item in data:
        assert item["is_active"] is True

        assert set(item) == {
            "category_id",
            "parent_id",
            "category_name",
            "slug",
            "is_active",
        }


def test_admin_category_list(
    admin_client,
    category_tree,
):
    response = admin_client.get(ADMIN_URL)

    assert response.status_code == 200, response.text

    data = response.json()

    assert isinstance(data, list)

    ids = {
        item["category_id"]
        for item in data
    }

    for category in category_tree.values():
        assert category["category_id"] in ids

    for item in data:
        assert "description" in item
        assert "product_count" in item
        assert "created_at" in item
        assert item["product_count"] >= 0


def test_category_product_count(
    admin_client,
    create_category,
    create_product,
):
    parent = create_category()

    child = create_category(
        parent_id=parent["category_id"],
    )

    create_product(parent["category_id"])

    create_product(
        parent["category_id"],
        is_active=False,
    )

    create_product(child["category_id"])

    parent_response = admin_client.get(
        f"{ADMIN_URL}/{parent['category_id']}"
    )

    child_response = admin_client.get(
        f"{ADMIN_URL}/{child['category_id']}"
    )

    assert parent_response.status_code == 200
    assert child_response.status_code == 200

    assert parent_response.json()["product_count"] == 2
    assert child_response.json()["product_count"] == 1

    response = admin_client.get(ADMIN_URL)

    assert response.status_code == 200

    categories = {
        item["category_id"]: item
        for item in response.json()
    }

    assert categories[parent["category_id"]]["product_count"] == 2
    assert categories[child["category_id"]]["product_count"] == 1


@pytest.mark.parametrize(
    "admin_access",
    [True, False],
)
def test_category_list_order(
    client,
    admin,
    create_category,
    admin_access,
):
    suffix = uuid4().hex[:12]

    records = [
        create_category(category_name=f"{name} {suffix}")
        for name in ["Charlie", "Alpha", "Bravo"]
    ]

    ids = {
        item["category_id"]
        for item in records
    }

    response = client.get(
        ADMIN_URL if admin_access else PUBLIC_URL,
        headers=admin["headers"] if admin_access else {},
    )

    assert response.status_code == 200

    names = [
        item["category_name"]
        for item in response.json()
        if item["category_id"] in ids
    ]

    assert names == [
        f"Alpha {suffix}",
        f"Bravo {suffix}",
        f"Charlie {suffix}",
    ]

    # ============================================================
# TC04 - Category ordering using PostgreSQL collation
# Regression test for Swagger TC05.11
# ============================================================


@pytest.mark.parametrize(
    "is_admin",
    [False, True],
    ids=["public", "admin"],
)
def test_category_order_matches_database_collation(
    client,
    admin,
    create_category,
    sessions,
    is_admin,
):
    """Verify category ordering matches PostgreSQL collation."""

    suffix = uuid4().hex[:12]

    names = [
        "Create20",
        "Charger",
        "Charlie",
        "Alpha",
        "Bravo",
        "Điện thoại",
        "Điện máy",
        "Áo sơ mi",
        "Android",
        "Accessories",
    ]

    categories = [
        create_category(
            category_name=f"QA05_{suffix}_{name}",
        )
        for name in names
    ]

    category_ids = {
        category["category_id"]
        for category in categories
    }

    # Read the expected order directly from PostgreSQL.
    with sessions() as db:
        expected_ids = db.scalars(
            select(Category.category_id)
            .where(
                Category.category_id.in_(category_ids)
            )
            .order_by(
                Category.category_name.asc(),
                Category.category_id.asc(),
            )
        ).all()

    assert len(expected_ids) == len(names)
    assert set(expected_ids) == category_ids

    # Get the category list through the API.
    if is_admin:
        response = client.get(
            ADMIN_URL,
            headers=admin["headers"],
        )

    else:
        response = client.get(PUBLIC_URL)

    assert response.status_code == 200, response.text

    data = response.json()

    assert isinstance(data, list)

    # Keep only categories created by this test.
    actual_ids = [
        item["category_id"]
        for item in data
        if item["category_id"] in category_ids
    ]

    # All categories must be returned exactly once.
    assert len(actual_ids) == len(category_ids)
    assert len(set(actual_ids)) == len(actual_ids)
    assert set(actual_ids) == category_ids

    # The API must preserve PostgreSQL ordering.
    assert actual_ids == expected_ids, (
        "Category ordering does not match PostgreSQL collation. "
        f"Expected IDs: {expected_ids}. "
        f"Actual IDs: {actual_ids}."
    )
    # ============================================================
# TC05 - Category detail
# ============================================================


@pytest.mark.parametrize("is_active", [True, False])
def test_get_category_detail(
    admin_client,
    create_category,
    sessions,
    is_active,
):
    category = create_category(
        is_active=is_active,
    )

    category_id = category["category_id"]

    response = admin_client.get(
        f"{ADMIN_URL}/{category_id}"
    )

    assert response.status_code == 200, response.text

    data = response.json()

    stored = get_category_snapshot(
        sessions,
        category_id,
    )

    for field in [
        "category_id",
        "category_name",
        "slug",
        "parent_id",
        "description",
        "is_active",
    ]:
        assert data[field] == stored[field]

    assert data["created_at"]
    assert data["product_count"] == 0


def test_get_nonexistent_category(admin_client):
    response = admin_client.get(
        f"{ADMIN_URL}/2147483647"
    )

    assert_api_error(
        response,
        404,
        "CATEGORY_NOT_FOUND",
    )


@pytest.mark.parametrize(
    "category_id",
    [
        0,
        -1,
        "abc",
        2147483648,
        "1.5",
    ],
)
@pytest.mark.parametrize(
    "method",
    ["GET", "PATCH"],
)
def test_invalid_category_id(
    admin_client,
    category_id,
    method,
):
    url = f"{ADMIN_URL}/{category_id}"

    if method == "GET":
        response = admin_client.get(url)

    else:
        response = admin_client.patch(
            url,
            json={"is_active": False},
        )

    assert_api_error(
        response,
        422,
        "VALIDATION_ERROR",
    )
    # ============================================================
# TC06 - Update category
# ============================================================


def test_tc06_update_category_success(
    admin_client,
    create_category,
    sessions,
):
    category = create_category()
    category_id = category["category_id"]

    suffix = uuid4().hex[:12]

    payload = {
        "category_name": f"  Updated Category {suffix}  ",
        "slug": f"  UPDATED-CATEGORY-{suffix}  ",
        "description": "  Updated description  ",
    }

    response = admin_client.patch(
        f"{ADMIN_URL}/{category_id}",
        json=payload,
    )

    assert response.status_code == 200, response.text

    data = response.json()

    assert data["category_id"] == category_id
    assert data["category_name"] == f"Updated Category {suffix}"
    assert data["slug"] == f"updated-category-{suffix}"
    assert data["description"] == "Updated description"
    assert data["parent_id"] == category["parent_id"]
    assert data["is_active"] is True
    assert data["created_at"] == category["created_at"]
    assert data["product_count"] == 0

    snapshot = get_category_snapshot(
        sessions,
        category_id,
    )

    assert snapshot["category_name"] == data["category_name"]
    assert snapshot["slug"] == data["slug"]
    assert snapshot["description"] == data["description"]


@pytest.mark.parametrize(
    "field,value",
    [
        ("category_name", "Updated"),
        ("slug", "updated"),
        ("description", "New description"),
        ("is_active", False),
    ],
)
def test_tc06_partial_update_category(
    admin_client,
    create_category,
    sessions,
    field,
    value,
):
    category = create_category()
    category_id = category["category_id"]

    before = get_category_snapshot(
        sessions,
        category_id,
    )

    if field in {"category_name", "slug"}:
        value = f"{value}-{uuid4().hex[:12]}"

    response = admin_client.patch(
        f"{ADMIN_URL}/{category_id}",
        json={field: value},
    )

    assert response.status_code == 200, response.text
    assert response.json()[field] == value

    after = get_category_snapshot(
        sessions,
        category_id,
    )

    assert after == {
        **before,
        field: value,
    }


@pytest.mark.parametrize(
    "description",
    [None, "", "   "],
)
def test_tc06_clear_description(
    admin_client,
    create_category,
    sessions,
    description,
):
    category = create_category(
        description="Original description",
    )

    category_id = category["category_id"]

    response = admin_client.patch(
        f"{ADMIN_URL}/{category_id}",
        json={"description": description},
    )

    assert response.status_code == 200, response.text
    assert response.json()["description"] is None

    snapshot = get_category_snapshot(
        sessions,
        category_id,
    )

    assert snapshot["description"] is None


def test_tc06_update_same_name_and_slug(
    admin_client,
    create_category,
):
    category = create_category()

    response = admin_client.patch(
        f"{ADMIN_URL}/{category['category_id']}",
        json={
            "category_name": category["category_name"],
            "slug": category["slug"],
        },
    )

    assert response.status_code == 200, response.text
    assert response.json() == category


@pytest.mark.parametrize(
    "payload",
    [
        {},
        {"category_name": None},
        {"category_name": ""},
        {"category_name": "   "},
        {"category_name": "A" * 151},
        {"category_name": 123},
        {"slug": None},
        {"slug": ""},
        {"slug": "   "},
        {"slug": "a" * 181},
        {"slug": "invalid slug"},
        {"slug": "invalid_slug"},
        {"slug": "-invalid"},
        {"slug": "invalid-"},
        {"slug": "invalid--slug"},
        {"slug": "điện-thoại"},
        {"slug": 123},
        {"parent_id": 0},
        {"parent_id": -1},
        {"parent_id": 2147483648},
        {"parent_id": "1"},
        {"parent_id": True},
        {"parent_id": 1.5},
        {"description": 123},
        {"description": []},
        {"is_active": None},
        {"is_active": 1},
        {"is_active": 0},
        {"is_active": "true"},
        {"is_active": "false"},
        {"category_id": 1},
        {"product_count": 10},
        {"created_at": "2026-01-01"},
        {"unknown_field": "invalid"},
    ],
)
def test_tc06_update_category_validation(
    admin_client,
    create_category,
    sessions,
    payload,
):
    category_id = create_category()["category_id"]

    before = get_category_snapshot(
        sessions,
        category_id,
    )

    response = admin_client.patch(
        f"{ADMIN_URL}/{category_id}",
        json=payload,
    )

    assert_api_error(
        response,
        422,
        "VALIDATION_ERROR",
    )

    assert get_category_snapshot(
        sessions,
        category_id,
    ) == before


@pytest.mark.parametrize(
    "field,error_code",
    [
        ("category_name", "CATEGORY_NAME_ALREADY_EXISTS"),
        ("slug", "CATEGORY_SLUG_ALREADY_EXISTS"),
    ],
)
@pytest.mark.parametrize("is_active", [True, False])
def test_tc06_duplicate_category_update(
    admin_client,
    create_category,
    sessions,
    field,
    error_code,
    is_active,
):
    existing = create_category(
        is_active=is_active,
    )

    target = create_category()
    category_id = target["category_id"]

    before = get_category_snapshot(
        sessions,
        category_id,
    )

    response = admin_client.patch(
        f"{ADMIN_URL}/{category_id}",
        json={
            field: f"  {existing[field].upper()}  ",
            "description": "Must not be saved",
        },
    )

    assert_api_error(
        response,
        409,
        error_code,
    )

    assert get_category_snapshot(
        sessions,
        category_id,
    ) == before


def test_tc06_update_nonexistent_category(
    admin_client,
):
    response = admin_client.patch(
        f"{ADMIN_URL}/2147483647",
        json={"is_active": False},
    )

    assert_api_error(
        response,
        404,
        "CATEGORY_NOT_FOUND",
    )
    # ============================================================
# TC07 - Category hierarchy
# ============================================================


def test_tc07_change_parent(
    admin_client,
    category_tree,
    sessions,
):
    child = category_tree["child"]
    grandchild = category_tree["grandchild"]
    independent = category_tree["independent"]

    before = get_category_snapshot(
        sessions,
        grandchild["category_id"],
    )

    response = admin_client.patch(
        f"{ADMIN_URL}/{child['category_id']}",
        json={
            "parent_id": independent["category_id"],
        },
    )

    assert response.status_code == 200, response.text

    assert (
        response.json()["parent_id"]
        == independent["category_id"]
    )

    assert get_category_snapshot(
        sessions,
        grandchild["category_id"],
    ) == before


def test_tc07_move_category_to_root(
    admin_client,
    category_tree,
    sessions,
):
    category_id = category_tree["child"]["category_id"]

    response = admin_client.patch(
        f"{ADMIN_URL}/{category_id}",
        json={"parent_id": None},
    )

    assert response.status_code == 200, response.text
    assert response.json()["parent_id"] is None

    snapshot = get_category_snapshot(
        sessions,
        category_id,
    )

    assert snapshot["parent_id"] is None


@pytest.mark.parametrize(
    "target,parent,error_code",
    [
        ("root", "root", "INVALID_CATEGORY_PARENT"),
        ("child", "child", "INVALID_CATEGORY_PARENT"),
        ("grandchild", "grandchild", "INVALID_CATEGORY_PARENT"),
        ("root", "child", "CATEGORY_HIERARCHY_CYCLE"),
        ("root", "grandchild", "CATEGORY_HIERARCHY_CYCLE"),
        ("child", "grandchild", "CATEGORY_HIERARCHY_CYCLE"),
    ],
)
def test_tc07_reject_category_cycle(
    admin_client,
    category_tree,
    sessions,
    target,
    parent,
    error_code,
):
    category_id = category_tree[target]["category_id"]
    parent_id = category_tree[parent]["category_id"]

    before = {
        key: get_category_snapshot(
            sessions,
            item["category_id"],
        )
        for key, item in category_tree.items()
    }

    response = admin_client.patch(
        f"{ADMIN_URL}/{category_id}",
        json={"parent_id": parent_id},
    )

    assert_api_error(
        response,
        422,
        error_code,
    )

    for key, item in category_tree.items():
        assert get_category_snapshot(
            sessions,
            item["category_id"],
        ) == before[key]


@pytest.mark.parametrize("method", ["POST", "PATCH"])
@pytest.mark.parametrize(
    "parent_type,status_code,error_code",
    [
        ("missing", 404, "PARENT_CATEGORY_NOT_FOUND"),
        ("inactive", 409, "PARENT_CATEGORY_INACTIVE"),
        ("hidden_ancestor", 409, "PARENT_CATEGORY_INACTIVE"),
    ],
)
def test_tc07_reject_invalid_parent(
    admin_client,
    category_tree,
    category_payload,
    sessions,
    method,
    parent_type,
    status_code,
    error_code,
):
    if parent_type == "missing":
        parent_id = 2147483647

    elif parent_type == "inactive":
        parent_id = category_tree["inactive"]["category_id"]

    else:
        root_id = category_tree["root"]["category_id"]

        response = admin_client.patch(
            f"{ADMIN_URL}/{root_id}",
            json={"is_active": False},
        )

        assert response.status_code == 200, response.text

        parent_id = category_tree["grandchild"]["category_id"]

    target_id = category_tree["independent"]["category_id"]

    before = get_category_snapshot(
        sessions,
        target_id,
    )

    count_before = get_category_count(sessions)

    if method == "POST":
        response = admin_client.post(
            ADMIN_URL,
            json=category_payload(parent_id=parent_id),
        )

    else:
        response = admin_client.patch(
            f"{ADMIN_URL}/{target_id}",
            json={"parent_id": parent_id},
        )

    assert_api_error(
        response,
        status_code,
        error_code,
    )

    assert get_category_count(sessions) == count_before

    assert get_category_snapshot(
        sessions,
        target_id,
    ) == before


def test_tc07_deep_category_hierarchy(
    admin_client,
    create_category,
    sessions,
):
    root = create_category()
    parent = root

    for _ in range(10):
        parent = create_category(
            parent_id=parent["category_id"],
        )

    root_id = root["category_id"]

    response = admin_client.patch(
        f"{ADMIN_URL}/{root_id}",
        json={
            "parent_id": parent["category_id"],
        },
    )

    assert_api_error(
        response,
        422,
        "CATEGORY_HIERARCHY_CYCLE",
    )

    assert get_category_snapshot(
        sessions,
        root_id,
    )["parent_id"] is None
    # ============================================================
# TC08 - Category visibility
# ============================================================


def test_tc08_hide_and_reactivate_category_tree(
    client,
    admin,
    category_tree,
    sessions,
):
    root_id = category_tree["root"]["category_id"]
    child_id = category_tree["child"]["category_id"]
    grandchild_id = category_tree["grandchild"]["category_id"]
    inactive_id = category_tree["inactive"]["category_id"]
    independent_id = category_tree["independent"]["category_id"]

    descendants = [
        child_id,
        grandchild_id,
        inactive_id,
    ]

    before = {
        category_id: get_category_snapshot(
            sessions,
            category_id,
        )
        for category_id in descendants
    }

    public_ids = get_public_category_ids(client)

    assert {root_id, child_id, grandchild_id} <= public_ids
    assert inactive_id not in public_ids

    response = client.patch(
        f"{ADMIN_URL}/{root_id}",
        headers=admin["headers"],
        json={"is_active": False},
    )

    assert response.status_code == 200, response.text
    assert response.json()["is_active"] is False

    public_ids = get_public_category_ids(client)

    assert {
        root_id,
        child_id,
        grandchild_id,
        inactive_id,
    }.isdisjoint(public_ids)

    assert independent_id in public_ids

    for category_id in descendants:
        assert get_category_snapshot(
            sessions,
            category_id,
        ) == before[category_id]

    response = client.get(
        ADMIN_URL,
        headers=admin["headers"],
    )

    assert response.status_code == 200, response.text

    admin_ids = {
        item["category_id"]
        for item in response.json()
    }

    assert {
        root_id,
        child_id,
        grandchild_id,
        inactive_id,
    } <= admin_ids

    response = client.patch(
        f"{ADMIN_URL}/{root_id}",
        headers=admin["headers"],
        json={"is_active": True},
    )

    assert response.status_code == 200, response.text

    public_ids = get_public_category_ids(client)

    assert {root_id, child_id, grandchild_id} <= public_ids
    assert inactive_id not in public_ids


def test_tc08_hide_middle_category(
    client,
    admin,
    category_tree,
):
    root_id = category_tree["root"]["category_id"]
    child_id = category_tree["child"]["category_id"]
    grandchild_id = category_tree["grandchild"]["category_id"]

    response = client.patch(
        f"{ADMIN_URL}/{child_id}",
        headers=admin["headers"],
        json={"is_active": False},
    )

    assert response.status_code == 200, response.text

    public_ids = get_public_category_ids(client)

    assert root_id in public_ids
    assert child_id not in public_ids
    assert grandchild_id not in public_ids


def test_tc08_reject_reactivation_under_inactive_parent(
    admin_client,
    category_tree,
    sessions,
):
    root_id = category_tree["root"]["category_id"]
    inactive_id = category_tree["inactive"]["category_id"]

    response = admin_client.patch(
        f"{ADMIN_URL}/{root_id}",
        json={"is_active": False},
    )

    assert response.status_code == 200, response.text

    before = get_category_snapshot(
        sessions,
        inactive_id,
    )

    response = admin_client.patch(
        f"{ADMIN_URL}/{inactive_id}",
        json={"is_active": True},
    )

    assert_api_error(
        response,
        409,
        "PARENT_CATEGORY_INACTIVE",
    )

    assert get_category_snapshot(
        sessions,
        inactive_id,
    ) == before


def test_tc08_update_metadata_under_hidden_ancestor(
    admin_client,
    category_tree,
):
    root_id = category_tree["root"]["category_id"]
    grandchild_id = category_tree["grandchild"]["category_id"]

    response = admin_client.patch(
        f"{ADMIN_URL}/{root_id}",
        json={"is_active": False},
    )

    assert response.status_code == 200, response.text

    response = admin_client.patch(
        f"{ADMIN_URL}/{grandchild_id}",
        json={"description": "Updated while hidden"},
    )

    assert response.status_code == 200, response.text

    data = response.json()

    assert data["description"] == "Updated while hidden"
    assert data["is_active"] is True


@pytest.mark.parametrize(
    "new_parent",
    ["root_level", "independent"],
)
def test_tc08_move_and_reactivate_category(
    client,
    admin,
    category_tree,
    new_parent,
):
    root_id = category_tree["root"]["category_id"]
    inactive_id = category_tree["inactive"]["category_id"]

    response = client.patch(
        f"{ADMIN_URL}/{root_id}",
        headers=admin["headers"],
        json={"is_active": False},
    )

    assert response.status_code == 200, response.text

    parent_id = (
        None
        if new_parent == "root_level"
        else category_tree["independent"]["category_id"]
    )

    response = client.patch(
        f"{ADMIN_URL}/{inactive_id}",
        headers=admin["headers"],
        json={
            "parent_id": parent_id,
            "is_active": True,
        },
    )

    assert response.status_code == 200, response.text

    data = response.json()

    assert data["parent_id"] == parent_id
    assert data["is_active"] is True

    assert inactive_id in get_public_category_ids(client)
    # ============================================================
# TC09 - Category and product integration
# ============================================================


def assert_product_visibility(
    client,
    product,
    visible,
):
    product_id = product["product_id"]
    sku = product["variants"][0]["sku"]

    response = client.get(
        PRODUCT_URL,
        params={
            "q": sku,
            "page_size": 1,
        },
    )

    assert response.status_code == 200, response.text

    data = response.json()

    if visible:
        assert data["total"] == 1
        assert len(data["items"]) == 1
        assert data["items"][0]["product_id"] == product_id

    else:
        assert data["total"] == 0
        assert data["items"] == []

    response = client.get(
        f"{PRODUCT_URL}/{product_id}",
    )

    if visible:
        assert response.status_code == 200, response.text
        assert response.json()["product_id"] == product_id

    else:
        assert_api_error(
            response,
            404,
            "PRODUCT_NOT_FOUND",
        )


@pytest.mark.parametrize(
    "hidden_category",
    ["root", "child", "grandchild"],
)
def test_tc09_product_visibility(
    client,
    admin,
    category_tree,
    create_product,
    hidden_category,
):
    category_id = category_tree["grandchild"]["category_id"]
    hidden_id = category_tree[hidden_category]["category_id"]

    product = create_product(category_id)
    product_id = product["product_id"]

    assert_product_visibility(client, product, True)

    response = client.patch(
        f"{ADMIN_URL}/{hidden_id}",
        headers=admin["headers"],
        json={"is_active": False},
    )

    assert response.status_code == 200, response.text

    assert_product_visibility(client, product, False)

    response = client.get(
        f"{ADMIN_PRODUCT_URL}/{product_id}",
        headers=admin["headers"],
    )

    assert response.status_code == 200, response.text
    assert response.json()["is_active"] is True
    assert response.json()["category_id"] == category_id

    response = client.get(
        ADMIN_PRODUCT_URL,
        headers=admin["headers"],
        params={"q": product["variants"][0]["sku"]},
    )

    assert response.status_code == 200, response.text
    assert response.json()["total"] == 1
    assert response.json()["items"][0]["product_id"] == product_id

    response = client.patch(
        f"{ADMIN_URL}/{hidden_id}",
        headers=admin["headers"],
        json={"is_active": True},
    )

    assert response.status_code == 200, response.text

    assert_product_visibility(client, product, True)


@pytest.mark.parametrize("method", ["POST", "PUT"])
@pytest.mark.parametrize(
    "category_type,status_code,error_code",
    [
        ("missing", 404, "CATEGORY_NOT_FOUND"),
        ("inactive", 409, "CATEGORY_INACTIVE"),
        ("hidden_ancestor", 409, "CATEGORY_INACTIVE"),
    ],
)
def test_tc09_reject_invalid_product_category(
    admin_client,
    category_tree,
    product_payload,
    create_product,
    sessions,
    method,
    category_type,
    status_code,
    error_code,
):
    if category_type == "missing":
        category_id = 2147483647

    elif category_type == "inactive":
        category_id = category_tree["inactive"]["category_id"]

    else:
        root_id = category_tree["root"]["category_id"]

        response = admin_client.patch(
            f"{ADMIN_URL}/{root_id}",
            json={"is_active": False},
        )

        assert response.status_code == 200, response.text

        category_id = category_tree["grandchild"]["category_id"]

    original_id = category_tree["independent"]["category_id"]

    if method == "PUT":
        product = create_product(original_id)
        product_id = product["product_id"]

    before = get_product_count(sessions)

    if method == "POST":
        response = admin_client.post(
            ADMIN_PRODUCT_URL,
            json=product_payload(category_id),
        )

    else:
        response = admin_client.put(
            f"{ADMIN_PRODUCT_URL}/{product_id}",
            json=get_product_update_payload(
                product,
                category_id=category_id,
                description="Must not be saved",
            ),
        )

    assert_api_error(
        response,
        status_code,
        error_code,
    )

    assert get_product_count(sessions) == before

    if method == "PUT":
        with sessions() as db:
            stored = db.get(Product, product_id)

            assert stored.category_id == original_id
            assert stored.description == product["description"]


def test_tc09_update_product_in_hidden_category(
    client,
    admin,
    category_tree,
    create_product,
):
    root_id = category_tree["root"]["category_id"]
    category_id = category_tree["grandchild"]["category_id"]

    product = create_product(category_id)
    product_id = product["product_id"]

    response = client.patch(
        f"{ADMIN_URL}/{root_id}",
        headers=admin["headers"],
        json={"is_active": False},
    )

    assert response.status_code == 200, response.text

    response = client.put(
        f"{ADMIN_PRODUCT_URL}/{product_id}",
        headers=admin["headers"],
        json=get_product_update_payload(
            product,
            description="Updated product",
        ),
    )

    assert response.status_code == 200, response.text
    assert response.json()["description"] == "Updated product"
    assert response.json()["category_id"] == category_id

    assert_product_visibility(client, product, False)


def test_tc09_move_product_out_of_hidden_category(
    client,
    admin,
    category_tree,
    create_product,
):
    root_id = category_tree["root"]["category_id"]
    original_id = category_tree["grandchild"]["category_id"]
    target_id = category_tree["independent"]["category_id"]

    product = create_product(original_id)
    product_id = product["product_id"]

    response = client.patch(
        f"{ADMIN_URL}/{root_id}",
        headers=admin["headers"],
        json={"is_active": False},
    )

    assert response.status_code == 200, response.text

    assert_product_visibility(client, product, False)

    response = client.put(
        f"{ADMIN_PRODUCT_URL}/{product_id}",
        headers=admin["headers"],
        json=get_product_update_payload(
            product,
            category_id=target_id,
        ),
    )

    assert response.status_code == 200, response.text
    assert response.json()["category_id"] == target_id

    assert_product_visibility(client, product, True)

    for category_id, expected_count in [
        (original_id, 0),
        (target_id, 1),
    ]:
        response = client.get(
            f"{ADMIN_URL}/{category_id}",
            headers=admin["headers"],
        )

        assert response.status_code == 200, response.text
        assert response.json()["product_count"] == expected_count


def test_tc09_reactivation_preserves_inactive_product(
    client,
    admin,
    create_category,
    create_product,
):
    category_id = create_category()["category_id"]

    product = create_product(
        category_id,
        is_active=False,
    )

    for active in [False, True]:
        response = client.patch(
            f"{ADMIN_URL}/{category_id}",
            headers=admin["headers"],
            json={"is_active": active},
        )

        assert response.status_code == 200, response.text

        assert_product_visibility(client, product, False)

    response = client.get(
        f"{ADMIN_PRODUCT_URL}/{product['product_id']}",
        headers=admin["headers"],
    )

    assert response.status_code == 200, response.text
    assert response.json()["is_active"] is False
    # ============================================================
# TC10 - Transaction and concurrency
# ============================================================


def test_tc10_rollback_create_category(
    sessions,
    category_payload,
    monkeypatch,
):
    payload = category_payload()

    before = get_category_count(sessions)

    with sessions() as db:
        service = CategoryService(db)

        def fail_commit():
            category_id = db.scalar(
                select(Category.category_id).where(
                    Category.slug == payload["slug"]
                )
            )

            assert category_id is not None

            raise RuntimeError("Simulated category commit failure")

        monkeypatch.setattr(
            db,
            "commit",
            fail_commit,
        )

        with pytest.raises(
            RuntimeError,
            match="Simulated category commit failure",
        ):
            service.create_category(
                CategoryCreateRequest(**payload)
            )

        assert not db.in_transaction()

    assert get_category_count(sessions) == before

    with sessions() as db:
        stored = db.scalar(
            select(Category).where(
                Category.slug == payload["slug"]
            )
        )

        assert stored is None


def test_tc10_rollback_update_category(
    sessions,
    create_category,
    monkeypatch,
):
    category_id = create_category()["category_id"]

    before = get_category_snapshot(
        sessions,
        category_id,
    )

    with sessions() as db:
        service = CategoryService(db)

        def fail_commit():
            stored = db.execute(
                select(
                    Category.description,
                    Category.is_active,
                ).where(
                    Category.category_id == category_id
                )
            ).one()

            assert stored.description == "Rollback test"
            assert stored.is_active is False

            raise RuntimeError("Simulated category commit failure")

        monkeypatch.setattr(
            db,
            "commit",
            fail_commit,
        )

        with pytest.raises(
            RuntimeError,
            match="Simulated category commit failure",
        ):
            service.update_category(
                category_id,
                CategoryUpdateRequest(
                    description="Rollback test",
                    is_active=False,
                ),
            )

        assert not db.in_transaction()

    assert get_category_snapshot(
        sessions,
        category_id,
    ) == before


def run_concurrent_category_requests(
    monkeypatch,
    request_sender,
    first_request,
    second_request,
):
    barrier = Barrier(2, timeout=15)

    original_lock = CategoryRepository.lock_for_category_write

    def synchronized_lock(repository):
        barrier.wait()
        return original_lock(repository)

    monkeypatch.setattr(
        CategoryRepository,
        "lock_for_category_write",
        synchronized_lock,
    )

    with ThreadPoolExecutor(max_workers=2) as executor:
        first = executor.submit(
            request_sender,
            *first_request,
        )

        second = executor.submit(
            request_sender,
            *second_request,
        )

        return [
            first.result(timeout=60),
            second.result(timeout=60),
        ]


@pytest.mark.parametrize(
    "field,error_code",
    [
        ("category_name", "CATEGORY_NAME_ALREADY_EXISTS"),
        ("slug", "CATEGORY_SLUG_ALREADY_EXISTS"),
    ],
)
def test_tc10_concurrent_duplicate_category(
    monkeypatch,
    concurrent_admin_request,
    category_payload,
    sessions,
    field,
    error_code,
):
    first = category_payload()
    second = category_payload()

    second[field] = f"  {first[field].upper()}  "

    before = get_category_count(sessions)

    responses = run_concurrent_category_requests(
        monkeypatch,
        concurrent_admin_request,
        ("POST", ADMIN_URL, first),
        ("POST", ADMIN_URL, second),
    )

    assert sorted(
        response.status_code
        for response in responses
    ) == [201, 409]

    failed = next(
        response
        for response in responses
        if response.status_code == 409
    )

    assert_api_error(
        failed,
        409,
        error_code,
    )

    assert get_category_count(sessions) == before + 1

    with sessions() as db:
        column = getattr(Category, field)

        count = db.scalar(
            select(func.count())
            .select_from(Category)
            .where(
                func.lower(func.trim(column))
                == first[field].strip().lower()
            )
        )

        assert count == 1


def test_tc10_concurrent_category_cycle(
    monkeypatch,
    concurrent_admin_request,
    create_category,
    sessions,
):
    first_id = create_category()["category_id"]
    second_id = create_category()["category_id"]

    responses = run_concurrent_category_requests(
        monkeypatch,
        concurrent_admin_request,
        (
            "PATCH",
            f"{ADMIN_URL}/{first_id}",
            {"parent_id": second_id},
        ),
        (
            "PATCH",
            f"{ADMIN_URL}/{second_id}",
            {"parent_id": first_id},
        ),
    )

    assert sorted(
        response.status_code
        for response in responses
    ) == [200, 422]

    failed = next(
        response
        for response in responses
        if response.status_code == 422
    )

    assert_api_error(
        failed,
        422,
        "CATEGORY_HIERARCHY_CYCLE",
    )

    first = get_category_snapshot(
        sessions,
        first_id,
    )

    second = get_category_snapshot(
        sessions,
        second_id,
    )

    assert (
        first["parent_id"],
        second["parent_id"],
    ) in [
        (second_id, None),
        (None, first_id),
    ]


def test_tc10_hide_category_before_product_creation(
    monkeypatch,
    concurrent_admin_request,
    category_tree,
    product_payload,
    sessions,
):
    root_id = category_tree["root"]["category_id"]
    category_id = category_tree["grandchild"]["category_id"]

    before = get_product_count(sessions)

    holder, waiter = run_blocking_requests(
        monkeypatch,
        concurrent_admin_request,
        (
            CategoryRepository,
            "lock_for_category_write",
        ),
        (
            CategoryRepository,
            "lock_for_product_write",
        ),
        (
            "PATCH",
            f"{ADMIN_URL}/{root_id}",
            {"is_active": False},
        ),
        (
            "POST",
            ADMIN_PRODUCT_URL,
            product_payload(category_id),
        ),
    )

    assert holder.status_code == 200, holder.text
    assert holder.json()["is_active"] is False

    assert_api_error(
        waiter,
        409,
        "CATEGORY_INACTIVE",
    )

    assert get_product_count(sessions) == before

    assert get_category_snapshot(
        sessions,
        root_id,
    )["is_active"] is False


def test_tc10_create_product_before_category_hidden(
    monkeypatch,
    concurrent_admin_request,
    category_tree,
    product_payload,
    sessions,
    client,
):
    root_id = category_tree["root"]["category_id"]
    category_id = category_tree["grandchild"]["category_id"]

    before = get_product_count(sessions)

    holder, waiter = run_blocking_requests(
        monkeypatch,
        concurrent_admin_request,
        (
            CategoryRepository,
            "lock_for_product_write",
        ),
        (
            CategoryRepository,
            "lock_for_category_write",
        ),
        (
            "POST",
            ADMIN_PRODUCT_URL,
            product_payload(category_id),
        ),
        (
            "PATCH",
            f"{ADMIN_URL}/{root_id}",
            {"is_active": False},
        ),
    )

    assert holder.status_code == 201, holder.text
    assert waiter.status_code == 200, waiter.text
    assert waiter.json()["is_active"] is False

    assert get_product_count(sessions) == before + 1

    product = holder.json()

    with sessions() as db:
        stored = db.get(
            Product,
            product["product_id"],
        )

        assert stored is not None
        assert stored.category_id == category_id
        assert stored.is_active is True

    assert_product_visibility(
        client,
        product,
        False,
    )
    # ============================================================
# TC11 - Preserve product and transaction history
# ============================================================


def get_category_product_snapshot(
    sessions,
    product_id,
):
    result = {}

    with sessions() as db:
        for model in [
            Product,
            ProductVariant,
            ProductImage,
        ]:
            table = model.__table__

            rows = db.execute(
                select(table)
                .where(
                    table.c.product_id == product_id
                )
                .order_by(
                    *table.primary_key.columns
                )
            ).mappings().all()

            result[table.name] = [
                dict(row)
                for row in rows
            ]

    return result


@pytest.mark.parametrize(
    "operation",
    [
        "RENAME",
        "CHANGE_SLUG",
        "CHANGE_PARENT",
        "HIDE",
        "REACTIVATE",
    ],
)
def test_tc11_preserve_transaction_history(
    admin_client,
    branch_transaction_data,
    create_category,
    sessions,
    operation,
):
    data = branch_transaction_data

    product_id = data["product_id"]
    variant_id = data["variant_id"]
    branch_id = data["branch_id"]

    with sessions.begin() as db:
        product = db.get(
            Product,
            product_id,
        )

        assert product is not None

        category_id = product.category_id

        db.add(
            ProductImage(
                product_id=product_id,
                variant_id=variant_id,
                image_url=(
                    f"https://example.com/"
                    f"category-{uuid4().hex}.jpg"
                ),
                is_primary=True,
                display_order=0,
            )
        )

    url = f"{ADMIN_URL}/{category_id}"

    if operation == "REACTIVATE":
        response = admin_client.patch(
            url,
            json={"is_active": False},
        )

        assert response.status_code == 200, response.text

    suffix = uuid4().hex[:12]

    if operation == "RENAME":
        payload = {
            "category_name": f"Updated Category {suffix}",
        }

    elif operation == "CHANGE_SLUG":
        payload = {
            "slug": f"updated-category-{suffix}",
        }

    elif operation == "CHANGE_PARENT":
        parent = create_category()

        payload = {
            "parent_id": parent["category_id"],
        }

    elif operation == "HIDE":
        payload = {
            "is_active": False,
        }

    else:
        payload = {
            "is_active": True,
        }

    category_before = get_category_snapshot(
        sessions,
        category_id,
    )

    products_before = get_category_product_snapshot(
        sessions,
        product_id,
    )

    history_before = get_transaction_history_snapshot(
        sessions,
        branch_id,
    )

    assert all(products_before.values())
    assert all(history_before.values())

    response = admin_client.patch(
        url,
        json=payload,
    )

    assert response.status_code == 200, response.text

    result = response.json()

    assert result["category_id"] == category_id
    assert result["product_count"] == 1

    for field, value in payload.items():
        assert result[field] == value

    category_after = get_category_snapshot(
        sessions,
        category_id,
    )

    assert category_after == {
        **category_before,
        **payload,
    }

    products_after = get_category_product_snapshot(
        sessions,
        product_id,
    )

    history_after = get_transaction_history_snapshot(
        sessions,
        branch_id,
    )

    assert products_after == products_before
    assert history_after == history_before
