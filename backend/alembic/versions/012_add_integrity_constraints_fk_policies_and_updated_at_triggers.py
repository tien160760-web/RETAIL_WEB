"""Add data integrity checks, FK policies, and updated_at triggers."""

from typing import Sequence, Union

from alembic import op


revision: str = "012"
down_revision: Union[str, None] = "011"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


CHECK_CONSTRAINTS = (
    ("orders", "chk_orders_amounts_non_negative",
     "subtotal_amount >= 0 AND discount_amount >= 0 AND "
     "discount_amount <= subtotal_amount AND shipping_fee >= 0 "
     "AND total_amount >= 0"),
    ("orders", "chk_orders_total_formula",
     "total_amount = subtotal_amount - discount_amount + shipping_fee"),
    ("orders", "chk_orders_payment_method",
     "payment_method IN ('COD', 'ONLINE_PAYMENT')"),
    ("orders", "chk_orders_payment_status",
     "payment_status IN ('UNPAID', 'PAID', 'REFUND_PENDING', 'REFUNDED')"),
    ("orders", "chk_orders_order_status",
     "order_status IN ('PENDING_PAYMENT', 'PENDING_CONFIRMATION', 'CONFIRMED', "
     "'PREPARING', 'SHIPPING', 'COMPLETED', 'CANCELLED')"),
    ("order_items", "chk_order_items_amounts_non_negative",
     "unit_price >= 0 AND unit_cost >= 0 AND line_total >= 0"),
    ("payments", "chk_payments_amount_positive", "amount > 0"),
    ("payments", "chk_payments_status_valid",
     "status IN ('PENDING', 'SUCCESS', 'FAILED')"),
    ("refunds", "chk_refunds_amount_positive", "amount > 0"),
    ("refunds", "chk_refunds_status_valid",
     "status IN ('PENDING', 'COMPLETED', 'FAILED')"),
    ("coupons", "chk_coupons_amounts_valid",
     "min_order_amount >= 0 AND used_count >= 0"),
    ("coupons", "chk_coupons_max_discount_valid",
     "max_discount_amount IS NULL OR max_discount_amount >= 0"),
    ("coupons", "chk_coupons_usage_valid",
     "usage_limit IS NULL OR (usage_limit > 0 AND used_count <= usage_limit)"),
    ("coupons", "chk_coupons_discount_type_valid",
     "discount_type IN ('PERCENTAGE', 'FIXED_AMOUNT')"),
    ("coupons", "chk_coupons_percentage_limit",
     "discount_type <> 'PERCENTAGE' OR discount_value <= 100"),
    ("purchase_orders", "chk_purchase_orders_status_valid",
     "status IN ('PENDING_RECEIPT', 'PARTIALLY_RECEIVED', 'COMPLETED', 'CANCELLED')"),
    ("stock_transfers", "chk_stock_transfers_status_valid",
     "status IN ('PENDING', 'IN_TRANSIT', 'COMPLETED', 'CANCELLED')"),
    ("inventory_adjustments", "chk_inventory_adjustments_status_valid",
     "status IN ('PENDING_APPROVAL', 'APPROVED', 'REJECTED')"),
    ("shipments", "chk_shipments_shipping_status_valid",
     "shipping_status IN ('WAITING_PICKUP', 'HANDED_TO_CARRIER', 'IN_TRANSIT', "
     "'DELIVERED', 'DELIVERY_FAILED')"),
    ("returns", "chk_returns_status_valid",
     "status IN ('REQUESTED', 'APPROVED', 'REJECTED', 'COMPLETED')"),
)


