'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ArrowLeft, Check, Package, ShieldCheck, Truck } from 'lucide-react';
import Link from 'next/link';
import { useParams } from 'next/navigation';
import type { CatalogProduct } from '../../types/dashboard';
import { useCustomerCategories } from '../../hooks/useCustomerCatalog';
import {
  fetchCustomerProductById,
  isNotFoundError,
  subscribeCatalogChanged,
} from '../../services/customerCatalog';
import { useAdminContext } from '../../context/AdminContext';

function formatVnd(value: number) {
  return new Intl.NumberFormat('vi-VN', {
    style: 'currency',
    currency: 'VND',
    maximumFractionDigits: 0,
  }).format(value || 0);
}

function collectProductImages(product: CatalogProduct): string[] {
  return Array.from(
    new Set(
      [
        product.imageUrl,
        ...(product.images ?? []),
        ...product.variants.map((variant) => variant.imageUrl),
      ].filter((value): value is string => Boolean(value))
    )
  );
}

export function CustomerProductDetailPage() {
  const params = useParams<{ id?: string | string[] }>();
  const id = Array.isArray(params?.id) ? params.id[0] ?? '' : params?.id ?? '';
  const { categories } = useCustomerCategories();
  const { currentUser } = useAdminContext();

  const [product, setProduct] = useState<CatalogProduct | null>(null);
  const [loading, setLoading] = useState(true);
  const [notFound, setNotFound] = useState(false);
  const [selectedVariantId, setSelectedVariantId] = useState('');
  const [selectedImage, setSelectedImage] = useState('');
  const [loadError, setLoadError] = useState('');

  const requestIdRef = useRef(0);
  const lastRevalidateAtRef = useRef(0);

  const loadProduct = useCallback(
    async (background = false) => {
      const requestId = ++requestIdRef.current;

      if (!id) {
        setProduct(null);
        setSelectedVariantId('');
        setSelectedImage('');
        setNotFound(true);
        setLoadError('Không tìm thấy sản phẩm.');
        setLoading(false);
        return;
      }

      if (!background) {
        setLoading(true);
        setNotFound(false);
        setLoadError('');
      }

      try {
        const fresh = await fetchCustomerProductById(id);
        if (requestId !== requestIdRef.current) return;

        if (!fresh) {
          setProduct(null);
          setSelectedVariantId('');
          setSelectedImage('');
          setNotFound(true);
          setLoadError('Sản phẩm không tồn tại, đã bị ẩn hoặc không còn được kinh doanh.');
          return;
        }

        const freshImages = collectProductImages(fresh);
        setProduct(fresh);
        setNotFound(false);
        setLoadError('');
        setSelectedVariantId((previous) =>
          previous && fresh.variants.some((variant) => variant.id === previous)
            ? previous
            : fresh.variants[0]?.id ?? ''
        );
        setSelectedImage((previous) =>
          previous && freshImages.includes(previous)
            ? previous
            : fresh.imageUrl ?? freshImages[0] ?? ''
        );
      } catch (error: unknown) {
        if (requestId !== requestIdRef.current) return;

        if (isNotFoundError(error)) {
          setProduct(null);
          setSelectedVariantId('');
          setSelectedImage('');
          setNotFound(true);
          setLoadError(
            error instanceof Error && error.message
              ? error.message
              : 'Sản phẩm không tồn tại hoặc đã bị ẩn.'
          );
          return;
        }

        setLoadError(
          error instanceof Error
            ? error.message
            : 'Không thể tải thông tin sản phẩm.'
        );
      } finally {
        if (requestId === requestIdRef.current) {
          setLoading(false);
        }
      }
    },
    [id]
  );

  useEffect(() => {
    setProduct(null);
    setSelectedVariantId('');
    setSelectedImage('');
    setNotFound(false);
    setLoadError('');
    void loadProduct(false);

    return () => {
      requestIdRef.current += 1;
    };
  }, [id, loadProduct]);

  useEffect(() => {
    if (!id) return;

    const revalidate = () => {
      const now = Date.now();
      if (now - lastRevalidateAtRef.current < 800) return;
      lastRevalidateAtRef.current = now;
      void loadProduct(true);
    };

    const unsubscribe = subscribeCatalogChanged((event) => {
      if (!event.productId || event.productId === id) {
        lastRevalidateAtRef.current = Date.now();
        void loadProduct(true);
      }
    });

    const handleVisibility = () => {
      if (document.visibilityState === 'visible') {
        revalidate();
      }
    };

    const handleFocus = () => {
      revalidate();
    };

    const handlePageShow = (event: PageTransitionEvent) => {
      if (event.persisted) {
        lastRevalidateAtRef.current = Date.now();
        void loadProduct(true);
      }
    };

    document.addEventListener('visibilitychange', handleVisibility);
    window.addEventListener('focus', handleFocus);
    window.addEventListener('pageshow', handlePageShow);

    return () => {
      unsubscribe();
      document.removeEventListener('visibilitychange', handleVisibility);
      window.removeEventListener('focus', handleFocus);
      window.removeEventListener('pageshow', handlePageShow);
    };
  }, [id, loadProduct]);

  const selectedVariant = useMemo(
    () => product?.variants.find((variant) => variant.id === selectedVariantId) ?? product?.variants[0],
    [product, selectedVariantId]
  );
  const categoryName = categories.find((category) => category.id === product?.categoryId)?.name;
  const uniqueImages = useMemo(
    () => (product ? collectProductImages(product) : []),
    [product]
  );
  const imageToShow = selectedImage || uniqueImages[0];
  const stock = selectedVariant?.stock;

  if (loading && !product && !notFound) {
    return (
      <div className="customer-page">
        <div className="customer-loading">Đang tải chi tiết sản phẩm...</div>
      </div>
    );
  }

  if (notFound || !product) {
    return (
      <div className="customer-page customer-not-found">
        <Package size={38} />
        <h1>Không tìm thấy sản phẩm</h1>
        <p>
          {notFound
            ? 'Sản phẩm không tồn tại, đã bị ẩn hoặc không còn được kinh doanh.'
            : loadError || 'Sản phẩm có thể đã bị ẩn hoặc không còn được kinh doanh.'}
        </p>
        <Link href="/shop/products" className="customer-button customer-button-dark">
          <ArrowLeft size={17} /> Quay lại danh sách
        </Link>
      </div>
    );
  }

  return (
    <div className="customer-page customer-detail-page">
      <Link href="/shop/products" className="customer-back-link">
        <ArrowLeft size={16} /> Quay lại cửa hàng
      </Link>
      {loadError && (
        <div className="customer-data-notice" role="status">
          Không thể xác nhận dữ liệu sản phẩm từ Backend. Vui lòng kiểm tra kết nối.
        </div>
      )}
      <div className="customer-detail-layout">
        <div className="customer-detail-gallery">
          <div className="customer-detail-main-image">
            {imageToShow ? (
              <img src={imageToShow} alt={product.name} />
            ) : (
              <div className="customer-product-placeholder">
                <Package size={58} />
              </div>
            )}
          </div>
          {uniqueImages.length > 1 && (
            <div className="customer-detail-thumbnails">
              {uniqueImages.map((image) => (
                <button
                  key={image}
                  type="button"
                  className={image === imageToShow ? 'is-active' : ''}
                  onClick={() => setSelectedImage(image)}
                >
                  <img src={image} alt="Ảnh sản phẩm" />
                </button>
              ))}
            </div>
          )}
        </div>

        <section className="customer-detail-info">
          <span className="customer-eyebrow">{categoryName || 'SẢN PHẨM RETAIL'}</span>
          <h1>{product.name}</h1>
          <p className="customer-detail-price">
            {formatVnd(selectedVariant?.price ?? product.basePrice)}
          </p>
          <p className="customer-detail-description">
            {product.description ||
              'Sản phẩm được phân phối trong hệ thống RETAIL.WEB. Vui lòng chọn biến thể để xem thông tin phù hợp.'}
          </p>

          {product.variants.length > 0 && (
            <div className="customer-variant-section">
              <div className="customer-variant-label">
                <strong>Biến thể</strong>
                <span>{selectedVariant?.sku}</span>
              </div>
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
                    <span>{variant.color}</span>
                    <small>{variant.size}</small>
                  </button>
                ))}
              </div>
            </div>
          )}

          <div className="customer-stock-status">
            <span
              className={
                stock === undefined
                  ? 'is-unknown'
                  : stock > 0
                    ? 'is-available'
                    : 'is-unavailable'
              }
            >
              <Check size={15} />{' '}
              {stock === undefined
                ? 'Tồn kho chưa cập nhật'
                : stock > 0
                  ? `Còn ${stock} sản phẩm`
                  : 'Tạm hết hàng'}
            </span>
          </div>

          <div className="customer-detail-actions">
            {currentUser?.role === 'CUSTOMER' ? (
              <Link href="/shop/products" className="customer-button customer-button-dark">
                Tiếp tục mua sắm
              </Link>
            ) : (
              <Link href="/customer/login" className="customer-button customer-button-dark">
                Đăng nhập để mua hàng
              </Link>
            )}
          </div>

          <div className="customer-detail-promises">
            <div>
              <Truck size={18} />
              <span>Hỗ trợ giao hàng theo khu vực</span>
            </div>
            <div>
              <ShieldCheck size={18} />
              <span>Thông tin sản phẩm minh bạch</span>
            </div>
          </div>
        </section>
      </div>
    </div>
  );
}
