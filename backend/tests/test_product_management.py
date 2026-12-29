"""Integration tests for UC05–UC06 - Product Management."""

from concurrent.futures import ThreadPoolExecutor
from decimal import Decimal
from queue import Queue
from threading import Barrier, Event
from time import monotonic, sleep
from uuid import uuid4

import jwt
import pytest

from sqlalchemy import select, text

from app.api.v1.endpoints.catalog import ProductErrorResponse
from app.core.config import settings
from app.core.security import ALGORITHM
from app.main import app
from app.models.catalog import (
    Product,
    ProductVariant,
)
from app.models.inventory import InventoryLevel
from app.repositories.catalog_repository import CatalogRepository
from app.repositories.category_repository import CategoryRepository
from app.schemas.catalog_schema import ProductWrite
from app.services.catalog_service import CatalogService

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

from test_category_management import (
    category_payload,
    category_tree,
    create_category,
    create_product,
    get_category_product_snapshot,
    get_product_count,
    get_product_update_payload,
    product_payload,
)

PUBLIC_URL = "/api/v1/products"
ADMIN_URL = "/api/v1/admin/products"


# ============================================================
# Common fixtures
# ============================================================


@pytest.fixture
def product_data(
    create_category,
    product_payload,
):
    category = create_category()

    return product_payload(
        category["category_id"]
    )


@pytest.fixture
def stored_product(
    create_category,
    create_product,
):
    category = create_category()

    return create_product(
        category["category_id"]
    )


def new_variant(**changes):
    data = {
        "sku": f"SKU-{uuid4().hex[:12].upper()}",
        "color": "White",
        "size": "L",
        "price": 200000,
        "is_active": True,
        "images": [],
    }

    data.update(changes)

    return data


# ============================================================
# TC00 - Database isolation
# ============================================================


def test_product_database_isolation(test_engine):
    with test_engine.connect() as connection:
        schema = connection.exec_driver_sql(
            "SELECT current_schema()"
        ).scalar_one()

    assert schema.startswith("retail_uc26_test_")


# ============================================================
# TC01 - Authentication and RBAC
# ============================================================


@pytest.mark.parametrize(
    "role",
    [
        "ANONYMOUS",
        "CUSTOMER",
        "BRANCH_MANAGER",
        "SALES_STAFF",
        "WAREHOUSE_STAFF",
    ],
)
@pytest.mark.parametrize(
    "operation",
    [
        "LIST",
        "DETAIL",
        "CREATE",
        "UPDATE",
    ],
)
def test_product_rbac(
    client,
    create_user,
    stored_product,
    product_data,
    sessions,
    role,
    operation,
):
    product_id = stored_product["product_id"]

    if role == "ANONYMOUS":
        headers = {}
        expected_status = 401
    else:
        headers = create_user(role)["headers"]
        expected_status = 403

    before = get_category_product_snapshot(
        sessions,
        product_id,
    )

    count_before = get_product_count(sessions)

    if operation == "LIST":
        response = client.get(
            ADMIN_URL,
            headers=headers,
        )

    elif operation == "DETAIL":
        response = client.get(
            f"{ADMIN_URL}/{product_id}",
            headers=headers,
        )

    elif operation == "CREATE":
        response = client.post(
            ADMIN_URL,
            headers=headers,
            json=product_data,
        )

    else:
        response = client.put(
            f"{ADMIN_URL}/{product_id}",
            headers=headers,
            json=get_product_update_payload(
                stored_product,
                is_active=False,
            ),
        )

    assert_api_error(
        response,
        expected_status,
        f"HTTP_{expected_status}",
    )

    assert get_product_count(sessions) == count_before

    assert get_category_product_snapshot(
        sessions,
        product_id,
    ) == before


# ============================================================
# TC02 - Product creation
# ============================================================


def test_create_product_success(
    admin_client,
    product_data,
    sessions,
):
    before = get_product_count(sessions)

    response = admin_client.post(
        ADMIN_URL,
        json=product_data,
    )

    assert response.status_code == 201, response.text

    data = response.json()

    assert data["product_id"] > 0
    assert data["product_name"] == product_data["product_name"]
    assert data["category_id"] == product_data["category_id"]
    assert len(data["variants"]) == 1
    assert data["variants"][0]["variant_id"] > 0
    assert "cost_price" not in data["variants"][0]

    assert get_product_count(sessions) == before + 1

    detail = admin_client.get(
        f"{ADMIN_URL}/{data['product_id']}"
    )

    assert detail.status_code == 200
    assert detail.json() == data


def test_create_product_normalization(
    admin_client,
    product_data,
):
    suffix = uuid4().hex[:12]

    product_data.update(
        {
            "product_name": "  Điện thoại  ",
            "slug": f"  PRODUCT-{suffix}  ",
            "description": "    ",
        }
    )

    product_data["variants"][0].update(
        {
            "sku": f"  sku-{suffix}  ",
            "color": "  Đen  ",
            "size": "  XL  ",
        }
    )

    response = admin_client.post(
        ADMIN_URL,
        json=product_data,
    )

    assert response.status_code == 201, response.text

    data = response.json()

    assert data["product_name"] == "Điện thoại"
    assert data["slug"] == f"product-{suffix}"
    assert data["description"] is None

    variant = data["variants"][0]

    assert variant["sku"] == f"SKU-{suffix.upper()}"
    assert variant["color"] == "Đen"
    assert variant["size"] == "XL"


def test_create_product_multiple_variants(
    admin_client,
    product_data,
):
    product_data["variants"].append(
        new_variant(price=120000)
    )

    product_data["base_price"] = 999999

    response = admin_client.post(
        ADMIN_URL,
        json=product_data,
    )

    assert response.status_code == 201, response.text

    data = response.json()

    assert len(data["variants"]) == 2
    assert Decimal(data["base_price"]) == Decimal("120000")


# ============================================================
# TC03 - Product validation
# ============================================================


@pytest.mark.parametrize(
    "field",
    [
        "category_id",
        "product_name",
        "slug",
        "base_price",
        "is_active",
        "variants",
    ],
)
def test_product_missing_field(
    admin_client,
    product_data,
    field,
):
    product_data.pop(field)

    response = admin_client.post(
        ADMIN_URL,
        json=product_data,
    )

    assert_api_error(
        response,
        422,
        "VALIDATION_ERROR",
    )


