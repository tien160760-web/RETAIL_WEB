from sqlalchemy import func, select, text
from sqlalchemy.orm import Session

from app.models.catalog import Category, Product


# ============================================================
# Recursive CTE - Publicly visible categories
# ============================================================


ACTIVE_CATEGORIES_CTE = """
WITH RECURSIVE active_categories AS (
    SELECT
        category_id
    FROM categories
    WHERE parent_id IS NULL
      AND is_active IS TRUE

    UNION ALL

    SELECT
        c.category_id
    FROM categories c
    INNER JOIN active_categories ac
        ON c.parent_id = ac.category_id
    WHERE c.is_active IS TRUE
)
"""


# ============================================================
# Category repository
# ============================================================


class CategoryRepository:
    def __init__(self, db: Session):
        self.db = db

    # ========================================================
    # Transaction locks
    # ========================================================

    def lock_for_category_write(self) -> None:
        """Tuần tự hóa các thao tác ghi danh mục."""

        self.db.execute(
            text(
                "LOCK TABLE categories "
                "IN SHARE ROW EXCLUSIVE MODE"
            )
        )

    def lock_for_product_write(self) -> None:
        """Giữ ổn định cây danh mục khi lưu sản phẩm."""

        self.db.execute(
            text(
                "LOCK TABLE categories "
                "IN SHARE MODE"
            )
        )

    # ========================================================
    # Common admin response query
    # ========================================================

    @staticmethod
    def _admin_response_query():
        product_count = (
            select(func.count(Product.product_id))
            .where(
                Product.category_id == Category.category_id
            )
            .correlate(Category)
            .scalar_subquery()
        )

        return select(
            Category.category_id,
            Category.parent_id,
            Category.category_name,
            Category.slug,
            Category.description,
            Category.is_active,
            product_count.label("product_count"),
            Category.created_at,
        )

    # ========================================================
    # Public category list
    # GET /api/v1/categories
    # ========================================================

    def list_public_categories(self):
        """Lấy danh mục hoạt động và có toàn bộ tổ tiên hoạt động."""

        stmt = text(
            ACTIVE_CATEGORIES_CTE
            + """
            SELECT
                c.category_id,
                c.parent_id,
                c.category_name,
                c.slug,
                c.is_active
            FROM categories c
            INNER JOIN active_categories ac
                ON ac.category_id = c.category_id
            ORDER BY
                c.category_name ASC,
                c.category_id ASC
            """
        )

        return self.db.execute(
            stmt
        ).mappings().all()

    # ========================================================
    # Admin category list
    # GET /api/v1/admin/categories
    # ========================================================

    def list_admin_categories(self):
        """Lấy toàn bộ danh mục và số sản phẩm trực thuộc."""

        stmt = (
            self._admin_response_query()
            .order_by(
                Category.category_name.asc(),
                Category.category_id.asc(),
            )
        )

        return self.db.execute(
            stmt
        ).mappings().all()

    # ========================================================
    # Admin category detail
    # GET /api/v1/admin/categories/{category_id}
    # ========================================================

    def get_category_detail(
        self,
        category_id: int,
    ):
        """Lấy thông tin chi tiết danh mục quản trị."""

        stmt = (
            self._admin_response_query()
            .where(
                Category.category_id == category_id
            )
        )

        return self.db.execute(
            stmt
        ).mappings().one_or_none()

    # ========================================================
    # Get category model
    # ========================================================

    def get_by_id(
        self,
        category_id: int,
        *,
        for_update: bool = False,
    ) -> Category | None:
        """Lấy bản ghi danh mục theo ID."""

        stmt = select(Category).where(
            Category.category_id == category_id
        )

        if for_update:
            stmt = (
                stmt.with_for_update()
                .execution_options(
                    populate_existing=True
                )
            )

        return self.db.scalar(stmt)

    # ========================================================
    # Check duplicate category name
    # ========================================================

    def category_name_exists(
        self,
        category_name: str,
        exclude_category_id: int | None = None,
    ) -> bool:
        """Kiểm tra trùng tên không phân biệt hoa thường."""

        stmt = select(Category.category_id).where(
            func.lower(
                func.trim(Category.category_name)
            )
            == func.lower(category_name.strip())
        )

        if exclude_category_id is not None:
            stmt = stmt.where(
                Category.category_id != exclude_category_id
            )

        return self.db.scalar(
            stmt.limit(1)
        ) is not None

    # ========================================================
    # Check duplicate category slug
    # ========================================================

    def category_slug_exists(
        self,
        slug: str,
        exclude_category_id: int | None = None,
    ) -> bool:
        """Kiểm tra trùng slug danh mục."""

        stmt = select(Category.category_id).where(
            func.lower(
                func.trim(Category.slug)
            )
            == slug.strip().lower()
        )

        if exclude_category_id is not None:
            stmt = stmt.where(
                Category.category_id != exclude_category_id
            )

        return self.db.scalar(
            stmt.limit(1)
        ) is not None

    # ========================================================
    # Check category existence
    # ========================================================

    def category_exists(
        self,
        category_id: int,
    ) -> bool:
        """Kiểm tra danh mục tồn tại."""

        stmt = select(Category.category_id).where(
            Category.category_id == category_id
        )

        return self.db.scalar(stmt) is not None

    # ========================================================
    # Check effective category status
    # ========================================================

    def is_effectively_active(
        self,
        category_id: int,
    ) -> bool:
        """Kiểm tra trạng thái danh mục và toàn bộ tổ tiên."""

        stmt = text(
            ACTIVE_CATEGORIES_CTE
            + """
            SELECT EXISTS (
                SELECT 1
                FROM active_categories
                WHERE category_id = :category_id
            )
            """
        )

        return bool(
            self.db.scalar(
                stmt,
                {"category_id": category_id},
            )
        )

    # ========================================================
    # Check category hierarchy cycle
    # ========================================================

    def would_create_cycle(
        self,
        category_id: int,
        parent_id: int,
    ) -> bool:
        """Kiểm tra quan hệ cha con có tạo vòng lặp hay không."""

        stmt = text(
            """
            WITH RECURSIVE ancestors AS (
                SELECT
                    category_id,
                    parent_id
                FROM categories
                WHERE category_id = :parent_id

                UNION

                SELECT
                    c.category_id,
                    c.parent_id
                FROM categories c
                INNER JOIN ancestors a
                    ON c.category_id = a.parent_id
            )
            SELECT EXISTS (
                SELECT 1
                FROM ancestors
                WHERE category_id = :category_id
            )
            """
        )

        return bool(
            self.db.scalar(
                stmt,
                {
                    "category_id": category_id,
                    "parent_id": parent_id,
                },
            )
        )

    # ========================================================
    # Create category
    # POST /api/v1/admin/categories
    # ========================================================

    def create_category(
        self,
        *,
        category_name: str,
        slug: str,
        parent_id: int | None,
        description: str | None,
        is_active: bool,
    ) -> Category:
        """Tạo danh mục mới."""

        category = Category(
            category_name=category_name,
            slug=slug,
            parent_id=parent_id,
            description=description,
            is_active=is_active,
        )

        self.db.add(category)
        self.db.flush()

        return category

    # ========================================================
    # Update category
    # PATCH /api/v1/admin/categories/{category_id}
    # ========================================================

    def update_category(
        self,
        category: Category,
        fields: dict,
    ) -> Category:
        """Cập nhật các trường được phép của danh mục."""

        allowed_fields = {
            "category_name",
            "slug",
            "parent_id",
            "description",
            "is_active",
        }

        if fields.keys() - allowed_fields:
            raise ValueError(
                "Danh mục chứa trường cập nhật không hợp lệ"
            )

        for name, value in fields.items():
            setattr(category, name, value)

        self.db.flush()

        return category