from pydantic import ValidationError
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app.core.exceptions import AppException
from app.repositories.catalog_repository import CatalogRepository
from app.repositories.category_repository import CategoryRepository
from app.schemas.catalog_schema import (
    ProductDetail,
    ProductWrite,
    PublicProductDetail,
    VariantWrite,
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
    ) -> ProductDetail | PublicProductDetail:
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

        if admin:
            return ProductDetail.model_validate(item)

        return PublicProductDetail.model_validate(item)

    # ========================================================
    # Validate category
    # ========================================================

    def _validate_product_category(
        self,
        category_id: int,
        current_category_id: int | None = None,
    ) -> None:
        """Kiểm tra danh mục khi tạo hoặc cập nhật sản phẩm."""

        if not self.categories.category_exists(category_id):
            raise AppException(
                "CATEGORY_NOT_FOUND",
                "Danh mục không tồn tại",
                404,
            )

        # Cho phép giữ nguyên danh mục hiện tại.
        if current_category_id == category_id:
            return

        if not self.categories.is_effectively_active(category_id):
            raise AppException(
                "CATEGORY_INACTIVE",
                "Danh mục hoặc danh mục cấp trên đã bị ẩn",
                409,
            )

    # ========================================================
    # Validate product slug
    # ========================================================

    def _validate_product_slug(
        self,
        slug: str,
        product_id: int | None = None,
    ) -> None:
        """Kiểm tra tính duy nhất của slug sản phẩm."""

        if self.repo.product_slug_exists(
            slug,
            exclude_product_id=product_id,
        ):
            raise AppException(
                "SLUG_ALREADY_EXISTS",
                "Slug sản phẩm đã được sử dụng",
                409,
            )

    # ========================================================
    # Validate variant ownership
    # ========================================================

    @staticmethod
    def _validate_variant_ids(
        requested_ids: set[int],
        existing_variants: dict[int, dict],
    ) -> None:
        """Kiểm tra biến thể thuộc đúng sản phẩm."""

        existing_ids = set(existing_variants)

        if requested_ids - existing_ids:
            raise AppException(
                "INVALID_VARIANT_ID",
                "Biến thể không tồn tại hoặc không thuộc sản phẩm đang sửa",
                422,
            )

    # ========================================================
    # Normalize variant SKUs
    # ========================================================

    @staticmethod
    def _prepare_variants(
        variants: list[VariantWrite],
        existing_variants: dict[int, dict],
    ) -> list[VariantWrite]:
        """Chuẩn hóa SKU mới và bảo toàn SKU cũ hợp lệ."""

        prepared = []

        for index, variant in enumerate(variants):

            current_sku = None

            if variant.variant_id is not None:
                current_sku = existing_variants[
                    variant.variant_id
                ]["sku"]

            try:
                resolved_sku = variant.resolve_sku(
                    current_sku=current_sku
                )

            except ValidationError as exc:
                raise AppException(
                    "VALIDATION_ERROR",
                    "Dữ liệu đầu vào không hợp lệ",
                    422,
                    details=[
                        {
                            "field": f"body.variants.{index}.sku",
                            "message": (
                                "SKU chỉ được chứa chữ cái ASCII, "
                                "chữ số, dấu gạch ngang và dấu gạch dưới"
                            ),
                        }
                    ],
                ) from exc

            prepared.append(
                variant.model_copy(
                    update={"sku": resolved_sku}
                )
            )

        return prepared

    # ========================================================
    # Validate duplicate SKU
    # ========================================================

    def _validate_unique_skus(
        self,
        variants: list[VariantWrite],
        existing_variants: dict[int, dict],
    ) -> None:
        """Kiểm tra SKU với dữ liệu đã lưu."""

        changed_skus = {}

        for variant in variants:

            if variant.variant_id is not None:
                current = existing_variants[
                    variant.variant_id
                ]

                # Giữ nguyên SKU của chính biến thể hiện tại.
                if variant.sku == current["sku"]:
                    continue

            normalized_sku = variant.sku.strip().upper()

            changed_skus[normalized_sku] = variant.variant_id

        if not changed_skus:
            return

        existing_skus = self.repo.find_existing_skus(
            list(changed_skus)
        )

        for stored in existing_skus:
            key = stored["normalized_sku"]

            requested_variant_id = changed_skus[key]

            if stored["variant_id"] != requested_variant_id:
                raise AppException(
                    "SKU_ALREADY_EXISTS",
                    "SKU đã được sử dụng",
                    409,
                )

    # ========================================================
    # Normalize variant attributes
    # ========================================================

    @staticmethod
    def _normalize_option(
        value: str | None,
    ) -> str | None:
        if value is None:
            return None

        return value.strip() or None

    # ========================================================
    # Protect variant transaction history
    # ========================================================

    def _validate_variant_history(
        self,
        variants: list[VariantWrite],
        existing_variants: dict[int, dict],
    ) -> None:
        """
        Bảo vệ SKU, màu sắc và kích thước của biến thể
        đã phát sinh dữ liệu nghiệp vụ.
        """

        changes = {}

        for variant in variants:

            if variant.variant_id is None:
                continue

            current = existing_variants[
                variant.variant_id
            ]

            sku_changed = (
                variant.sku != current["sku"]
            )

            color_changed = (
                self._normalize_option(variant.color)
                != self._normalize_option(current["color"])
            )

            size_changed = (
                self._normalize_option(variant.size)
                != self._normalize_option(current["size"])
            )

            if sku_changed or color_changed or size_changed:
                changes[variant.variant_id] = (
                    sku_changed,
                    color_changed or size_changed,
                )

        if not changes:
            return

        referenced_ids = self.repo.get_referenced_variant_ids(
            list(changes)
        )

        for variant_id in sorted(referenced_ids):
            sku_changed, attributes_changed = changes[variant_id]

            if sku_changed:
                raise AppException(
                    "VARIANT_SKU_LOCKED",
                    "Không thể thay đổi SKU của biến thể "
                    "đã phát sinh giao dịch",
                    409,
                )

            if attributes_changed:
                raise AppException(
                    "VARIANT_ATTRIBUTES_LOCKED",
                    "Không thể thay đổi màu sắc hoặc kích thước "
                    "của biến thể đã phát sinh giao dịch",
                    409,
                )

    # ========================================================
    # Validate final active combinations
    # ========================================================

    def _validate_stored_combinations(
        self,
        product_id: int,
    ) -> None:
        """Kiểm tra tổ hợp biến thể active trước khi commit."""

        variants = self.repo.get_active_variant_options(
            product_id
        )

        combinations = set()

        for variant in variants:
            color = self._normalize_option(
                variant["color"]
            )

            size = self._normalize_option(
                variant["size"]
            )

            key = (
                color.casefold() if color else None,
                size.casefold() if size else None,
            )

            if key in combinations:
                raise AppException(
                    "VARIANT_COMBINATION_ALREADY_EXISTS",
                    "Tổ hợp màu sắc và kích thước "
                    "của biến thể đã tồn tại",
                    409,
                )

            combinations.add(key)

    # ========================================================
    # Handle database integrity errors
    # ========================================================

    @staticmethod
    def _handle_integrity_error(
        exc: IntegrityError,
    ) -> None:
        """Chuyển lỗi ràng buộc database thành lỗi nghiệp vụ."""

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

        if constraint == "products_category_id_fkey":
            raise AppException(
                "CATEGORY_NOT_FOUND",
                "Danh mục không tồn tại",
                404,
            ) from exc

        raise exc

    # ========================================================
    # Create and update product
    # POST /api/v1/admin/products
    # PUT /api/v1/admin/products/{product_id}
    # ========================================================

    def save(
        self,
        payload: ProductWrite,
        product_id: int | None = None,
    ) -> ProductDetail:
        """Tạo hoặc cập nhật sản phẩm trong một transaction."""

        fields = payload.model_dump(
            exclude={"variants", "images"}
        )

        requested_ids = {
            variant.variant_id
            for variant in payload.variants
            if variant.variant_id is not None
        }

        try:
            # Không cho gửi ID biến thể khi tạo sản phẩm.
            if product_id is None and requested_ids:
                raise AppException(
                    "INVALID_VARIANT_ID",
                    "Khi tạo sản phẩm, hãy bỏ variant_id "
                    "của biến thể mới",
                    422,
                )

            # Thứ tự khóa Category -> Product -> Variant.
            self.categories.lock_for_product_write()

            current_category_id = None
            existing_variants = {}

            # Khóa sản phẩm và biến thể hiện tại.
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

                existing_variants = (
                    self.repo.get_variants_for_update(
                        product_id
                    )
                )

            # Kiểm tra danh mục.
            self._validate_product_category(
                category_id=payload.category_id,
                current_category_id=current_category_id,
            )

            # Kiểm tra slug.
            self._validate_product_slug(
                slug=payload.slug,
                product_id=product_id,
            )

            # Kiểm tra quyền sở hữu biến thể.
            self._validate_variant_ids(
                requested_ids,
                existing_variants,
            )

            # Chuẩn hóa SKU.
            variants = self._prepare_variants(
                payload.variants,
                existing_variants,
            )

            # Bảo vệ định danh biến thể đã phát sinh giao dịch.
            self._validate_variant_history(
                variants,
                existing_variants,
            )

            # Kiểm tra SKU duy nhất.
            self._validate_unique_skus(
                variants,
                existing_variants,
            )

            # Tạo hoặc cập nhật sản phẩm.
            if product_id is None:
                product_id = self.repo.insert_product(
                    fields
                )

            else:
                updated_id = self.repo.update_product(
                    product_id,
                    fields,
                )

                if updated_id is None:
                    raise AppException(
                        "PRODUCT_NOT_FOUND",
                        "Không tìm thấy sản phẩm",
                        404,
                    )

            # Cập nhật hình ảnh chung.
            self.repo.replace_images(
                product_id,
                None,
                payload.images,
            )

            # Lưu theo thứ tự SKU ổn định.
            for variant in sorted(
                variants,
                key=lambda item: item.sku.upper(),
            ):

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

                self.repo.replace_images(
                    product_id,
                    variant_id,
                    variant.images,
                )

            # Ẩn biến thể cũ không còn trong request.
            self.repo.hide_variants(
                product_id,
                set(existing_variants) - requested_ids,
            )

            # Kiểm tra tổ hợp biến thể cuối cùng.
            self._validate_stored_combinations(
                product_id
            )

            # Đồng bộ giá cơ bản.
            self.repo.recalculate_base_price(
                product_id
            )

            # Đọc lại dữ liệu trước khi commit.
            item = self.repo.detail(
                product_id,
                admin=True,
            )

            if item is None:
                raise AppException(
                    "PRODUCT_NOT_FOUND",
                    "Không tìm thấy sản phẩm",
                    404,
                )

            result = ProductDetail.model_validate(item)

            self.db.commit()

            return result

        except IntegrityError as exc:
            self.db.rollback()
            self._handle_integrity_error(exc)
            raise

        except Exception:
            self.db.rollback()
            raise