@pytest.mark.parametrize(
    "changes",
    [
        {"category_id": 0},
        {"category_id": -1},
        {"category_id": "1"},
        {"category_id": True},
        {"category_id": 2147483648},
        {"product_name": None},
        {"product_name": ""},
        {"product_name": "   "},
        {"product_name": "A" * 256},
        {"slug": None},
        {"slug": ""},
        {"slug": "bad slug"},
        {"slug": "bad_slug"},
        {"slug": "-invalid"},
        {"slug": "invalid-"},
        {"slug": "bad--slug"},
        {"slug": "điện-thoại"},
        {"slug": "a" * 256},
        {"description": 123},
        {"base_price": 0},
        {"base_price": -1},
        {"base_price": True},
        {"base_price": "10.123"},
        {"base_price": "10000000000000"},
        {"is_active": None},
        {"is_active": 1},
        {"is_active": "true"},
        {"variants": []},
        {"variants": None},
        {"product_id": 123},
        {"cost_price": 1000},
        {"display_price": 1000},
        {"unknown_field": "unknown"},
    ],
)
def test_invalid_product_payload(
    admin_client,
    product_data,
    sessions,
    changes,
):
    before = get_product_count(sessions)

    product_data.update(changes)

    response = admin_client.post(
        ADMIN_URL,
        json=product_data,
    )

    assert_api_error(
        response,
        422,
        "VALIDATION_ERROR",
    )

    assert get_product_count(sessions) == before


# ============================================================
# TC04 - Variant validation
# ============================================================


@pytest.mark.parametrize(
    "changes",
    [
        {"sku": None},
        {"sku": ""},
        {"sku": "    "},
        {"sku": "INVALID SKU"},
        {"sku": "INVALID@SKU"},
        {"sku": "ĐIỆN-THOẠI"},
        {"sku": "A" * 101},
        {"price": 0},
        {"price": -1},
        {"price": True},
        {"price": None},
        {"price": "100.999"},
        {"price": "10000000000000"},
        {"color": "A" * 51},
        {"size": "A" * 51},
        {"color": 123},
        {"size": []},
        {"is_active": 1},
        {"is_active": "false"},
        {"cost_price": 50000},
        {"product_id": 1},
        {"unknown": 1},
    ],
)
def test_invalid_variant_payload(
    admin_client,
    product_data,
    changes,
):
    product_data["variants"][0].update(
        changes
    )

    response = admin_client.post(
        ADMIN_URL,
        json=product_data,
    )

    assert_api_error(
        response,
        422,
        "VALIDATION_ERROR",
    )


def test_reject_variant_id_on_create(
    admin_client,
    product_data,
):
    product_data["variants"][0]["variant_id"] = 1

    response = admin_client.post(
        ADMIN_URL,
        json=product_data,
    )

    assert_api_error(
        response,
        422,
        "INVALID_VARIANT_ID",
    )


# ============================================================
# TC05 - Duplicate SKU and slug
# ============================================================


def test_duplicate_product_slug(
    admin_client,
    stored_product,
    product_data,
):
    product_data["slug"] = (
        f"  {stored_product['slug'].upper()}  "
    )

    response = admin_client.post(
        ADMIN_URL,
        json=product_data,
    )

    assert_api_error(
        response,
        409,
        "SLUG_ALREADY_EXISTS",
    )


def test_duplicate_sku_database(
    admin_client,
    stored_product,
    product_data,
):
    sku = stored_product["variants"][0]["sku"]

    product_data["variants"][0]["sku"] = (
        f"  {sku.lower()}  "
    )

    response = admin_client.post(
        ADMIN_URL,
        json=product_data,
    )

    assert_api_error(
        response,
        409,
        "SKU_ALREADY_EXISTS",
    )


def test_duplicate_sku_request(
    admin_client,
    product_data,
):
    sku = product_data["variants"][0]["sku"]

    product_data["variants"].append(
        new_variant(
            sku=sku.lower(),
        )
    )

    response = admin_client.post(
        ADMIN_URL,
        json=product_data,
    )

    assert_api_error(
        response,
        422,
        "VALIDATION_ERROR",
    )


@pytest.mark.parametrize(
    "color,size",
    [
        ("Black", "M"),
        ("black", "m"),
        (" BLACK ", " M "),
    ],
)
def test_duplicate_active_combination(
    admin_client,
    product_data,
    color,
    size,
):
    product_data["variants"].append(
        new_variant(
            color=color,
            size=size,
        )
    )

    response = admin_client.post(
        ADMIN_URL,
        json=product_data,
    )

    assert_api_error(
        response,
        422,
        "VALIDATION_ERROR",
    )


def test_duplicate_empty_combination(
    admin_client,
    product_data,
):
    product_data["variants"][0].update(
        {
            "color": None,
            "size": None,
        }
    )

    product_data["variants"].append(
        new_variant(
            color="  ",
            size="",
        )
    )

    response = admin_client.post(
        ADMIN_URL,
        json=product_data,
    )

    assert_api_error(
        response,
        422,
        "VALIDATION_ERROR",
    )


def test_allow_inactive_duplicate_combination(
    admin_client,
    product_data,
):
    product_data["variants"].append(
        new_variant(
            color="Black",
            size="M",
            is_active=False,
        )
    )

    response = admin_client.post(
        ADMIN_URL,
        json=product_data,
    )

    assert response.status_code == 201, response.text


# ============================================================
# TC06 - Update product and variants
# ============================================================


def test_update_product_success(
    admin_client,
    stored_product,
):
    product_id = stored_product["product_id"]

    payload = get_product_update_payload(
        stored_product,
        product_name="Updated Product",
        description="Updated description",
    )

    response = admin_client.put(
        f"{ADMIN_URL}/{product_id}",
        json=payload,
    )

    assert response.status_code == 200, response.text

    data = response.json()

    assert data["product_id"] == product_id
    assert data["product_name"] == "Updated Product"
    assert data["description"] == "Updated description"

    assert (
        data["variants"][0]["variant_id"]
        == stored_product["variants"][0]["variant_id"]
    )


