from collections.abc import Iterator
from contextlib import contextmanager

from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app.core.exceptions import AppException
from app.repositories.category_repository import CategoryRepository
from app.schemas.catalog_schema import CategoryOut
from app.schemas.category_schema import (
    AdminCategoryResponse,
    CategoryCreateRequest,
    CategoryUpdateRequest,
)


# ============================================================
# Category service
# ============================================================


class CategoryService:
    def __init__(self, db: Session):
        self.db = db
        self.categories = CategoryRepository(db)

    # ========================================================
    # Public category list
    # GET /api/v1/categories
    # ========================================================

    def list_public_categories(self) -> list[CategoryOut]:
        """Lấy danh sách danh mục công khai."""

        categories = self.categories.list_public_categories()

        return [
            CategoryOut.model_validate(category)
            for category in categories
        ]

    # ========================================================
    # Admin category list
    # GET /api/v1/admin/categories
    # ========================================================

    def list_admin_categories(
        self,
    ) -> list[AdminCategoryResponse]:
        """Lấy toàn bộ danh mục dành cho quản trị viên."""

        categories = self.categories.list_admin_categories()

        return [
            AdminCategoryResponse.model_validate(category)
            for category in categories
        ]

    # ========================================================
    # Admin category detail
    # GET /api/v1/admin/categories/{category_id}
    # ========================================================

    def get_category(
        self,
        category_id: int,
    ) -> AdminCategoryResponse:
        """Lấy thông tin chi tiết danh mục."""

        category = self.categories.get_category_detail(
            category_id
        )

        if category is None:
            raise AppException(
                "CATEGORY_NOT_FOUND",
                "Danh mục không tồn tại",
                404,
            )

        return AdminCategoryResponse.model_validate(category)

    # ========================================================
    # Validate category name
    # ========================================================

    def _validate_category_name(
        self,
        category_name: str,
        exclude_category_id: int | None = None,
    ) -> None:
        """Kiểm tra trùng tên danh mục."""

        if self.categories.category_name_exists(
            category_name=category_name,
            exclude_category_id=exclude_category_id,
        ):
            raise AppException(
                "CATEGORY_NAME_ALREADY_EXISTS",
                "Tên danh mục đã tồn tại",
                409,
            )

    # ========================================================
    # Validate category slug
    # ========================================================

    def _validate_category_slug(
        self,
        slug: str,
        exclude_category_id: int | None = None,
    ) -> None:
        """Kiểm tra trùng slug danh mục."""

        if self.categories.category_slug_exists(
            slug=slug,
            exclude_category_id=exclude_category_id,
        ):
            raise AppException(
                "CATEGORY_SLUG_ALREADY_EXISTS",
                "Slug danh mục đã tồn tại",
                409,
            )

    # ========================================================
    # Validate parent category
    # ========================================================

    def _validate_parent_category(
        self,
        parent_id: int | None,
        category_id: int | None = None,
    ) -> None:
        """Kiểm tra tính hợp lệ của danh mục cha."""

        # Danh mục gốc.
        if parent_id is None:
            return

        # Không cho phép danh mục tự làm cha.
        if category_id is not None and parent_id == category_id:
            raise AppException(
                "INVALID_CATEGORY_PARENT",
                "Danh mục không thể là danh mục cha của chính nó",
                422,
            )

        # Kiểm tra danh mục cha tồn tại.
        if not self.categories.category_exists(parent_id):
            raise AppException(
                "PARENT_CATEGORY_NOT_FOUND",
                "Không tìm thấy danh mục cha",
                404,
            )

        # Ngăn quan hệ cha con tạo vòng lặp.
        if (
            category_id is not None
            and self.categories.would_create_cycle(
                category_id=category_id,
                parent_id=parent_id,
            )
        ):
            raise AppException(
                "CATEGORY_HIERARCHY_CYCLE",
                "Không thể thiết lập quan hệ danh mục tạo thành vòng lặp",
                422,
            )

        # Kiểm tra trạng thái danh mục cha và tổ tiên.
        if not self.categories.is_effectively_active(parent_id):
            raise AppException(
                "PARENT_CATEGORY_INACTIVE",
                "Danh mục cha hoặc danh mục cấp trên đã bị ẩn",
                409,
            )

    # ========================================================
    # Handle database integrity errors
    # ========================================================

    @staticmethod
    def _handle_integrity_error(
        exc: IntegrityError,
    ) -> None:
        """Chuyển lỗi ràng buộc database thành lỗi nghiệp vụ."""

        diag = getattr(exc.orig, "diag", None)
        constraint = getattr(diag, "constraint_name", None)

        if constraint == "categories_category_name_key":
            raise AppException(
                "CATEGORY_NAME_ALREADY_EXISTS",
                "Tên danh mục đã tồn tại",
                409,
            ) from exc

        if constraint == "categories_slug_key":
            raise AppException(
                "CATEGORY_SLUG_ALREADY_EXISTS",
                "Slug danh mục đã tồn tại",
                409,
            ) from exc

        if constraint == "categories_parent_id_fkey":
            raise AppException(
                "PARENT_CATEGORY_NOT_FOUND",
                "Không tìm thấy danh mục cha",
                404,
            ) from exc

        raise exc

    # ========================================================
    # Category transaction
    # ========================================================

    @contextmanager
    def _category_transaction(self) -> Iterator[None]:
        """Quản lý transaction và khóa thao tác ghi danh mục."""

        try:
            self.categories.lock_for_category_write()

            yield

            self.db.commit()

        except IntegrityError as exc:
            self.db.rollback()
            self._handle_integrity_error(exc)

        except Exception:
            self.db.rollback()
            raise

    # ========================================================
    # Create category
    # POST /api/v1/admin/categories
    # ========================================================

    def create_category(
        self,
        payload: CategoryCreateRequest,
    ) -> AdminCategoryResponse:
        """Tạo danh mục sản phẩm."""

        with self._category_transaction():

            # Kiểm tra tên danh mục.
            self._validate_category_name(
                payload.category_name
            )

            # Kiểm tra slug.
            self._validate_category_slug(
                payload.slug
            )

            # Kiểm tra danh mục cha.
            self._validate_parent_category(
                parent_id=payload.parent_id,
            )

            # Tạo danh mục.
            category = self.categories.create_category(
                category_name=payload.category_name,
                slug=payload.slug,
                parent_id=payload.parent_id,
                description=payload.description,
                is_active=payload.is_active,
            )

            # Đọc lại dữ liệu trước khi commit.
            result = self.get_category(
                category.category_id
            )

        return result

    # ========================================================
    # Update category
    # PATCH /api/v1/admin/categories/{category_id}
    # ========================================================

    def update_category(
        self,
        category_id: int,
        payload: CategoryUpdateRequest,
    ) -> AdminCategoryResponse:
        """Cập nhật thông tin và trạng thái danh mục."""

        with self._category_transaction():

            # Khóa bản ghi danh mục cần cập nhật.
            category = self.categories.get_by_id(
                category_id,
                for_update=True,
            )

            if category is None:
                raise AppException(
                    "CATEGORY_NOT_FOUND",
                    "Danh mục không tồn tại",
                    404,
                )

            fields = payload.model_dump(
                exclude_unset=True
            )

            # Kiểm tra tên danh mục.
            if "category_name" in fields:
                self._validate_category_name(
                    category_name=fields["category_name"],
                    exclude_category_id=category_id,
                )

            # Kiểm tra slug.
            if "slug" in fields:
                self._validate_category_slug(
                    slug=fields["slug"],
                    exclude_category_id=category_id,
                )

            # Xác định quan hệ cha con sau khi cập nhật.
            final_parent_id = fields.get(
                "parent_id",
                category.parent_id,
            )

            # Xác định trạng thái sau khi cập nhật.
            final_is_active = fields.get(
                "is_active",
                category.is_active,
            )

            parent_changed = (
                final_parent_id != category.parent_id
            )

            reactivating = (
                not category.is_active
                and final_is_active
            )

            # Kiểm tra cây danh mục khi đổi cha
            # hoặc kích hoạt lại danh mục.
            if parent_changed or reactivating:
                self._validate_parent_category(
                    parent_id=final_parent_id,
                    category_id=category_id,
                )

            # Chỉ cập nhật các trường được gửi lên.
            self.categories.update_category(
                category=category,
                fields=fields,
            )

            # Đọc lại dữ liệu trước khi commit.
            result = self.get_category(category_id)

        return result