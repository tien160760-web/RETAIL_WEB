"""Support the ordered, skip-locked search for unpaid orders in expire_one."""

from alembic import op

revision = "015"
down_revision = "014"


def upgrade():
    op.create_index(
        "ix_orders_expiry", "orders",
        ["order_status", "payment_status", "created_at", "order_id"],
    )


def downgrade():
    op.drop_index("ix_orders_expiry", table_name="orders")