def test_add_product_variant(
    admin_client,
    stored_product,
):
    product_id = stored_product["product_id"]

    payload = get_product_update_payload(
        stored_product
    )

    payload["variants"].append(
        new_variant(price=90000)
    )

    response = admin_client.put(
        f"{ADMIN_URL}/{product_id}",
        json=payload,
    )

    assert response.status_code == 200, response.text

    assert len(response.json()["variants"]) == 2

    assert Decimal(
        response.json()["base_price"]
    ) == Decimal("90000")


def test_omit_variant_becomes_inactive(
    admin_client,
    stored_product,
):
    product_id = stored_product["product_id"]
    old_id = stored_product["variants"][0]["variant_id"]

    payload = get_product_update_payload(
        stored_product,
        variants=[new_variant()],
    )

    response = admin_client.put(
        f"{ADMIN_URL}/{product_id}",
        json=payload,
    )

    assert response.status_code == 200, response.text

    variants = response.json()["variants"]

    assert len(variants) == 2

    old_variant = next(
        item for item in variants
        if item["variant_id"] == old_id
    )

    assert old_variant["is_active"] is False


def test_reject_foreign_variant(
    admin_client,
    stored_product,
    create_product,
    sessions,
):
    other = create_product(
        stored_product["category_id"]
    )

    product_id = stored_product["product_id"]

    before = get_category_product_snapshot(
        sessions,
        product_id,
    )

    payload = get_product_update_payload(
        stored_product
    )

    payload["variants"][0]["variant_id"] = (
        other["variants"][0]["variant_id"]
    )

    response = admin_client.put(
        f"{ADMIN_URL}/{product_id}",
        json=payload,
    )

    assert_api_error(
        response,
        422,
        "INVALID_VARIANT_ID",
    )

    assert get_category_product_snapshot(
        sessions,
        product_id,
    ) == before


def test_preserve_legacy_sku(
    admin_client,
    stored_product,
    sessions,
):
    product_id = stored_product["product_id"]
    variant_id = stored_product["variants"][0]["variant_id"]

    legacy_sku = f"Old SKU {uuid4().hex[:12]}"

    with sessions.begin() as db:
        variant = db.get(
            ProductVariant,
            variant_id,
        )

        variant.sku = legacy_sku

    payload = get_product_update_payload(
        stored_product,
        description="Keep legacy SKU",
    )

    payload["variants"][0]["sku"] = legacy_sku

    response = admin_client.put(
        f"{ADMIN_URL}/{product_id}",
        json=payload,
    )

    assert response.status_code == 200, response.text

    assert response.json()["variants"][0]["sku"] == legacy_sku


def test_reject_invalid_changed_sku(
    admin_client,
    stored_product,
):
    product_id = stored_product["product_id"]

    payload = get_product_update_payload(
        stored_product
    )

    payload["variants"][0]["sku"] = "invalid sku"

    response = admin_client.put(
        f"{ADMIN_URL}/{product_id}",
        json=payload,
    )

    assert_api_error(
        response,
        422,
        "VALIDATION_ERROR",
    )


# ============================================================
# TC07 - Product visibility and price protection
# ============================================================


def test_hidden_variant_price(
    client,
    admin,
    product_data,
):
    product_data["variants"].append(
        new_variant(
            price=50000,
            is_active=False,
        )
    )

    response = client.post(
        ADMIN_URL,
        headers=admin["headers"],
        json=product_data,
    )

    assert response.status_code == 201, response.text

    product = response.json()
    product_id = product["product_id"]

    assert Decimal(product["base_price"]) == Decimal("50000")

    public = client.get(
        f"{PUBLIC_URL}/{product_id}"
    )

    assert public.status_code == 200, public.text

    data = public.json()

    assert Decimal(data["base_price"]) == Decimal("150000")
    assert Decimal(data["display_price"]) == Decimal("150000")

    assert len(data["variants"]) == 1
    assert "cost_price" not in data["variants"][0]

    listing = client.get(
        PUBLIC_URL,
        params={"q": product["slug"].replace("product-", "")},
    )

    assert listing.status_code == 200

    matches = [
        item
        for item in listing.json()["items"]
        if item["product_id"] == product_id
    ]

    assert len(matches) == 1
    assert Decimal(matches[0]["base_price"]) == Decimal("150000")


def test_no_active_variant(
    client,
    admin,
    product_data,
):
    product_data["variants"][0]["is_active"] = False

    response = client.post(
        ADMIN_URL,
        headers=admin["headers"],
        json=product_data,
    )

    assert response.status_code == 201, response.text

    product_id = response.json()["product_id"]

    response = client.get(
        f"{PUBLIC_URL}/{product_id}",
    )

    assert response.status_code == 200, response.text

    data = response.json()

    assert data["base_price"] is None
    assert data["display_price"] is None
    assert data["variants"] == []


def test_hide_and_reactivate_product(
    client,
    admin,
    stored_product,
):
    product_id = stored_product["product_id"]

    for active in [False, True]:

        payload = get_product_update_payload(
            stored_product,
            is_active=active,
        )

        response = client.put(
            f"{ADMIN_URL}/{product_id}",
            headers=admin["headers"],
            json=payload,
        )

        assert response.status_code == 200, response.text

        public = client.get(
            f"{PUBLIC_URL}/{product_id}"
        )

        if active:
            assert public.status_code == 200

        else:
            assert_api_error(
                public,
                404,
                "PRODUCT_NOT_FOUND",
            )

        admin_detail = client.get(
            f"{ADMIN_URL}/{product_id}",
            headers=admin["headers"],
        )

        assert admin_detail.status_code == 200
        assert admin_detail.json()["is_active"] is active
        assert admin_detail.json()["variants"][0]["is_active"] is True


# ============================================================
# TC08 - Product and variant images
# ============================================================


@pytest.mark.parametrize(
    "images",
    [
        ["invalid-url"],
        ["ftp://example.com/image.jpg"],
        ["https://example.com/a.jpg"] * 2,
        [123],
    ],
)
@pytest.mark.parametrize(
    "scope",
    ["product", "variant"],
)
def test_invalid_images(
    admin_client,
    product_data,
    images,
    scope,
):
    if scope == "product":
        product_data["images"] = images
    else:
        product_data["variants"][0]["images"] = images

    response = admin_client.post(
        ADMIN_URL,
        json=product_data,
    )

    assert_api_error(
        response,
        422,
        "VALIDATION_ERROR",
    )


