import pytest

from app.main import app


@pytest.mark.parametrize("method,path", [
    ("get", "/api/v1/admin/coupons"),
    ("post", "/api/v1/admin/coupons"),
    ("get", "/api/v1/admin/coupons/{id}"),
    ("patch", "/api/v1/admin/coupons/{id}"),
    ("post", "/api/v1/coupons/validate"),
    ("get", "/api/v1/coupons/available"),
    ("get", "/api/v1/products/{id}/reviews"),
    ("post", "/api/v1/products/{id}/reviews"),
    ("get", "/api/v1/users/me/reviews"),
])
def test_uc20_to_uc22_contract(method, path):
    operation = app.openapi()["paths"][path][method]
    responses = operation["responses"]
    status = "201" if method == "post" and path in {
        "/api/v1/admin/coupons", "/api/v1/products/{id}/reviews",
    } else "200"
    assert "schema" in responses[status]["content"]["application/json"]
    protected = not (method == "get" and path.endswith("/{id}/reviews"))
    if protected:
        assert operation["security"] == [{"HTTPBearer": []}]
        assert {"401", "403"} <= responses.keys()
    else:
        assert not operation.get("security")
    if "requestBody" in operation or "parameters" in operation:
        assert "422" in responses
    for code, response in responses.items():
        if code.startswith("4"):
            schema = response["content"]["application/json"]["schema"]
            assert schema == {"$ref": "#/components/schemas/ErrorResponse"}


def test_coupon_patch_nullability_matches_validation():
    patch = app.openapi()["components"]["schemas"]["CouponUpdate"]
    assert patch["minProperties"] == 1
    assert not patch.get("required")
    nullable = {
        name for name, field in patch["properties"].items()
        if {"type": "null"} in field.get("anyOf", [])
    }
    assert nullable == {"max_discount_amount", "usage_limit"}
    assert patch["properties"]["code"]["maxLength"] == 50
