from concurrent.futures import ThreadPoolExecutor

from v2_fixture import ApiCase


class OrderTests(ApiCase):
    def test_draft(self):
        c = self.client
        line = dict(variant_id=1, ordered_qty=3, unit_cost="5.21")
        data = dict(branch_id=1, supplier_id=1, items=[line])
        for change, status in [({"branch_id": 2}, 403), ({"items": [line, line]}, 422),
                               ({"items": [dict(line, unit_cost=0)]}, 422)]:
            self.assertEqual(c.post("purchase-orders", json=data | change).status_code, status)
        response = c.post("purchase-orders", json=data)
        self.assertEqual(response.status_code, 201, response.text)
        order = response.json()
        self.assertEqual((order["status"], order["total_amount"]), ("DRAFT", "15.63"))
        url = "purchase-orders/" + str(order["po_id"])
        self.assertEqual(c.patch(url, json={"items": [dict(line, ordered_qty=1)]}).json()["total_amount"], "5.21")
        self.assertEqual(c.get("purchase-orders?q=sup&status=DRAFT").json()["total"], 1)
        with ThreadPoolExecutor(2) as pool:
            codes = list(pool.map(lambda _: c.post(url + "/confirm").status_code, range(2)))
        self.assertEqual(sorted(codes), [200, 409])
        self.assertEqual(c.patch(url, json=data).status_code, 409)
        self.assertEqual(c.post(url + "/cancel").json()["status"], "CANCELLED")
        self.assertEqual(c.post(url + "/confirm").status_code, 409)
        c.patch("suppliers/1", json={"is_active": False})
        self.assertEqual(c.post("purchase-orders", json=data).status_code, 409)
        self.actor = 2
        self.assertEqual(c.get(url).status_code, 200)
        self.assertEqual(c.post("purchase-orders", json=data).status_code, 403)


class BranchTests(ApiCase):
    def test_scoped_choices(self):
        for user, expected in ((1, [1]), (2, [1]), (3, [1, 2]), (4, [2])):
            self.actor = user
            rows = self.client.get("procurement/branches?page=1&page_size=100").json()["items"]
            self.assertEqual([row["branch_id"] for row in rows], expected)
        self.actor = 3
        self.assertEqual(self.client.get("procurement/branches?q=V2-A").json()["total"], 1)

    def test_inactive_branch_disappears_even_for_admin(self):
        self.actor = 3
        with self.engine.begin() as db:
            db.exec_driver_sql("UPDATE branches SET is_active=false WHERE branch_id=2")
        data = self.client.get("procurement/branches").json()
        self.assertEqual((data["total"], data["items"][0]["branch_id"]), (1, 1))


    def test_invalid_replacement_and_supplier_deactivation(self):
        c = self.client
        line = dict(variant_id=1, ordered_qty=2, unit_cost="12.75")
        data = dict(branch_id=1, supplier_id=1, items=[line])
        response = c.post("purchase-orders", json=data)
        self.assertEqual(response.status_code, 201)
        original = response.json()
        url = "purchase-orders/" + str(original["po_id"])
        bad = dict(items=[dict(line, variant_id=999)], note="invalid edit")
        self.assertEqual(c.patch(url, json=bad).status_code, 409)
        self.assertEqual(c.get(url).json(), original)
        self.assertEqual(c.patch("suppliers/1", json={"is_active": False}).status_code, 200)
        self.assertEqual(c.post(url + "/confirm").status_code, 409)
        self.assertEqual(c.get(url).json()["status"], "DRAFT")
