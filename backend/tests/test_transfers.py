import unittest

from sqlalchemy.orm import Session

from app.core.exceptions import AppException
from app.services.transfers import receive_transfer, request_transfer, ship_transfer
from test_purchase_receipt_transaction import StockFixture


class TransferTests(StockFixture, unittest.TestCase):
    def setUp(self):
        super().setUp()
        with self.engine.begin() as db:
            db.exec_driver_sql("TRUNCATE stock_transfer_items, stock_transfers")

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
