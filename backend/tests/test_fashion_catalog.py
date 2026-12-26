import unittest
from collections import Counter

from scripts.seed_large_data import fashion_catalog


class FashionCatalogTests(unittest.TestCase):
    def test_catalog_covers_benchmark_without_duplicate_images_or_names(self):
        rows = fashion_catalog()
        self.assertEqual(len(rows), 500)
        for key in ("name", "image"):
            self.assertEqual(len({row[key] for row in rows}), 500)
        self.assertEqual(sorted(Counter(r["category"] for r in rows).values()), [50] * 10)
        self.assertEqual(len({r["category"] for r in rows[:20]}), 10)

    def test_product_details_and_variant_sizes(self):
        for row in fashion_catalog():
            with self.subTest(product=row["name"]):
                self.assertTrue(row["image"].startswith("https://assets.myntassets.com/"))
                self.assertTrue(row["color"] and row["description"] and row["size"])
                self.assertNotEqual(row["size"], row["second_size"])
                self.assertGreaterEqual(row["price"], 99000)
                self.assertEqual(row["price"] % 1000, 0)
