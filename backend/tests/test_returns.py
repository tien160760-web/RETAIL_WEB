import base64
from concurrent.futures import ThreadPoolExecutor
from io import BytesIO
from threading import Barrier
from time import time
from unittest import TestCase
from unittest.mock import patch

import jwt
from fastapi.testclient import TestClient
from PIL import Image
from sqlalchemy.orm import Session
from stock_fixture import StockFixture

from app.core.config import settings
from app.core.database import get_db
from app.main import app


class Returns(StockFixture, TestCase):
    def setUp(self):
        super().setUp()
        with self.engine.begin() as c:
            c.exec_driver_sql("""
            TRUNCATE orders RESTART IDENTITY CASCADE;
            DELETE FROM user_roles WHERE user_id in (1,2,3);
            INSERT INTO roles(role_name) VALUES ('CUSTOMER') ON CONFLICT DO NOTHING;
            INSERT INTO user_roles SELECT 1,role_id FROM roles WHERE role_name='SALES_STAFF';
            INSERT INTO user_roles SELECT 2,role_id FROM roles WHERE role_name='CUSTOMER';
            INSERT INTO user_roles SELECT 3,role_id FROM roles WHERE role_name='CUSTOMER';
            INSERT INTO permissions(permission_code,permission_name) VALUES ('RETURN_PROCESS','returns') ON CONFLICT DO NOTHING;
            INSERT INTO role_permissions SELECT role_id,permission_id FROM roles CROSS JOIN permissions WHERE role_name='SALES_STAFF' AND permission_code='RETURN_PROCESS' ON CONFLICT DO NOTHING;
            INSERT INTO orders(order_number,customer_user_id,branch_id,recipient_name,recipient_phone,shipping_address,subtotal_amount,discount_amount,total_amount,payment_method,order_status,payment_status)
            VALUES ('R',2,2,'Test','000','Test',30,1,29,'ONLINE_PAYMENT','COMPLETED','PAID');
            INSERT INTO order_items(order_id,variant_id,quantity,unit_price,unit_cost,line_total) VALUES(1,1,3,10,5,30);
            INSERT INTO shipments(order_id,shipping_status,delivered_at) VALUES(1,'DELIVERED',now());
            INSERT INTO payments(order_id,payment_method,amount,status) VALUES(1,'ONLINE_PAYMENT',29,'SUCCESS');
            """)

        def session():
            with Session(self.engine, autoflush=False, expire_on_commit=False) as db:
                yield db

        self.enterContext(patch.dict(app.dependency_overrides, {get_db: session}))
        self.enterContext(patch.dict("os.environ", RETURN_WINDOW_DAYS="7"))
        self.client = self.enterContext(TestClient(app, raise_server_exceptions=False))
        image = BytesIO()
        Image.new("RGB", (2, 2)).save(image, "PNG")
        self.data = {
            "order_id": 1,
            "reason": "test",
            "items": [{"order_item_id": 1, "requested_qty": 2}],
            "evidence_images": [base64.b64encode(image.getvalue()).decode()],
        }
        self.receive = {
            "items": [{"order_item_id": 1, "received_qty": 2, "restock_qty": 1}]
        }

    def call(self, user, path="", body=None):
        token = jwt.encode(
            {"sub": str(user), "exp": int(time()) + 300},
            settings.SECRET_KEY,
            algorithm="HS256",
        )
        method = (
            "GET"
            if body is None
            else "PATCH"
            if path.endswith(("review", "receive"))
            else "POST"
        )
        return self.client.request(
            method,
            "/api/v1/" + ("staff/" if user in (1, 4) else "") + "returns" + path,
            json=body,
            headers={"Authorization": "Bearer " + token},
        )

    def race(self, fn):
        barrier = Barrier(2)

        def work(_):
            barrier.wait(timeout=10)
            return fn().status_code

        with ThreadPoolExecutor(2) as pool:
            return sorted(pool.map(work, range(2)))

    def test_flow(self):
        assert self.race(lambda: self.call(2, "", self.data)) == [201, 409]
        assert self.call(3, "/1").status_code == 404
        assert self.call(1, "?return_id=1").status_code == 404
        assert self.call(1, "/1/review", {"status": "APPROVED"}).status_code == 404
        assert (
            self.call(4, "?return_id=1").json()["evidence_images"]
            == self.call(2, "/1").json()["evidence_images"]
        )
        assert self.call(4, "/1/review", {"status": "APPROVED"}).status_code == 200
        assert self.call(2, "", self.data).status_code == 409
        assert self.race(lambda: self.call(4, "/1/receive", self.receive)) == [200, 409]
        assert (
            self.call(4, "/1/refund", {"simulate_failure": True}).json()["status"]
            == "FAILED"
        )
        assert self.race(lambda: self.call(4, "/1/refund", {})) == [200, 200]
        assert self.rows("SELECT amount::text,status FROM refunds") == [
            ("19.33", "COMPLETED")
        ]
        assert self.call(2).json()["items"][0]["items"][0]["damaged_qty"] == 1
        assert self.call(2, "", self.data).status_code == 409
        self.data["items"][0]["requested_qty"] = 1
        assert self.call(2, "", self.data).status_code == 201
        assert self.call(4, "/2/review", {"status": "APPROVED"}).status_code == 200
        assert (
            self.call(
                4,
                "/2/receive",
                {"items": [{"order_item_id": 1, "received_qty": 1, "restock_qty": 0}]},
            ).status_code
            == 200
        )
        assert self.call(4, "/2/refund", {}).json()["status"] == "COMPLETED"
        assert self.rows("SELECT sum(amount) FROM refunds") == [(29,)]
        assert self.rows("SELECT branch_id,on_hand_qty FROM inventory_levels") == [
            (2, 1)
        ]
        assert self.rows("SELECT qty_change,balance_after FROM stock_movements") == [
            (1, 1)
        ]

    def test_reject(self):
        assert self.call(3, "", self.data).status_code == 404
        assert (
            self.call(2, "", dict(self.data, evidence_images=["invalid"])).status_code
            == 422
        )
        assert self.call(2, "", self.data).status_code == 201
        assert self.call(4, "/1/review", {"status": "REJECTED"}).status_code == 422
        assert (
            self.call(
                4, "/1/review", {"status": "REJECTED", "rejection_reason": "test"}
            ).status_code
            == 200
        )
        assert self.call(2, "/1").json()["rejection_reason"] == "test"
        assert self.call(4, "/1/refund", {}).status_code == 409
        assert self.call(2, "", self.data).status_code == 201
        with self.engine.begin() as c:
            c.exec_driver_sql(
                "UPDATE shipments SET delivered_at=now()-interval '8 days'"
            )
        self.data["items"][0]["requested_qty"] = 1
        assert self.call(2, "", self.data).status_code == 409

    def test_cancel(self):
        with self.engine.begin() as c:
            c.exec_driver_sql(
                "UPDATE orders SET order_status='CANCELLED',payment_status='REFUND_PENDING'; UPDATE payments SET amount=24"
            )
        path = "/1/refund?cancelled=true"
        assert self.call(1, path, {}).status_code == 404
        assert self.race(lambda: self.call(4, path, {})) == [200, 200]
        assert self.rows("SELECT amount,return_id FROM refunds") == [(24, None)]
        assert (
            self.call(2).json()["cancellations"][0]["refund"]["status"] == "COMPLETED"
        )
        assert self.rows("SELECT * FROM stock_movements") == []

    def test_rollback(self):
        assert self.call(2, "", self.data).status_code == 201
        assert self.call(4, "/1/review", {"status": "APPROVED"}).status_code == 200
        with self.engine.begin() as c:
            c.exec_driver_sql(
                "ALTER TABLE stock_movements ADD CONSTRAINT fail61 CHECK(false)"
            )
        try:
            assert self.call(4, "/1/receive", self.receive).status_code == 409
            assert self.rows(
                "SELECT status,received_qty FROM returns JOIN return_items USING(return_id)"
            ) == [("APPROVED", 0)]
            assert self.rows("SELECT * FROM inventory_levels") == []
        finally:
            with self.engine.begin() as c:
                c.exec_driver_sql("ALTER TABLE stock_movements DROP CONSTRAINT fail61")

    def test_retry_and_cap(self):
        self.data.update(
            request_id="a" * 32, items=[{"order_item_id": 1, "requested_qty": 1}]
        )
        assert self.race(lambda: self.call(2, "", self.data)) == [201, 201]
        assert self.rows("SELECT count(*) FROM returns") == [(1,)]
        assert self.call(2, "", dict(self.data, reason="changed")).status_code == 409
        assert self.call(4, "/1/review", {"status": "APPROVED"}).status_code == 200
        self.receive["items"][0]["received_qty"] = 1
        assert self.call(4, "/1/receive", self.receive).status_code == 200
        with self.engine.begin() as c:
            c.exec_driver_sql(
                "INSERT INTO refunds(order_id,amount,refund_method,status) VALUES(1,25,'ORIGINAL_PAYMENT_METHOD','COMPLETED')"
            )
        assert self.call(4, "/1/refund", {}).status_code == 409
        assert self.rows("SELECT sum(amount) FROM refunds") == [(25,)]

    def test_policy_and_order(self):
        with patch.dict("os.environ", RETURN_WINDOW_DAYS=""):
            assert self.call(2, "", self.data).status_code == 503
        self.data["items"][0]["requested_qty"] = 3
        assert self.call(2, "", self.data).status_code == 201
        assert (
            self.call(4, "?status=REQUESTED").json()["items"][0]["evidence_images"]
            is None
        )
        assert self.call(1).json()["items"] == []
        assert self.call(4, "/1/review", {"status": "APPROVED"}).status_code == 200
        self.receive["items"][0].update(received_qty=3, restock_qty=3)
        assert self.call(4, "/1/receive", self.receive).status_code == 200
        assert self.call(4, "/1/refund", {}).json()["amount"] == "29.00"
        assert self.rows("SELECT payment_status FROM orders") == [("REFUNDED",)]

    def test_partial_receipt_two_lines(self):
        with self.engine.begin() as c:
            c.exec_driver_sql("""
            UPDATE orders SET subtotal_amount=40,total_amount=39;
            UPDATE payments SET amount=39;
            INSERT INTO order_items(order_id,variant_id,quantity,unit_price,unit_cost,line_total) VALUES(1,2,1,10,5,10);
            """)
        self.data["items"].append({"order_item_id": 2, "requested_qty": 1})
        assert self.call(2, "", self.data).status_code == 201
        assert self.call(4, "/1/review", {"status": "APPROVED"}).status_code == 200
        assert self.call(4, "/1/receive", self.receive).status_code == 409
        self.receive["items"][0]["received_qty"] = 1
        self.receive["items"].append(
            {"order_item_id": 2, "received_qty": 1, "restock_qty": 0}
        )
        assert self.call(4, "/1/receive", self.receive).status_code == 200
        assert self.call(4, "/1/refund", {}).json()["amount"] == "19.50"
        self.data["items"].pop()
        assert self.call(2, "", self.data).status_code == 201
