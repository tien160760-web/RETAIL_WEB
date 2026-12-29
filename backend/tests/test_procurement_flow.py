from uuid import uuid4

from app.core.dependencies import get_current_user
from app.core.security import create_access_token
from app.main import app
from v2_fixture import ApiCase


class ProcurementFlowTests(ApiCase):
    def test_authenticated_order_to_ledger(self):
        del app.dependency_overrides[get_current_user]
        client = self.client

        def sign_in(user_id):
            token = create_access_token({"sub": str(user_id)})
            client.headers["Authorization"] = "Bearer " + token

        sign_in(1)
        draft = client.post("purchase-orders", json={
            "supplier_id": 1, "branch_id": 1,
            "items": [{"variant_id": 1, "ordered_qty": 2, "unit_cost": "10.50"}],
        })
        self.assertEqual(draft.status_code, 201)
        path = f"purchase-orders/{draft.json()['po_id']}"
        self.assertEqual(client.post(path + "/confirm").status_code, 200)
        sign_in(2)
        headers = {"Idempotency-Key": str(uuid4())}
        line_id = draft.json()["items"][0]["po_item_id"]
        body = {"items": [{"po_item_id": line_id, "variant_id": 1, "received_qty": 2}]}
        for _ in range(2):
            response = client.post(path + "/receipts", headers=headers, json=body)
            self.assertEqual(response.status_code, 200)
        self.assertEqual(client.get(path).json()["status"], "COMPLETED")
        self.assertEqual(client.get("inventory/variants/1").json()["total_available"], 5)
        ledger = client.get("inventory/movements?movement_type=PO_RECEIPT").json()
        self.assertEqual(ledger["total"], 1)
        self.assertEqual(ledger["items"][0]["qty_change"], 2)
        sign_in(4)
        self.assertEqual(client.get("inventory?branch_id=1").status_code, 403)
