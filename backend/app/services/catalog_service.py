from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app.core.exceptions import AppException
from app.repositories.catalog_repository import CatalogRepository
from app.schemas.catalog_schema import ProductDetail, ProductWrite


class CatalogService:
    def __init__(self, db: Session):
        self.db = db
        self.repo = CatalogRepository(db)

    def detail(self, product_id, admin=False):
        item = self.repo.detail(product_id, admin)
        if item is None:
            raise AppException("PRODUCT_NOT_FOUND", "Không tìm thấy sản phẩm", 404)
        return ProductDetail.model_validate(item)

    def save(self, payload: ProductWrite, product_id: int | None = None):
        fields = payload.model_dump(exclude={"variants", "images"})
        requested_ids = {
            v.variant_id for v in payload.variants if v.variant_id is not None
        }

        try:
            if product_id is None and requested_ids:
                raise AppException(
                    "INVALID_VARIANT_ID",
                    "Khi tạo sản phẩm, hãy bỏ variant_id của biến thể mới",
                    422,
                )

            if not self.repo.category_exists(payload.category_id):
                raise AppException(
                    "CATEGORY_NOT_FOUND", "Danh mục không tồn tại", 404
                )

            if product_id is None:
                product_id = self.repo.insert_product(fields)
                existing_ids = set()
            else:
                if self.repo.update_product(product_id, fields) is None:
                    raise AppException(
                        "PRODUCT_NOT_FOUND", "Không tìm thấy sản phẩm", 404
                    )
                existing_ids = self.repo.variant_ids(product_id)

            if requested_ids - existing_ids:
                raise AppException(
                    "INVALID_VARIANT_ID",
                    "Biến thể không tồn tại hoặc không thuộc sản phẩm đang sửa",
                    422,
                )

            self.repo.replace_images(product_id, None, payload.images)
            for variant in payload.variants:
                variant_id = self.repo.save_variant(product_id, variant)
                if variant_id is None:
                    raise AppException(
                        "INVALID_VARIANT_ID", "Không cập nhật được biến thể", 422
                    )
                self.repo.replace_images(product_id, variant_id, variant.images)

            self.repo.hide_variants(product_id, existing_ids - requested_ids)
            self.repo.recalculate_base_price(product_id)
            result = self.detail(product_id, admin=True)
            self.db.commit()
            return result

        except IntegrityError as exc:
            self.db.rollback()
            diag = getattr(exc.orig, "diag", None)
            constraint = getattr(diag, "constraint_name", None)

            # Tên mặc định PostgreSQL sinh cho hai UNIQUE trong migration 004.
            if constraint == "product_variants_sku_key":
                raise AppException(
                    "SKU_ALREADY_EXISTS", "SKU đã được sử dụng", 409
                ) from exc
            if constraint == "products_slug_key":
                raise AppException(
                    "SLUG_ALREADY_EXISTS", "Slug sản phẩm đã được sử dụng", 409
                ) from exc
            raise

        except Exception:
            self.db.rollback()
            raise