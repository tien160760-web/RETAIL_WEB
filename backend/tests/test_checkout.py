import unittest
from concurrent.futures import ThreadPoolExecutor
from threading import Barrier

from sqlalchemy import event
from sqlalchemy.orm import Session

from app.core.exceptions import AppException
from app.services.checkout import expire_one, place_order
from test_purchase_receipt_transaction import StockFixture


class CheckoutTests(StockFixture, unittest.TestCase):
    def test_last_unit_and_expiry(self):
        self.seed_inventory(1, 0)
        with self.engine.begin() as db:
            db.exec_driver_sql("INSERT INTO roles(role_name) VALUES ('CUSTOMER') ON CONFLICT DO NOTHING")
            db.exec_driver_sql("""INSERT INTO user_roles SELECT 4, role_id FROM roles
                                  WHERE role_name='CUSTOMER'""")
        barrier = Barrier(2)

        def buy(_):
            with Session(self.engine, autoflush=False) as db:
                event.listen(db, "after_begin", lambda *args: barrier.wait(timeout=10), once=True)
                try:
                    return place_order(db, customer=4, branch=2, items={1: 1},
                                       name="Test", phone="000", address="Test")
                except AppException as exc:
                    return exc.code

        with ThreadPoolExecutor(2) as pool:
            results = list(pool.map(buy, range(2)))
        self.assertEqual(results.count("OUT_OF_STOCK"), 1)
        self.assertEqual(self.rows("SELECT count(*) FROM orders"), [(1,)])
        self.assertEqual(self.rows("SELECT reserved_qty FROM inventory_levels"), [(1,)])
        with Session(self.engine) as db:
            self.assertFalse(expire_one(db))
            with self.engine.begin() as conn:
                conn.exec_driver_sql("UPDATE orders SET created_at=now()-interval '21 minutes'")
            self.assertTrue(expire_one(db))
            self.assertFalse(expire_one(db))
        self.assertEqual(self.rows("SELECT reserved_qty FROM inventory_levels"), [(0,)])
        self.assertEqual(self.rows("SELECT order_status FROM orders"), [("CANCELLED",)])
