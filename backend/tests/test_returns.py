import base64
from concurrent.futures import ThreadPoolExecutor
from io import BytesIO
from threading import Barrier
from time import monotonic, sleep, time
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
            UPDATE branches SET is_active=true;
            UPDATE user_branch_access SET branch_id=2 WHERE user_id=4;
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

    def test_jpeg_evidence_uploaded_and_decoded(self):
        jpeg = BytesIO()
        Image.new("RGB", (8, 5), "blue").save(jpeg, "JPEG")
        payload = dict(self.data, evidence_images=[base64.b64encode(jpeg.getvalue()).decode()])
        response = self.call(2, "", payload)
        assert response.status_code == 201
        detail = self.call(2, "/1")
        assert detail.status_code == 200
        with Image.open(BytesIO(base64.b64decode(detail.json()["evidence_images"][0]))) as image:
            assert image.format == "JPEG"
            assert image.size == (8, 5)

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

    def deactivate(self, branch_id=2, **fields):
        with self.engine.begin() as c:
            c.exec_driver_sql("""
                INSERT INTO user_roles SELECT 3,role_id FROM roles WHERE role_name='ADMIN'
                ON CONFLICT DO NOTHING
            """)
        token = jwt.encode(
            {"sub": "3", "exp": int(time()) + 300},
            settings.SECRET_KEY,
            algorithm="HS256",
        )
        return self.client.patch(
            f"/api/v1/branches/{branch_id}",
            json={"is_active": False, **fields},
            headers={"Authorization": f"Bearer {token}"},
        )

    def wait_for_blocked(self, connection, pid):
        deadline = monotonic() + 5
        while monotonic() < deadline:
            blocked = connection.exec_driver_sql(
                "SELECT pid FROM pg_stat_activity WHERE %s = ANY(pg_blocking_pids(pid))",
                (pid,),
            ).scalar()
            if blocked:
                return blocked
            connection.exec_driver_sql("SELECT pg_stat_clear_snapshot()")
            sleep(0.02)
        self.fail("Expected PostgreSQL row lock wait")

    def while_order_locked(self, path, body, change=None, actor=4):
        with ThreadPoolExecutor(1) as pool:
            with self.engine.begin() as lock:
                pid = lock.exec_driver_sql(
                    "SELECT pg_backend_pid() FROM orders WHERE order_id=1 FOR UPDATE"
                ).scalar_one()
                pending = pool.submit(self.call, actor, path, body)
                self.wait_for_blocked(lock, pid)
                if change:
                    lock.exec_driver_sql(change)
                else:
                    assert self.deactivate().status_code == 200
            return pending.result(timeout=10).status_code

    def approve(self):
        assert self.call(2, "", self.data).status_code == 201
        assert self.call(4, "/1/review", {"status": "APPROVED"}).status_code == 200

    def test_deactivate_before_receive(self):
        self.approve()
        # Legacy data can predate the API guard. The staff transaction must
        # still reject if it discovers the branch is already inactive.
        result = self.while_order_locked(
            "/1/receive", self.receive,
            "UPDATE branches SET is_active=false WHERE branch_id=2",
        )
        evidence = (
            result,
            self.rows(
                "SELECT status, received_qty, restock_qty FROM returns JOIN return_items USING(return_id)"
            ),
            self.rows("SELECT on_hand_qty FROM inventory_levels"),
            self.rows("SELECT movement_type,qty_change FROM stock_movements"),
        )
        assert evidence == (403, [("APPROVED", 0, 0)], [], [])

    def test_receive_before_deactivate(self):
        self.approve()
        self.seed_inventory(1)
        with ThreadPoolExecutor(2) as pool:
            with self.engine.begin() as lock:
                pid = lock.exec_driver_sql(
                    "SELECT pg_backend_pid() FROM inventory_levels FOR UPDATE"
                ).scalar_one()
                receipt = pool.submit(self.call, 4, "/1/receive", self.receive)
                receiver = self.wait_for_blocked(lock, pid)
                closing = pool.submit(self.deactivate)
                self.wait_for_blocked(lock, receiver)
            assert receipt.result(timeout=10).status_code == 200
            assert closing.result(timeout=10).status_code == 409
        assert self.rows("SELECT on_hand_qty FROM inventory_levels") == [(2,)]
        assert self.rows("SELECT qty_change FROM stock_movements") == [(1,)]
        assert self.rows("SELECT is_active FROM branches WHERE branch_id=2") == [(True,)]
        assert self.call(4, "/1/receive", self.receive).status_code == 409
        assert self.call(4, "/1/refund", {}).status_code == 200
        assert self.deactivate().status_code == 200

    def test_reassign_before_review(self):
        assert self.call(2, "", self.data).status_code == 201
        assert (
            self.while_order_locked(
                "/1/review",
                {"status": "APPROVED"},
                "UPDATE user_branch_access SET branch_id=1 WHERE user_id=4",
            )
            == 403
        )
        assert self.rows("SELECT status FROM returns") == [("REQUESTED",)]

    def test_deactivate_before_refund(self):
        self.approve()
        assert self.call(4, "/1/receive", self.receive).status_code == 200
        assert self.while_order_locked(
            "/1/refund", {}, "UPDATE branches SET is_active=false WHERE branch_id=2"
        ) == 403
        assert self.rows("SELECT count(*) FROM refunds") == [(0,)]

    def test_deactivate_before_cancel_refund(self):
        with self.engine.begin() as c:
            c.exec_driver_sql(
                "UPDATE orders SET order_status='CANCELLED',payment_status='REFUND_PENDING'"
            )
        assert self.while_order_locked(
            "/1/refund?cancelled=true", {},
            "UPDATE branches SET is_active=false WHERE branch_id=2",
        ) == 403
        assert self.rows("SELECT count(*) FROM refunds") == [(0,)]
        assert self.rows("SELECT payment_status FROM orders") == [("REFUND_PENDING",)]

    def assert_shutdown_blocked(self):
        response = self.deactivate(branch_name="Must not be saved")
        assert response.status_code == 409, response.text
        assert response.json()["error"]["code"] == "BRANCH_HAS_UNSETTLED_RETURNS"
        assert self.rows("SELECT is_active,branch_name FROM branches WHERE branch_id=2") == [
            (True, "HCMC")
        ]

    def test_shutdown_blocked_until_return_refunded(self):
        assert self.call(2, "", self.data).status_code == 201
        self.assert_shutdown_blocked()  # REQUESTED
        assert self.deactivate(branch_id=1).status_code == 200
        assert self.call(4, "/1/review", {"status": "APPROVED"}).status_code == 200
        self.assert_shutdown_blocked()  # APPROVED
        assert self.call(4, "/1/receive", self.receive).status_code == 200
        self.assert_shutdown_blocked()  # COMPLETED, refund missing
        assert self.call(4, "/1/refund", {"simulate_failure": True}).json()["status"] == "FAILED"
        self.assert_shutdown_blocked()
        with self.engine.begin() as db:
            db.exec_driver_sql("UPDATE refunds SET status='PENDING'")
        self.assert_shutdown_blocked()
        assert self.call(4, "/1/refund", {}).json()["status"] == "COMPLETED"
        assert self.deactivate().status_code == 200
        assert self.rows("SELECT status FROM refunds") == [("COMPLETED",)]
        assert self.rows("SELECT qty_change FROM stock_movements") == [(1,)]

    def test_shutdown_allowed_after_rejection(self):
        assert self.call(2, "", self.data).status_code == 201
        assert self.call(
            4, "/1/review", {"status": "REJECTED", "rejection_reason": "test"}
        ).status_code == 200
        assert self.deactivate().status_code == 200

    def test_shutdown_allowed_after_zero_value_return(self):
        with self.engine.begin() as c:
            c.exec_driver_sql("UPDATE orders SET discount_amount=30,shipping_fee=29,total_amount=29")
        self.approve()
        assert self.call(4, "/1/receive", self.receive).status_code == 200
        assert self.rows("SELECT refund_amount FROM return_items") == [(0,)]
        assert self.deactivate().status_code == 200

    def test_shutdown_blocked_until_cancel_refunded(self):
        with self.engine.begin() as c:
            c.exec_driver_sql(
                "UPDATE orders SET order_status='CANCELLED',payment_status='REFUND_PENDING'"
            )
        self.assert_shutdown_blocked()
        assert self.call(4, "/1/refund?cancelled=true", {"simulate_failure": True}).json()["status"] == "FAILED"
        self.assert_shutdown_blocked()
        assert self.call(4, "/1/refund?cancelled=true", {}).json()["status"] == "COMPLETED"
        assert self.deactivate().status_code == 200

    def test_shutdown_allowed_unpaid_cancel(self):
        with self.engine.begin() as c:
            c.exec_driver_sql(
                "UPDATE orders SET order_status='CANCELLED',payment_status='UNPAID'; DELETE FROM payments"
            )
        assert self.deactivate().status_code == 200

    def test_inactive_create(self):
        assert self.deactivate().status_code == 200
        response = self.call(2, "", self.data)
        assert (response.status_code, self.rows("SELECT status FROM returns")) == (
            409,
            [],
        )
        assert response.json()["error"]["code"] == "RETURN_CONFLICT"
        assert self.rows("SELECT count(*) FROM return_items") == [(0,)]

    def test_deactivate_before_create(self):
        assert self.while_order_locked("", self.data, actor=2) == 409
        assert self.rows("SELECT count(*) FROM returns") == [(0,)]

    def test_overflow(self):
        self.approve()
        self.seed_inventory(2147483647)
        response = self.call(4, "/1/receive", self.receive)
        assert self.rows(
            "SELECT status,received_qty,restock_qty,refund_amount FROM returns JOIN return_items USING(return_id)"
        ) == [("APPROVED", 0, 0, 0)]
        assert self.rows("SELECT on_hand_qty FROM inventory_levels") == [(2147483647,)]
        assert self.rows("SELECT count(*) FROM stock_movements") == [(0,)]
        assert self.call(4, "/1/refund", {}).status_code == 409
        assert self.rows("SELECT count(*) FROM refunds") == [(0,)]
        assert response.status_code == 409
        assert response.json()["error"]["code"] == "RETURN_CONFLICT"

    def test_max_stock_concurrent_update(self):
        self.approve()
        self.seed_inventory(2147483646)
        with ThreadPoolExecutor(1) as pool:
            with self.engine.begin() as lock:
                pid = lock.exec_driver_sql(
                    "UPDATE inventory_levels SET on_hand_qty=on_hand_qty+1 RETURNING pg_backend_pid()"
                ).scalar_one()
                receipt = pool.submit(self.call, 4, "/1/receive", self.receive)
                self.wait_for_blocked(lock, pid)
            assert receipt.result(timeout=10).status_code == 409
        assert self.rows("SELECT on_hand_qty FROM inventory_levels") == [(2147483647,)]
        assert self.rows("SELECT count(*) FROM stock_movements") == [(0,)]
        with self.engine.begin() as c:
            c.exec_driver_sql("UPDATE inventory_levels SET on_hand_qty=on_hand_qty-1")
        assert self.call(4, "/1/receive", self.receive).status_code == 200
        assert self.rows("SELECT on_hand_qty FROM inventory_levels") == [(2147483647,)]
        assert self.rows("SELECT qty_change,balance_after FROM stock_movements") == [
            (1, 2147483647)
        ]
