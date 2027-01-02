from uuid import uuid4

from v2_fixture import ApiCase


class InventoryTests(ApiCase):
    def test_scope(self):
        c = self.client
        self.actor = 4
        self.assertEqual(c.get("inventory").json()["total"], 1)
        self.assertEqual(c.get("inventory/variants/1").json()["total_available"], 12)
        self.assertEqual(c.get("inventory/movements?branch_id=1").status_code, 403)
        self.assertEqual(c.get("inventory?branch_id=1").status_code, 403)
        self.assertEqual(c.get("inventory/movements").json()["total"], 1)
        self.actor = 3
        self.assertEqual(c.get("inventory/variants/1").json()["total_available"], 15)
        self.assertEqual(c.get("inventory?page_size=1&page=2").json()["items"][0]["branch_id"], 2)
        self.assertEqual(c.get("inventory?stock_status=low_stock&q=sku&product_id=1").json()["total"], 1)
        self.assertEqual(c.get("inventory/movements?date_to=2000-01-01").json()["total"], 0)
        self.assertEqual(c.get("inventory/movements?date_from=2026-05-02&date_to=2026-05-01").status_code, 422)

    def test_receipt_balance(self):
        c = self.client
        self.actor = 2
        data = dict(items=[dict(po_item_id=1, variant_id=1, received_qty=3),
                           dict(po_item_id=2, variant_id=2, received_qty=2)])
        headers = {"Idempotency-Key": str(uuid4())}
        for _ in range(2):
            self.assertEqual(c.post("purchase-orders/1/receipts", json=data, headers=headers).status_code, 200)
        self.assertEqual(c.get("purchase-orders/1").json()["status"], "COMPLETED")
        self.assertEqual(c.get("inventory/variants/1").json()["total_available"], 6)
        self.assertEqual(c.get("inventory?variant_id=2").json()["items"][0]["on_hand_qty"], 2)
        log = c.get("inventory/movements?variant_id=1&movement_type=PO_RECEIPT&q=SKU-A").json()
        self.assertEqual(log["total"], 1)
        self.assertEqual(log["items"][0]["balance_after"], 7)

    def test_local_day_boundary_and_scope_before_pagination(self):
        with self.engine.begin() as db:
            db.exec_driver_sql("""
                UPDATE stock_movements SET created_at='2026-01-01 17:00:00+00';
                INSERT INTO stock_movements(branch_id,variant_id,movement_type,reference_type,
                                            reference_id,qty_change,balance_after,created_at)
                VALUES (1,1,'PO_RECEIPT','fixture',3,1,5,'2026-01-02 16:59:59.999999+00'),
                       (1,1,'PO_RECEIPT','fixture',4,1,6,'2026-01-02 17:00:00+00');
            """)
        path = "inventory/movements?date_from=2026-01-02&date_to=2026-01-02&page_size=1"
        first = self.client.get(path)
        self.assertEqual(first.status_code, 200)
        self.assertEqual(first.json()["total"], 2)
        self.assertEqual(first.json()["items"][0]["reference_id"], 3)
        second = self.client.get(path + "&page=2").json()
        self.assertEqual(second["items"][0]["reference_id"], 1)
        self.actor = 4
        self.assertEqual(self.client.get(path).json()["total"], 1)
