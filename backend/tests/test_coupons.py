from datetime import datetime, timedelta, timezone

from sqlalchemy.orm import Session

from app.services.checkout import expire_one
from sales_fixture import SalesCase, concurrent


def coupon_data(code="SAVE10", **changes):
    now = datetime.now(timezone.utc)
    return {
        "code": code, "discount_type": "PERCENTAGE", "discount_value": "10.00",
        "start_date": (now - timedelta(days=1)).isoformat(),
        "end_date": (now + timedelta(days=1)).isoformat(),
    } | changes


class CouponTests(SalesCase):
    def setUp(self):
        super().setUp()
        self.sql("TRUNCATE coupons RESTART IDENTITY CASCADE")

    def create(self, code="SAVE10", status=201, **changes):
        return self.call("POST", "admin/coupons", coupon_data(code, **changes), actor=3, status=status)

    def validate(self, code="SAVE10", status=200):
        return self.call("POST", "coupons/validate", {"coupon_code": code}, status=status)

    def legacy_codes(self):
        # Existing UNIQUE(code) allows both spellings with different discounts.
        self.sql("""
            INSERT INTO coupons(code,discount_type,discount_value,start_date,end_date)
            VALUES ('sale','PERCENTAGE',90,now()-interval '1 day',now()+interval '1 day'),
                   ('SALE','PERCENTAGE',10,now()-interval '1 day',now()+interval '1 day')
        """)

    def legacy_tab_code(self, *, duplicate=False):
        self.create("OLD")
        if duplicate:
            self.create("SALE", discount_value=90)
        self.sql("UPDATE coupons SET code='\tSALE' WHERE coupon_id=1")

    def assert_ambiguous_checkout(self, validate_code, preview_code, order_code):
        self.add()
        preview = self.checkout_data(code=preview_code)
        for response in (self.validate(validate_code, status=409),
                         self.call("POST", "orders/checkout-preview", preview, status=409),
                         self.submit(code=order_code, status=409)):
            self.assertEqual(response["error"]["code"], "COUPON_AMBIGUOUS")
        self.assertEqual(self.rows("SELECT used_count FROM coupons ORDER BY coupon_id"), [(0,), (0,)])
        self.assertEqual(self.rows("SELECT count(*) FROM coupon_usages"), [(0,)])
        self.assertEqual(self.rows("SELECT count(*) FROM orders"), [(0,)])
        self.assertEqual(self.rows("SELECT quantity FROM cart_items"), [(1,)])
        self.assertEqual(self.rows("SELECT reserved_qty FROM inventory_levels WHERE branch_id=2"), [(0,)])

    def test_ambiguous_coupon_rejected_at_all_checkout_steps(self):
        self.legacy_codes()
        self.assert_ambiguous_checkout("sale", "Sale", "SALE")

    def test_ambiguous_codes_excluded_before_pagination_but_visible_to_admin(self):
        self.legacy_codes()
        self.create("OTHER")
        page = self.call("GET", "coupons/available?page_size=1")
        self.assertEqual(page["total"], 1)
        self.assertEqual(page["items"][0]["code"], "OTHER")
        self.assertEqual(self.call("GET", "coupons/available?page_size=1&page=2")["items"], [])
        self.assertEqual(self.call("GET", "admin/coupons", actor=3)["total"], 3)
        self.create("SaLe", status=409)
        self.call("PATCH", "admin/coupons/3", {"code": "sale", "is_active": False}, actor=3, status=409)

    def test_admin_can_disable_duplicates_without_falling_back_to_another_discount(self):
        self.legacy_codes()
        self.add()
        disabled = self.call("PATCH", "admin/coupons/2", {"is_active": False}, actor=3)
        self.assertFalse(disabled["is_active"])
        self.assertEqual(self.call("GET", "coupons/available")["total"], 0)
        self.assertEqual(self.submit(code="SALE", status=409)["error"]["code"], "COUPON_AMBIGUOUS")
        self.call("PATCH", "admin/coupons/2", {"is_active": True}, actor=3, status=409)
        self.call("PATCH", "admin/coupons/1", {"code": "sale", "is_active": False}, actor=3)
        self.assertEqual(self.rows("SELECT code,is_active FROM coupons ORDER BY coupon_id"),
                         [("sale", False), ("SALE", False)])
        self.call("PATCH", "admin/coupons/1", {"code": "ARCHIVED90"}, actor=3)
        self.call("PATCH", "admin/coupons/2", {"is_active": True}, actor=3)
        self.assertEqual(self.validate("sale")["total_amount"], "9.00")
        self.assertEqual(self.submit(code="SALE")["total_amount"], "9.00")
        self.assertEqual(self.rows("SELECT coupon_id,discount_amount FROM coupon_usages"), [(2, 1)])

    def test_legacy_lowercase_code_still_works_when_unique(self):
        self.create()
        self.sql("UPDATE coupons SET code='save10'")
        self.create("SAVE10", status=409)
        self.add()
        self.assertEqual(self.validate("  SaVe10  ")["discount_amount"], "1.00")
        self.assertEqual(self.submit(code="SAVE10")["coupon_id"], 1)

    def test_legacy_tab_blocks_duplicate_create_and_rename(self):
        self.legacy_tab_code()
        duplicate = self.create("SALE", discount_value=90, status=409)
        self.assertEqual(duplicate["error"]["code"], "COUPON_DUPLICATE")
        other = self.create("OTHER")
        renamed = self.call("PATCH", f"admin/coupons/{other['coupon_id']}", {"code": "sale"},
                            actor=3, status=409)
        self.assertEqual(renamed["error"]["code"], "COUPON_DUPLICATE")
        self.assertEqual(self.rows("SELECT code FROM coupons ORDER BY coupon_id"), [("\tSALE",), ("OTHER",)])

    def test_unique_legacy_tab_applies_the_original_discount(self):
        self.legacy_tab_code()
        self.add()
        preview = self.call("POST", "orders/checkout-preview", self.checkout_data(code="SALE"))
        self.assertEqual(self.validate("\tSALE")["total_amount"], "9.00")
        self.assertEqual(preview["total_amount"], "9.00")
        order = self.submit(code="\tSALE")
        self.assertEqual((order["coupon_id"], order["total_amount"]), (1, "9.00"))
        self.assertEqual(self.rows("SELECT coupon_id,discount_amount FROM coupon_usages"), [(1, 1)])

    def test_legacy_tab_collision_cannot_redirect_to_another_discount(self):
        self.legacy_tab_code(duplicate=True)
        self.assertEqual(self.call("GET", "coupons/available")["total"], 0)
        self.assert_ambiguous_checkout("\tSALE", "\tSALE", "\tSALE")
        disabled = self.call("PATCH", "admin/coupons/1", {"code": "SALE", "is_active": False}, actor=3)
        self.assertEqual((disabled["code"], disabled["is_active"]), ("\tSALE", False))
        self.assertEqual(self.validate("SALE", status=409)["error"]["code"], "COUPON_AMBIGUOUS")

    def test_coupon_whitespace_matches_at_both_ends_only(self):
        self.create("OLD")
        self.sql("UPDATE coupons SET code='\u00a0\t\x1csale\r\n\u3000' WHERE coupon_id=1")
        self.create("SALE", status=409)
        self.add()
        self.assertEqual(self.validate("\x1d Sale\u2003\x1f")["total_amount"], "9.00")
        self.validate("SA\tLE", status=422)
        self.submit(code="SA\tLE", status=404)
        self.submit(code="\x1c\x1e", status=422)
        self.assertEqual(self.submit(code=" \nsale\x1e")["coupon_id"], 1)

    def test_admin_and_customer_scope(self):
        self.call("GET", "admin/coupons", actor=None, status=401)
        self.call("GET", "admin/coupons", status=403)
        self.call("POST", "admin/coupons", coupon_data(), actor=4, status=403)
        self.call("GET", "coupons/available", actor=3, status=403)
        row = self.create(" save10 ")
        self.assertEqual(row["code"], "SAVE10")
        self.assertEqual(self.call("GET", "admin/coupons/1", actor=3), row)
        self.call("PATCH", "admin/coupons/1", {"is_active": False}, status=403)
        self.create("Save10", status=409)
        self.create("OTHER")
        page = self.call("GET", "admin/coupons?page=2&page_size=1", actor=3)
        self.assertEqual((page["total"], page["items"]), (2, [row]))
        self.call("PATCH", "admin/coupons/2", {"code": "save10"}, actor=3, status=409)
        self.call("GET", "admin/coupons/3", actor=3, status=404)
        self.call("GET", "coupons/available?page=0", status=422)
        self.assertNotIn("used_count", self.call("GET", "coupons/available")["items"][0])

    def test_boundaries_and_patch_validation(self):
        for change in ({"code": " "}, {"code": "x" * 51}, {"discount_type": "OTHER"},
                       {"discount_value": 0}, {"discount_value": "1.001"}, {"min_order_amount": -1},
                       {"max_discount_amount": 0}, {"usage_limit": True}, {"usage_limit": 0},
                       {"start_date": "2026-01-01T00:00:00"}, {"used_count": 2}):
            with self.subTest(change=change):
                self.call("POST", "admin/coupons", coupon_data() | change, actor=3, status=422)
        self.create(discount_value="100.01", status=400)
        row = self.create(discount_value=100, usage_limit=2)
        for change, status in [({}, 422), ({"code": None}, 422), ({"is_active": "false"}, 422),
                               ({"used_count": 1}, 422), ({"end_date": row["start_date"]}, 400),
                               ({"discount_value": "101"}, 400)]:
            self.call("PATCH", "admin/coupons/1", change, actor=3, status=status)
        updated = self.call("PATCH", "admin/coupons/1", {"usage_limit": None}, actor=3)
        self.assertIsNone(updated["usage_limit"])
        self.assertEqual(updated["discount_value"], "100.00")

    def test_coupon_validity_and_availability(self):
        now = datetime.now(timezone.utc)
        self.create("EXPIRED", end_date=(now - timedelta(hours=1)).isoformat())
        self.create("FUTURE", start_date=(now + timedelta(hours=1)).isoformat())
        self.create("LOCKED")
        self.call("PATCH", "admin/coupons/3", {"is_active": False}, actor=3)
        self.create("MIN", min_order_amount="10.01")
        self.create("VALID", min_order_amount="10.00")
        self.validate("VALID", status=400)
        self.add()
        self.validate("ABSENT", status=404)
        for code, error in [("EXPIRED", "EXPIRED"), ("FUTURE", "NOT_STARTED"), ("LOCKED", "INACTIVE"),
                            ("MIN", "MINIMUM")]:
            self.assertEqual(self.validate(code, 409)["error"]["code"], "COUPON_" + error)
            self.assertEqual(self.submit(code=code, status=409)["error"]["code"], "COUPON_" + error)
        self.assertEqual(self.validate("valid")["discount_amount"], "1.00")
        self.assertEqual([c["code"] for c in self.call("GET", "coupons/available")["items"]], ["VALID", "MIN"])
        self.call("POST", "coupons/validate", {"coupon_code": "MIN", "subtotal_amount": 500}, status=422)
        self.assertEqual(self.rows("SELECT count(*) FROM orders"), [(0,)])

    def test_fixed_amount_cap_and_zero_due(self):
        self.create(discount_type="FIXED_AMOUNT", discount_value="50", max_discount_amount="8.25")
        self.add()
        self.assertEqual(self.validate()["total_amount"], "1.75")
        self.call("PATCH", "admin/coupons/1", {"max_discount_amount": None}, actor=3)
        self.assertEqual(self.validate()["discount_amount"], "10.00")
        self.assertEqual(self.submit(code="SAVE10", method="ONLINE_PAYMENT", status=409)["error"]["code"],
                         "ZERO_PAYMENT")
        self.assertEqual(self.submit(code="SAVE10")["total_amount"], "0.00")
        self.deliver(collected=False)
        self.assertEqual(self.rows("SELECT count(*) FROM payments"), [(0,)])
        self.assertEqual(self.rows("SELECT payment_status FROM orders"), [("PAID",)])

    def test_rounding_and_totals_across_preview_order_and_payment(self):
        self.create(usage_limit=1)
        self.sql("UPDATE product_variants SET price=10.05")
        self.add()
        for _ in range(3):
            quote = self.validate()
            preview = self.call("POST", "orders/checkout-preview", self.checkout_data(code="SAVE10"))
            self.assertEqual(quote["discount_amount"], "1.01")
            self.assertEqual(preview["total_amount"], quote["total_amount"])
        self.assertEqual(self.rows("SELECT used_count FROM coupons"), [(0,)])
        order = self.submit(code="SAVE10", method="ONLINE_PAYMENT")
        self.assertEqual(order["total_amount"], "9.04")
        self.assertEqual(self.call("POST", "orders/1/payments")["amount"], order["total_amount"])
        self.assertEqual(self.rows("SELECT used_count FROM coupons"), [(1,)])
        self.assertEqual(self.call("GET", "coupons/available")["total"], 0)

    def test_last_use_across_branches(self):
        self.create("LAST", usage_limit=1)
        self.add()
        self.add(actor=6)
        results = concurrent(
            lambda: self.submit(code="LAST", branch=1, status=None),
            lambda: self.submit(code="LAST", actor=6, branch=2, status=None),
        )
        self.assertEqual(sorted(r.status_code for r in results), [200, 409])
        loser = next(r for r in results if r.status_code == 409)
        self.assertEqual(loser.json()["error"]["code"], "COUPON_EXHAUSTED")
        self.assertEqual(self.rows("SELECT used_count FROM coupons"), [(1,)])
        self.assertEqual(self.rows("SELECT count(*) FROM coupon_usages"), [(1,)])
        self.assertEqual(self.rows("SELECT count(*) FROM orders"), [(1,)])
        self.assertEqual(self.rows("SELECT sum(reserved_qty) FROM inventory_levels"), [(2,)])
        self.assertEqual(self.rows("SELECT count(*) FROM cart_items"), [(1,)])

    def test_rollback_after_deferred_database_error(self):
        self.create(usage_limit=1)
        self.add()
        self.sql("""CREATE FUNCTION fail_usage() RETURNS trigger AS $$
                    BEGIN RAISE check_violation; END; $$ LANGUAGE plpgsql;
                    CREATE CONSTRAINT TRIGGER fail_usage AFTER INSERT ON coupon_usages
                    DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION fail_usage()""")
        try:
            self.assertEqual(self.submit(code="SAVE10", status=409)["error"]["code"], "DATA_CONFLICT")
            self.assertEqual(self.rows("SELECT used_count FROM coupons"), [(0,)])
            self.assertEqual(self.rows("SELECT count(*) FROM coupon_usages"), [(0,)])
            self.assertEqual(self.rows("SELECT count(*) FROM orders"), [(0,)])
            self.assertEqual(self.rows("SELECT reserved_qty FROM inventory_levels WHERE branch_id=2"), [(0,)])
            self.assertEqual(self.rows("SELECT quantity FROM cart_items"), [(1,)])
        finally:
            self.sql("DROP TRIGGER fail_usage ON coupon_usages; DROP FUNCTION fail_usage()")

    def test_release_on_expiry_and_cancel_once(self):
        self.create(usage_limit=1)
        self.buy(code="SAVE10", method="ONLINE_PAYMENT")
        self.sql("UPDATE orders SET created_at=now()-interval '21 minutes'")
        with Session(self.engine) as db:
            self.assertTrue(expire_one(db))
            self.assertFalse(expire_one(db))
        self.assertEqual(self.rows("SELECT used_count FROM coupons"), [(0,)])
        self.buy(code="SAVE10")
        self.call("POST", "orders/2/cancel", {"reason": "Đổi ý"})
        self.call("POST", "orders/2/cancel", {"reason": "Đổi ý"}, status=409)
        self.assertEqual(self.rows("SELECT used_count FROM coupons"), [(0,)])
        self.assertEqual(self.rows("SELECT count(*) FROM coupon_usages"), [(0,)])

    def test_concurrent_create_and_limit_below_current_usage(self):
        results = concurrent(lambda: self.create(status=None), lambda: self.create("save10", status=None))
        self.assertEqual(sorted(r.status_code for r in results), [201, 409])
        self.buy(code="SAVE10")
        self.buy(code="SAVE10")
        coupon_id = self.rows("SELECT coupon_id FROM coupons")[0][0]
        self.call("PATCH", f"admin/coupons/{coupon_id}", {"usage_limit": 1}, actor=3, status=409)
        self.assertEqual(self.rows("SELECT used_count,usage_limit FROM coupons"), [(2, None)])
