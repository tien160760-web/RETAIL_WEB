"""Offline checks; no DB or network required."""
import unittest
from scripts.import_real_catalog import load_catalog

class RealCatalogManifestTests(unittest.TestCase):
    def test_local_assets_and_attribution(self):
        rows = load_catalog()
        self.assertTrue(rows)
        self.assertTrue(all(len(row["images"]) >= 2 for row in rows))
        self.assertEqual(len({row["slug"] for row in rows}), len(rows))
        self.assertEqual(len({row["sku"] for row in rows}), len(rows))

    def test_no_business_records(self):
        forbidden = {"inventory", "cost_price", "orders", "stock", "supplier", "customers"}
        for row in load_catalog():
            self.assertFalse(forbidden.intersection(row))

if __name__ == "__main__":
    unittest.main()