UPGRADE_FK_POLICIES = (
    ("carts", "carts_user_id_fkey", "CASCADE"),
    ("cart_items", "cart_items_cart_id_fkey", "CASCADE"),
    ("order_items", "order_items_order_id_fkey", "RESTRICT"),
    ("order_status_history", "order_status_history_order_id_fkey", "CASCADE"),
    ("payments", "payments_order_id_fkey", "RESTRICT"),
    ("shipments", "shipments_order_id_fkey", "RESTRICT"),
    ("coupon_usages", "coupon_usages_order_id_fkey", "RESTRICT"),
    ("coupon_usages", "coupon_usages_coupon_id_fkey", "CASCADE"),
    ("coupon_usages", "coupon_usages_user_id_fkey", "CASCADE"),
    ("product_reviews", "product_reviews_order_item_id_fkey", "CASCADE"),
    ("returns", "returns_order_id_fkey", "RESTRICT"),
    ("return_items", "return_items_return_id_fkey", "CASCADE"),
    ("refunds", "refunds_order_id_fkey", "RESTRICT"),
    ("refunds", "refunds_return_id_fkey", "RESTRICT"),
    ("branches", "branches_manager_user_id_fkey", "SET NULL"),
    ("orders", "orders_processed_by_staff_id_fkey", "SET NULL"),
    ("orders", "orders_cancelled_by_fkey", "SET NULL"),
    ("stock_transfers", "stock_transfers_approved_by_fkey", "SET NULL"),
    ("stock_transfers", "stock_transfers_received_by_fkey", "SET NULL"),
    ("order_status_history", "order_status_history_changed_by_fkey", "SET NULL"),
    ("shipments", "shipments_updated_by_fkey", "SET NULL"),
    ("returns", "returns_processed_by_staff_id_fkey", "SET NULL"),
    ("refunds", "refunds_processed_by_fkey", "SET NULL"),
    ("inventory_adjustments", "inventory_adjustments_approved_by_fkey", "SET NULL"),
    ("stock_movements", "stock_movements_created_by_fkey", "SET NULL"),
    ("orders", "orders_customer_user_id_fkey", "RESTRICT"),
    ("orders", "orders_branch_id_fkey", "RESTRICT"),
    ("orders", "orders_coupon_id_fkey", "RESTRICT"),
    ("purchase_orders", "purchase_orders_supplier_id_fkey", "RESTRICT"),
    ("purchase_orders", "purchase_orders_branch_id_fkey", "RESTRICT"),
    ("purchase_orders", "purchase_orders_created_by_fkey", "RESTRICT"),
)


FK_COLUMNS = {
    "carts_user_id_fkey": ("carts", "user_id", "users", "user_id"),
    "cart_items_cart_id_fkey": ("cart_items", "cart_id", "carts", "cart_id"),
    "order_items_order_id_fkey": ("order_items", "order_id", "orders", "order_id"),
    "order_status_history_order_id_fkey": ("order_status_history", "order_id", "orders", "order_id"),
    "payments_order_id_fkey": ("payments", "order_id", "orders", "order_id"),
    "shipments_order_id_fkey": ("shipments", "order_id", "orders", "order_id"),
    "coupon_usages_order_id_fkey": ("coupon_usages", "order_id", "orders", "order_id"),
    "coupon_usages_coupon_id_fkey": ("coupon_usages", "coupon_id", "coupons", "coupon_id"),
    "coupon_usages_user_id_fkey": ("coupon_usages", "user_id", "users", "user_id"),
    "product_reviews_order_item_id_fkey": ("product_reviews", "order_item_id", "order_items", "order_item_id"),
    "returns_order_id_fkey": ("returns", "order_id", "orders", "order_id"),
    "return_items_return_id_fkey": ("return_items", "return_id", "returns", "return_id"),
    "refunds_order_id_fkey": ("refunds", "order_id", "orders", "order_id"),
    "refunds_return_id_fkey": ("refunds", "return_id", "returns", "return_id"),
    "branches_manager_user_id_fkey": ("branches", "manager_user_id", "users", "user_id"),
    "orders_processed_by_staff_id_fkey": ("orders", "processed_by_staff_id", "users", "user_id"),
    "orders_cancelled_by_fkey": ("orders", "cancelled_by", "users", "user_id"),
    "stock_transfers_approved_by_fkey": ("stock_transfers", "approved_by", "users", "user_id"),
    "stock_transfers_received_by_fkey": ("stock_transfers", "received_by", "users", "user_id"),
    "order_status_history_changed_by_fkey": ("order_status_history", "changed_by", "users", "user_id"),
    "shipments_updated_by_fkey": ("shipments", "updated_by", "users", "user_id"),
    "returns_processed_by_staff_id_fkey": ("returns", "processed_by_staff_id", "users", "user_id"),
    "refunds_processed_by_fkey": ("refunds", "processed_by", "users", "user_id"),
    "inventory_adjustments_approved_by_fkey": ("inventory_adjustments", "approved_by", "users", "user_id"),
    "stock_movements_created_by_fkey": ("stock_movements", "created_by", "users", "user_id"),
    "orders_customer_user_id_fkey": ("orders", "customer_user_id", "users", "user_id"),
    "orders_branch_id_fkey": ("orders", "branch_id", "branches", "branch_id"),
    "orders_coupon_id_fkey": ("orders", "coupon_id", "coupons", "coupon_id"),
    "purchase_orders_supplier_id_fkey": ("purchase_orders", "supplier_id", "suppliers", "supplier_id"),
    "purchase_orders_branch_id_fkey": ("purchase_orders", "branch_id", "branches", "branch_id"),
    "purchase_orders_created_by_fkey": ("purchase_orders", "created_by", "users", "user_id"),
}


