from contextlib import contextmanager

from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app.core.exceptions import AppException


@contextmanager
def transaction(db: Session, conflict_code="DATA_CONFLICT", conflict_message="Du lieu bi xung dot"):
    """Finish the request transaction, including reads started by authentication."""
    try:
        yield
        db.commit()
    except IntegrityError as exc:
        db.rollback()
        raise AppException(conflict_code, conflict_message, 409) from exc
    except Exception:
        db.rollback()
        raise
