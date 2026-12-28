import json
import os
import re
import unittest

from pathlib import Path
from uuid import uuid4

from dotenv import dotenv_values
from sqlalchemy import create_engine, text
from sqlalchemy.engine import make_url
from sqlalchemy.orm import Session

from app.models import Category, Product, ProductImage, ProductVariant
from app.repositories.catalog_repository import CatalogRepository
from app.schemas.catalog_schema import (
    ProductPage,
    PublicProductPage,
)


BACKEND_DIR = Path(__file__).resolve().parents[1]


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
                if path == "/api/v1/admin/products":
                    self.assertIn("is_active", fields)
                else:
                    self.assertNotIn("is_active", fields)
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
        env = dotenv_values(BACKEND_DIR / ".env")

        database_url = (
            os.environ.get("RETAIL_TEST_DATABASE_URL")
            or env.get("RETAIL_TEST_DATABASE_URL")
        )

        if not database_url:
            raise unittest.SkipTest(
                "Chưa cấu hình RETAIL_TEST_DATABASE_URL"
            )

        base_url = make_url(database_url)

        if base_url.get_backend_name() != "postgresql":
            raise ValueError(
                "Catalog integration tests require PostgreSQL"
            )

        if base_url.drivername == "postgresql":
            base_url = base_url.set(
                drivername="postgresql+psycopg"
            )

        if base_url.drivername != "postgresql+psycopg":
            raise ValueError(
                "Use the synchronous psycopg driver"
            )

        engine = create_engine(base_url)
        cls.addClassCleanup(engine.dispose)

        db = Session(engine)
        cls.addClassCleanup(db.close)

        # Tạo schema riêng cho kiểm thử.
        schema = "catalog_test_" + uuid4().hex

        db.execute(
            text(f'CREATE SCHEMA "{schema}"')
        )

        db.execute(
            text(f'SET LOCAL search_path TO "{schema}"')
        )

        # Kiểm tra schema độc lập trước khi tạo bảng.
        current_schema = db.scalar(
            text("SELECT current_schema()")
        )

        if current_schema != schema:
            raise RuntimeError(
                f"Test schema isolation failed. "
                f"Expected: {schema!r}, "
                f"Actual: {current_schema!r}"
            )

        for model in (
            Category,
            Product,
            ProductVariant,
            ProductImage,
        ):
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

        # Biến thể ẩn có giá thấp hơn biến thể đang bán
        db.add(ProductVariant(
            product_id=2,
            sku="CHEAP-HIDDEN",
            price=50,
            is_active=False,
        ))

        db.flush()
        cls.repo = CatalogRepository(db)
        cls.repo.recalculate_base_price(2)

    def products(
        self,
        *,
        admin=False,
        page=1,
        q=None,
        sort="newest",
    ):
        result = self.repo.products(
            admin=admin,
            page=page,
            page_size=1,
            category_id=None,
            q=q,
            sort=sort,
        )

        if admin:
            return ProductPage.model_validate(result)

        return PublicProductPage.model_validate(result)

    def test_admin_product_status_filter(self):
        """Admin lọc trạng thái trước khi phân trang."""
        db = self.repo.db
        self.addCleanup(db.begin_nested().rollback)

        # Ẩn sản phẩm có ID 1
        db.execute(text(
            "UPDATE products SET is_active = false "
            "WHERE product_id = 1"
        ))

        def get_page(is_active=None, q=None, page=1):
            result = self.repo.products(
                admin=True,
                page=page,
                page_size=1,
                category_id=None,
                q=q,
                is_active=is_active,
            )
            return ProductPage.model_validate(result)

        # Không lọc trạng thái
        self.assertEqual(get_page().total, 3)

        # Chỉ lấy sản phẩm đang bán
        active = get_page(is_active=True)
        self.assertEqual(active.total, 2)
        self.assertTrue(active.items[0].is_active)

        # Kiểm tra trang thứ hai
        second_page = get_page(is_active=True, page=2)
        self.assertEqual(second_page.total, 2)
        self.assertEqual(second_page.items[0].product_id, 2)

        # Chỉ lấy sản phẩm tạm ẩn
        hidden = get_page(is_active=False)
        self.assertEqual(hidden.total, 1)
        self.assertEqual(hidden.items[0].product_id, 1)
        self.assertFalse(hidden.items[0].is_active)

        # Kết hợp tìm kiếm SKU và trạng thái
        self.assertEqual(
            get_page(is_active=False, q="SKU-1").total, 1
        )
        self.assertEqual(
            get_page(is_active=True, q="SKU-1").total, 0
        )

        # Customer không nhìn thấy sản phẩm ẩn
        self.assertEqual(self.products(q="SKU-1").total, 0)

    def test_admin_status_filter_combines_category_and_sort(self):
        """Kết hợp trạng thái, danh mục và sắp xếp trước khi phân trang."""
        db = self.repo.db
        self.addCleanup(db.begin_nested().rollback)

        category = Category(
            category_id=2,
            category_name="Filtered category",
            slug="filtered-category",
        )
        db.add(category)
        db.flush()
        db.execute(
            text(
                "UPDATE products SET category_id = :category_id "
                "WHERE product_id IN (1, 2)"
            ),
            {"category_id": category.category_id},
        )
        db.add(
            Product(
                product_id=4,
                category_id=category.category_id,
                product_name="Hidden item",
                slug="hidden-item",
                base_price=50,
                is_active=False,
            )
        )
        db.flush()

        def get_page(is_active, page):
            result = self.repo.products(
                admin=True,
                page=page,
                page_size=1,
                category_id=category.category_id,
                sort="price_asc",
                is_active=is_active,
            )
            return ProductPage.model_validate(result)

        active_first_page = get_page(is_active=True, page=1)
        active_second_page = get_page(is_active=True, page=2)
        self.assertEqual(active_first_page.total, 2)
        self.assertEqual(active_second_page.total, 2)
        self.assertEqual(active_first_page.items[0].product_id, 2)
        self.assertEqual(active_second_page.items[0].product_id, 1)

        hidden = get_page(is_active=False, page=1)
        self.assertEqual(hidden.total, 1)
        self.assertEqual(hidden.items[0].product_id, 4)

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

    def test_hidden_price(self):
        """Public không hiển thị giá của biến thể đã ẩn."""

        public = self.products(
            q="SKU-2"
        ).items[0]

        self.assertEqual(public.base_price, 300)
        self.assertEqual(public.display_price, 300)

        public_detail = self.repo.detail(
            2,
            admin=False,
        )

        self.assertEqual(
            public_detail["base_price"],
            300,
        )

        self.assertEqual(
            public_detail["display_price"],
            300,
        )

        admin_detail = self.repo.detail(
            2,
            admin=True,
        )

        self.assertEqual(
            admin_detail["base_price"],
            50,
        )

        self.assertEqual(
            admin_detail["display_price"],
            50,
        )

        admin = self.products(
            admin=True,
            sort="price_asc",
        )

        self.assertEqual(
            admin.items[0].product_id,
            2,
        )

        self.assertEqual(
            admin.items[0].base_price,
            50,
        )

    def test_no_active_price(self):
        """Kiểm tra sản phẩm không còn biến thể hoạt động."""
        db = self.repo.db
        self.addCleanup(db.begin_nested().rollback)

        db.execute(text(
            "UPDATE product_variants "
            "SET is_active = false WHERE product_id = 2"
        ))

        for sort in ("price_asc", "price_desc"):
            result = self.products(page=3, sort=sort)

            self.assertEqual(result.total, 3)
            self.assertEqual(result.items[0].product_id, 2)
            self.assertIsNone(result.items[0].display_price)
            self.assertIsNone(result.items[0].base_price)


if __name__ == "__main__":
    unittest.main()