from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app.core.exceptions import AppException
from app.repositories.catalog_repository import CatalogRepository
from app.repositories.category_repository import CategoryRepository
from app.schemas.catalog_schema import (
    ProductDetail,
    ProductWrite,
)


# ============================================================
# Catalog service
# ============================================================


class CatalogService:
    def __init__(self, db: Session):
        self.db = db
        self.repo = CatalogRepository(db)
        self.categories = CategoryRepository(db)

    # ========================================================
    # Product detail
    # ========================================================

    def detail(
        self,
        product_id: int,
        admin: bool = False,
    ) -> ProductDetail:
        """Lấy thông tin chi tiết sản phẩm."""

        item = self.repo.detail(
            product_id,
            admin,
        )

        if item is None:
            raise AppException(
                "PRODUCT_NOT_FOUND",
                "Không tìm thấy sản phẩm",
                404,
            )

        return ProductDetail.model_validate(item)

    # ========================================================
    # Validate product category
    # ========================================================

    def _validate_product_category(
        self,
        category_id: int,
        current_category_id: int | None = None,
    ) -> None:
        """Kiểm tra danh mục khi tạo hoặc cập nhật sản phẩm."""

        # Kiểm tra danh mục tồn tại.
        if not self.categories.category_exists(category_id):
            raise AppException(
                "CATEGORY_NOT_FOUND",
                "Danh mục không tồn tại",
                404,
            )

        # Cho phép giữ nguyên danh mục hiện tại,
        # kể cả khi danh mục hoặc tổ tiên đã bị ẩn.
        if current_category_id == category_id:
            return

        # Khi tạo mới hoặc chuyển danh mục,
        # toàn bộ cây tổ tiên phải đang hoạt động.
        if not self.categories.is_effectively_active(category_id):
            raise AppException(
                "CATEGORY_INACTIVE",
                "Danh mục hoặc danh mục cấp trên đã bị ẩn",
                409,
            )

    # ========================================================
    # Save product and variants
    # POST /api/v1/admin/products
    # PUT /api/v1/admin/products/{product_id}
    # ========================================================

    def save(
        self,
        payload: ProductWrite,
        product_id: int | None = None,
    ) -> ProductDetail:
        """Tạo hoặc cập nhật sản phẩm và các biến thể."""

        fields = payload.model_dump(
            exclude={"variants", "images"}
        )

        requested_ids = {
            variant.variant_id
            for variant in payload.variants
            if variant.variant_id is not None
        }

        try:
            # Kiểm tra ID biến thể khi tạo sản phẩm.
            if product_id is None and requested_ids:
                raise AppException(
                    "INVALID_VARIANT_ID",
                    "Khi tạo sản phẩm, hãy bỏ variant_id của biến thể mới",
                    422,
                )

            # Thống nhất thứ tự khóa.
            # Category -> Product -> Variant.
            self.categories.lock_for_product_write()

            current_category_id = None

            # Khóa sản phẩm hiện tại trước khi cập nhật.
            if product_id is not None:
                current_category_id = (
                    self.repo.get_product_category_id_for_update(
                        product_id
                    )
                )

                if current_category_id is None:
                    raise AppException(
                        "PRODUCT_NOT_FOUND",
                        "Không tìm thấy sản phẩm",
                        404,
                    )

            # Kiểm tra danh mục và trạng thái toàn bộ tổ tiên.
            self._validate_product_category(
                category_id=payload.category_id,
                current_category_id=current_category_id,
            )

            # Tạo sản phẩm mới.
            if product_id is None:
                product_id = self.repo.insert_product(fields)
                existing_ids = set()

            # Cập nhật sản phẩm hiện có.
            else:
                if self.repo.update_product(
                    product_id,
                    fields,
                ) is None:
                    raise AppException(
                        "PRODUCT_NOT_FOUND",
                        "Không tìm thấy sản phẩm",
                        404,
                    )

                existing_ids = self.repo.variant_ids(
                    product_id
                )

            # Kiểm tra biến thể thuộc đúng sản phẩm.
            if requested_ids - existing_ids:
                raise AppException(
                    "INVALID_VARIANT_ID",
                    "Biến thể không tồn tại hoặc không thuộc sản phẩm đang sửa",
                    422,
                )

            # Cập nhật hình ảnh sản phẩm.
            self.repo.replace_images(
                product_id,
                None,
                payload.images,
            )

            # Tạo hoặc cập nhật biến thể.
            for variant in payload.variants:
                variant_id = self.repo.save_variant(
                    product_id,
                    variant,
                )

                if variant_id is None:
                    raise AppException(
                        "INVALID_VARIANT_ID",
                        "Không cập nhật được biến thể",
                        422,
                    )

                # Cập nhật hình ảnh biến thể.
                self.repo.replace_images(
                    product_id,
                    variant_id,
                    variant.images,
                )

            # Ẩn các biến thể không còn trong request.
            self.repo.hide_variants(
                product_id,
                existing_ids - requested_ids,
            )

            # Đồng bộ giá cơ bản của sản phẩm.
            self.repo.recalculate_base_price(
                product_id
            )

            # Đọc lại dữ liệu trước khi commit.
            result = self.detail(
                product_id,
                admin=True,
            )

            self.db.commit()

            return result

        except IntegrityError as exc:
            self.db.rollback()

            diag = getattr(exc.orig, "diag", None)
            constraint = getattr(
                diag,
                "constraint_name",
                None,
            )

            if constraint == "product_variants_sku_key":
                raise AppException(
                    "SKU_ALREADY_EXISTS",
                    "SKU đã được sử dụng",
                    409,
                ) from exc

            if constraint == "products_slug_key":
                raise AppException(
                    "SLUG_ALREADY_EXISTS",
                    "Slug sản phẩm đã được sử dụng",
                    409,
                ) from exc

            raise

        except Exception:
            self.db.rollback()
            raise