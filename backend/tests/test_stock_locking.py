import unittest
from concurrent.futures import ThreadPoolExecutor
from time import monotonic, sleep

from sqlalchemy.orm import Session

from app.core.exceptions import AppException
from app.services.checkout import place_order
from app.services.transfers import receive_transfer, request_transfer, ship_transfer
from stock_fixture import StockFixture


class StockLockTests(StockFixture, unittest.TestCase):
    def wait_for_blocked_worker(self, conn, future):
        deadline = monotonic() + 5
        while not conn.exec_driver_sql("""
            SELECT EXISTS (SELECT 1 FROM pg_locks
            WHERE NOT granted AND pg_backend_pid() = ANY(pg_blocking_pids(pid)))
        """).scalar_one():
            if future.done():
                future.result()
                self.fail("Worker completed before the row lock was released")
            if monotonic() >= deadline:
                self.fail("Worker did not wait for the row lock")
            sleep(0.02)

    def test_checkout_rechecks_branch_after_deactivation(self):
        self.seed_inventory(2)
        with self.engine.begin() as conn:
            conn.exec_driver_sql("INSERT INTO roles(role_name) VALUES ('CUSTOMER') ON CONFLICT DO NOTHING")
            conn.exec_driver_sql("INSERT INTO user_roles SELECT 4, role_id FROM roles WHERE role_name='CUSTOMER'")

        def checkout():
            with Session(self.engine) as db:
                place_order(db, customer=4, branch=2, items={1: 1},
                            name="Test", phone="000", address="Test")

        with ThreadPoolExecutor(1) as pool:
            with self.engine.begin() as conn:
                conn.exec_driver_sql("SELECT branch_id FROM branches WHERE branch_id=2 FOR UPDATE")
                conn.exec_driver_sql("UPDATE branches SET is_active=false WHERE branch_id=2")
                future = pool.submit(checkout)
                self.wait_for_blocked_worker(conn, future)
            with self.assertRaises(AppException) as error:
                future.result(timeout=5)
            self.assertEqual(error.exception.code, "INVALID_BRANCH")
        self.assertEqual(self.rows("SELECT count(*) FROM orders"), [(0,)])
        self.assertEqual(self.rows("SELECT reserved_qty FROM inventory_levels"), [(0,)])

    def test_transfer_waits_for_first_variant_before_creating_second(self):
        self.seed_inventory(2)
        with self.engine.begin() as conn:
            conn.exec_driver_sql("UPDATE branches SET is_active=true WHERE branch_id=2")
            conn.exec_driver_sql("""INSERT INTO inventory_levels(branch_id,variant_id,on_hand_qty)
                                    VALUES (2,2,2), (1,1,3)""")
        with Session(self.engine) as db:
            key = request_transfer(db, 2, 2, 1, {2: 1, 1: 1})
            ship_transfer(db, 3, key)

        def receive():
            with Session(self.engine) as db:
                receive_transfer(db, 1, key, {2: 1, 1: 1})

        # Emulate a PO receipt holding variant 1 before creating variant 2.
        with ThreadPoolExecutor(1) as pool:
            with self.engine.begin() as conn:
                conn.exec_driver_sql("SET LOCAL lock_timeout = '5s'")
                conn.exec_driver_sql("""SELECT variant_id FROM inventory_levels
                                        WHERE branch_id=1 AND variant_id=1 FOR UPDATE""")
                future = pool.submit(receive)
                self.wait_for_blocked_worker(conn, future)
                conn.exec_driver_sql("""INSERT INTO inventory_levels(branch_id,variant_id,on_hand_qty)
                                        VALUES (1,2,2) ON CONFLICT DO NOTHING""")
            future.result(timeout=5)
        self.assertEqual(self.rows("SELECT variant_id,on_hand_qty FROM inventory_levels "
                                   "WHERE branch_id=1 ORDER BY variant_id"), [(1, 4), (2, 3)])
        self.assertEqual(self.rows("SELECT status FROM stock_transfers"), [("COMPLETED",)])