def test_image_order_and_replacement(
    admin_client,
    product_data,
):
    product_data["images"] = [
        "https://example.com/first.jpg",
        "https://example.com/second.jpg",
    ]

    product_data["variants"][0]["images"] = [
        "https://example.com/variant.jpg"
    ]

    response = admin_client.post(
        ADMIN_URL,
        json=product_data,
    )

    assert response.status_code == 201, response.text

    product = response.json()
    product_id = product["product_id"]

    assert len(product["images"]) == 2
    assert product["images"][0]["is_primary"] is True
    assert product["images"][0]["display_order"] == 0
    assert product["images"][1]["is_primary"] is False
    assert product["images"][1]["display_order"] == 1

    original_images = product["images"]
    original_variant_images = product["variants"][0]["images"]

    payload = get_product_update_payload(product)

    response = admin_client.put(
        f"{ADMIN_URL}/{product_id}",
        json=payload,
    )

    assert response.status_code == 200, response.text
    assert response.json()["images"] == original_images

    payload["images"] = None

    response = admin_client.put(
        f"{ADMIN_URL}/{product_id}",
        json=payload,
    )

    assert response.status_code == 200
    assert response.json()["images"] == original_images

    payload["images"] = [
        "https://example.com/replaced.jpg"
    ]

    response = admin_client.put(
        f"{ADMIN_URL}/{product_id}",
        json=payload,
    )

    assert response.status_code == 200
    assert len(response.json()["images"]) == 1

    payload["images"] = []

    response = admin_client.put(
        f"{ADMIN_URL}/{product_id}",
        json=payload,
    )

    assert response.status_code == 200
    assert response.json()["images"] == []

    assert (
        response.json()["variants"][0]["images"]
        == original_variant_images
    )


def test_hidden_variant_image_not_public(
    client,
    admin,
    product_data,
):
    product_data["images"] = []

    product_data["variants"][0]["images"] = []

    product_data["variants"].append(
        new_variant(
            is_active=False,
            images=[
                "https://example.com/hidden.jpg"
            ],
        )
    )

    response = client.post(
        ADMIN_URL,
        headers=admin["headers"],
        json=product_data,
    )

    assert response.status_code == 201, response.text

    product_id = response.json()["product_id"]

    public = client.get(
        f"{PUBLIC_URL}/{product_id}"
    )

    assert public.status_code == 200

    assert public.json()["thumbnail_url"] is None
    assert "hidden.jpg" not in public.text


# ============================================================
# TC09 - Cost price protection
# ============================================================


def test_preserve_variant_cost_price(
    admin_client,
    stored_product,
    sessions,
):
    product_id = stored_product["product_id"]
    variant_id = stored_product["variants"][0]["variant_id"]

    with sessions.begin() as db:
        variant = db.get(
            ProductVariant,
            variant_id,
        )

        variant.cost_price = Decimal("123456.78")

    payload = get_product_update_payload(
        stored_product
    )

    payload["variants"][0]["price"] = 200000

    response = admin_client.put(
        f"{ADMIN_URL}/{product_id}",
        json=payload,
    )

    assert response.status_code == 200, response.text

    assert "cost_price" not in response.text

    with sessions() as db:
        variant = db.get(
            ProductVariant,
            variant_id,
        )

        assert variant.price == Decimal("200000")
        assert variant.cost_price == Decimal("123456.78")


def test_create_variant_default_cost_price(
    stored_product,
    sessions,
):
    variant_id = stored_product["variants"][0]["variant_id"]

    with sessions() as db:
        variant = db.get(
            ProductVariant,
            variant_id,
        )

        assert variant.cost_price == Decimal("0")


# ============================================================
# TC10 - Preserve transaction history
# ============================================================


@pytest.mark.parametrize(
    "field,value,error_code",
    [
        ("sku", "CHANGED-SKU", "VARIANT_SKU_LOCKED"),
        ("color", "Red", "VARIANT_ATTRIBUTES_LOCKED"),
        ("size", "XXL", "VARIANT_ATTRIBUTES_LOCKED"),
    ],
)
def test_protect_variant_identity(
    admin_client,
    branch_transaction_data,
    sessions,
    field,
    value,
    error_code,
):
    data = branch_transaction_data

    product_id = data["product_id"]

    response = admin_client.get(
        f"{ADMIN_URL}/{product_id}"
    )

    assert response.status_code == 200, response.text

    product = response.json()

    before = get_category_product_snapshot(
        sessions,
        product_id,
    )

    history_before = get_transaction_history_snapshot(
        sessions,
        data["branch_id"],
    )

    payload = get_product_update_payload(
        product,
        description="Must not be saved",
    )

    payload["variants"][0][field] = value

    response = admin_client.put(
        f"{ADMIN_URL}/{product_id}",
        json=payload,
    )

    assert_api_error(
        response,
        409,
        error_code,
    )

    assert get_category_product_snapshot(
        sessions,
        product_id,
    ) == before

    assert get_transaction_history_snapshot(
        sessions,
        data["branch_id"],
    ) == history_before


@pytest.mark.parametrize(
    "operation",
    [
        "RENAME",
        "CHANGE_PRICE",
        "HIDE_PRODUCT",
        "HIDE_VARIANT",
    ],
)
def test_allow_product_changes_preserve_history(
    admin_client,
    branch_transaction_data,
    sessions,
    operation,
):
    data = branch_transaction_data
    product_id = data["product_id"]

    response = admin_client.get(
        f"{ADMIN_URL}/{product_id}"
    )

    assert response.status_code == 200

    product = response.json()

    history_before = get_transaction_history_snapshot(
        sessions,
        data["branch_id"],
    )

    assert all(history_before.values())

    payload = get_product_update_payload(product)

    if operation == "RENAME":
        payload["product_name"] = "Updated Product"

    elif operation == "CHANGE_PRICE":
        payload["variants"][0]["price"] = 250000

    elif operation == "HIDE_PRODUCT":
        payload["is_active"] = False

    else:
        payload["variants"][0]["is_active"] = False

    response = admin_client.put(
        f"{ADMIN_URL}/{product_id}",
        json=payload,
    )

    assert response.status_code == 200, response.text

    result = response.json()

    if operation == "RENAME":
        assert result["product_name"] == "Updated Product"

    elif operation == "CHANGE_PRICE":
        assert Decimal(
            result["variants"][0]["price"]
        ) == Decimal("250000")

    elif operation == "HIDE_PRODUCT":
        assert result["is_active"] is False

    else:
        assert result["variants"][0]["is_active"] is False

    assert get_transaction_history_snapshot(
        sessions,
        data["branch_id"],
    ) == history_before

    with sessions() as db:
        variant = db.get(
            ProductVariant,
            data["variant_id"],
        )

        assert variant.cost_price == Decimal("100000")


