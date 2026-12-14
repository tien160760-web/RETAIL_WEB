'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  ArrowLeft,
  Package,
  RefreshCw,
  ShieldCheck,
  Truck,
} from 'lucide-react';
import Link from 'next/link';
import { useParams } from 'next/navigation';
import type { CatalogProduct } from '../../types/dashboard';
import { useCustomerCategories } from '../../hooks/useCustomerCatalog';
import {
  type CustomerErrorInfo,
  classifyCustomerError,
  fetchCustomerProductById,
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
  const [errorInfo, setErrorInfo] = useState<CustomerErrorInfo | null>(null);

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
        setErrorInfo(null);
        setLoading(false);
        return;
      }

      if (!background) {
        setLoading(true);
        setNotFound(false);
        setErrorInfo(null);
      }

      try {
        const fresh = await fetchCustomerProductById(id);
        if (requestId !== requestIdRef.current) return;

        if (!fresh) {
          setProduct(null);
          setSelectedVariantId('');
          setSelectedImage('');
          setNotFound(true);
          setErrorInfo(null);
          return;
        }

        const freshImages = collectProductImages(fresh);
        setProduct(fresh);
        setNotFound(false);
        setErrorInfo(null);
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

        const classified = classifyCustomerError(error);

        if (classified.kind === 'not_found') {
          setProduct(null);
          setSelectedVariantId('');
          setSelectedImage('');
          setNotFound(true);
          setErrorInfo(null);
          return;
        }

        setNotFound(false);
        setErrorInfo(classified);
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
    setErrorInfo(null);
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
  const detailPrice =
    selectedVariant && Number.isFinite(selectedVariant.price)
      ? selectedVariant.price
      : typeof product?.displayPrice === 'number' &&
          Number.isFinite(product.displayPrice)
        ? product.displayPrice
        : null;
  const categoryName = categories.find((category) => category.id === product?.categoryId)?.name;
  const uniqueImages = useMemo(
    () => (product ? collectProductImages(product) : []),
    [product]
  );
  const imageToShow = selectedImage || uniqueImages[0];

  if (loading && !product && !notFound && !errorInfo) {
    return (
      <div className="customer-page">
        <div className="customer-loading">Đang tải chi tiết sản phẩm...</div>
      </div>
    );
  }

  if (notFound) {
    return (
      <div className="customer-page customer-not-found">
        <Package size={38} />
        <h1>Không tìm thấy sản phẩm</h1>
        <p>Sản phẩm không tồn tại, đã bị ẩn hoặc không còn được kinh doanh.</p>
        <Link href="/shop/products" className="customer-button customer-button-dark">
          <ArrowLeft size={17} /> Quay lại danh sách
        </Link>
      </div>
    );
  }

  if (!product && errorInfo) {
    return (
      <div className="customer-page customer-not-found customer-api-error" role="alert">
        <AlertCircle size={38} />
        <h1>
          {errorInfo.status
            ? `Lỗi kết nối API (${errorInfo.status})`
            : 'Không thể kết nối tới API'}
        </h1>
        <p>{errorInfo.message}</p>
        <div className="customer-state-actions">
          <button
            type="button"
            className="customer-button customer-button-dark"
            onClick={() => void loadProduct(false)}
          >
            <RefreshCw size={16} /> Thử lại
          </button>
          <Link href="/shop/products" className="customer-button customer-button-outline">
            <ArrowLeft size={16} /> Quay lại danh sách
          </Link>
        </div>
      </div>
    );
  }

  if (!product) {
    return (
      <div className="customer-page customer-not-found">
        <Package size={38} />
        <h1>Không tìm thấy sản phẩm</h1>
        <p>Sản phẩm không tồn tại, đã bị ẩn hoặc không còn được kinh doanh.</p>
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
      {errorInfo && (
        <div className="customer-data-notice customer-data-notice-row" role="status">
          <span>
            {errorInfo.status
              ? `Lỗi kết nối API (${errorInfo.status}): ${errorInfo.message}`
              : errorInfo.message}
          </span>
          <button type="button" onClick={() => void loadProduct(false)}>
            Thử lại
          </button>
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
          <p
            className={`customer-detail-price${detailPrice === null ? ' is-unavailable' : ''}`}
          >
            {detailPrice !== null ? formatVnd(detailPrice) : 'Tạm ngừng bán'}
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
