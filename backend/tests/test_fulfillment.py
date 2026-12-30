from sales_fixture import SalesCase, concurrent


class FulfillmentTests(SalesCase):
    def stock(self):
        return self.rows("SELECT on_hand_qty,reserved_qty FROM inventory_levels WHERE branch_id=2")[0]

    def test_cod_delivery_retry_and_ledger(self):
        self.buy()
        self.assertEqual(self.stock(), (12, 1))
        self.assertEqual(self.call("GET", "staff/orders", actor=4)["total"], 1)
        self.call("PATCH", "staff/orders/1/prepare", actor=4, status=409)
        self.prepare()
        self.call("POST", "orders/1/cancel", {"reason": "Đổi ý"}, status=409)
        self.ship("DELIVERED", True, status=409)
        self.ship("HANDED_TO_CARRIER", True, status=409)
        self.ship("HANDED_TO_CARRIER")
        self.ship("HANDED_TO_CARRIER", status=409)
        self.assertEqual(self.stock(), (11, 0))
        self.ship("IN_TRANSIT")
        self.ship("DELIVERY_FAILED")
        self.assertEqual(self.call("GET", "orders/1/payments"), [])
        self.ship("IN_TRANSIT")
        self.ship("DELIVERED", status=409)
        self.ship("DELIVERED", True)
        self.ship("DELIVERED", True, status=409)
        self.assertEqual(self.stock(), (11, 0))
        track = self.call("GET", "orders/1/tracking")
        self.assertEqual((track["order_status"], track["payment_status"]), ("COMPLETED", "PAID"))
        self.assertEqual(track["shipment"]["shipping_status"], "DELIVERED")
        self.assertIn("DELIVERY_FAILED", [e["note"] for e in track["history"]])
        self.assertEqual(self.rows("SELECT status,amount FROM payments"), [("SUCCESS", 10)])
        self.assertEqual(self.rows("SELECT qty_change,balance_after FROM stock_movements "
                                   "WHERE movement_type='SALE_OUT'"), [(-1, 11)])
        for prefix, actor in [("", 5), ("staff/", 4)]:
            self.call("POST", prefix + "orders/1/cancel", {"reason": "Đổi ý"}, actor=actor, status=409)

    def test_staff_scope_and_customer_isolation(self):
        self.buy()
        self.assertEqual(self.call("GET", "staff/orders", actor=7)["total"], 0)
        self.call("GET", "staff/orders/1", actor=7, status=404)
        self.call("PATCH", "staff/orders/1/confirm", actor=7, status=404)
        self.call("POST", "staff/orders/1/cancel", {"reason": "Test"}, actor=7, status=404)
        self.call("POST", "orders/1/cancel", {"reason": "Test"}, actor=6, status=404)
        self.call("GET", "staff/orders", actor=3, status=403)
        self.call("GET", "staff/orders", actor=5, status=403)
        self.prepare()
        self.ship("HANDED_TO_CARRIER", actor=7, status=404)
        self.sql("UPDATE branches SET is_active=false WHERE branch_id=2")
        self.ship("HANDED_TO_CARRIER", status=403)
        self.assertEqual(self.stock(), (12, 1))

    def test_paid_cancellation_for_refund(self):
        self.buy(method="ONLINE_PAYMENT")
        self.call("PATCH", "staff/orders/1/confirm", actor=4, status=409)
        payment = self.call("POST", "orders/1/payments")
        self.call("POST", "payments/callback", {
            "order_id": 1, "transaction_ref": payment["transaction_ref"],
            "status": "SUCCESS", "amount": payment["amount"],
        })
        self.call("POST", "orders/1/cancel", {"reason": "  "}, status=422)
        result = self.call("POST", "orders/1/cancel", {"reason": "Đổi ý"})
        self.assertEqual(result["payment_status"], "REFUND_PENDING")
        self.assertEqual(result["cancel_reason"], "Đổi ý")
        self.call("POST", "orders/1/cancel", {"reason": "Đổi ý"}, status=409)
        self.assertEqual(self.stock(), (12, 0))
        self.assertEqual(self.rows("SELECT status FROM payments"), [("SUCCESS",)])
        for table in ("returns", "refunds"):
            self.assertEqual(self.rows(f"SELECT count(*) FROM {table}"), [(0,)])

    def test_cancel_vs_dispatch(self):
        self.buy()
        self.prepare()
        cancel, ship = concurrent(
            lambda: self.call("POST", "staff/orders/1/cancel", {"reason": "Lỗi"}, actor=4, status=None),
            lambda: self.ship("HANDED_TO_CARRIER", status=None),
        )
        if cancel.status_code == 200:
            self.assertIn(ship.status_code, (404, 409))
            self.assertEqual(self.stock(), (12, 0))
            self.assertEqual(self.rows("SELECT count(*) FROM shipments"), [(0,)])
        else:
            self.assertEqual((cancel.status_code, ship.status_code), (409, 200))
            self.assertEqual(self.stock(), (11, 0))
        self.assertEqual(self.rows("SELECT count(*) FROM stock_movements WHERE movement_type='SALE_OUT'"),
                         [(int(ship.status_code == 200),)])

    def test_cancel_uncollected_label(self):
        self.buy()
        self.prepare()
        result = self.call("POST", "staff/orders/1/cancel", {"reason": "Ngừng giao"}, actor=4)
        self.assertIsNone(result["shipment"])
        self.assertEqual(self.stock(), (12, 0))
        self.ship("HANDED_TO_CARRIER", status=404)
