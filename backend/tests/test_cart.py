from sales_fixture import SalesCase, concurrent


class CartTests(SalesCase):
    def test_auth_and_branches(self):
        self.call("GET", "cart", actor=None, status=401)
        self.call("GET", "cart", actor=3, status=403)
        self.call("GET", "branches", status=403)
        self.sql("UPDATE branches SET is_active=false WHERE branch_id=2")
        self.assertEqual(self.call("GET", "customer/branches"),
                         [{"branch_id": 1, "branch_name": "A", "address": "Test"}])
        self.add(4, status=409)

    def test_merge_update_delete_ownership(self):
        self.assertEqual(self.call("GET", "cart")["items"], [])
        line = self.add()["items"][0]
        self.assertNotIn("cost_price", line)
        self.assertEqual(self.add(2)["subtotal_amount"], "30.00")
        path = f"cart/items/{line['cart_item_id']}"
        self.call("PATCH", path, {"quantity": 4}, actor=6, status=404)
        self.call("DELETE", path, actor=6, status=404)
        self.assertEqual(self.call("GET", "cart", actor=6)["items"], [])
        self.assertEqual(self.call("PATCH", path, {"quantity": 12})["subtotal_amount"], "120.00")
        self.call("PATCH", path, {"quantity": 13}, status=409)
        self.assertEqual(self.call("DELETE", path)["items"], [])
        self.add()
        self.assertEqual(self.call("DELETE", "cart")["items"], [])

    def test_validation_and_visibility(self):
        for invalid in (0, -1, True, 1.5, "1", 2147483648):
            with self.subTest(quantity=invalid):
                error = self.add(invalid, status=422)
                self.assertEqual(error["error"]["code"], "VALIDATION_ERROR")
        self.add(variant=2, status=409)
        self.add(variant=999, status=409)
        self.add(12)
        self.add(status=409)
        for table in ("product_variants", "products", "categories"):
            self.sql(f"UPDATE {table} SET is_active=false")
            self.assertFalse(self.call("GET", "cart")["items"][0]["available"])
            self.assertEqual(self.add(status=409)["error"]["code"], "UNAVAILABLE")
            self.sql(f"UPDATE {table} SET is_active=true")

    def test_concurrent_first_add(self):
        concurrent(self.add, self.add)
        self.assertEqual(self.rows("SELECT quantity FROM cart_items"), [(2,)])
        self.assertEqual(self.rows("SELECT reserved_qty FROM inventory_levels WHERE branch_id=2"), [(0,)])
