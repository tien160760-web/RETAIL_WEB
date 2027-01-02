"""UC25: net sold quantities and historical reports on PostgreSQL."""
from app.core.dependencies import get_current_user
from app.core.security import create_access_token
from app.main import app
from v2_fixture import ApiCase


class ReportsTests(ApiCase):
    period = {"date_from": "2026-05-01", "date_to": "2026-05-01"}

    def setUp(self):
        super().setUp()
        # Use actual authentication, role and branch checks rather than the
        # procurement fixture's shortcut that creates an unloaded User.
        del app.dependency_overrides[get_current_user]
        self.sign_in(3)
        with self.engine.begin() as db:
            db.exec_driver_sql("""
                INSERT INTO products(category_id,product_name,slug,base_price)
                VALUES (1,'Other product','other-product',10);
                INSERT INTO product_variants(product_id,sku,price,cost_price)
                VALUES (2,'OTHER-SKU',10,5);
                INSERT INTO orders(order_number,customer_user_id,branch_id,
                    recipient_name,recipient_phone,shipping_address,subtotal_amount,
                    total_amount,payment_method,payment_status,order_status,created_at)
                VALUES ('UC25-A',4,1,'Test','0000000000','Test',40,40,'COD',
                        'PAID','COMPLETED','2026-05-01 03:00+00'),
                       ('UC25-B',4,2,'Test','0000000000','Test',20,20,'COD',
                        'PAID','COMPLETED','2026-05-01 03:00+00');
                INSERT INTO order_items(order_id,variant_id,quantity,unit_price,unit_cost,line_total)
                VALUES (1,1,3,10,5,30),(1,3,1,10,5,10),(2,1,2,10,5,20);
            """)

    def sign_in(self, user):
        self.client.headers["Authorization"] = "Bearer " + create_access_token({"sub": str(user)})

    def report(self, path, status=200, **filters):
        params = filters if path == "inventory" else {**self.period, **filters}
        response = self.client.get("reports/" + path, params=params)
        self.assertEqual(response.status_code, status, response.text)
        return response.json()

    def add_return(self, number, status, requested, received, restocked, *, refund_status=None):
        with self.engine.begin() as db:
            return_id = db.exec_driver_sql("""
                INSERT INTO returns(return_number,order_id,customer_user_id,
                                    return_branch_id,reason,status)
                VALUES (%s,1,4,1,'Test',%s) RETURNING return_id
            """, (number, status)).scalar_one()
            db.exec_driver_sql("""
                INSERT INTO return_items(return_id,order_item_id,variant_id,
                                         requested_qty,received_qty,restock_qty,refund_amount)
                VALUES (%s,1,1,%s,%s,%s,%s)
            """, (return_id, requested, received, restocked, 10 * received))
            if refund_status:
                db.exec_driver_sql("""
                    INSERT INTO refunds(order_id,return_id,amount,refund_method,status,refunded_at)
                    VALUES (1,%s,%s,'BANK_TRANSFER',%s,'2026-05-01 05:00+00')
                """, (return_id, 10 * received, refund_status))
            return return_id

    def test_partial_returns_subtract_received_units_only(self):
        # Multiple completed returns for the same line: the damaged item is
        # not restocked, but has still been physically returned.
        self.add_return("R1", "COMPLETED", 1, 1, 0, refund_status="COMPLETED")
        self.add_return("R2", "COMPLETED", 1, 1, 1, refund_status="FAILED")
        self.add_return("R3", "REQUESTED", 1, 0, 0)
        self.add_return("R4", "REJECTED", 1, 0, 0)
        self.add_return("R5", "APPROVED", 1, 0, 0)
        for ranking in ("best", "slow"):
            rows = self.report("products", branch_id=1, ranking=ranking)
            self.assertEqual({r["product_id"]: r["units_sold"] for r in rows}, {1: 1, 2: 1})
        self.assertEqual(self.report("products", branch_id=2)[0]["units_sold"], 2)
        revenue = self.report("revenue", branch_id=1)[0]
        self.assertEqual(revenue["net_revenue"], "30.00")
        self.assertEqual(revenue["refunds_paid"], "10.00")

    def test_return_whole_line_excludes_it_from_best_but_not_other_lines(self):
        self.add_return("R1", "COMPLETED", 3, 3, 3, refund_status="COMPLETED")
        self.assertEqual([(r["product_id"], r["units_sold"])
                          for r in self.report("products", branch_id=1)], [(2, 1)])
        self.assertEqual([(r["product_id"], r["units_sold"])
                          for r in self.report("products", branch_id=1, ranking="slow")],
                         [(1, 0), (2, 1)])

    def test_inactive_branch_history_stays_in_admin_totals(self):
        self.add_return("R1", "COMPLETED", 1, 1, 1, refund_status="COMPLETED")
        historical = {path: self.report(path) for path in ("revenue", "orders", "products")}
        with self.engine.begin() as db:
            # Simulate a branch which has been closed after all its work was
            # handled; this also covers existing inactive database rows.
            db.exec_driver_sql("UPDATE branches SET is_active=false WHERE branch_id=1")
        for path, expected in historical.items():
            self.assertEqual(self.report(path), expected)
            self.assertEqual(self.report(path, branch_id=1),
                             [r for r in expected if r["branch_id"] == 1])
            self.report(path, branch_id=9999, status=404)
        self.assertEqual({r["branch_id"] for r in self.report("inventory")}, {2})
        self.report("inventory", branch_id=1, status=403)
        self.sign_in(1)
        for path in ("revenue", "orders", "products", "inventory"):
            self.report(path, status=403)
            self.report(path, branch_id=2, status=403)
