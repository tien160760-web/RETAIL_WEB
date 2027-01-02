"""Initialize RBAC and the first real administrator on an empty migrated database."""
from __future__ import annotations

import argparse
import getpass
import re

from pydantic import EmailStr, TypeAdapter


def validate_admin(username: str, email: str, full_name: str, password: str) -> tuple[str, str, str]:
    username = username.strip()
    full_name = full_name.strip()
    if not re.fullmatch(r"[A-Za-z0-9_.-]{3,50}", username):
        raise ValueError("Username must be 3–50 letters, digits, dot, underscore or hyphen")
    email = str(TypeAdapter(EmailStr).validate_python(email.strip()))
    if len(email) > 255 or not 1 <= len(full_name) <= 100:
        raise ValueError("Email or full name is too long/empty")
    if not 12 <= len(password.encode('utf-8')) <= 72:
        raise ValueError("Administrator password must be 12–72 UTF-8 bytes")
    return username, email, full_name


def bootstrap_admin(database_url: str, *, username: str, email: str, full_name: str, password: str) -> bool:
    """Create exactly one explicitly named first admin; never elevate an existing user.

    Returns True if created, False for an unchanged repeat of the same admin.
    Refuses databases containing any other user. Standard roles are not demo data.
    """
    from sqlalchemy import create_engine, select, text
    from sqlalchemy.orm import Session
    from app.models import User, UserRole, Role
    from app.core.permissions import ROLE_PERMISSION_MATRIX
    from scripts.seed_dev import _ensure_role, _ensure_permissions, _ensure_role_permissions
    import bcrypt

    username, email, full_name = validate_admin(username, email, full_name, password)
    engine = create_engine(database_url, hide_parameters=True)
    try:
        if engine.dialect.name != "postgresql":
            raise ValueError("Bootstrap requires PostgreSQL")
        with Session(engine) as session, session.begin():
            # Serialize first-admin initialization in the target schema. Never run as a web endpoint.
            session.execute(text("SELECT pg_advisory_xact_lock(hashtext(current_schema()), hashtext('first_retail_admin'))"))
            existing = session.scalar(select(User).where(User.username == username, User.email == email))
            if existing is not None:
                assigned = session.scalar(select(Role.role_id).join(UserRole).where(UserRole.user_id == existing.user_id, Role.role_name == 'ADMIN'))
                if assigned is not None:
                    return False
                raise ValueError("Existing account is not an administrator; bootstrap refuses elevation")
            if session.scalar(select(User.user_id).limit(1)) is not None:
                raise ValueError("Database already has users; bootstrap is only for first administration")
            roles = {name: _ensure_role(session, name, name.replace('_', ' ').title()) for name in ROLE_PERMISSION_MATRIX}
            permission_ids = _ensure_permissions(session)
            _ensure_role_permissions(session, roles, permission_ids)
            user = User(username=username, email=email, full_name=full_name,
                        password_hash=bcrypt.hashpw(password.encode('utf-8'), bcrypt.gensalt()).decode('ascii'),
                        is_active=True)
            session.add(user)
            session.flush()
            session.add(UserRole(user_id=user.user_id, role_id=roles['ADMIN'].role_id))
        return True
    finally:
        engine.dispose()


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--username', required=True)
    parser.add_argument('--email', required=True)
    parser.add_argument('--full-name', required=True)
    parser.add_argument('--apply', action='store_true', help='Confirm first administrator initialization in the configured database')
    args = parser.parse_args()
    if not args.apply:
        parser.error('--apply is required; no database changes made')
    from app.core.config import settings
    password = getpass.getpass('First administrator password: ')
    if password != getpass.getpass('Repeat password: '):
        parser.error('Passwords do not match')
    try:
        created = bootstrap_admin(settings.DATABASE_URL, username=args.username, email=args.email, full_name=args.full_name, password=password)
    except ValueError as exc:
        parser.error(str(exc))
    print('First administrator created; no business data added.' if created else 'Same administrator already exists; no changes.')


if __name__ == '__main__':
    main()
