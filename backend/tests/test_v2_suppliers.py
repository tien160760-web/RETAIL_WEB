from concurrent.futures import ThreadPoolExecutor

from v2_fixture import ApiCase


class SupplierTests(ApiCase):
    def test_manage(self):
        c = self.client
        payload = dict(supplier_code="NCC2", supplier_name="Hanoi", phone="0900000001")
        with ThreadPoolExecutor(2) as pool:
            codes = list(pool.map(lambda _: c.post("suppliers", json=payload).status_code, range(2)))
        self.assertEqual(sorted(codes), [201, 409])
        self.assertEqual(c.get("suppliers?q=hAn&page_size=1").json()["total"], 1)
        self.assertEqual(c.patch("suppliers/1", json={"is_active": False}).status_code, 200)
        self.assertFalse(c.get("suppliers/1").json()["is_active"])
        self.assertEqual(c.get("suppliers?is_active=false").json()["total"], 1)
        self.assertEqual(self.rows("SELECT count(*) FROM purchase_orders"), [(1,)])
        for data in [{"phone": "--------"}, {"supplier_name": " "}, {"email": "bad"}, {}]:
            self.assertEqual(c.patch("suppliers/1", json=data).status_code, 422)
        self.actor = 2
        self.assertEqual(c.get("suppliers").status_code, 200)
        self.assertEqual(c.post("suppliers", json=payload).status_code, 403)
        self.actor = 4
        self.assertEqual(c.get("suppliers").status_code, 403)

    def test_duplicate_code_update_is_atomic(self):
        c = self.client
        created = c.post("suppliers", json={
            "supplier_code": "OTHER", "supplier_name": "Other", "phone": "0900000002"
        })
        self.assertEqual(created.status_code, 201)
        key = created.json()["supplier_id"]
        response = c.patch(f"suppliers/{key}", json={"supplier_code": " SUP ", "is_active": False})
        self.assertEqual(response.status_code, 409)
        unchanged = c.get(f"suppliers/{key}").json()
        self.assertEqual(unchanged["supplier_code"], "OTHER")
        self.assertTrue(unchanged["is_active"])
