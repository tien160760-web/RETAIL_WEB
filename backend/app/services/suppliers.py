from app.models import Supplier
from app.repositories import purchasing as repo
from app.services.transaction import transaction

READ = ("SUPPLIER_MANAGE", "PO_CREATE", "PO_RECEIVE")


def list_suppliers(db, actor, filters):
    repo.authorized_roles(db, actor, *READ)
    return repo.suppliers(db, filters)


def get_supplier(db, actor, supplier_id):
    repo.authorized_roles(db, actor, *READ)
    return repo.supplier(db, supplier_id)


def save(db, actor, payload, supplier_id=None):
    with transaction(db, "SUPPLIER_CONFLICT", "Mã nhà cung cấp đã tồn tại"):
        repo.authorized_roles(db, actor, "SUPPLIER_MANAGE")
        row = Supplier() if supplier_id is None else repo.supplier(db, supplier_id, lock=True)
        for key, value in payload.model_dump(exclude_unset=True).items():
            setattr(row, key, value)
        db.add(row)
        db.flush()
        db.refresh(row)
        return row
