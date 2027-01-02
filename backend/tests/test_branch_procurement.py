from concurrent.futures import ThreadPoolExecutor
from threading import Event
from time import monotonic, sleep
from uuid import uuid4

from sqlalchemy import event
from sqlalchemy.orm import Session

from app.core.dependencies import get_current_user
from app.core.security import create_access_token
from app.main import app
from v2_fixture import ApiCase


class BranchProcurementTests(ApiCase):
    def setUp(self):
        super().setUp()
        del app.dependency_overrides[get_current_user]
        self.sign_in(3)
        self.draft = dict(branch_id=2, supplier_id=1, items=[
            dict(variant_id=1, ordered_qty=2, unit_cost="5.00")
        ])

    def sign_in(self, actor):
        token = create_access_token({"sub": str(actor)})
        self.client.headers["Authorization"] = "Bearer " + token

    def disable(self, branch_id):
        return self.client.patch(f"branches/{branch_id}", json={"is_active": False})

    def receive(self, qty, key):
        items = [dict(po_item_id=1, variant_id=1, received_qty=qty)]
        if qty == 2:
            items.append(dict(po_item_id=2, variant_id=2, received_qty=2))
        return self.client.post("purchase-orders/1/receipts", json={"items": items},
                                headers={"Idempotency-Key": key})

    def test_draft_blocks_entire_patch_until_cancelled(self):
        c = self.client
        po = c.post("purchase-orders", json=self.draft)
        self.assertEqual(po.status_code, 201)
        path = "purchase-orders/" + str(po.json()["po_id"])
        before = c.get("branches/2").json()
        failed = c.patch("branches/2", json={"is_active": False, "branch_name": "Changed"})
        self.assertEqual(failed.status_code, 409)
        self.assertIn("BRANCH_HAS_OPEN_PURCHASE_ORDERS", failed.text)
        self.assertEqual(c.get("branches/2").json(), before)
        self.assertEqual(c.post(path + "/cancel").status_code, 200)
        self.assertEqual(self.disable(2).status_code, 200)
        self.assertEqual(c.get(path).json()["status"], "CANCELLED")
        self.assertEqual(c.post("purchase-orders", json=self.draft).status_code, 403)
        self.assertEqual(c.get("procurement/branches").json()["total"], 1)

    def test_pending_partial_then_history_with_current_permissions(self):
        c = self.client
        self.assertEqual(self.disable(1).status_code, 409)
        self.sign_in(2)
        self.assertEqual(self.receive(1, str(uuid4())).status_code, 200)
        self.sign_in(3)
        self.assertEqual(self.disable(1).status_code, 409)
        self.sign_in(2)
        key = str(uuid4())
        final = self.receive(2, key)
        self.assertEqual(final.status_code, 200)
        detail = "purchase-receipts/" + str(final.json()["receipt_id"])
        self.sign_in(3)
        self.assertEqual(self.disable(1).status_code, 200)
        for actor in (3, 1, 2):
            self.sign_in(actor)
            self.assertEqual(c.get("purchase-orders?branch_id=1").json()["total"], 1)
            self.assertEqual(c.get("purchase-orders/1").json()["status"], "COMPLETED")
            self.assertEqual(c.get("purchase-receipts?branch_id=1").json()["total"], 2)
            self.assertEqual(c.get(detail).json(), final.json())
            ledger = c.get("inventory/movements?branch_id=1&movement_type=PO_RECEIPT")
            self.assertEqual(ledger.json()["total"], 3)
            self.assertEqual(c.get("inventory?branch_id=1").status_code, 403)
        self.assertEqual(self.receive(2, key).json(), final.json())
        self.assertEqual(self.receive(2, str(uuid4())).status_code, 403)
        self.assertEqual(self.rows("SELECT count(*) FROM purchase_receipts"), [(2,)])
        self.assertEqual(self.rows("SELECT on_hand_qty FROM inventory_levels "
                                   "WHERE branch_id=1 AND variant_id=1"), [(7,)])
        with self.engine.begin() as db:
            db.exec_driver_sql("UPDATE user_branch_access SET branch_id=2 WHERE user_id=2")
        self.assertEqual(c.get("purchase-orders").json()["total"], 0)
        self.assertEqual(c.get(detail).status_code, 404)
        self.assertEqual(c.get("inventory/movements?branch_id=1").status_code, 403)
        self.assertEqual(self.receive(2, key).status_code, 403)
        self.sign_in(4)
        self.assertEqual(c.get("purchase-receipts").status_code, 403)

    def test_legacy_inactive_branch_is_read_only_until_reactivated(self):
        # Existing databases may already contain inactive branches with open POs.
        with self.engine.begin() as db:
            db.exec_driver_sql("UPDATE branches SET is_active=false WHERE branch_id=1")
        c = self.client
        self.assertEqual(c.get("purchase-orders/1").json()["status"], "PENDING_RECEIPT")
        self.assertEqual(c.post("purchase-orders/1/cancel").status_code, 404)
        self.assertEqual(self.receive(1, str(uuid4())).status_code, 403)
        self.assertEqual(self.rows("SELECT count(*) FROM purchase_receipts"), [(0,)])
        self.assertEqual(c.patch("branches/1", json={"is_active": True}).status_code, 200)
        self.assertEqual(c.post("purchase-orders/1/cancel").status_code, 200)

    def race(self, first, second):
        # Hold the first HTTP request just before commit until PostgreSQL
        # confirms the other request is waiting for this transaction.
        ready, release = Event(), Event()
        pids = []

        def pause(session):
            if session.get_bind() is self.engine and not ready.is_set():
                pids.append(session.connection().exec_driver_sql("SELECT pg_backend_pid()").scalar_one())
                ready.set()
                if not release.wait(10):
                    raise TimeoutError("commit barrier")

        event.listen(Session, "before_commit", pause)
        self.addCleanup(event.remove, Session, "before_commit", pause)
        with ThreadPoolExecutor(2) as pool:
            a = pool.submit(first)
            try:
                self.assertTrue(ready.wait(5))
                b = pool.submit(second)
                deadline = monotonic() + 5
                while not self.rows(f"SELECT pid FROM pg_stat_activity WHERE "
                                    f"{pids[0]} = ANY(pg_blocking_pids(pid))"):
                    if b.done() or monotonic() > deadline:
                        self.fail("Expected a blocked branch lock")
                    sleep(0.01)
            finally:
                release.set()
            return a.result().status_code, b.result().status_code

    def test_create_wins(self):
        create = lambda: self.client.post("purchase-orders", json=self.draft)
        self.assertEqual(self.race(create, lambda: self.disable(2)), (201, 409))

    def test_deactivation_wins_against_draft_move(self):
        created = self.client.post("purchase-orders", json=dict(self.draft, branch_id=1))
        path = "purchase-orders/" + str(created.json()["po_id"])
        move = lambda: self.client.patch(path, json={"branch_id": 2})
        self.assertEqual(self.race(lambda: self.disable(2), move), (200, 403))
        self.assertEqual(self.client.get(path).json()["branch_id"], 1)

    def create_transfer(self):
        return self.client.post("stock-transfers", json=dict(
            from_branch_id=2, to_branch_id=1, items=[dict(variant_id=1, shipped_qty=5)]))

    def test_transfer_reservation_wins_against_source_deactivation(self):
        self.assertEqual(self.race(self.create_transfer, lambda: self.disable(2)), (201, 409))
        self.assertEqual(self.rows("SELECT reserved_qty FROM inventory_levels WHERE branch_id=2"),
                         [(5,)])

    def test_source_deactivation_wins_against_transfer_creation(self):
        self.assertEqual(self.race(lambda: self.disable(2), self.create_transfer), (200, 403))
        self.assertFalse(self.rows("SELECT transfer_id FROM stock_transfers"))
        self.assertEqual(self.rows("SELECT reserved_qty FROM inventory_levels WHERE branch_id=2"),
                         [(0,)])

    def test_cancel_releases_before_source_deactivation(self):
        key = self.create_transfer().json()["transfer_id"]
        self.assertEqual(self.client.post("purchase-orders/1/cancel").status_code, 200)
        self.assertEqual(self.disable(1).status_code, 200)

        def cancel():
            return self.client.patch(f"stock-transfers/{key}/approve", json={"action": "cancel"})

        # Force the source to go inactive before cancellation sends its response.
        disabled = Event()

        def wait_for_disable(session):
            if session.get_bind() is self.engine and not disabled.is_set():
                if not self.rows("SELECT is_active FROM branches WHERE branch_id=2")[0][0]:
                    disabled.set()
                elif not disabled.wait(5):
                    raise TimeoutError("source deactivation")

        event.listen(Session, "after_commit", wait_for_disable)
        self.addCleanup(event.remove, Session, "after_commit", wait_for_disable)
        self.assertEqual(self.race(cancel, lambda: self.disable(2)), (200, 200))
        self.assertEqual(self.rows("SELECT status FROM stock_transfers"), [("CANCELLED",)])
        self.assertEqual(self.rows("SELECT reserved_qty FROM inventory_levels WHERE branch_id=2"),
                         [(0,)])
