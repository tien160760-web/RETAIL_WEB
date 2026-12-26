from sqlalchemy import text
from sqlalchemy.orm import Session

from app.repositories.category_repository import (
    ACTIVE_CATEGORIES_CTE,
    CategoryRepository,
)


# Dùng cùng điều kiện cho public list, public detail và public total.
PRODUCT_FROM = """
FROM products p
JOIN categories c ON c.category_id = p.category_id
"""


PRODUCT_VISIBLE = f"""
(
    :admin
    OR (
        p.is_active IS TRUE
        AND c.category_id IN (
            {ACTIVE_CATEGORIES_CTE}
            SELECT category_id
            FROM active_categories
        )
    )
)
"""

PRODUCT_FIELDS = """
    p.product_id, p.category_id, p.product_name, p.slug,
    p.description, p.base_price, p.is_active,
    CASE WHEN :admin THEN p.base_price
         ELSE (
             SELECT MIN(v.price)
             FROM product_variants v
             WHERE v.product_id = p.product_id AND v.is_active
         )
    END AS display_price,
    (
        SELECT i.image_url
        FROM product_images i
        LEFT JOIN product_variants v
          ON v.variant_id = i.variant_id AND v.product_id = p.product_id
        WHERE i.product_id = p.product_id
          AND (i.variant_id IS NULL OR (v.variant_id IS NOT NULL
               AND (:admin OR v.is_active)))
        ORDER BY (i.variant_id IS NULL) DESC,
                 i.is_primary DESC, i.display_order, i.image_id
        LIMIT 1
    ) AS thumbnail_url
"""