UPDATED_AT_TABLES = (
    "users",
    "branches",
    "customer_addresses",
    "products",
    "product_variants",
    "suppliers",
    "inventory_levels",
    "purchase_orders",
    "carts",
    "orders",
    "shipments",
    "returns",
)


def upgrade() -> None:
    for table_name, constraint_name, expression in CHECK_CONSTRAINTS:
        op.create_check_constraint(constraint_name, table_name, expression)

    for table_name, constraint_name, ondelete in UPGRADE_FK_POLICIES:
        if constraint_name not in FK_COLUMNS or ondelete is None:
            continue
        source_table, source_column, target_table, target_column = FK_COLUMNS[constraint_name]
        op.drop_constraint(constraint_name, source_table, type_="foreignkey")
        op.create_foreign_key(
            constraint_name,
            source_table,
            target_table,
            [source_column],
            [target_column],
            ondelete=ondelete,
        )

    op.execute(
        """
        CREATE OR REPLACE FUNCTION set_updated_at()
        RETURNS TRIGGER AS $$
        BEGIN
            NEW.updated_at = NOW();
            RETURN NEW;
        END;
        $$ LANGUAGE plpgsql
        """
    )
    for table_name in UPDATED_AT_TABLES:
        op.execute(
            f"""
            CREATE TRIGGER {table_name}_set_updated_at
            BEFORE UPDATE ON {table_name}
            FOR EACH ROW EXECUTE FUNCTION set_updated_at()
            """
        )


def downgrade() -> None:
    for table_name in reversed(UPDATED_AT_TABLES):
        op.execute(
            f"DROP TRIGGER IF EXISTS {table_name}_set_updated_at ON {table_name}"
        )
    op.execute("DROP FUNCTION IF EXISTS set_updated_at()")

    for table_name, constraint_name, _ondelete in reversed(UPGRADE_FK_POLICIES):
        if constraint_name not in FK_COLUMNS:
            continue
        source_table, source_column, target_table, target_column = FK_COLUMNS[constraint_name]
        op.drop_constraint(constraint_name, source_table, type_="foreignkey")
        downgrade_ondelete = "SET NULL" if constraint_name == "branches_manager_user_id_fkey" else None
        op.create_foreign_key(
            constraint_name,
            source_table,
            target_table,
            [source_column],
            [target_column],
            ondelete=downgrade_ondelete,
        )

    for table_name, constraint_name, _expression in reversed(CHECK_CONSTRAINTS):
        op.drop_constraint(constraint_name, table_name, type_="check")
