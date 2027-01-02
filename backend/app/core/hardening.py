"""Bounded per-process authentication throttling and API response headers.

For horizontally scaled or proxied deployment, enforce edge rate limiting as
well. Only trust forwarded client addresses from explicitly trusted proxies.
"""
import logging
import time
from collections import OrderedDict
from threading import Lock

from starlette.datastructures import MutableHeaders
from starlette.responses import JSONResponse

logger = logging.getLogger(__name__)


class AuthLimiter:
    def __init__(self, limit=20, window=60, max_clients=4096, clock=time.monotonic):
        self.limit = limit
        self.window = window
        self.max_clients = max_clients
        self.clock = clock
        self.clients = OrderedDict()
        self.lock = Lock()

    def allowed(self, ip):
        now = self.clock()
        with self.lock:
            while self.clients:
                _, (start, _) = next(iter(self.clients.items()))
                if now - start < self.window:
                    break
                self.clients.popitem(last=False)
            if ip not in self.clients:
                if len(self.clients) >= self.max_clients:
                    return False
                self.clients[ip] = (now, 1)
                return True
            start, count = self.clients[ip]
            if count >= self.limit:
                return False
            self.clients[ip] = (start, count + 1)
            return True


class SecurityMiddleware:
    def __init__(self, app, auth_limit=20, max_body_bytes=10 * 1024 * 1024):
        self.app = app
        self.limiter = AuthLimiter(limit=auth_limit)
        self.max_body_bytes = max_body_bytes

    async def __call__(self, scope, receive, send):
        if scope["type"] != "http":
            return await self.app(scope, receive, send)

        async def wrapped_send(message):
            if message["type"] == "http.response.start":
                headers = MutableHeaders(scope=message)
                headers["X-Content-Type-Options"] = "nosniff"
                headers["X-Frame-Options"] = "DENY"
                headers["Referrer-Policy"] = "no-referrer"
                if scope["path"].startswith("/api/"):
                    headers["Cache-Control"] = "no-store"
                if (scope["path"] in ("/api/v1/auth/login", "/api/v1/auth/register")
                        and message["status"] >= 400):
                    logger.warning("Authentication request rejected (%s)", message["status"])
            await send(message)

        if (scope["method"] == "POST"
                and scope["path"].rstrip("/") in ("/api/v1/auth/login", "/api/v1/auth/register")):
            client = scope.get("client")
            ip = client[0] if client else "unknown"
            if not self.limiter.allowed(ip):
                return await JSONResponse({"success": False, "error": {
                    "code": "RATE_LIMITED", "message": "Vui lòng thử lại sau.",
                    "details": None}}, status_code=429,
                    headers={"Retry-After": "60"})(scope, receive, wrapped_send)
        if scope["method"] in ("POST", "PUT", "PATCH"):
            chunks = []
            size = 0
            while True:
                message = await receive()
                if message["type"] == "http.disconnect":
                    return
                size += len(message.get("body", b""))
                if size > self.max_body_bytes:
                    return await JSONResponse({"success": False, "error": {
                        "code": "PAYLOAD_TOO_LARGE", "message": "Yêu cầu quá lớn.",
                        "details": None}}, status_code=413)(scope, receive, wrapped_send)
                chunks.append(message.get("body", b""))
                if not message.get("more_body", False):
                    break

            async def replay_receive():
                nonlocal chunks
                if chunks is not None:
                    body = b"".join(chunks)
                    chunks = None
                    return {"type": "http.request", "body": body, "more_body": False}
                return await receive()

            return await self.app(scope, replay_receive, wrapped_send)
        return await self.app(scope, receive, wrapped_send)
