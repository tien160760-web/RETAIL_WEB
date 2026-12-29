from concurrent.futures import ThreadPoolExecutor
from time import monotonic, sleep
from uuid import uuid4

from sqlalchemy import event
from sqlalchemy.exc import OperationalError
from sqlalchemy.orm import Session

from v2_fixture import ApiCase


class ReceiptBranchTests(ApiCase):
    def receive(self):
        self.actor = 2
        return self.client.post(
            "purchase-orders/1/receipts",
            headers={"Idempotency-Key": str(uuid4())},
            json={"items": [{"po_item_id": 1, "variant_id": 1, "received_qty": 1}]},
        )

    def deactivate(self):
        with self.engine.begin() as db:
            db.exec_driver_sql("SET LOCAL lock_timeout = '3s'")
            db.exec_driver_sql("UPDATE branches SET is_active=false WHERE branch_id=1")

    def check_state(self, quantity):
        status = "PARTIALLY_RECEIVED" if quantity else "PENDING_RECEIPT"
        self.assertEqual(self.rows("""
            SELECT status, total_amount, (SELECT sum(received_qty) FROM purchase_order_items),
                   (SELECT count(*) FROM purchase_receipts),
                   (SELECT count(*) FROM purchase_receipt_items),
                   (SELECT on_hand_qty FROM inventory_levels WHERE branch_id=1),
                   (SELECT count(*) FROM stock_movements WHERE movement_type='PO_RECEIPT'),
                   (SELECT is_active FROM branches WHERE branch_id=1)
            FROM purchase_orders WHERE po_id=1
        """), [(status, 35, quantity, quantity, quantity, 4 + quantity, quantity, False)])

    def test_deactivation_while_waiting_for_po(self):
        with ThreadPoolExecutor(1) as pool:
            with self.engine.begin() as db:
                db.exec_driver_sql("SELECT po_id FROM purchase_orders WHERE po_id=1 FOR UPDATE")
                pid = db.exec_driver_sql("SELECT pg_backend_pid()").scalar_one()
                pending = pool.submit(self.receive)
                deadline = monotonic() + 5
                while not self.rows(
                    f"SELECT pid FROM pg_stat_activity WHERE {pid} = ANY(pg_blocking_pids(pid))"
                ):
                    if monotonic() > deadline:
                        self.fail("Receipt did not wait for the PO lock")
                    sleep(0.01)
                self.deactivate()
            response = pending.result()
        self.check_state(0)
        self.assertEqual(response.status_code, 403)

    def test_deactivation_immediately_after_receipt_commit(self):
        # Run in the gap between PostgreSQL commit and the endpoint returning.
        def after_commit(session):
            if session.get_bind() is self.engine:
                self.deactivate()

        event.listen(Session, "after_commit", after_commit)
        try:
            response = self.receive()
        finally:
            event.remove(Session, "after_commit", after_commit)
        self.check_state(1)
        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.json()["total_received_qty"], 1)
        self.assertEqual(float(response.json()["total_amount"]), 5)

    def test_branch_update_blocked_until_receipt_commit(self):
        def before_commit(session):
            if session.get_bind() is self.engine:
                with self.assertRaises(OperationalError) as error, self.engine.begin() as db:
                    db.exec_driver_sql(
                        "SELECT branch_id FROM branches WHERE branch_id=1 FOR NO KEY UPDATE NOWAIT"
                    )
                self.assertEqual(error.exception.orig.sqlstate, "55P03")

        event.listen(Session, "before_commit", before_commit)
        try:
            response = self.receive()
        finally:
            event.remove(Session, "before_commit", before_commit)
        self.assertEqual(response.status_code, 200)
        self.deactivate()
        self.check_state(1)
