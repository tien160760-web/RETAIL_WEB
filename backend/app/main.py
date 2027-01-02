from fastapi.middleware.cors import CORSMiddleware
from app.core.config import settings
from app.core.hardening import SecurityMiddleware
from fastapi import FastAPI, HTTPException
from fastapi.exceptions import RequestValidationError
from starlette.exceptions import HTTPException as StarletteHTTPException

from app.api.v1.endpoints import inventory, procurement_branches, purchase_orders, receipts, suppliers
from app.api.v1.endpoints.auth import router as auth_router
from app.api.v1.endpoints.addresses import router as address_router
from app.api.v1.endpoints import cart, fulfillment, orders
from app.api.v1.endpoints import coupons, reviews
from app.api.v1.endpoints.staff import router as staff_router
from app.api.v1.endpoints import catalog
from app.api.v1.endpoints import stock_operations
from app.api.v1.endpoints.returns import router as returns_router
from app.api.v1.endpoints import reports
from app.api.v1.endpoints.branches import router as branch_router
from app.core.exceptions import AppException
from app.core.exception_handlers import (
    app_exception_handler,
    validation_exception_handler,
    http_exception_handler,
    unexpected_exception_handler,
)


app = FastAPI(
    title="RETAIL_WEB API",
    description="Backend API for Multi-Branch Retail Management System",
    version="0.1.0",
    docs_url=None if settings.PRODUCTION else "/docs",
    redoc_url=None if settings.PRODUCTION else "/redoc",
    openapi_url=None if settings.PRODUCTION else "/openapi.json",
)
app.add_middleware(
        CORSMiddleware,
    allow_origins=settings.CORS_ORIGINS,
    allow_credentials=False,
    allow_methods=["*"],
    allow_headers=["*"],
)
app.add_middleware(SecurityMiddleware, auth_limit=settings.AUTH_REQUESTS_PER_MINUTE)



# Đăng ký các Exception Handler
app.add_exception_handler(
    AppException,
    app_exception_handler
)

app.add_exception_handler(
    RequestValidationError,
    validation_exception_handler
)

app.add_exception_handler(
    StarletteHTTPException,
    http_exception_handler
)

app.add_exception_handler(
    Exception,
    unexpected_exception_handler
)


# Đăng ký Authentication Router
app.include_router(
    auth_router,
    prefix="/api/v1"
)

# Đăng ký Customer Address Router
app.include_router(
    address_router,
    prefix="/api/v1"
)

app.include_router(cart.router, prefix="/api/v1")
app.include_router(orders.router, prefix="/api/v1")
app.include_router(fulfillment.router, prefix="/api/v1")
app.include_router(coupons.admin_router, prefix="/api/v1")
app.include_router(coupons.router, prefix="/api/v1")
app.include_router(reviews.router, prefix="/api/v1")

# Đăng ký Staff Management Router
app.include_router(
    staff_router,
    prefix="/api/v1"
)

# Đăng ký Branch Management Router
app.include_router(
    branch_router,
    prefix="/api/v1"
)

app.include_router(catalog.router, prefix="/api/v1")
app.include_router(catalog.admin_router, prefix="/api/v1")
app.include_router(reports.router, prefix="/api/v1")

for router in (
    stock_operations.router,
    suppliers.router, purchase_orders.router, receipts.router, inventory.router, procurement_branches.router,
):
    app.include_router(router, prefix="/api/v1")


app.include_router(returns_router, prefix="/api/v1")

@app.get("/health", tags=["Health"])
def health_check():
    return {
        "status": "ok",
        "message": "RETAIL_WEB Backend is running"
    }
