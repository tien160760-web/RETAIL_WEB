from sqlalchemy.orm import Session

from app.core.exceptions import AppException
from app.models.rbac import CustomerAddress
from app.repositories.address_repository import AddressRepository
from app.repositories.user_repository import UserRepository
from app.services.transaction import transaction


class AddressService:
    def __init__(self, db: Session):
        self.db = db
        self.addresses = AddressRepository(db)
        self.users = UserRepository(db)

    def list_addresses(self, user_id, page, page_size):
        items, total = self.addresses.list_for_user(user_id, page, page_size)
        return {"items": items, "total": total, "page": page, "page_size": page_size}

    def _owned_address(self, user_id, address_id):
        address = self.addresses.get_owned(user_id, address_id)
        if address is None:
            raise AppException("ADDRESS_NOT_FOUND", "Khong tim thay dia chi", 404)
        return address

    def create(self, user_id, payload):
        with transaction(self.db):
            # Lock the parent even when the address book is empty.
            self.users.lock_by_id(user_id)
            values = payload.model_dump()
            if self.addresses.first_for_user(user_id) is None:
                values["is_default"] = True
            if values["is_default"]:
                self.addresses.clear_default(user_id)
            address = CustomerAddress(user_id=user_id, **values)
            self.addresses.add(address)
        return address

    def update(self, user_id, address_id, payload):
        with transaction(self.db):
            self.users.lock_by_id(user_id)
            address = self._owned_address(user_id, address_id)
            changes = payload.model_dump(exclude_unset=True)
            if address.is_default and changes.get("is_default") is False:
                raise AppException(
                    "DEFAULT_ADDRESS_REQUIRED", "Hay chon dia chi khac lam mac dinh truoc", 400
                )
            if changes.get("is_default") is True:
                self.addresses.clear_default(user_id)
            self.addresses.update(address, changes)
        return address

    def delete(self, user_id, address_id):
        with transaction(self.db):
            self.users.lock_by_id(user_id)
            address = self._owned_address(user_id, address_id)
            was_default = address.is_default
            self.addresses.delete(address)
            if was_default:
                replacement = self.addresses.first_for_user(user_id)
                if replacement is not None:
                    self.addresses.update(replacement, {"is_default": True})
