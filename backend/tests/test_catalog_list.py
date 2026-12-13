import json
import re
import unittest
from pathlib import Path

from app.schemas.catalog_schema import ProductPage
import os
from uuid import uuid4

from sqlalchemy import create_engine, text
from sqlalchemy.orm import Session

from app.models import Category, Product, ProductImage, ProductVariant
from app.repositories.catalog_repository import CatalogRepository

class CatalogContractTests(unittest.TestCase):
    def test_list_parameters(self):
        """Kiểm tra tham số API danh sách Customer và Admin."""
        from app.main import app

        paths = app.openapi()["paths"]

        for path in ("/api/v1/products", "/api/v1/admin/products"):
            with self.subTest(path=path):
                params = paths[path]["get"]["parameters"]
                fields = {p["name"]: p["schema"] for p in params}

                self.assertIn("q", fields)
                self.assertEqual(fields["sort"]["default"], "newest")
                self.assertEqual(
                    set(fields["sort"]["enum"]),
                    {"newest", "price_asc", "price_desc"},
                )

    def test_list_example(self):
        """Kiểm tra response mẫu trong API Contract."""
        root = Path(__file__).resolve().parents[2]
        doc = (root / "docs/backend/api-contract.md").read_text(
            encoding="utf-8"
        )

        blocks = re.findall(r"```json\s*(.*?)```", doc, re.DOTALL)
        examples = [json.loads(block) for block in blocks]
        pages = [
            x for x in examples
            if isinstance(x, dict) and "items" in x
        ]

        self.assertTrue(pages, "Missing product list example")

        page = ProductPage.model_validate(pages[0])
        self.assertTrue(page.items)

        for item in page.items:
            self.assertEqual(item.variant_count, len(item.variants))

class CatalogPostgresTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        url = os.getenv("RETAIL_TEST_DATABASE_URL")
        if not url:
            raise unittest.SkipTest(
                "Chưa cấu hình RETAIL_TEST_DATABASE_URL"
            )

        engine = create_engine(url)
        cls.addClassCleanup(engine.dispose)

        db = Session(engine)
        cls.addClassCleanup(db.close)

        # Tạo schema riêng cho kiểm thử
        schema = "catalog_test_" + uuid4().hex
        db.execute(text(f"CREATE SCHEMA {schema}"))
        db.execute(text(f"SET LOCAL search_path TO {schema}"))

        for model in (Category, Product, ProductVariant, ProductImage):
            model.__table__.create(db.connection())

        # Tạo dữ liệu kiểm thử
        db.add(Category(
            category_id=1,
            category_name="Demo",
            slug="demo",
        ))

        for idx, price in enumerate([100, 300, 200], start=1):
            db.add(Product(
                product_id=idx,
                category_id=1,
                product_name=f"Item {idx}",
                slug=f"item-{idx}",
                base_price=price,
            ))

            db.add(ProductVariant(
                product_id=idx,
                sku=f"SKU-{idx}",
                price=price,
            ))

        # Biến thể ẩn
        db.add(ProductVariant(
            product_id=1,
            sku="HIDDEN-RED",
            price=150,
            is_active=False,
        ))

        db.flush()
        cls.repo = CatalogRepository(db)

    def products(self, *, admin=False, page=1, q=None, sort="newest"):
        result = self.repo.products(
            admin=admin,
            page=page,
            page_size=1,
            category_id=None,
            q=q,
            sort=sort,
        )
        return ProductPage.model_validate(result)

    def test_search_before_pagination(self):
        """Tìm kiếm SKU trên toàn bộ danh mục trước khi phân trang."""
        self.assertEqual(self.products().items[0].product_id, 3)

        result = self.products(q="  sku-1  ")

        self.assertEqual(result.total, 1)
        self.assertEqual(result.items[0].product_id, 1)

    def test_hidden_sku(self):
        """Customer không tìm thấy SKU ẩn, Admin vẫn tìm được."""
        self.assertEqual(self.products(q="HIDDEN-RED").total, 0)

        result = self.products(admin=True, q="HIDDEN-RED")

        self.assertEqual(result.items[0].product_id, 1)

    def test_variant_count(self):
        """Kiểm tra số lượng biến thể theo quyền truy cập."""
        public = self.products(q="SKU-1").items[0]
        admin = self.products(admin=True, q="SKU-1").items[0]

        self.assertEqual(public.variant_count, 1)
        self.assertEqual(
            [v.sku for v in public.variants],
            ["SKU-1"],
        )

        self.assertEqual(admin.variant_count, 2)
        self.assertEqual(
            {v.sku for v in admin.variants},
            {"SKU-1", "HIDDEN-RED"},
        )

    def test_price_sort_across_pages(self):
        """Kiểm tra sắp xếp giá trên nhiều trang."""
        for sort, expected in [
            ("price_asc", [1, 3, 2]),
            ("price_desc", [2, 3, 1]),
        ]:
            with self.subTest(sort=sort):
                pages = [
                    self.products(page=i, sort=sort)
                    for i in (1, 2, 3)
                ]

                self.assertEqual(
                    [p.total for p in pages],
                    [3, 3, 3],
                )

                self.assertEqual(
                    [p.items[0].product_id for p in pages],
                    expected,
                )
if __name__ == "__main__":
    unittest.main()