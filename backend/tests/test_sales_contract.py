import pytest

from app.main import app


@pytest.mark.parametrize("method,path", [
    ("get", "/api/v1/cart"),
    ("post", "/api/v1/cart/items"),
    ("patch", "/api/v1/cart/items/{id}"),
    ("delete", "/api/v1/cart/items/{id}"),
    ("delete", "/api/v1/cart"),
    ("post", "/api/v1/orders/checkout-preview"),
    ("post", "/api/v1/orders"),
    ("get", "/api/v1/orders/{id}"),
    ("post", "/api/v1/orders/{id}/payments"),
    ("get", "/api/v1/orders/{id}/payments"),
    ("post", "/api/v1/payments/callback"),
    ("get", "/api/v1/orders"),
    ("get", "/api/v1/orders/{id}/tracking"),
    ("get", "/api/v1/staff/orders"),
    ("get", "/api/v1/staff/orders/{id}"),
    ("patch", "/api/v1/staff/orders/{id}/confirm"),
    ("patch", "/api/v1/staff/orders/{id}/prepare"),
    ("post", "/api/v1/shipments"),
    ("patch", "/api/v1/shipments/{id}"),
    ("post", "/api/v1/orders/{id}/cancel"),
    ("post", "/api/v1/staff/orders/{id}/cancel"),
    ("get", "/api/v1/customer/branches"),
])
def test_uc13_to_uc19_contract(method, path):
    operation = app.openapi()["paths"][path][method]
    responses = operation["responses"]
    status = "201" if path == "/api/v1/shipments" else "200"
    assert "schema" in responses[status]["content"]["application/json"]
    assert operation["security"] == [{"HTTPBearer": []}]
    assert {"401", "403"} <= responses.keys()
    if "requestBody" in operation or "parameters" in operation:
        assert "422" in responses
    for code, response in responses.items():
        if code.startswith("4"):
            schema = response["content"]["application/json"]["schema"]
            assert schema == {"$ref": "#/components/schemas/ErrorResponse"}
