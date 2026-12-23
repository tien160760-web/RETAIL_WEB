from sqlalchemy import func, select, update
from sqlalchemy.orm import Session

from app.models.rbac import CustomerAddress


class AddressRepository:
    def __init__(self, db: Session):
        self.db = db

    def list_for_user(self, user_id, page, page_size):
        condition = CustomerAddress.user_id == user_id
        total = self.db.scalar(select(func.count()).select_from(CustomerAddress).where(condition))
        items = self.db.scalars(
            select(CustomerAddress).where(condition)
            .order_by(CustomerAddress.is_default.desc(), CustomerAddress.address_id)
            .offset((page - 1) * page_size).limit(page_size)
        )
        return list(items), total

    def get_owned(self, user_id, address_id):
        return self.db.scalar(select(CustomerAddress).where(
            CustomerAddress.user_id == user_id, CustomerAddress.address_id == address_id
        ).execution_options(populate_existing=True))

    def first_for_user(self, user_id):
        return self.db.scalar(select(CustomerAddress).where(
            CustomerAddress.user_id == user_id
        ).order_by(CustomerAddress.address_id).limit(1))

    def clear_default(self, user_id):
        self.db.execute(update(CustomerAddress).where(
            CustomerAddress.user_id == user_id, CustomerAddress.is_default.is_(True)
        ).values(is_default=False))

    def add(self, address):
        self.db.add(address)
        self.db.flush()

    def update(self, address, changes):
        for name, value in changes.items():
            setattr(address, name, value)
        self.db.flush()

    def delete(self, address):
        self.db.delete(address)
        self.db.flush()