# ============================================================
# TC11 - Rollback
# ============================================================


def test_product_rollback_create(
    sessions,
    product_data,
    monkeypatch,
):
    before = get_product_count(sessions)

    with sessions() as db:
        service = CatalogService(db)

        def fail_commit():
            stored = db.scalar(
                select(ProductVariant).where(
                    ProductVariant.sku
                    == product_data["variants"][0]["sku"]
                )
            )

            assert stored is not None

            raise RuntimeError(
                "Simulated product commit failure"
            )

        monkeypatch.setattr(
            db,
            "commit",
            fail_commit,
        )

        with pytest.raises(
            RuntimeError,
            match="Simulated product commit failure",
        ):
            service.save(
                ProductWrite(**product_data)
            )

        assert not db.in_transaction()

    assert get_product_count(sessions) == before

    with sessions() as db:
        stored = db.scalar(
            select(ProductVariant).where(
                ProductVariant.sku
                == product_data["variants"][0]["sku"]
            )
        )

        assert stored is None


def test_product_rollback_update(
    sessions,
    stored_product,
    monkeypatch,
):
    product_id = stored_product["product_id"]

    before = get_category_product_snapshot(
        sessions,
        product_id,
    )

    payload = get_product_update_payload(
        stored_product,
        description="Must rollback",
        images=["https://example.com/rollback.jpg"],
    )

    payload["variants"][0]["price"] = 250000

    with sessions() as db:
        service = CatalogService(db)

        def fail_commit():
            raise RuntimeError(
                "Simulated product commit failure"
            )

        monkeypatch.setattr(
            db,
            "commit",
            fail_commit,
        )

        with pytest.raises(
            RuntimeError,
            match="Simulated product commit failure",
        ):
            service.save(
                ProductWrite(**payload),
                product_id=product_id,
            )

        assert not db.in_transaction()

    assert get_category_product_snapshot(
        sessions,
        product_id,
    ) == before


# ============================================================
# TC12 - Concurrency
# ============================================================


@pytest.mark.parametrize(
    "duplicate_field,error_code",
    [
        ("slug", "SLUG_ALREADY_EXISTS"),
        ("sku", "SKU_ALREADY_EXISTS"),
    ],
)
def test_concurrent_duplicate_product(
    concurrent_admin_request,
    create_category,
    product_payload,
    sessions,
    duplicate_field,
    error_code,
):
    category_id = create_category()["category_id"]

    first = product_payload(category_id)
    second = product_payload(category_id)

    if duplicate_field == "slug":
        second["slug"] = first["slug"].upper()

    else:
        second["variants"][0]["sku"] = (
            first["variants"][0]["sku"].lower()
        )

    before = get_product_count(sessions)

    barrier = Barrier(2, timeout=15)

    def send(payload):
        barrier.wait()

        return concurrent_admin_request(
            "POST",
            ADMIN_URL,
            payload,
        )

    with ThreadPoolExecutor(max_workers=2) as executor:
        first_future = executor.submit(
            send,
            first,
        )

        second_future = executor.submit(
            send,
            second,
        )

        responses = [
            first_future.result(timeout=60),
            second_future.result(timeout=60),
        ]

    assert sorted(
        response.status_code
        for response in responses
    ) == [201, 409]

    failed = next(
        response for response in responses
        if response.status_code == 409
    )

    assert_api_error(
        failed,
        409,
        error_code,
    )

    assert get_product_count(sessions) == before + 1
    # ============================================================
# TC13 - Product OpenAPI error contract
# ============================================================


@pytest.mark.parametrize(
    "method,path,expected_statuses",
    [
        (
            "get",
            PUBLIC_URL,
            {"200", "422"},
        ),
        (
            "get",
            PUBLIC_URL + "/{product_id}",
            {"200", "404", "422"},
        ),
        (
            "get",
            ADMIN_URL,
            {"200", "401", "403", "422"},
        ),
        (
            "get",
            ADMIN_URL + "/{product_id}",
            {"200", "401", "403", "404", "422"},
        ),
        (
            "post",
            ADMIN_URL,
            {"201", "401", "403", "404", "409", "422"},
        ),
        (
            "put",
            ADMIN_URL + "/{product_id}",
            {"200", "401", "403", "404", "409", "422"},
        ),
    ],
)
def test_tc13_product_openapi_error_contract(
    method,
    path,
    expected_statuses,
):
    """Kiểm tra OpenAPI khai báo đúng các response lỗi."""

    document = app.openapi()

    operation = document["paths"][path][method]

    responses = operation["responses"]

    assert expected_statuses.issubset(responses)

    error_schema = (
        "#/components/schemas/ProductErrorResponse"
    )

    for status_code in expected_statuses:
        if status_code in {"200", "201"}:
            continue

        content = responses[status_code][
            "content"
        ]["application/json"]

        assert content["schema"]["$ref"] == error_schema

        examples = content["examples"]

        assert examples

        for error_code, example in examples.items():
            value = example["value"]

            parsed = ProductErrorResponse.model_validate(
                value
            )

            assert parsed.success is False
            assert parsed.error.code == error_code
            assert parsed.error.message

    validation_content = responses["422"][
        "content"
    ]["application/json"]

    validation_examples = validation_content["examples"]

    assert "VALIDATION_ERROR" in validation_examples

    validation = validation_examples[
        "VALIDATION_ERROR"
    ]["value"]

    assert validation["success"] is False

    assert validation["error"]["code"] == (
        "VALIDATION_ERROR"
    )

    details = validation["error"]["details"]

    assert isinstance(details, list)
    assert details

    for detail in details:
        assert detail["field"]
        assert detail["message"]

    if method in {"post", "put"}:
        assert "INVALID_VARIANT_ID" in validation_examples

        conflict_examples = responses["409"][
            "content"
        ]["application/json"]["examples"]

        expected_conflicts = {
            "CATEGORY_INACTIVE",
            "SLUG_ALREADY_EXISTS",
            "SKU_ALREADY_EXISTS",
            "VARIANT_COMBINATION_ALREADY_EXISTS",
        }

        if method == "put":
            expected_conflicts.update({
                "VARIANT_SKU_LOCKED",
                "VARIANT_ATTRIBUTES_LOCKED",
            })

        assert expected_conflicts.issubset(
            conflict_examples
        )


