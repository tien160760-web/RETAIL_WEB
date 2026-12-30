from sqlalchemy.orm import Session

from app.services.checkout import expire_one
from sales_fixture import SalesCase, concurrent


class PaymentTests(SalesCase):
    def online(self):
        order = self.buy(method="ONLINE_PAYMENT")
        self.assertEqual(self.call("GET", f"orders/{order}")["order_status"], "PENDING_PAYMENT")
        attempt = self.call("POST", f"orders/{order}/payments")
        return {"transaction_ref": attempt["transaction_ref"], "order_id": order,
                "amount": attempt["amount"], "status": "SUCCESS"}

    def expire(self):
        with Session(self.engine) as session:
            return expire_one(session)

    def test_failed_retry_and_simultaneous_success(self):
        data = self.online()
        path = "orders/1/payments"
        self.assertEqual(self.call("POST", path)["transaction_ref"], data["transaction_ref"])
        self.call("POST", "payments/callback", data | {"status": "FAILED"})
        self.call("POST", "payments/callback", data, status=409)
        retry = self.call("POST", path)
        self.assertNotEqual(data["transaction_ref"], retry["transaction_ref"])
        data["transaction_ref"] = retry["transaction_ref"]

        def pay():
            return self.call("POST", "payments/callback", data)

        first, second = concurrent(pay, pay)
        self.assertEqual(first, second)
        self.assertIsNotNone(first["paid_at"])
        self.assertEqual([p["status"] for p in self.call("GET", path)], ["FAILED", "SUCCESS"])
        self.call("POST", path, status=409)
        self.sql("UPDATE orders SET created_at=now()-interval '21 minutes'")
        self.assertFalse(self.expire())
        track = self.call("GET", "orders/1/tracking")
        self.assertEqual(track["payment_status"], "PAID")
        self.assertEqual([s["status"] for s in track["history"]], ["PENDING_PAYMENT", "PENDING_CONFIRMATION"])
        self.assertEqual(self.rows("SELECT reserved_qty FROM inventory_levels WHERE branch_id=2"), [(1,)])

    def test_mismatch_and_ownership(self):
        data = self.online()
        for patch, status in [({"amount": "0.01"}, 409), ({"amount": "10.001"}, 422),
                              ({"status": "PAID"}, 422), ({"transaction_ref": "other"}, 404)]:
            self.call("POST", "payments/callback", data | patch, status=status)
        self.call("POST", "payments/callback", data, actor=6, status=404)
        for path in ("orders/1", "orders/1/tracking", "orders/1/payments"):
            self.call("GET", path, actor=6, status=404)
        self.call("POST", "orders/1/payments", actor=6, status=404)
        self.assertEqual(self.call("GET", "orders", actor=6)["total"], 0)
        self.assertEqual(self.rows("SELECT status FROM payments"), [("PENDING",)])

    def test_paging_and_cod_never_expires(self):
        self.buy()
        self.buy()
        self.call("POST", "orders/1/payments", status=409)
        self.assertEqual(self.call("GET", "orders?page_size=1&page=2")["items"][0]["order_id"], 1)
        self.call("GET", "orders?page_size=101", status=422)
        self.sql("UPDATE orders SET created_at=now()-interval '21 minutes', order_status='PENDING_PAYMENT'")
        self.assertFalse(self.expire())
        self.assertEqual(self.rows("SELECT count(*) FROM payments"), [(0,)])

    def test_late_callback_vs_expiry(self):
        data = self.online()
        self.assertIsNotNone(self.call("GET", "orders/1/tracking")["payment_deadline"])
        self.sql("UPDATE orders SET created_at=now()-interval '20 minutes'")
        self.call("POST", "orders/1/payments", status=409)
        result, expired = concurrent(
            lambda: self.call("POST", "payments/callback", data, status=409), self.expire
        )
        self.assertIn(result["error"]["code"], {"PAYMENT_EXPIRED", "PAYMENT_CONFLICT"})
        self.assertTrue(expired or self.expire())
        self.assertFalse(self.expire())
        self.assertEqual(self.rows("SELECT order_status,payment_status FROM orders"), [("CANCELLED", "UNPAID")])
        self.assertEqual(self.rows("SELECT status FROM payments"), [("FAILED",)])
        self.assertEqual(self.rows("SELECT reserved_qty FROM inventory_levels WHERE branch_id=2"), [(0,)])
