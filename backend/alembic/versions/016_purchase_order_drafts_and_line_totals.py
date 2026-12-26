"""purchase order drafts and line totals

Revision ID: 016
Revises: 013
Create Date: 2026-12-25 20:24:39.974389

"""
from typing import Sequence, Union

from alembic import op


# revision identifiers, used by Alembic.
revision: str = '016'
down_revision: Union[str, None] = '013'
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def _checks(statuses: str, amount: str) -> None:
    op.drop_constraint("chk_purchase_orders_status_valid", "purchase_orders", type_="check")
    op.create_check_constraint("chk_purchase_orders_status_valid", "purchase_orders",
                               f"status IN ({statuses})")
    op.drop_constraint("chk_po_items_cost_valid", "purchase_order_items", type_="check")
    op.create_check_constraint("chk_po_items_cost_valid", "purchase_order_items",
                               f"unit_cost > 0 AND {amount}")


ORIGINAL = "'PENDING_RECEIPT', 'PARTIALLY_RECEIVED', 'COMPLETED', 'CANCELLED'"


def upgrade() -> None:
    # PostgreSQL validates existing rows. A mismatch rolls back the entire revision.
    _checks("'DRAFT', " + ORIGINAL, "line_total = ordered_qty * unit_cost")


def downgrade() -> None:
    # Never rewrite draft orders to make a downgrade succeed.
    _checks(ORIGINAL, "line_total >= 0")
