"""join database workflows and procurement

Revision ID: 017
Revises: 015, 016
Create Date: 2026-12-26 13:09:13.436962

"""
from typing import Sequence, Union


# revision identifiers, used by Alembic.
revision: str = '017'
down_revision: Union[str, None] = ('015', '016')
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    pass


def downgrade() -> None:
    pass
