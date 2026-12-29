import unittest

from sqlalchemy.orm import Session

from app.core.exceptions import AppException
from app.services.transfers import cancel_for_inactive_target, receive_transfer, request_transfer, ship_transfer
from stock_fixture import StockFixture


class TransferTests(StockFixture, unittest.TestCase):
    def setUp(self):
        super().setUp()
        with self.engine.begin() as db:
            db.exec_driver_sql("TRUNCATE stock_transfer_items, stock_transfers")
            db.exec_driver_sql("UPDATE branches SET is_active = true")

    def test_short_delivery(self):
        self.seed_inventory(5, 1)
        with Session(self.engine, autoflush=False) as db:
            key = request_transfer(db, 2, 2, 1, {1: 4})
            self.assertEqual(self.rows("SELECT reserved_qty FROM inventory_levels"), [(5,)])
            with self.assertRaises(AppException):
                ship_transfer(db, 2, key)
            ship_transfer(db, 3, key)
            self.assertEqual(self.rows("SELECT on_hand_qty,reserved_qty FROM inventory_levels"), [(1, 1)])
            for actor, qty, note in [(2, 3, "short"), (1, 5, ""), (1, 3, "")]:
                with self.assertRaises(AppException):
                    receive_transfer(db, actor, key, {1: qty}, note)
            self.assertEqual(self.rows("SELECT status FROM stock_transfers"), [("IN_TRANSIT",)])
            receive_transfer(db, 1, key, {1: 3}, "broken")
            with self.assertRaises(AppException):
                receive_transfer(db, 1, key, {1: 3}, "broken")
        self.assertEqual(self.rows("SELECT branch_id,on_hand_qty FROM inventory_levels ORDER BY 1"),
                         [(1, 3), (2, 1)])
        self.assertEqual(self.rows("SELECT qty_change FROM stock_movements ORDER BY movement_id"),
                         [(-4,), (3,)])
        self.assertIn("broken", self.rows("SELECT note FROM stock_transfers")[0][0])

    def test_movement_failure_rolls_back_dispatch(self):
        from sqlalchemy.exc import IntegrityError

        self.seed_inventory(5, 0)
        with Session(self.engine) as db:
            key = request_transfer(db, 2, 2, 1, {1: 4})
            with self.engine.begin() as conn:
                conn.exec_driver_sql("""ALTER TABLE stock_movements ADD CONSTRAINT test_failure
                                        CHECK (movement_type <> 'TRANSFER_OUT')""")
            try:
                with self.assertRaises(IntegrityError):
                    ship_transfer(db, 3, key)
            finally:
                with self.engine.begin() as conn:
                    conn.exec_driver_sql("ALTER TABLE stock_movements DROP CONSTRAINT test_failure")
        self.assertEqual(self.rows("SELECT status FROM stock_transfers"), [("PENDING",)])
        self.assertEqual(self.rows("SELECT on_hand_qty,reserved_qty FROM inventory_levels"), [(5, 4)])

    def test_transfer_cannot_consume_stock_already_reserved_for_orders(self):
        self.seed_inventory(5, 4)
        with Session(self.engine) as db:
            with self.assertRaises(AppException) as error:
                request_transfer(db, 2, 2, 1, {1: 2})
            self.assertEqual(error.exception.code, "OUT_OF_STOCK")
            self.assertFalse(db.in_transaction())
            key = request_transfer(db, 2, 2, 1, {1: 1})
            ship_transfer(db, 3, key)
            receive_transfer(db, 1, key, {1: 0}, "lost in transit")
        self.assertEqual(self.rows("SELECT branch_id,on_hand_qty,reserved_qty "
                                   "FROM inventory_levels ORDER BY branch_id"), [(1, 0, 0), (2, 4, 4)])
        self.assertEqual(self.rows("SELECT qty_change FROM stock_movements"), [(-1,)])

    def test_pending_deactivation_wins_against_dispatch(self):
        from concurrent.futures import ThreadPoolExecutor

        from time import monotonic, sleep

        self.seed_inventory(5, 1)
        with Session(self.engine) as db:
            key = request_transfer(db, 2, 2, 1, {1: 4})

            def dispatch():
                with Session(self.engine) as worker:
                    ship_transfer(worker, 3, key)

            with ThreadPoolExecutor(1) as pool:
                with self.engine.begin() as conn:
                    conn.exec_driver_sql("UPDATE branches SET is_active=false WHERE branch_id=1")
                    future = pool.submit(dispatch)
                    deadline = monotonic() + 5
                    while not conn.exec_driver_sql("""
                        SELECT EXISTS (SELECT 1 FROM pg_locks
                        WHERE NOT granted AND pg_backend_pid() = ANY(pg_blocking_pids(pid)))
                    """).scalar_one():
                        if future.done() or monotonic() >= deadline:
                            self.fail("Dispatch did not wait for branch lock")
                        sleep(0.02)
                with self.assertRaises(AppException) as error:
                    future.result(timeout=5)
                self.assertEqual(error.exception.code, "INVALID_TARGET")
            with self.assertRaises(AppException):
                cancel_for_inactive_target(db, 2, key)
            cancel_for_inactive_target(db, 3, key)
        self.assertEqual(self.rows("SELECT on_hand_qty,reserved_qty FROM inventory_levels"), [(5, 1)])
        self.assertEqual(self.rows("SELECT status FROM stock_transfers"), [("CANCELLED",)])
        self.assertFalse(self.rows("SELECT * FROM stock_movements"))

    def test_inactive_target_requires_authorized_counted_return_once(self):
        from concurrent.futures import ThreadPoolExecutor
        from sqlalchemy.exc import IntegrityError

        self.seed_inventory(5, 1)
        with Session(self.engine) as db:
            key = request_transfer(db, 2, 2, 1, {1: 4})
            ship_transfer(db, 3, key)
            with self.assertRaises(AppException):
                cancel_for_inactive_target(db, 3, key, returned={1: 4})
            with self.engine.begin() as conn:
                conn.exec_driver_sql("UPDATE branches SET is_active=false WHERE branch_id=1")
            with self.assertRaises(AppException):
                receive_transfer(db, 3, key, {1: 4})
            for actor, count in [(2, {1: 4}), (3, None), (3, {1: 3}), (3, {1: 4.0})]:
                with self.assertRaises(AppException):
                    cancel_for_inactive_target(db, actor, key, returned=count)
            with self.engine.begin() as conn:
                conn.exec_driver_sql("""ALTER TABLE stock_movements ADD CONSTRAINT fail_return
                                        CHECK (movement_type <> 'TRANSFER_IN')""")
            try:
                with self.assertRaises(IntegrityError):
                    cancel_for_inactive_target(db, 3, key, returned={1: 4})
            finally:
                with self.engine.begin() as conn:
                    conn.exec_driver_sql("ALTER TABLE stock_movements DROP CONSTRAINT fail_return")
        self.assertEqual(self.rows("SELECT status FROM stock_transfers"), [("IN_TRANSIT",)])
        self.assertEqual(self.rows("SELECT on_hand_qty,reserved_qty FROM inventory_levels"), [(1, 1)])

        def confirm(_):
            with Session(self.engine) as worker:
                try:
                    cancel_for_inactive_target(worker, 3, key, returned={1: 4})
                    return "OK"
                except AppException as exc:
                    return exc.code

        with ThreadPoolExecutor(2) as pool:
            self.assertCountEqual(pool.map(confirm, range(2)), ["OK", "TRANSFER_STATE"])
        self.assertEqual(self.rows("SELECT status FROM stock_transfers"), [("CANCELLED",)])
        self.assertEqual(self.rows("SELECT on_hand_qty,reserved_qty FROM inventory_levels"), [(5, 1)])
        self.assertEqual(self.rows("SELECT branch_id,qty_change FROM stock_movements ORDER BY movement_id"),
                         [(2, -4), (2, 4)])
