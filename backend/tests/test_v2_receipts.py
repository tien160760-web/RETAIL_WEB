from concurrent.futures import ThreadPoolExecutor
from uuid import uuid4

from v2_fixture import ApiCase


class ReceiptTests(ApiCase):
    def test_retry(self):
        c = self.client
        self.actor = 2
        url = "purchase-orders/1/receipts"
        line = dict(po_item_id=1, variant_id=1, received_qty=1)
        payload = dict(items=[line], note="first")
        headers = {"Idempotency-Key": str(uuid4())}
        self.assertEqual(c.post(url, json=payload).status_code, 422)
        wrong = dict(items=[dict(line, variant_id=2)])
        self.assertEqual(c.post(url, json=wrong, headers=headers).status_code, 422)
        with ThreadPoolExecutor(2) as pool:
            results = list(pool.map(lambda _: c.post(url, json=payload, headers=headers), range(2)))
        self.assertEqual([r.status_code for r in results], [200, 200])
        self.assertEqual(results[0].json(), results[1].json())
        self.assertEqual(results[0].json()["note"], "first")
        for body in (wrong, dict(payload, note="changed")):
            self.assertEqual(c.post(url, json=body, headers=headers).status_code, 409)
        self.assertEqual(c.get("purchase-receipts?q=PO-01").json()["total"], 1)
        self.assertEqual(c.get("purchase-orders/1").json()["status"], "PARTIALLY_RECEIVED")
        self.assertEqual(self.rows("SELECT on_hand_qty FROM inventory_levels WHERE branch_id=1"), [(5,)])
        self.assertEqual(self.rows("SELECT qty_change FROM stock_movements WHERE movement_type='PO_RECEIPT'"), [(1,)])
        self.actor = 1
        self.assertEqual(c.post("purchase-orders/1/cancel").status_code, 409)
        self.actor = 4
        self.assertEqual(c.get("purchase-receipts/1").status_code, 403)

    def test_foreign_branch_and_revoked_permission(self):
        c = self.client
        with self.engine.begin() as db:
            db.exec_driver_sql("UPDATE user_branch_access SET branch_id=2 WHERE user_id=2")
        self.actor = 2
        self.assertEqual(c.get("purchase-orders/1").status_code, 404)
        self.assertEqual(c.get("purchase-orders").json()["total"], 0)
        headers = {"Idempotency-Key": str(uuid4())}
        data = dict(items=[dict(po_item_id=1, variant_id=1, received_qty=1)])
        self.assertEqual(c.post("purchase-orders/1/receipts", headers=headers, json=data).status_code, 403)
        with self.engine.begin() as db:
            db.exec_driver_sql("UPDATE user_branch_access SET branch_id=1 WHERE user_id=2")
            db.exec_driver_sql("DELETE FROM role_permissions WHERE permission_id IN "
                               "(SELECT permission_id FROM permissions WHERE permission_code='PO_RECEIVE')")
        self.assertEqual(c.post("purchase-orders/1/receipts", headers=headers, json=data).status_code, 403)
        self.assertEqual(self.rows("SELECT count(*) FROM purchase_receipts"), [(0,)])

    def test_cancel_racing_receipt(self):
        c = self.client
        with ThreadPoolExecutor(2) as pool:
            receipt = pool.submit(c.post, "purchase-orders/1/receipts",
                                  headers={"Idempotency-Key": str(uuid4())},
                                  json={"items": [dict(po_item_id=1, variant_id=1, received_qty=1)]})
            cancel = pool.submit(c.post, "purchase-orders/1/cancel")
            self.assertEqual(sorted([receipt.result().status_code, cancel.result().status_code]), [200, 409])
        qty = 5 if receipt.result().status_code == 200 else 4
        self.assertEqual(self.rows("SELECT on_hand_qty FROM inventory_levels WHERE branch_id=1"), [(qty,)])

    def test_failed_request_does_not_consume_key_and_retry_keeps_original_actor(self):
        c = self.client
        key = {"Idempotency-Key": str(uuid4())}
        path = "purchase-orders/1/receipts"
        line = dict(po_item_id=1, variant_id=1, received_qty=2)
        self.actor = 2
        over = {"items": [dict(line, received_qty=4)]}
        self.assertEqual(c.post(path, json=over, headers=key).status_code, 409)
        self.assertEqual(self.rows("SELECT count(*) FROM purchase_receipts"), [(0,)])
        body = {"items": [line]}
        first = c.post(path, json=body, headers=key)
        self.assertEqual(first.status_code, 200)
        self.actor = 1
        self.assertEqual(c.post(path, json=body, headers=key).status_code, 409)
        self.actor = 2
        retry = c.post(path, json=body, headers=key)
        self.assertEqual(retry.json(), first.json())
        self.assertEqual(self.rows("SELECT received_by FROM purchase_receipts"), [(2,)])
        self.assertEqual(self.rows("SELECT on_hand_qty FROM inventory_levels WHERE branch_id=1"), [(6,)])
