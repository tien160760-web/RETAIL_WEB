from uuid import uuid4

from sales_fixture import SalesCase, concurrent


class OrderCheckoutTests(SalesCase):
    def test_preview_and_snapshot(self):
        data = self.checkout_data()
        self.call("POST", "orders/checkout-preview", data, status=400)
        self.add(2)
        for _ in range(2):
            quote = self.call("POST", "orders/checkout-preview", data)
            self.assertTrue(quote["in_stock"])
            self.assertEqual(quote["items"][0]["available_qty"], 12)
            self.assertEqual(quote["total_amount"], "20.00")
        self.sql("UPDATE product_variants SET price=11")
        order = self.submit()
        self.assertEqual(order["total_amount"], "22.00")
        self.assertEqual((order["order_status"], order["payment_status"]), ("PENDING_CONFIRMATION", "UNPAID"))
        self.assertNotIn("unit_cost", order["items"][0])
        self.assertEqual(self.call("GET", "cart")["items"], [])
        self.sql("UPDATE customer_addresses SET city='Khác'; UPDATE product_variants SET price=12")
        self.assertEqual(self.call("GET", "orders/1"), order)
        self.assertEqual(order["shipping_address"], "12 A, Huế")
        self.assertEqual(self.rows("SELECT reserved_qty FROM inventory_levels WHERE branch_id=2"), [(2,)])
        self.assertEqual(self.rows("SELECT status FROM order_status_history"), [("PENDING_CONFIRMATION",)])

    def test_empty_invalid_and_unavailable(self):
        self.submit(status=400)
        self.add(4)
        data = self.checkout_data(branch=1)
        self.assertFalse(self.call("POST", "orders/checkout-preview", data)["in_stock"])
        self.assertEqual(self.submit(branch=1, status=409)["error"]["code"], "OUT_OF_STOCK")
        self.call("POST", "orders", data, status=422)
        for change, status in [({"address_id": 2}, 404), ({"branch_id": 0}, 422),
                               ({"total_amount": 1}, 422), ({"payment_method": "INVALID"}, 422)]:
            self.call("POST", "orders", data | change, key=str(uuid4()), status=status)
        self.sql("UPDATE branches SET is_active=false WHERE branch_id=2")
        self.submit(status=400)
        self.sql("UPDATE products SET is_active=false")
        self.submit(branch=1, status=409)
        self.assertEqual(self.rows("SELECT quantity FROM cart_items"), [(4,)])

    def test_last_unit_two_customers(self):
        self.sql("UPDATE inventory_levels SET on_hand_qty=1 WHERE branch_id=2")
        self.add()
        self.add(actor=6)
        results = concurrent(lambda: self.submit(status=None), lambda: self.submit(actor=6, status=None))
        self.assertEqual(sorted(r.status_code for r in results), [200, 409])
        self.assertEqual(self.rows("SELECT count(*) FROM orders"), [(1,)])
        self.assertEqual(self.rows("SELECT quantity FROM cart_items"), [(1,)])
        self.assertEqual(self.rows("SELECT reserved_qty FROM inventory_levels WHERE branch_id=2"), [(1,)])

    def test_concurrent_replay_and_conflicting_payload(self):
        key = str(uuid4())
        self.add()
        a, b = concurrent(lambda: self.submit(key=key), lambda: self.submit(key=key))
        self.assertEqual(a, b)
        self.add(2)
        self.assertEqual(self.submit(key=key), a)
        self.submit(key=key, method="ONLINE_PAYMENT", status=409)
        self.assertEqual(self.rows("SELECT quantity FROM cart_items"), [(2,)])
        self.assertEqual(self.rows("SELECT count(*) FROM orders"), [(1,)])
        self.assertEqual(self.rows("SELECT reserved_qty FROM inventory_levels WHERE branch_id=2"), [(1,)])

    def test_rollback_after_order_insert(self):
        self.add()
        self.sql("""CREATE FUNCTION refuse_delete() RETURNS trigger AS $$
                    BEGIN RAISE check_violation; END; $$ LANGUAGE plpgsql;
                    CREATE TRIGGER refuse_delete BEFORE DELETE ON cart_items
                    FOR EACH ROW EXECUTE FUNCTION refuse_delete()""")
        try:
            self.assertEqual(self.submit(status=409)["error"]["code"], "DATA_CONFLICT")
            for table in ("orders", "order_items", "order_status_history"):
                self.assertEqual(self.rows(f"SELECT count(*) FROM {table}"), [(0,)])
            self.assertEqual(self.rows("SELECT quantity FROM cart_items"), [(1,)])
            self.assertEqual(self.rows("SELECT reserved_qty FROM inventory_levels WHERE branch_id=2"), [(0,)])
        finally:
            self.sql("DROP TRIGGER refuse_delete ON cart_items; DROP FUNCTION refuse_delete()")

    def test_coupon_totals_and_release_on_cancel(self):
        self.sql("""INSERT INTO coupons(code,discount_type,discount_value,usage_limit,start_date,end_date)
                    VALUES ('TEST10','PERCENTAGE',10,1,now()-interval '1 day',now()+interval '1 day')""")
        self.add()
        data = self.checkout_data(code="test10")
        quote = self.call("POST", "orders/checkout-preview", data)
        self.assertEqual(quote["discount_amount"], "1.00")
        self.assertEqual(self.rows("SELECT used_count FROM coupons"), [(0,)])
        order = self.submit(code="test10")
        self.assertEqual(order["total_amount"], "9.00")
        self.assertEqual(self.rows("SELECT used_count FROM coupons"), [(1,)])
        self.assertEqual(self.rows("SELECT discount_amount FROM coupon_usages"), [(1,)])
        self.call("POST", "orders/1/cancel", {"reason": "Đổi ý"})
        self.assertEqual(self.rows("SELECT used_count FROM coupons"), [(0,)])
        self.assertEqual(self.rows("SELECT count(*) FROM coupon_usages"), [(0,)])