class CatalogRepository:
    def __init__(self, db: Session):
        self.db = db

    def categories(self, admin: bool):
        """Lấy danh sách danh mục theo quyền truy cập."""

        repository = CategoryRepository(self.db)

        if admin:
            return repository.list_admin_categories()

        return repository.list_public_categories()

    def products(
        self,
        admin,
        page,
        page_size,
        category_id,
        q=None,
        sort="newest",
        is_active=None,
    ):
        where = " WHERE " + PRODUCT_VISIBLE
        params = {"admin": admin}

        # Lọc theo danh mục
        if category_id is not None:
            where += " AND p.category_id = :category_id"
            params["category_id"] = category_id

        # Lọc trạng thái sản phẩm dành cho Admin
        if admin and is_active is not None:
            where += " AND p.is_active = :is_active"
            params["is_active"] = is_active

        # Tìm kiếm theo tên sản phẩm, mô tả hoặc SKU
        if q and q.strip():
            where += """
                AND (
                    strpos(lower(p.product_name), lower(:keyword)) > 0
                    OR strpos(lower(COALESCE(p.description, '')),
                              lower(:keyword)) > 0
                    OR EXISTS (
                        SELECT 1
                        FROM product_variants v
                        WHERE v.product_id = p.product_id
                          AND (:admin OR v.is_active)
                          AND strpos(lower(v.sku), lower(:keyword)) > 0
                    )
                )
            """
            params["keyword"] = q.strip()

        # Sắp xếp theo giá hiển thị tương ứng với quyền truy cập
        sort_options = {
            "newest": "p.product_id DESC",
            "price_asc": "display_price ASC NULLS LAST, p.product_id DESC",
            "price_desc": "display_price DESC NULLS LAST, p.product_id DESC",
        }
        order_by = sort_options.get(sort, sort_options["newest"])

        # Đếm tổng số sản phẩm sau khi lọc
        total = self.db.scalar(
            text("SELECT count(*) " + PRODUCT_FROM + where),
            params,
        )

        # Lấy danh sách sản phẩm theo trang
        sql = text(
            "SELECT " + PRODUCT_FIELDS + PRODUCT_FROM + where
            + " ORDER BY " + order_by
            + " LIMIT :limit OFFSET :offset"
        )

        rows = self.db.execute(
            sql,
            {
                **params,
                "limit": page_size,
                "offset": (page - 1) * page_size,
            },
        ).mappings().all()

        # Chuẩn bị danh sách sản phẩm và biến thể
        items = [
            {**row, "variants": [], "variant_count": 0}
            for row in rows
        ]

        if items:
            products_by_id = {
                item["product_id"]: item
                for item in items
            }

            # Lấy toàn bộ biến thể của các sản phẩm trên trang
            variants = self.db.execute(
                text("""
                    SELECT product_id, variant_id, sku,
                           color, size, price, is_active
                    FROM product_variants
                    WHERE product_id = ANY(:product_ids)
                      AND (:admin OR is_active)
                    ORDER BY product_id, variant_id
                """),
                {
                    "product_ids": list(products_by_id),
                    "admin": admin,
                },
            ).mappings().all()

            # Gắn biến thể vào đúng sản phẩm
            for row in variants:
                variant = dict(row)
                product_id = variant.pop("product_id")
                products_by_id[product_id]["variants"].append(variant)

            for item in items:
                item["variant_count"] = len(item["variants"])

        return {
            "items": items,
            "total": total,
            "page": page,
            "page_size": page_size,
        }

    def detail(self, product_id, admin):
        params = {"id": product_id, "admin": admin}
        sql = text(
            "SELECT " + PRODUCT_FIELDS + PRODUCT_FROM
            + " WHERE p.product_id = :id AND " + PRODUCT_VISIBLE
        )
        product = self.db.execute(sql, params).mappings().one_or_none()
        if product is None:
            return None

        variants = self.db.execute(text("""
            SELECT variant_id, sku, color, size, price, is_active
            FROM product_variants
            WHERE product_id = :id AND (:admin OR is_active)
            ORDER BY variant_id
        """), params).mappings().all()

        by_id = {v["variant_id"]: {**v, "images": []} for v in variants}
        product_images = []

        images = self.db.execute(text("""
            SELECT image_id, variant_id, image_url, is_primary, display_order
            FROM product_images
            WHERE product_id = :id
            ORDER BY is_primary DESC, display_order, image_id
        """), {"id": product_id}).mappings()

        for row in images:
            image = dict(row)
            variant_id = image.pop("variant_id")
            if variant_id is None:
                product_images.append(image)
            elif variant_id in by_id:
                by_id[variant_id]["images"].append(image)

        return {
            **product,
            "variants": list(by_id.values()),
            "images": product_images,
        }

    def category_exists(self, category_id):
        return self.db.scalar(text("""
            SELECT category_id FROM categories
            WHERE category_id = :id FOR KEY SHARE
        """), {"id": category_id}) is not None

    # ========================================================
    # Lock product and get current category
    # ========================================================

    def get_product_category_id_for_update(
        self,
        product_id: int,
    ) -> int | None:
        """Khóa sản phẩm và lấy ID danh mục hiện tại."""

        stmt = text(
            """
            SELECT category_id
            FROM products
            WHERE product_id = :product_id
            FOR UPDATE
            """
        )

        return self.db.scalar(
            stmt,
            {"product_id": product_id},
        )

    def insert_product(self, fields):
        return self.db.scalar(text("""
            INSERT INTO products
                (category_id, product_name, slug, description, base_price, is_active)
            VALUES
                (:category_id, :product_name, :slug, :description, :base_price, :is_active)
            RETURNING product_id
        """), fields)

    def update_product(self, product_id, fields):
        # UPDATE giữ khóa dòng đến hết transaction, tuần tự hóa hai lần lưu cùng ID.
        return self.db.scalar(text("""
            UPDATE products SET
                category_id = :category_id, product_name = :product_name,
                slug = :slug, description = :description,
                base_price = :base_price, is_active = :is_active, updated_at = now()
            WHERE product_id = :id
            RETURNING product_id
        """), {**fields, "id": product_id})

    def variant_ids(self, product_id):
        return set(self.db.scalars(text("""
            SELECT variant_id FROM product_variants WHERE product_id = :id
        """), {"id": product_id}))

    def save_variant(self, product_id, variant):
        fields = variant.model_dump(exclude={"images"})
        fields["product_id"] = product_id

        if variant.variant_id is None:
            return self.db.scalar(text("""
                INSERT INTO product_variants
                    (product_id, sku, color, size, price, is_active)
                VALUES
                    (:product_id, :sku, :color, :size, :price, :is_active)
                RETURNING variant_id
            """), fields)

        return self.db.scalar(text("""
            UPDATE product_variants SET
                sku = :sku, color = :color, size = :size,
                price = :price, is_active = :is_active, updated_at = now()
            WHERE variant_id = :variant_id AND product_id = :product_id
            RETURNING variant_id
        """), fields)

    def hide_variants(self, product_id, ids):
        if ids:
            self.db.execute(text("""
                UPDATE product_variants SET is_active = false, updated_at = now()
                WHERE product_id = :id AND variant_id = ANY(:ids) AND is_active
            """), {"id": product_id, "ids": sorted(ids)})
            
    def recalculate_base_price(self, product_id: int) -> None:
        self.db.execute(text("""
            UPDATE products
            SET base_price = (
                SELECT MIN(price)
                FROM product_variants
                WHERE product_id = :product_id
            )
            WHERE product_id = :product_id
        """), {"product_id": product_id})
        
    def replace_images(self, product_id, variant_id, urls):
        if urls is None:
            return

        params = {"pid": product_id, "vid": variant_id}
        self.db.execute(text("""
            DELETE FROM product_images
            WHERE product_id = :pid
              AND variant_id IS NOT DISTINCT FROM CAST(:vid AS integer)
        """), params)

        if urls:
            self.db.execute(text("""
                INSERT INTO product_images
                    (product_id, variant_id, image_url, is_primary, display_order)
                VALUES (:pid, :vid, :url, :primary, :position)
            """), [
                {**params, "url": str(url), "primary": i == 0, "position": i}
                for i, url in enumerate(urls)
            ])