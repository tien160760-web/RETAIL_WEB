import time
import unittest
from concurrent.futures import ThreadPoolExecutor
from threading import Barrier, Event

import jwt
from fastapi.testclient import TestClient
from sqlalchemy import event
from sqlalchemy.orm import Session

from app.core.config import settings
from app.core.database import get_db
from app.core.exceptions import AppException
from app.main import app
from app.services.checkout import place_order
from stock_fixture import StockFixture

TRANSFER = "stock-transfers"
ADJUST = "inventory-adjustments"
SHIP = dict(from_branch_id=2, to_branch_id=1, items=[dict(variant_id=1, shipped_qty=5)])
APPROVE = dict(decision="APPROVED")


class StockOperations(StockFixture, unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        super().setUpClass()
        with cls.engine.begin() as db:
            db.exec_driver_sql("""
                INSERT INTO roles(role_name) VALUES ('BRANCH_MANAGER'),('CUSTOMER') ON CONFLICT DO NOTHING;
                INSERT INTO users(user_id, username, email, password_hash, full_name)
                VALUES (5,'manager','manager@example.test','test','Manager');
                INSERT INTO user_branch_access VALUES (5,2);
                INSERT INTO user_roles SELECT 5,role_id FROM roles WHERE role_name='BRANCH_MANAGER';
                INSERT INTO user_roles SELECT 4,role_id FROM roles WHERE role_name='CUSTOMER';
                INSERT INTO permissions(permission_code,permission_name)
                SELECT code,code FROM unnest(ARRAY['INVENTORY_VIEW','INVENTORY_ADJUST_CREATE',
                    'INVENTORY_ADJUST_APPROVE']) code;
                INSERT INTO role_permissions SELECT role_id,permission_id FROM roles CROSS JOIN permissions
                WHERE role_name IN ('ADMIN','BRANCH_MANAGER') OR permission_code='INVENTORY_VIEW'
                OR (role_name='WAREHOUSE_STAFF' AND permission_code='INVENTORY_ADJUST_CREATE')
                ON CONFLICT DO NOTHING;
            """)

    def setUp(self):
        super().setUp()
        with self.engine.begin() as db:
            db.exec_driver_sql("""
                -- A successful competing checkout commits an order in this isolated
                -- per-class test schema. Reset orders and dependent rows between cases.
                TRUNCATE orders RESTART IDENTITY CASCADE;
                TRUNCATE stock_transfer_items,stock_transfers,inventory_adjustment_items,inventory_adjustments;
                UPDATE branches SET is_active=true;
            """)
        self.seed_inventory(10, 2)

        def session():
            with Session(self.engine, autoflush=False, expire_on_commit=False) as db:
                yield db

        app.dependency_overrides[get_db] = session
        self.addCleanup(app.dependency_overrides.pop, get_db)
        self.client = TestClient(app, base_url="http://testserver/api/v1/")
        self.addCleanup(self.client.close)

    def call(self, actor, path, body=None, expected=200, method="GET"):
        token = jwt.encode({"sub": str(actor), "exp": int(time.time()) + 300},
                           settings.SECRET_KEY, algorithm="HS256")
        response = self.client.request(method, path, json=body,
                                       headers={"Authorization": "Bearer " + token})
        self.assertEqual(response.status_code, expected, response.text)
        return response.json()

    def stock(self, hand, held):
        row = self.call(2, "inventory?branch_id=2")["items"][0]
        self.assertEqual((row["on_hand_qty"], row["reserved_qty"], row["available_qty"]),
                         (hand, held, hand - held))

    def transfer(self):
        key = self.call(2, TRANSFER, SHIP, 201, "POST")["transfer_id"]
        return f"{TRANSFER}/{key}"

    def count(self, qty):
        data = dict(branch_id=2, reason="Đếm lại", items=[dict(variant_id=1, actual_qty=qty)])
        result = self.call(2, ADJUST, data, 201, "POST")
        self.assertEqual(result["items"][0]["diff_qty"], qty - 10)
        return f"{ADJUST}/{result['adjustment_id']}"

    def test_delivery(self):
        self.stock(10, 2)
        self.call(4, TRANSFER, SHIP, 403, "POST")
        self.call(2, TRANSFER, dict(SHIP, to_branch_id=2), 400, "POST")
        self.call(2, TRANSFER, dict(SHIP, items=SHIP["items"] * 2), 422, "POST")
        self.call(2, TRANSFER, dict(SHIP, items=[dict(variant_id=1, shipped_qty=9)]), 409, "POST")
        path = self.transfer()
        self.stock(10, 7)
        self.assertEqual(self.call(1, TRANSFER + "?branch_id=1&status=PENDING")["total"], 1)
        self.call(4, path, expected=403)
        self.call(2, path + "/approve", None, 403, "PATCH")
        self.call(5, path + "/approve", method="PATCH")
        self.call(5, path + "/approve", None, 409, "PATCH")
        self.stock(5, 2)
        data = dict(items=[dict(variant_id=1, received_qty=4)])
        self.call(2, path + "/receive", data, 403, "PATCH")
        self.call(1, path + "/receive", data, 400, "PATCH")
        data["reason"] = "Thiếu 1"
        self.call(1, path + "/receive", data, method="PATCH")
        self.call(1, path + "/receive", data, 409, "PATCH")
        self.assertIn("Thiếu 1", self.call(2, path)["note"])
        self.assertEqual(self.call(1, "inventory")["items"][0]["on_hand_qty"], 4)
        self.assertEqual(self.rows("SELECT movement_type,qty_change,balance_after FROM stock_movements "
                                   "ORDER BY movement_id"), [("TRANSFER_OUT", -5, 5), ("TRANSFER_IN", 4, 4)])

    def test_pending_cancel(self):
        path = self.transfer()
        with self.engine.begin() as db:
            db.exec_driver_sql("UPDATE branches SET is_active=false WHERE branch_id=1")
        self.call(5, path + "/approve", None, 409, "PATCH")
        self.call(5, path + "/approve", dict(action="cancel"), method="PATCH")
        self.stock(10, 2)
        self.assertEqual(self.rows("SELECT count(*) FROM stock_movements"), [(0,)])

    def test_inactive(self):
        path = self.transfer()
        self.call(5, path + "/approve", method="PATCH")
        with self.engine.begin() as db:
            db.exec_driver_sql("UPDATE branches SET is_active=false WHERE branch_id=1")
        data = dict(action="return", items=[dict(variant_id=1, received_qty=4)])
        self.call(5, path + "/receive", data, 400, "PATCH")
        data["items"][0]["received_qty"] = 5
        self.call(5, path + "/receive", data, method="PATCH")
        self.stock(10, 2)

    def test_decisions(self):
        self.call(2, ADJUST, dict(branch_id=2, reason=" ", items=[dict(variant_id=1, actual_qty=-1)]),
                  422, "POST")
        path = self.count(7)
        self.call(1, path, expected=404)
        with self.engine.begin() as db:
            db.exec_driver_sql("UPDATE user_branch_access SET branch_id=1 WHERE user_id=5")
        try:
            self.call(5, path + "/approve", APPROVE, 403, "PATCH")
        finally:
            with self.engine.begin() as db:
                db.exec_driver_sql("UPDATE user_branch_access SET branch_id=2 WHERE user_id=5")
        self.assertEqual(self.call(1, ADJUST)["total"], 0)
        self.call(2, path + "/approve", APPROVE, 403, "PATCH")
        self.call(5, path + "/approve", dict(decision="REJECTED", reason="Sai"), method="PATCH")
        self.stock(10, 2)
        floor = self.count(1)
        self.call(5, floor + "/approve", APPROVE, 409, "PATCH")
        stale = self.count(9)
        ok = self.count(8)
        self.call(5, ok + "/approve", APPROVE, method="PATCH")
        self.call(5, ok + "/approve", APPROVE, 409, "PATCH")
        self.call(5, stale + "/approve", APPROVE, 409, "PATCH")
        self.stock(8, 2)
        self.assertEqual(self.rows("SELECT qty_change,balance_after,created_by FROM stock_movements"),
                         [(-2, 8, 5)])

    def test_rollback(self):
        path = self.count(12)
        with self.engine.begin() as db:
            db.exec_driver_sql("ALTER TABLE stock_movements ADD CONSTRAINT fail CHECK (qty_change < 0)")
        try:
            self.call(5, path + "/approve", APPROVE, 409, "PATCH")
        finally:
            with self.engine.begin() as db:
                db.exec_driver_sql("ALTER TABLE stock_movements DROP CONSTRAINT fail")
        self.stock(10, 2)
        self.assertEqual(self.call(5, path)["status"], "PENDING_APPROVAL")
        self.assertEqual(self.rows("SELECT count(*) FROM stock_movements"), [(0,)])

    def test_checkout_competes_with_transfer(self):
        gate = Barrier(2)

        def synchronize(conn, cursor, statement, parameters, context, executemany):
            if "FROM inventory_levels" in statement and "FOR UPDATE" in statement:
                gate.wait(timeout=10)

        event.listen(self.engine, "before_cursor_execute", synchronize)
        self.addCleanup(event.remove, self.engine, "before_cursor_execute", synchronize)

        def buy():
            with Session(self.engine) as db:
                try:
                    place_order(db, customer=4, branch=2, items={1: 5},
                                name="Test", phone="000", address="Test")
                    return 201
                except AppException as exc:
                    self.assertEqual(exc.code, "OUT_OF_STOCK")
                    return 409

        with ThreadPoolExecutor(1) as pool:
            order = pool.submit(buy)
            token = jwt.encode({"sub": "2", "exp": int(time.time()) + 300}, settings.SECRET_KEY)
            result = self.client.post(TRANSFER, json=SHIP, headers={"Authorization": "Bearer " + token})
            self.assertEqual(sorted([result.status_code, order.result(timeout=10)]), [201, 409])
        self.stock(10, 7)

    def test_pending_outbound_blocks_only_source_deactivation(self):
        path = self.transfer()
        before = self.call(3, "branches/2")
        patch = dict(is_active=False, branch_name="Changed")
        self.call(5, "branches/2", patch, 403, "PATCH")
        error = self.call(3, "branches/2", patch, 409, "PATCH")
        self.assertEqual(error["error"]["code"], "BRANCH_HAS_PENDING_TRANSFERS")
        self.assertEqual(self.call(3, "branches/2"), before)
        self.stock(10, 7)
        self.assertEqual(self.call(2, path)["status"], "PENDING")
        self.assertFalse(self.rows("SELECT movement_id FROM stock_movements"))
        self.call(5, path + "/approve", method="PATCH")
        self.stock(5, 2)
        # Once shipped, both branches must remain available until receipt or return.
        for branch_id in (2, 1):
            branch_path = f"branches/{branch_id}"
            before = self.call(3, branch_path)
            error = self.call(3, branch_path, patch, 409, "PATCH")
            self.assertEqual(error["error"]["code"], "BRANCH_HAS_IN_TRANSIT_TRANSFERS")
            self.assertEqual(self.call(3, branch_path), before)
        self.assertEqual(self.call(2, path)["status"], "IN_TRANSIT")
        self.call(1, path + "/receive", dict(items=[dict(variant_id=1, received_qty=5)]),
                  method="PATCH")
        self.assertEqual(self.rows("SELECT on_hand_qty,reserved_qty FROM inventory_levels "
                                   "ORDER BY branch_id"), [(5, 0), (5, 2)])
        for branch_id in (2, 1):
            result = self.call(3, f"branches/{branch_id}", dict(is_active=False), method="PATCH")
            self.assertFalse(result["is_active"])

    def test_pending_target_deactivation_allows_cancellation(self):
        path = self.transfer()
        self.assertFalse(self.call(3, "branches/1", dict(is_active=False), method="PATCH")["is_active"])
        self.call(5, path + "/approve", dict(action="cancel"), method="PATCH")
        self.stock(10, 2)
        self.assertEqual(self.rows("SELECT status FROM stock_transfers"), [("CANCELLED",)])
        self.assertFalse(self.call(3, "branches/2", dict(is_active=False), method="PATCH")["is_active"])

    def test_pending_adjustment_blocks_deactivation_until_decision(self):
        patch = dict(is_active=False, branch_name="Changed")
        before = self.call(3, "branches/2")
        for decision in ("APPROVED", "REJECTED"):
            path = self.count(10)
            error = self.call(3, "branches/2", patch, 409, "PATCH")
            self.assertEqual(error["error"]["code"], "BRANCH_HAS_PENDING_ADJUSTMENTS")
            self.assertEqual(self.call(3, "branches/2"), before)
            self.assertEqual(self.call(5, path)["status"], "PENDING_APPROVAL")
            self.stock(10, 2)
            self.call(5, path + "/approve", dict(decision=decision, reason="Kiểm kê xong"),
                      method="PATCH")
            self.assertEqual(self.call(5, path)["status"], decision)
        self.assertEqual(self.rows("SELECT count(*) FROM stock_movements"), [(0,)])
        self.assertFalse(self.call(3, "branches/2", dict(is_active=False), method="PATCH")["is_active"])


    def test_dispatch_commits_before_waiting_deactivation(self):
        path = self.transfer()
        dispatched, release = Event(), Event()
        blocker = []

        def wait_before_commit(conn, cursor, statement, parameters, context, executemany):
            if statement.startswith("UPDATE stock_transfers SET"):
                blocker.append(cursor.connection.info.backend_pid)
                dispatched.set()
                if not release.wait(10):
                    raise RuntimeError("Timed out waiting to release dispatch")

        event.listen(self.engine, "after_cursor_execute", wait_before_commit)
        self.addCleanup(event.remove, self.engine, "after_cursor_execute", wait_before_commit)
        with ThreadPoolExecutor(2) as pool:
            dispatch = pool.submit(self.call, 5, path + "/approve", None, 200, "PATCH")
            try:
                self.assertTrue(dispatched.wait(5), "Dispatch did not reach the update")
                disable = pool.submit(self.call, 3, "branches/1", dict(is_active=False), 409, "PATCH")
                with self.engine.connect() as conn:
                    deadline = time.monotonic() + 5
                    while not conn.exec_driver_sql(
                        "SELECT EXISTS (SELECT 1 FROM pg_locks "
                        "WHERE NOT granted AND %s = ANY(pg_blocking_pids(pid)))", (blocker[0],)
                    ).scalar_one():
                        if disable.done() or time.monotonic() >= deadline:
                            self.fail("Deactivation did not wait for the dispatch branch lock")
                        time.sleep(0.02)
            finally:
                release.set()
            dispatch.result(timeout=10)
            result = disable.result(timeout=10)
        self.assertEqual(result["error"]["code"], "BRANCH_HAS_IN_TRANSIT_TRANSFERS")
        self.assertTrue(self.call(3, "branches/1")["is_active"])
        self.assertEqual(self.call(2, path)["status"], "IN_TRANSIT")
        self.stock(5, 2)
