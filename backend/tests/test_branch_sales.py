from concurrent.futures import ThreadPoolExecutor
from time import monotonic, sleep

from sales_fixture import SalesCase, concurrent


class BranchSalesTests(SalesCase):
    def disable(self, status=409):
        result = self.call("PATCH", "branches/2", {"is_active": False, "branch_name": "Closed"},
                           actor=3, status=status)
        if status == 409:
            self.assertEqual(result["error"]["code"], "BRANCH_HAS_OPEN_SALES_ORDERS")
            self.assertEqual(self.rows("SELECT is_active,branch_name FROM branches WHERE branch_id=2"),
                             [(True, "B")])
        else:
            self.assertFalse(result["is_active"])

    def pending(self):
        self.buy(method="ONLINE_PAYMENT")
        attempt = self.call("POST", "orders/1/payments")
        return {"order_id": 1, "amount": attempt["amount"],
                "transaction_ref": attempt["transaction_ref"], "status": "SUCCESS"}

    def assert_unpaid(self):
        self.assertEqual(self.rows("SELECT order_status,payment_status FROM orders"),
                         [("PENDING_PAYMENT", "UNPAID")])
        self.assertEqual(self.rows("SELECT status,paid_at FROM payments"), [("PENDING", None)])
        self.assertEqual(self.rows("SELECT status FROM order_status_history"), [("PENDING_PAYMENT",)])
        self.assertEqual(self.rows("SELECT reserved_qty FROM inventory_levels WHERE branch_id=2"), [(1,)])

    def test_online_cannot_disable_before_or_after_payment(self):
        data = self.pending()
        self.disable()
        self.call("POST", "payments/callback", data)
        self.disable()
        self.call("PATCH", "staff/orders/1/confirm", actor=4)
        self.disable()

    def test_cod_preparation_and_shipping_block_deactivation_until_delivered(self):
        self.buy()
        self.prepare()
        self.disable()
        self.ship("HANDED_TO_CARRIER")
        self.disable()
        self.ship("IN_TRANSIT")
        self.ship("DELIVERED", collected=True)
        self.disable(status=200)
        self.assertEqual(self.rows("SELECT on_hand_qty,reserved_qty FROM inventory_levels WHERE branch_id=2"),
                         [(11, 0)])

    def test_cancellation_and_other_branch_do_not_block_deactivation(self):
        self.buy(branch=1)
        order = self.buy()
        self.disable()
        self.call("POST", f"orders/{order}/cancel", {"reason": "Đổi ý"})
        self.disable(status=200)
        self.assertEqual(self.rows("SELECT reserved_qty FROM inventory_levels WHERE branch_id=2"), [(0,)])

    def test_checkout_and_deactivation_cannot_both_succeed(self):
        self.add()
        checkout, disable = concurrent(
            lambda: self.submit(status=None),
            lambda: self.call("PATCH", "branches/2", {"is_active": False}, actor=3, status=None),
        )
        if checkout.status_code == 200:
            self.assertEqual(disable.status_code, 409)
            self.assertEqual(disable.json()["error"]["code"], "BRANCH_HAS_OPEN_SALES_ORDERS")
            self.assertEqual(self.rows("SELECT is_active FROM branches WHERE branch_id=2"), [(True,)])
        else:
            self.assertEqual((checkout.status_code, disable.status_code), (400, 200))
            self.assertEqual(checkout.json()["error"]["code"], "INVALID_BRANCH")
            self.assertEqual(self.rows("SELECT count(*) FROM orders"), [(0,)])
            self.assertEqual(self.rows("SELECT quantity FROM cart_items"), [(1,)])
            self.assertEqual(self.rows("SELECT reserved_qty FROM inventory_levels WHERE branch_id=2"), [(0,)])

    def test_legacy_inactive_branch_cannot_start_payment(self):
        self.buy(method="ONLINE_PAYMENT")
        self.sql("UPDATE branches SET is_active=false WHERE branch_id=2")
        error = self.call("POST", "orders/1/payments", status=409)
        self.assertEqual(error["error"]["code"], "BRANCH_INACTIVE")
        self.assertEqual(self.rows("SELECT count(*) FROM payments"), [(0,)])
        self.call("PATCH", "branches/2", {"is_active": True}, actor=3)
        self.assertEqual(self.call("POST", "orders/1/payments")["status"], "PENDING")

    def test_success_replay_after_deactivation_is_read_only(self):
        data = self.pending()
        result = self.call("POST", "payments/callback", data)
        self.deliver(collected=False)
        self.disable(status=200)
        self.assertEqual(self.call("POST", "payments/callback", data), result)
        self.call("POST", "payments/callback", data | {"amount": "0.01"}, status=409)
        self.assertEqual(self.rows("SELECT status FROM payments"), [("SUCCESS",)])
        self.assertEqual(self.rows("SELECT order_status,payment_status FROM orders"), [("COMPLETED", "PAID")])
        self.assertEqual(self.rows("SELECT count(*) FROM order_status_history WHERE status='PENDING_CONFIRMATION'"),
                         [(1,)])

    def wait_for_lock(self, conn, future):
        deadline = monotonic() + 5
        while not conn.exec_driver_sql("""
            SELECT EXISTS (SELECT 1 FROM pg_locks
            WHERE NOT granted AND pg_backend_pid() = ANY(pg_blocking_pids(pid)))
        """).scalar_one():
            if future.done() or monotonic() >= deadline:
                self.fail("Expected a PostgreSQL lock wait")
            sleep(0.02)

    def test_callback_rechecks_branch_after_waiting_for_order(self):
        data = self.pending()
        with ThreadPoolExecutor(1) as pool:
            with self.engine.begin() as db:
                db.exec_driver_sql("SELECT order_id FROM orders WHERE order_id=1 FOR UPDATE")
                future = pool.submit(self.call, "POST", "payments/callback", data, status=409)
                self.wait_for_lock(db, future)
                db.exec_driver_sql("UPDATE branches SET is_active=false WHERE branch_id=2")
            self.assertEqual(future.result(timeout=5)["error"]["code"], "BRANCH_INACTIVE")
        self.assert_unpaid()

    def test_callback_waits_for_in_flight_branch_change(self):
        data = self.pending()
        with ThreadPoolExecutor(1) as pool:
            with self.engine.begin() as db:
                db.exec_driver_sql("UPDATE branches SET is_active=false WHERE branch_id=2")
                future = pool.submit(self.call, "POST", "payments/callback", data, status=409)
                self.wait_for_lock(db, future)
            self.assertEqual(future.result(timeout=5)["error"]["code"], "BRANCH_INACTIVE")
        self.assert_unpaid()
