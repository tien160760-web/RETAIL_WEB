from concurrent.futures import ThreadPoolExecutor
from threading import Barrier

from app.core.dependencies import get_current_user
from app.core.security import create_access_token
from app.main import app
from v2_fixture import ApiCase


def concurrent(*tasks):
    barrier = Barrier(len(tasks))

    def run(task):
        barrier.wait(timeout=10)
        return task()

    with ThreadPoolExecutor(len(tasks)) as pool:
        return list(pool.map(run, tasks))


class SalesCase(ApiCase):
    def setUp(self):
        super().setUp()
        del app.dependency_overrides[get_current_user]
        self.sql("""
            INSERT INTO users(username,email,password_hash,full_name)
            SELECT 'sales'||i,'sales'||i||'@example.invalid','!', 'Test' FROM generate_series(5,7) i;
            INSERT INTO user_roles(user_id,role_id)
            SELECT i,role_id FROM (VALUES (5,'CUSTOMER'),(6,'CUSTOMER'),(7,'SALES_STAFF'))
                a(i,role_name) JOIN roles USING(role_name);
            INSERT INTO user_branch_access(user_id,branch_id) VALUES (7,1);
            INSERT INTO customer_addresses(user_id,recipient_name,recipient_phone,address_line,city)
            VALUES (5,'An','0900000000','12 A','Huế'), (6,'Bình','0900000001','34 B','Huế');
        """)

    def sql(self, sql):
        with self.engine.begin() as db:
            db.exec_driver_sql(sql)

    def call(self, method, path, data=None, *, actor=5, status=200, key=None):
        headers = {}
        if actor:
            headers["Authorization"] = "Bearer " + create_access_token({"sub": str(actor)})
        if key:
            headers["Idempotency-Key"] = key
        response = self.client.request(method, path, headers=headers, json=data)
        if status is None:
            return response
        self.assertEqual(response.status_code, status, response.text)
        return response.json()

    def add(self, qty=1, actor=5, variant=1, status=200):
        return self.call("POST", "cart/items", {"variant_id": variant, "quantity": qty},
                         actor=actor, status=status)
