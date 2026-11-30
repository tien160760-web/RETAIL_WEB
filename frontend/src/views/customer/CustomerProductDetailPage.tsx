'use client';

import { useEffect, useMemo, useState } from 'react';
import { ArrowLeft, Check, Package, ShieldCheck, Truck } from 'lucide-react';
import Link from 'next/link';
import { useParams } from 'next/navigation';
import type { CatalogProduct } from '../../types/dashboard';
import { useCustomerCatalog } from '../../hooks/useCustomerCatalog';
import { fetchCustomerProductById } from '../../services/customerCatalog';
import { useAdminContext } from '../../context/AdminContext';

function formatVnd(value: number) {
  return new Intl.NumberFormat('vi-VN', { style: 'currency', currency: 'VND', maximumFractionDigits: 0 }).format(value || 0);
}

export function CustomerProductDetailPage() {
  const params = useParams<{ id?: string | string[] }>();
  const id = Array.isArray(params?.id) ? params.id[0] ?? '' : params?.id ?? '';
  const { products, categories, isFallback } = useCustomerCatalog();
  const { currentUser } = useAdminContext();
  const initialProduct = products.find((item) => String(item.id) === id) ?? null;
  const [product, setProduct] = useState<CatalogProduct | null>(initialProduct);
  const [loading, setLoading] = useState(!initialProduct);
  const [selectedVariantId, setSelectedVariantId] = useState(initialProduct?.variants[0]?.id ?? '');
  const [selectedImage, setSelectedImage] = useState(initialProduct?.imageUrl ?? '');
  const [loadError, setLoadError] = useState('');

  useEffect(() => {
    let active = true;
    const cached = products.find((item) => String(item.id) === id) ?? null;
    setProduct(cached);
    setSelectedVariantId(cached?.variants[0]?.id ?? '');
    setSelectedImage(cached?.imageUrl ?? '');
    setLoading(true);
    setLoadError('');

    fetchCustomerProductById(id)
      .then((fresh) => {
        if (!active) return;
        if (fresh) {
          setProduct(fresh);
          setSelectedVariantId(fresh.variants[0]?.id ?? '');
          setSelectedImage(fresh.imageUrl ?? '');
        } else if (!cached) {
          setProduct(null);
        }
      })
      .catch((error: unknown) => {
        if (!active) return;
        if (!cached) setLoadError(error instanceof Error ? error.message : 'Không thể tải thông tin sản phẩm.');
      })
      .finally(() => {
        if (active) setLoading(false);
      });

    return () => {
      active = false;
    };
  }, [id, products]);

  const selectedVariant = useMemo(
    () => product?.variants.find((variant) => variant.id === selectedVariantId) ?? product?.variants[0],
    [product, selectedVariantId]
  );
  const categoryName = categories.find((category) => category.id === product?.categoryId)?.name;
  const productImages = product ? [product.imageUrl, ...(product.images ?? []), ...product.variants.map((variant) => variant.imageUrl)] .filter((value): value is string => Boolean(value)) : [];
  const uniqueImages = Array.from(new Set(productImages));
  const imageToShow = selectedImage || uniqueImages[0];
  const stock = selectedVariant?.stock;

  if (loading && !product) {
    return <div className="customer-page"><div className="customer-loading">Đang tải chi tiết sản phẩm...</div></div>;
  }

  if (!product) {
    return (
      <div className="customer-page customer-not-found">
        <Package size={38} />
        <h1>Không tìm thấy sản phẩm</h1>
        <p>{loadError || 'Sản phẩm có thể đã bị ẩn hoặc không còn được kinh doanh.'}</p>
        <Link href="/shop/products" className="customer-button customer-button-dark"><ArrowLeft size={17} /> Quay lại danh sách</Link>
      </div>
    );
  }

  return (
    <div className="customer-page customer-detail-page">
      <Link href="/shop/products" className="customer-back-link"><ArrowLeft size={16} /> Quay lại cửa hàng</Link>
      {isFallback && <div className="customer-data-notice">Không thể xác nhận dữ liệu sản phẩm từ Backend. Vui lòng kiểm tra kết nối.</div>}
      <div className="customer-detail-layout">
        <div className="customer-detail-gallery">
          <div className="customer-detail-main-image">
            {imageToShow ? <img src={imageToShow} alt={product.name} /> : <div className="customer-product-placeholder"><Package size={58} /></div>}
          </div>
          {uniqueImages.length > 1 && (
            <div className="customer-detail-thumbnails">
              {uniqueImages.map((image) => (
                <button key={image} type="button" className={image === imageToShow ? 'is-active' : ''} onClick={() => setSelectedImage(image)}>
                  <img src={image} alt="Ảnh sản phẩm" />
                </button>
              ))}
            </div>
          )}
        </div>

        <section className="customer-detail-info">
          <span className="customer-eyebrow">{categoryName || 'SẢN PHẨM RETAIL'}</span>
          <h1>{product.name}</h1>
          <p className="customer-detail-price">{formatVnd(selectedVariant?.price ?? product.basePrice)}</p>
          <p className="customer-detail-description">{product.description || 'Sản phẩm được phân phối trong hệ thống RETAIL.WEB. Vui lòng chọn biến thể để xem thông tin phù hợp.'}</p>

          {product.variants.length > 0 && (
            <div className="customer-variant-section">
              <div className="customer-variant-label"><strong>Biến thể</strong><span>{selectedVariant?.sku}</span></div>
              <div className="customer-variant-list">
                {product.variants.map((variant) => (
                  <button
                    key={variant.id}
                    type="button"
                    className={selectedVariant?.id === variant.id ? 'is-selected' : ''}
                    onClick={() => {
                      setSelectedVariantId(variant.id);
                      if (variant.imageUrl) setSelectedImage(variant.imageUrl);
                    }}
                  >
                    <span>{variant.color}</span><small>{variant.size}</small>
                  </button>
                ))}
              </div>
            </div>
          )}

          <div className="customer-stock-status">
            <span className={stock === undefined ? 'is-unknown' : stock > 0 ? 'is-available' : 'is-unavailable'}>
              <Check size={15} /> {stock === undefined ? 'Tồn kho chưa cập nhật' : stock > 0 ? `Còn ${stock} sản phẩm` : 'Tạm hết hàng'}
            </span>
          </div>

          <div className="customer-detail-actions">
            {currentUser?.role === 'CUSTOMER' ? (
              <Link href="/shop/products" className="customer-button customer-button-dark">Tiếp tục mua sắm</Link>
            ) : (
              <Link href="/customer/login" className="customer-button customer-button-dark">Đăng nhập để mua hàng</Link>
            )}
          </div>

          <div className="customer-detail-promises">
            <div><Truck size={18} /><span>Hỗ trợ giao hàng theo khu vực</span></div>
            <div><ShieldCheck size={18} /><span>Thông tin sản phẩm minh bạch</span></div>
          </div>
        </section>
      </div>
    </div>
  );
}
