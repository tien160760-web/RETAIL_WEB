import re
import unittest
from pathlib import Path

from fastapi.testclient import TestClient

from app.main import app


class ContractTests(unittest.TestCase):
    def test_contract_and_authentication(self):
        doc = Path(__file__).resolve().parents[2] / "docs/backend/api-contract.md"
        rows = doc.read_text(encoding="utf-8").split("## V2 ·")[-1].split("## 8.")[0]
        operations = re.findall(r"^\| (GET|POST|PATCH) \| (\S+) ", rows, re.M)
        self.assertEqual(len(set(operations)), 16)
        spec = app.openapi()["paths"]
        lookup = spec["/api/v1/procurement/branches"]["get"]
        self.assertTrue(lookup["security"])
        self.assertNotIn("Procurement", spec.get("/api/v1/branches", {}).get("get", {}).get("tags", []))
        for verb, path in operations:
            operation = spec["/api/v1" + path][verb.lower()]
            self.assertTrue(operation["security"])
        with TestClient(app) as client:
            self.assertEqual(client.get("/api/v1/suppliers").status_code, 401)
            response = client.options("/api/v1/purchase-orders/1/receipts", headers={
                "Origin": "http://localhost:3000", "Access-Control-Request-Method": "POST",
                "Access-Control-Request-Headers": "authorization,content-type,idempotency-key",
            })
            self.assertEqual(response.status_code, 200)
