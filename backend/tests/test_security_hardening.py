import logging

import pytest
from fastapi import FastAPI
from fastapi.testclient import TestClient
from pydantic import ValidationError

from app.core.config import Settings
from app.core.hardening import AuthLimiter, SecurityMiddleware


def test_production_rejects_example_and_short_keys():
    for key in ("super-secret-jwt-key-change-in-production-2026", "short"):
        with pytest.raises(ValidationError):
            Settings(DATABASE_URL="sqlite://", SECRET_KEY=key, PRODUCTION=True, CORS_ORIGINS=[])


def test_production_rejects_insecure_origin_and_long_token():
    kwargs = dict(DATABASE_URL="sqlite://", SECRET_KEY="x" * 48, PRODUCTION=True)
    with pytest.raises(ValidationError):
        Settings(**kwargs, CORS_ORIGINS=["http://example.org"])
    with pytest.raises(ValidationError):
        Settings(**kwargs, CORS_ORIGINS=[], ACCESS_TOKEN_EXPIRE_MINUTES=61)
    assert Settings(**kwargs, CORS_ORIGINS=[], ACCESS_TOKEN_EXPIRE_MINUTES=60).PRODUCTION


def test_limiter_is_bounded_and_resets():
    clock = [0]
    limiter = AuthLimiter(limit=2, max_clients=2, clock=lambda: clock[0])
    assert limiter.allowed("a") and limiter.allowed("a")
    assert not limiter.allowed("a")
    assert limiter.allowed("b")
    assert not limiter.allowed("c")
    clock[0] = 60
    assert limiter.allowed("c")
    assert len(limiter.clients) == 1


def test_headers_and_login_limit(caplog):
    app = FastAPI()
    app.add_middleware(SecurityMiddleware, auth_limit=2)

    @app.post("/api/v1/auth/login")
    def login():
        return {"status": "ok"}

    client = TestClient(app)
    assert client.post("/api/v1/auth/login").status_code == 200
    assert client.post("/api/v1/auth/login").status_code == 200
    with caplog.at_level(logging.WARNING):
        response = client.post("/api/v1/auth/login")
    assert response.status_code == 429
    assert response.headers["retry-after"] == "60"
    assert response.headers["x-content-type-options"] == "nosniff"
    assert response.headers["x-frame-options"] == "DENY"
    assert response.headers["cache-control"] == "no-store"
    assert "Authentication request rejected (429)" in caplog.text


def test_actual_body_size_bound():
    from fastapi import Request

    app = FastAPI()
    app.add_middleware(SecurityMiddleware, max_body_bytes=8)

    @app.post("/api/v1/test")
    async def read(req: Request):
        return {"size": len(await req.body())}

    client = TestClient(app)
    allowed = client.post("/api/v1/test", content=b"12345678")
    assert allowed.status_code == 200
    assert allowed.json() == {"size": 8}
    assert client.post("/api/v1/test", content=b"123456789").status_code == 413


def test_production_password_policy_applies_to_new_accounts_not_login(monkeypatch):
    from app.core.config import settings
    from app.schemas.auth_schema import LoginRequest, RegisterRequest
    from app.schemas.staff_schema import StaffCreateRequest

    monkeypatch.setattr(settings, "PRODUCTION", True)
    payload = dict(username="owner-admin", email="owner@example.com", full_name="Owner")
    for weak in ("12345678", "123456789123", "aaaaaaaaaaaa", "owner-admin"):
        with pytest.raises(ValidationError):
            RegisterRequest(**payload, password=weak)
        with pytest.raises(ValidationError):
            StaffCreateRequest(**payload, password=weak, roles=["SALES_STAFF"], branch_ids=[1])
    assert RegisterRequest(**payload, password="Passphrase#2027").password == "Passphrase#2027"
    assert LoginRequest(username="old", password="12345678").password == "12345678"


def test_actual_app_rejects_missing_invalid_and_expired_tokens():
    from datetime import datetime, timedelta, timezone
    import jwt
    from app.core.config import settings
    from app.main import app

    client = TestClient(app)
    assert client.get('/health').status_code == 200
    schema = client.get('/openapi.json').json()
    count = sum(method in {'get', 'post', 'put', 'patch', 'delete', 'head', 'options'}
                for path, operations in schema['paths'].items() if path.startswith('/api/v1/')
                for method in operations)
    assert count == 95
    expired = jwt.encode({'sub': '1', 'exp': datetime.now(timezone.utc) - timedelta(minutes=1)}, settings.SECRET_KEY, algorithm='HS256')
    claims = {'sub': '1', 'exp': datetime.now(timezone.utc) + timedelta(minutes=1)}
    wrong_signature = jwt.encode(claims, 'unrelated-isolated-test-key-not-the-configured-key', algorithm='HS256')
    wrong_algorithm = jwt.encode(claims, settings.SECRET_KEY, algorithm='HS512')
    missing_exp = jwt.encode({'sub': '1'}, settings.SECRET_KEY, algorithm='HS256')
    invalid_headers = [{}, {'Authorization': 'Bearer invalid-test-token'}]
    invalid_headers.extend({'Authorization': f'Bearer {token}'} for token in (expired, wrong_signature, wrong_algorithm, missing_exp))
    for headers in invalid_headers:
        response = client.get('/api/v1/auth/me', headers=headers)
        assert response.status_code == 401
        assert response.headers['cache-control'] == 'no-store'
        assert response.headers['x-content-type-options'] == 'nosniff'


def test_actual_app_cors_allowlist():
    from app.core.config import settings
    from app.main import app
    client = TestClient(app)
    def preflight(origin):
        return client.options('/api/v1/auth/me', headers={
            'Origin': origin, 'Access-Control-Request-Method': 'GET',
            'Access-Control-Request-Headers': 'authorization',
        })
    disallowed = preflight('https://untrusted.invalid')
    assert 'access-control-allow-origin' not in disallowed.headers
    for origin in settings.CORS_ORIGINS:
        allowed = preflight(origin)
        assert allowed.status_code == 200
        assert allowed.headers['access-control-allow-origin'] == origin
        assert 'access-control-allow-credentials' not in allowed.headers


def test_unexpected_error_does_not_expose_exception(caplog):
    from app.core.exception_handlers import unexpected_exception_handler
    app = FastAPI()
    app.add_exception_handler(Exception, unexpected_exception_handler)

    @app.get('/internal-test')
    def internal_test():
        raise RuntimeError('fixture-sensitive-data-never-log')

    with caplog.at_level(logging.ERROR):
        r = TestClient(app, raise_server_exceptions=False).get('/internal-test')
    assert r.status_code == 500
    assert 'fixture-sensitive-data-never-log' not in r.text
    assert 'fixture-sensitive-data-never-log' not in caplog.text
    assert r.json()['error']['code'] == 'INTERNAL_SERVER_ERROR'