def test_tc13_validation_response_matches_openapi(
    client,
):
    """DOC-01: response thực tế phải khớp ví dụ Swagger."""

    response = client.get(
        PUBLIC_URL,
        params={
            "q": "A" * 256,
            "page": 1,
            "page_size": 20,
        },
    )

    assert_api_error(
        response,
        422,
        "VALIDATION_ERROR",
    )

    actual = response.json()

    document = app.openapi()

    example = document["paths"][PUBLIC_URL]["get"][
        "responses"
    ]["422"]["content"]["application/json"][
        "examples"
    ]["VALIDATION_ERROR"]["value"]

    assert actual == example

    parsed = ProductErrorResponse.model_validate(
        actual
    )

    assert parsed.success is False

    assert parsed.error.details is not None
    assert len(parsed.error.details) == 1

    assert parsed.error.details[0].field == "query.q"

    assert "255" in parsed.error.details[0].message


    # ============================================================
# TC14 - Product ID validation
# ============================================================


@pytest.mark.parametrize(
    "product_id",
    [
        "0",
        "-1",
        "2147483648",
        "abc",
        "1.5",
    ],
)
@pytest.mark.parametrize(
    "operation",
    [
        "PUBLIC_DETAIL",
        "ADMIN_DETAIL",
        "ADMIN_UPDATE",
    ],
)
def test_tc14_invalid_product_id(
    client,
    admin,
    product_data,
    sessions,
    product_id,
    operation,
):
    """Kiểm tra ID sản phẩm không hợp lệ trên GET và PUT."""

    count_before = get_product_count(sessions)

    if operation == "PUBLIC_DETAIL":
        response = client.get(
            f"{PUBLIC_URL}/{product_id}",
        )

    elif operation == "ADMIN_DETAIL":
        response = client.get(
            f"{ADMIN_URL}/{product_id}",
            headers=admin["headers"],
        )

    else:
        response = client.put(
            f"{ADMIN_URL}/{product_id}",
            headers=admin["headers"],
            json=product_data,
        )

    assert_api_error(
        response,
        422,
        "VALIDATION_ERROR",
    )

    data = response.json()

    details = data["error"]["details"]

    assert isinstance(details, list)

    assert any(
        detail["field"] == "path.product_id"
        for detail in details
    )

    assert get_product_count(sessions) == count_before

    # ============================================================
# TC15 - Product query parameter validation
# ============================================================


@pytest.mark.parametrize(
    "field,value",
    [
        ("page", 0),
        ("page", -1),
        ("page", 2147483648),

        ("page_size", 0),
        ("page_size", -1),
        ("page_size", 101),

        ("sort", "invalid_sort"),

        ("category_id", 0),
        ("category_id", -1),
        ("category_id", 2147483648),
        ("category_id", "abc"),
    ],
)
@pytest.mark.parametrize(
    "is_admin",
    [
        False,
        True,
    ],
)
def test_tc15_invalid_product_query_parameters(
    client,
    admin,
    is_admin,
    field,
    value,
):
    """Kiểm tra tham số truy vấn không hợp lệ."""

    if is_admin:
        url = ADMIN_URL
        headers = admin["headers"]

    else:
        url = PUBLIC_URL
        headers = {}

    response = client.get(
        url,
        headers=headers,
        params={
            field: value,
        },
    )

    assert_api_error(
        response,
        422,
        "VALIDATION_ERROR",
    )

    data = response.json()

    details = data["error"]["details"]

    assert isinstance(details, list)
    assert details

    assert any(
        detail["field"] == f"query.{field}"
        for detail in details
    )

    for detail in details:
        assert detail["message"]

        # ============================================================
# TC16 - Expired access token
# ============================================================


@pytest.mark.parametrize(
    "operation",
    [
        "LIST",
        "DETAIL",
        "CREATE",
        "UPDATE",
    ],
)
def test_tc16_expired_admin_token(
    client,
    admin,
    stored_product,
    product_data,
    sessions,
    operation,
):
    """Token ADMIN hết hạn phải bị từ chối trên mọi API quản trị."""

    product_id = stored_product["product_id"]

    count_before = get_product_count(sessions)

    before = get_category_product_snapshot(
        sessions,
        product_id,
    )

    expired_token = jwt.encode(
        {
            "sub": str(admin["user_id"]),
            "exp": 1,
        },
        settings.SECRET_KEY,
        algorithm=ALGORITHM,
    )

    headers = {
        "Authorization": f"Bearer {expired_token}"
    }

    if operation == "LIST":
        response = client.get(
            ADMIN_URL,
            headers=headers,
        )

    elif operation == "DETAIL":
        response = client.get(
            f"{ADMIN_URL}/{product_id}",
            headers=headers,
        )

    elif operation == "CREATE":
        response = client.post(
            ADMIN_URL,
            headers=headers,
            json=product_data,
        )

    else:
        payload = get_product_update_payload(
            stored_product,
            product_name="Unauthorized expired update",
            is_active=False,
        )

        response = client.put(
            f"{ADMIN_URL}/{product_id}",
            headers=headers,
            json=payload,
        )

    assert_api_error(
        response,
        401,
        "HTTP_401",
    )

    assert response.headers.get(
        "WWW-Authenticate"
    ) == "Bearer"

    assert get_product_count(sessions) == count_before

    after = get_category_product_snapshot(
        sessions,
        product_id,
    )

    assert after == before

    # ============================================================
# TC17 - Final variant combination validation
# ============================================================


