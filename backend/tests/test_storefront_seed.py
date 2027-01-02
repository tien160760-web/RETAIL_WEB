import os
import subprocess
import sys
import unittest
from pathlib import Path
from secrets import token_urlsafe
from urllib.parse import urlsplit
from uuid import uuid4

from sqlalchemy import create_engine, text
from sqlalchemy.engine import make_url
from sqlalchemy.pool import NullPool

from app.core.permissions import PERMISSION_DEFINITIONS, ROLE_PERMISSION_MATRIX


BACKEND_DIR = Path(__file__).resolve().parents[1]
TABLES = (
    "roles", "permissions", "role_permissions", "users", "user_roles",
    "branches", "user_branch_access", "suppliers", "categories", "products",
    "product_variants", "product_images", "inventory_levels",
)


class StorefrontDatabase(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        database_url = os.environ.get("RETAIL_TEST_DATABASE_URL")
        if not database_url:
            raise unittest.SkipTest("Set RETAIL_TEST_DATABASE_URL in the process environment")

        base_url = make_url(database_url)
        if base_url.drivername not in ("postgresql", "postgresql+psycopg"):
            raise ValueError("RETAIL_TEST_DATABASE_URL must use PostgreSQL with psycopg")
        base_url = base_url.set(drivername="postgresql+psycopg")
        schema = f"storefront_seed_test_{uuid4().hex}"
        admin_engine = create_engine(base_url, poolclass=NullPool)
        cls.addClassCleanup(admin_engine.dispose)
        with admin_engine.begin() as connection:
            connection.exec_driver_sql(f'CREATE SCHEMA "{schema}"')

        def drop_schema():
            with admin_engine.begin() as connection:
                connection.exec_driver_sql(f'DROP SCHEMA "{schema}" CASCADE')

        cls.addClassCleanup(drop_schema)
        isolated_url = base_url.update_query_dict({"options": f"-csearch_path={schema}"})
        cls.isolated_url = isolated_url.render_as_string(hide_password=False)
        cls.engine = create_engine(isolated_url, poolclass=NullPool)
        cls.addClassCleanup(cls.engine.dispose)
        subprocess.run(
            [sys.executable, "-m", "alembic", "upgrade", "head"],
            cwd=BACKEND_DIR,
            env={**os.environ, "DATABASE_URL": cls.isolated_url},
            check=True,
        )


class StorefrontSeedPostgresTests(StorefrontDatabase):
    def test_seed_and_rerun_preserve_storefront_data(self):
        from scripts.seed_storefront import seed_storefront_data

        groups = ("ADMIN", "BRANCH_MANAGER", "STAFF", "CUSTOMER")
        seed_storefront_data(self.isolated_url, dict.fromkeys(groups, token_urlsafe(24)))
        with self.engine.connect() as conn:
            self.assertCountEqual(
                conn.scalars(text("SELECT role_name FROM roles")),
                ROLE_PERMISSION_MATRIX,
            )
            codes = {code for code, _, _ in PERMISSION_DEFINITIONS}
            self.assertEqual(len(codes), 20)
            self.assertCountEqual(conn.scalars(text("SELECT permission_code FROM permissions")), codes)
            grants = conn.execute(text("""
                SELECT role_name, permission_code FROM role_permissions
                JOIN roles USING (role_id) JOIN permissions USING (permission_id)
            """))
            self.assertCountEqual(grants, [
                (role, code) for role, role_codes in ROLE_PERMISSION_MATRIX.items()
                for code in role_codes
            ])
            access = conn.execute(text("""
                SELECT username, branch_code FROM user_branch_access
                JOIN users USING (user_id) JOIN branches USING (branch_id)
            """))
            self.assertCountEqual(access, [
                ("ql.hanoi", "CN-HN-01"), ("ql.hcm", "CN-HCM-01"),
                ("ql.danang", "CN-DN-01"), ("kho.hanoi", "CN-HN-01"),
                ("banhang.hanoi", "CN-HN-01"),
            ])
            user_roles = conn.execute(text("""
                SELECT username, role_name FROM user_roles
                JOIN users USING (user_id) JOIN roles USING (role_id)
            """))
            self.assertCountEqual(user_roles, [
                ("admin", "ADMIN"), ("ql.hanoi", "BRANCH_MANAGER"),
                ("ql.hcm", "BRANCH_MANAGER"), ("ql.danang", "BRANCH_MANAGER"),
                ("kho.hanoi", "WAREHOUSE_STAFF"), ("banhang.hanoi", "SALES_STAFF"),
                ("khachhang01", "CUSTOMER"), ("khachhang02", "CUSTOMER"),
            ])
            for table, column in (
                ("branches", "branch_code"), ("users", "username"),
                ("products", "slug"), ("categories", "slug"), ("product_variants", "sku"),
            ):
                with self.subTest(table=table):
                    self.assertFalse(any(
                        value.lower().startswith("demo")
                        for value in conn.scalars(text(f"SELECT {column} FROM {table}"))
                    ))

            counts = {table: conn.scalar(text(f"SELECT COUNT(*) FROM {table}")) for table in TABLES}
            self.assertGreaterEqual(counts["branches"], 3)
            self.assertGreaterEqual(counts["suppliers"], 3)
            self.assertGreaterEqual(counts["products"], 15)
            self.assertGreaterEqual(counts["product_variants"], 40)
            self.assertEqual(counts["inventory_levels"], counts["branches"] * counts["product_variants"])
            self.assertEqual(conn.scalar(text("""
                SELECT COUNT(*) FROM products AS p
                JOIN categories AS child USING (category_id)
                JOIN categories AS parent ON parent.category_id = child.parent_id
                WHERE parent.parent_id IS NULL
            """)), counts["products"])
            images = conn.execute(text("""
                SELECT product_id, image_url FROM product_images
                WHERE is_primary AND display_order = 0
            """)).all()
            self.assertEqual(len({product_id for product_id, _ in images}), counts["products"])
            for _, url in images:
                parsed = urlsplit(url)
                self.assertEqual(parsed.scheme, "https")
                self.assertTrue(parsed.netloc)
                self.assertTrue(parsed.path)
            self.assertCountEqual(conn.scalars(text("""
                SELECT DISTINCT stock_status FROM vw_branch_inventory_status
            """)), ["IN_STOCK", "LOW_STOCK", "OUT_OF_STOCK"])
            self.assertGreater(conn.scalar(text("SELECT COUNT(*) FROM products WHERE NOT is_active")), 0)
            self.assertGreater(conn.scalar(text("""
                SELECT COUNT(*) FROM products AS p
                JOIN product_variants AS v USING (product_id)
                WHERE p.is_active AND NOT v.is_active AND v.price = p.base_price
            """)), 0)
            self.assert_base_prices(conn)
            hashes = self.password_hashes(conn)
            expected = conn.execute(text("""
                SELECT branch_id, variant_id, inventory_id, on_hand_qty, on_hand_qty
                FROM inventory_levels WHERE on_hand_qty > 0
            """)).all()
            self.assertTrue(expected)
            self.assertCountEqual(conn.execute(text("""
                SELECT branch_id, variant_id, reference_id, qty_change, balance_after
                FROM stock_movements
                WHERE movement_type='OPENING_BALANCE' AND reference_type='inventory_levels'
            """)).all(), expected)

        with self.engine.begin() as conn:
            # One missing legacy balance, one changed quantity and one existing receipt.
            legacy, inventory_id, receipt = sorted(row.inventory_id for row in expected)[:3]
            conn.execute(text("""
                DELETE FROM stock_movements WHERE reference_id IN (:legacy, :changed)
            """), {"legacy": legacy, "changed": inventory_id})
            conn.execute(text("""
                UPDATE stock_movements SET movement_type='PO_RECEIPT',
                    reference_type='purchase_receipts' WHERE reference_id=:id
            """), {"id": receipt})
            history = conn.execute(text("SELECT * FROM stock_movements")).all()
            conn.execute(
                text("UPDATE inventory_levels SET on_hand_qty = 27 WHERE inventory_id = :id"),
                {"id": inventory_id},
            )

        seed_storefront_data(self.isolated_url, dict.fromkeys(groups, token_urlsafe(24)))
        with self.engine.connect() as conn:
            self.assertCountEqual(conn.execute(text("""
                SELECT * FROM stock_movements WHERE reference_id <> :legacy
            """), {"legacy": legacy}).all(), history)
            self.assertEqual(conn.execute(text("""
                SELECT reference_id, qty_change, balance_after FROM stock_movements
                WHERE reference_id=:legacy AND movement_type='OPENING_BALANCE'
            """), {"legacy": legacy}).all(), [next(tuple(r)[2:] for r in expected if r.inventory_id == legacy)])
            for table, before in counts.items():
                with self.subTest(table=table):
                    self.assertEqual(conn.scalar(text(f"SELECT COUNT(*) FROM {table}")), before)
            self.assertTrue(self.password_hashes(conn) == hashes, "Seed changed existing hashes")
            self.assertEqual(conn.scalar(
                text("SELECT on_hand_qty FROM inventory_levels WHERE inventory_id = :id"),
                {"id": inventory_id},
            ), 27)
            self.assert_base_prices(conn)

    def assert_base_prices(self, conn):
        self.assertEqual(conn.scalars(text("""
            SELECT p.slug FROM products AS p
            LEFT JOIN product_variants AS v USING (product_id)
            GROUP BY p.product_id HAVING p.base_price IS DISTINCT FROM MIN(v.price)
        """)).all(), [])

    @staticmethod
    def password_hashes(conn):
        return conn.execute(text("SELECT username, password_hash FROM users ORDER BY username")).all()


class DemoGalleryTests(StorefrontDatabase):
    def test_gallery_preserves_edits_and_balances(self):
        from sqlalchemy.orm import Session
        from scripts.seed_demo_gallery import extend
        from scripts.seed_storefront import seed_storefront_data

        passwords = dict.fromkeys(("ADMIN", "BRANCH_MANAGER", "STAFF", "CUSTOMER"), token_urlsafe(24))
        seed_storefront_data(self.isolated_url, passwords)
        with Session(self.engine) as db, db.begin():
            hashes = db.execute(text("SELECT user_id,password_hash FROM users ORDER BY 1")).all()
            db.execute(text("""
                UPDATE product_images SET image_url='https://shop.test/custom.jpg'
                WHERE product_id=(SELECT product_id FROM products WHERE slug='iphone-x')
            """))
            extend(db, "https://shop.test")
        with self.engine.begin() as conn:
            conn.execute(text("UPDATE products SET product_name='Edited' WHERE slug='den-ban-mint'"))
            conn.execute(text("""
                UPDATE inventory_levels SET reserved_qty=1
                WHERE variant_id=(SELECT variant_id FROM product_variants WHERE sku='DEMO-MINT-1')
            """))
            before = conn.execute(text("SELECT * FROM stock_movements ORDER BY 1")).all()
        with Session(self.engine) as db, db.begin():
            extend(db, "https://shop.test")
        with self.engine.connect() as conn:
            self.assertTrue(hashes == conn.execute(text("SELECT user_id,password_hash FROM users ORDER BY 1")).all())
            self.assertEqual(conn.execute(text("SELECT * FROM stock_movements ORDER BY 1")).all(), before)
            self.assertEqual(conn.scalar(text("SELECT sum(reserved_qty) FROM inventory_levels")), 3)
            self.assertEqual(conn.scalar(text("SELECT product_name FROM products WHERE slug='den-ban-mint'")), "Edited")
            self.assertEqual(conn.scalar(text("""
                SELECT count(*) FROM product_images WHERE image_url='https://shop.test/custom.jpg'
            """)), 1)
            self.assertEqual(conn.scalar(text("SELECT count(*) FROM products")), 24)
            self.assertEqual(conn.scalar(text("SELECT count(*) FROM inventory_levels")), 183)
            self.assertFalse(conn.execute(text("""
                SELECT p.slug FROM products p LEFT JOIN product_images i USING(product_id)
                GROUP BY p.slug HAVING count(DISTINCT i.image_url) <>
                    CASE WHEN p.slug='iphone-x' THEN 1 ELSE 3 END
                    OR count(*) FILTER (WHERE i.is_primary) <> 1
            """)).all())
            self.assertFalse(conn.execute(text("""
                SELECT l.inventory_id FROM inventory_levels l
                LEFT JOIN stock_movements m USING(branch_id,variant_id)
                GROUP BY l.inventory_id HAVING l.on_hand_qty <> coalesce(sum(m.qty_change),0)
            """)).all())
