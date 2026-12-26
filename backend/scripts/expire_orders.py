from app.core.database import SessionLocal
from app.services.checkout import expire_one


if __name__ == "__main__":
    for _ in range(500):
        with SessionLocal() as session:
            if not expire_one(session):
                break