@pytest.mark.parametrize(
    "operation",
    [
        "CREATE",
        "UPDATE",
    ],
)
def test_tc17_final_variant_combination_conflict(
    admin_client,
    stored_product,
    product_data,
    sessions,
    monkeypatch,
    operation,
):
    """
    Mô phỏng xung đột tổ hợp biến thể sau khi ghi dữ liệu.

    Backend phải trả 409 và rollback toàn bộ transaction.
    """

    product_id = stored_product["product_id"]

    count_before = get_product_count(sessions)

    before = get_category_product_snapshot(
        sessions,
        product_id,
    )

    if operation == "CREATE":
        payload = product_data

    else:
        payload = get_product_update_payload(
            stored_product,
            product_name="Must rollback combination",
            description="Must not be committed",
            images=[
                "https://example.com/conflict.jpg"
            ],
        )

    extra_variant = new_variant(
        color="White",
        size="L",
        price=250000,
    )

    payload["variants"].append(
        extra_variant
    )

    # Request ban đầu phải hợp lệ.
    ProductWrite.model_validate(payload)

    original_save_variant = (
        CatalogRepository.save_variant
    )

    simulated_conflict = Event()

    def save_conflicting_variant(
        repository,
        product_id,
        variant,
    ):
        if variant.sku == extra_variant["sku"]:
            simulated_conflict.set()

            variant = variant.model_copy(
                update={
                    "color": "BLACK",
                    "size": "m",
                }
            )

        return original_save_variant(
            repository,
            product_id,
            variant,
        )

    monkeypatch.setattr(
        CatalogRepository,
        "save_variant",
        save_conflicting_variant,
    )

    if operation == "CREATE":
        response = admin_client.post(
            ADMIN_URL,
            json=payload,
        )

    else:
        response = admin_client.put(
            f"{ADMIN_URL}/{product_id}",
            json=payload,
        )

    assert simulated_conflict.is_set()

    assert_api_error(
        response,
        409,
        "VARIANT_COMBINATION_ALREADY_EXISTS",
    )

    # Không phát sinh thêm sản phẩm.
    assert get_product_count(sessions) == count_before

    # Sản phẩm hiện có giữ nguyên toàn bộ dữ liệu.
    after = get_category_product_snapshot(
        sessions,
        product_id,
    )

    assert after == before

    with sessions() as db:
        # Biến thể mới phải được rollback.
        inserted_variant = db.scalar(
            select(ProductVariant).where(
                ProductVariant.sku
                == extra_variant["sku"]
            )
        )

        assert inserted_variant is None

        if operation == "CREATE":
            inserted_product = db.scalar(
                select(Product).where(
                    Product.slug == payload["slug"]
                )
            )

            assert inserted_product is None

            # ============================================================
# TC18 - Product concurrency
# ============================================================


def assert_product_transaction_blocked(
    db,
    waiter_pid,
    timeout=6,
):
    """Xác nhận PostgreSQL đang chặn transaction thứ hai."""

    deadline = monotonic() + timeout

    while monotonic() < deadline:
        is_blocking = db.scalar(
            text(
                "SELECT pg_backend_pid() "
                "= ANY(pg_blocking_pids(:waiter_pid))"
            ),
            {
                "waiter_pid": waiter_pid,
            },
        )

        if is_blocking:
            return

        sleep(0.05)

    pytest.fail(
        "Expected PostgreSQL transaction lock "
        "was not observed"
    )
    # ============================================================
# TC18.01 - Concurrent product updates
# ============================================================


def test_tc18_concurrent_product_updates(
    stored_product,
    concurrent_admin_request,
    monkeypatch,
    admin_client,
):
    """Hai request PUT cùng sản phẩm phải được tuần tự hóa."""

    product_id = stored_product["product_id"]
    url = f"{ADMIN_URL}/{product_id}"

    first_payload = get_product_update_payload(
        stored_product,
        product_name="First Concurrent Update",
    )

    second_payload = get_product_update_payload(
        stored_product,
        product_name="Second Concurrent Update",
    )

    first_payload["variants"][0]["price"] = 161000
    second_payload["variants"][0]["price"] = 172000

    holder_ready = Event()
    waiter_pid_queue = Queue()

    original_method = (
        CatalogRepository
        .get_product_category_id_for_update
    )

    def synchronized_product_lock(
        repository,
        *args,
        **kwargs,
    ):
        if holder_ready.is_set():
            waiter_pid = repository.db.scalar(
                text("SELECT pg_backend_pid()")
            )

            waiter_pid_queue.put(waiter_pid)

            return original_method(
                repository,
                *args,
                **kwargs,
            )

        result = original_method(
            repository,
            *args,
            **kwargs,
        )

        holder_ready.set()

        waiter_pid = waiter_pid_queue.get(
            timeout=15
        )

        assert_product_transaction_blocked(
            repository.db,
            waiter_pid,
        )

        return result

    monkeypatch.setattr(
        CatalogRepository,
        "get_product_category_id_for_update",
        synchronized_product_lock,
    )

    with ThreadPoolExecutor(max_workers=2) as executor:
        first_future = executor.submit(
            concurrent_admin_request,
            "PUT",
            url,
            first_payload,
        )

        assert holder_ready.wait(timeout=15)

        second_future = executor.submit(
            concurrent_admin_request,
            "PUT",
            url,
            second_payload,
        )

        first_response = first_future.result(
            timeout=60
        )

        second_response = second_future.result(
            timeout=60
        )

    assert first_response.status_code == 200, (
        first_response.text
    )

    assert second_response.status_code == 200, (
        second_response.text
    )

    first_data = first_response.json()
    second_data = second_response.json()

    assert first_data["product_name"] == (
        "First Concurrent Update"
    )

    assert Decimal(
        first_data["base_price"]
    ) == Decimal("161000")

    assert Decimal(
        first_data["variants"][0]["price"]
    ) == Decimal("161000")

    assert second_data["product_name"] == (
        "Second Concurrent Update"
    )

    assert Decimal(
        second_data["base_price"]
    ) == Decimal("172000")

    assert Decimal(
        second_data["variants"][0]["price"]
    ) == Decimal("172000")

    final_response = admin_client.get(url)

    assert final_response.status_code == 200

    final_data = final_response.json()

    assert final_data == second_data

    assert len(final_data["variants"]) == 1

    assert final_data["variants"][0]["variant_id"] == (
        stored_product["variants"][0]["variant_id"]
    )
    # ============================================================
