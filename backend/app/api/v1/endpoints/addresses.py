## endpoint quản lý địa chỉ khách hàng
from fastapi import APIRouter, Depends, Path, Query, Response
from sqlalchemy.orm import Session

from app.core.database import get_db
from app.core.dependencies import require_role
from app.models.rbac import User
from app.schemas.address_schema import (
    AddressCreateRequest, AddressUpdateRequest, AddressResponse, AddressListResponse,
)
from app.services.address_service import AddressService


router = APIRouter(prefix="/auth/me/addresses", tags=["Customer addresses (UC03)"])
customer_only = require_role("CUSTOMER")

@router.get("", response_model=AddressListResponse)
def list_addresses(
    page: int = Query(1, ge=1), page_size: int = Query(20, ge=1, le=100),
    current_user: User = Depends(customer_only), db: Session = Depends(get_db),
):
    return AddressService(db).list_addresses(current_user.user_id, page, page_size)

@router.post("", response_model=AddressResponse, status_code=201)
def create_address(
    payload: AddressCreateRequest,
    current_user: User = Depends(customer_only), db: Session = Depends(get_db),
):
    return AddressService(db).create(current_user.user_id, payload)

@router.put("/{address_id}", response_model=AddressResponse)
def update_address(
    payload: AddressUpdateRequest, address_id: int = Path(ge=1, le=2147483647),
    current_user: User = Depends(customer_only), db: Session = Depends(get_db),
):
    return AddressService(db).update(current_user.user_id, address_id, payload)

@router.delete("/{address_id}", status_code=204)
def delete_address(
    address_id: int = Path(ge=1, le=2147483647),
    current_user: User = Depends(customer_only), db: Session = Depends(get_db),
):
    AddressService(db).delete(current_user.user_id, address_id)
    return Response(status_code=204)