# TC18.02 - Inventory creation and SKU update
# ============================================================


def test_tc18_inventory_before_sku_change(
    stored_product,
    concurrent_admin_request,
    monkeypatch,
    admin_client,
    sessions,
    branches,
):
    """Không cho đổi SKU khi đã phát sinh dữ liệu tồn kho."""

    product_id = stored_product["product_id"]

    variant_id = stored_product[
        "variants"
    ][0]["variant_id"]

    branch_id = branches["first"]

    url = f"{ADMIN_URL}/{product_id}"

    before = get_category_product_snapshot(
        sessions,
        product_id,
    )

    payload = get_product_update_payload(
        stored_product,
        product_name="Must rollback inventory conflict",
    )

    payload["variants"][0]["sku"] = (
        f"CHANGED-{uuid4().hex[:12].upper()}"
    )

    waiter_pid_queue = Queue()

    original_method = (
        CatalogRepository.get_variants_for_update
    )

    def synchronized_variant_lock(
        repository,
        *args,
        **kwargs,
    ):
        waiter_pid = repository.db.scalar(
            text("SELECT pg_backend_pid()")
        )

        waiter_pid_queue.put(waiter_pid)

        return original_method(
            repository,
            *args,
            **kwargs,
        )

    monkeypatch.setattr(
        CatalogRepository,
        "get_variants_for_update",
        synchronized_variant_lock,
    )

    with ThreadPoolExecutor(max_workers=1) as executor:

        with sessions.begin() as db:

            schema = db.scalar(
                text("SELECT current_schema()")
            )

            assert schema.startswith(
                "retail_uc26_test_"
            )

            inventory = InventoryLevel(
                branch_id=branch_id,
                variant_id=variant_id,
                on_hand_qty=3,
                reserved_qty=0,
                reorder_level=0,
            )

            db.add(inventory)
            db.flush()

            update_future = executor.submit(
                concurrent_admin_request,
                "PUT",
                url,
                payload,
            )

            waiter_pid = waiter_pid_queue.get(
                timeout=15
            )

            assert_product_transaction_blocked(
                db,
                waiter_pid,
            )

        # Transaction tồn kho đã commit.
        response = update_future.result(
            timeout=60
        )

    assert_api_error(
        response,
        409,
        "VARIANT_SKU_LOCKED",
    )

    after = get_category_product_snapshot(
        sessions,
        product_id,
    )

    assert after == before

    detail = admin_client.get(url)

    assert detail.status_code == 200
    assert detail.json() == stored_product

    with sessions() as db:
        stored_inventory = db.scalar(
            select(InventoryLevel).where(
                InventoryLevel.branch_id == branch_id,
                InventoryLevel.variant_id == variant_id,
            )
        )

        assert stored_inventory is not None
        assert stored_inventory.on_hand_qty == 3
        assert stored_inventory.reserved_qty == 0
        # ============================================================
# TC18.03 - Hide category before moving product
# ============================================================


def test_tc18_hide_category_before_move_product(
    monkeypatch,
    concurrent_admin_request,
    category_tree,
    create_product,
    sessions,
    client,
):
    """Danh mục bị ẩn trước thì không được chuyển sản phẩm vào."""

    source_id = category_tree[
        "independent"
    ]["category_id"]

    target_id = category_tree[
        "grandchild"
    ]["category_id"]

    root_id = category_tree[
        "root"
    ]["category_id"]

    product = create_product(source_id)

    product_id = product["product_id"]

    before = get_category_product_snapshot(
        sessions,
        product_id,
    )

    payload = get_product_update_payload(
        product,
        category_id=target_id,
        product_name="Must rollback category move",
    )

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
            f"/api/v1/admin/categories/{root_id}",
            {
                "is_active": False,
            },
        ),

        (
            "PUT",
            f"{ADMIN_URL}/{product_id}",
            payload,
        ),
    )

    assert holder.status_code == 200, holder.text
    assert holder.json()["is_active"] is False

    assert_api_error(
        waiter,
        409,
        "CATEGORY_INACTIVE",
    )

    after = get_category_product_snapshot(
        sessions,
        product_id,
    )

    assert after == before

    public_response = client.get(
        f"{PUBLIC_URL}/{product_id}"
    )

    assert public_response.status_code == 200

    assert public_response.json()[
        "category_id"
    ] == source_id

    # ============================================================
# TC18.04 - Move product before hiding category
# ============================================================


def test_tc18_move_product_before_hide_category(
    monkeypatch,
    concurrent_admin_request,
    category_tree,
    create_product,
    sessions,
    client,
    admin,
):
    """Chuyển sản phẩm thành công trước khi danh mục bị ẩn."""

    source_id = category_tree[
        "independent"
    ]["category_id"]

    target_id = category_tree[
        "grandchild"
    ]["category_id"]

    root_id = category_tree[
        "root"
    ]["category_id"]

    product = create_product(source_id)

    product_id = product["product_id"]

    payload = get_product_update_payload(
        product,
        category_id=target_id,
        product_name="Concurrent Category Move",
    )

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
            "PUT",
            f"{ADMIN_URL}/{product_id}",
            payload,
        ),

        (
            "PATCH",
            f"/api/v1/admin/categories/{root_id}",
            {
                "is_active": False,
            },
        ),
    )

    assert holder.status_code == 200, holder.text

    assert holder.json()["category_id"] == target_id

    assert waiter.status_code == 200, waiter.text

    assert waiter.json()["is_active"] is False

    with sessions() as db:
        stored = db.get(
            Product,
            product_id,
        )

        assert stored is not None
        assert stored.category_id == target_id
        assert stored.is_active is True

        assert stored.product_name == (
            "Concurrent Category Move"
        )

    # Danh mục cấp trên đã bị ẩn.
    public_response = client.get(
        f"{PUBLIC_URL}/{product_id}"
    )

    assert_api_error(
        public_response,
        404,
        "PRODUCT_NOT_FOUND",
    )

    # ADMIN vẫn được xem sản phẩm.
    admin_response = client.get(
        f"{ADMIN_URL}/{product_id}",
        headers=admin["headers"],
    )

    assert admin_response.status_code == 200

    data = admin_response.json()

    assert data["category_id"] == target_id
    assert data["is_active"] is True

    assert data["variants"] == product["variants"]
