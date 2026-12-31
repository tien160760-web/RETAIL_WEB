'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import {
  AlertCircle,
  ArrowRight,
  Package,
  RefreshCw,
  ShieldAlert,
  ShoppingCart,
  Trash2,
  X,
} from 'lucide-react';
import { useAdminContext } from '../../context/AdminContext';
import {
  type CustomerErrorInfo,
  classifyCustomerError,
  fetchCustomerProductById,
} from '../../services/customerCatalog';
import { isUnauthorizedError } from '../../services/customerAccount';
import {
  type CartLine,
  type CartResponse,
  clearCart,
  countCartItems,
  deleteCartItem,
  fetchCart,
  formatVnd,
  notifyCartUpdated,
  updateCartItemQuantity,
} from '../../services/customerSales';

interface EnrichedVariantMeta {
  imageUrl?: string;
  color?: string;
  size?: string;
}

export function CustomerCartPage() {
  const router = useRouter();
  const { currentUser, isAuthChecking, logout } = useAdminContext();

  const [cart, setCart] = useState<CartResponse | null>(null);
  const [metaByVariantId, setMetaByVariantId] = useState<Record<number, EnrichedVariantMeta>>({});
  const [isLoading, setIsLoading] = useState(true);
  const [loadError, setLoadError] = useState<CustomerErrorInfo | null>(null);
  const [actionError, setActionError] = useState('');
  const [busyItemId, setBusyItemId] = useState<number | null>(null);
  const [isClearing, setIsClearing] = useState(false);
  const [confirmClearOpen, setConfirmClearOpen] = useState(false);

  const logoutRef = useRef(logout);
  useEffect(() => {
    logoutRef.current = logout;
  }, [logout]);

  const currentUserId = currentUser?.id ?? null;
  const isCustomer = currentUser?.role === 'CUSTOMER';

  useEffect(() => {
    if (!isAuthChecking && !currentUser) {
      router.replace('/customer/login?from=%2Fshop%2Fcart');
    }
  }, [currentUser, isAuthChecking, router]);

  const handleSessionExpired = useCallback(() => {
    notifyCartUpdated(0);
    logoutRef.current();
    router.replace('/customer/login?expired=1&from=%2Fshop%2Fcart');
  }, [router]);

  const enrichCartMeta = useCallback(async (items: CartLine[]) => {
    const productIds = Array.from(new Set(items.map((i) => i.product_id)));
    if (productIds.length === 0) return;
    const nextMeta: Record<number, EnrichedVariantMeta> = {};

    await Promise.all(
      productIds.map(async (productId) => {
        try {
          const product = await fetchCustomerProductById(String(productId));
          if (!product) return;
          for (const variant of product.variants) {
            if (variant.variantId) {
              nextMeta[variant.variantId] = {
                imageUrl: variant.imageUrl || product.imageUrl,
                color: variant.color,
                size: variant.size,
              };
            }
          }
        } catch {
          // Product may be hidden or unavailable; keep cart line functional without image
        }
      })
    );

    setMetaByVariantId((prev) => ({ ...prev, ...nextMeta }));
  }, []);

  const loadCart = useCallback(async () => {
    if (!currentUserId || !isCustomer) return;
    setIsLoading(true);
    setLoadError(null);
    setActionError('');
    try {
      const data = await fetchCart();
      setCart(data);
      notifyCartUpdated(countCartItems(data));
      void enrichCartMeta(data.items);
    } catch (err: unknown) {
      if (isUnauthorizedError(err)) {
        handleSessionExpired();
        return;
      }
      setLoadError(classifyCustomerError(err));
    } finally {
      setIsLoading(false);
    }
  }, [currentUserId, enrichCartMeta, handleSessionExpired, isCustomer]);

  useEffect(() => {
    setCart(null);
    setMetaByVariantId({});
    setActionError('');
    setConfirmClearOpen(false);
    if (!isAuthChecking && currentUserId && isCustomer) {
      void loadCart();
    } else if (!isAuthChecking) {
      setIsLoading(false);
    }
  }, [currentUserId, isAuthChecking, isCustomer, loadCart]);

  async function handleQuantityChange(line: CartLine, nextQty: number) {
    if (busyItemId !== null || isClearing) return;
    if (!Number.isInteger(nextQty) || nextQty < 1 || nextQty > 2147483647) return;
    if (nextQty === line.quantity) return;

    setBusyItemId(line.cart_item_id);
    setActionError('');
    try {
      const updated = await updateCartItemQuantity(line.cart_item_id, nextQty);
      setCart(updated);
    } catch (err: unknown) {
      if (isUnauthorizedError(err)) {
        handleSessionExpired();
        return;
      }
      const info = classifyCustomerError(err);
      setActionError(info.message);
      if (info.status === 404 || info.status === 409) {
        void loadCart();
      }
    } finally {
      setBusyItemId(null);
    }
  }

  async function handleRemoveItem(line: CartLine) {
    if (busyItemId !== null || isClearing) return;
    setBusyItemId(line.cart_item_id);
    setActionError('');
    try {
      const updated = await deleteCartItem(line.cart_item_id);
      setCart(updated);
    } catch (err: unknown) {
      if (isUnauthorizedError(err)) {
        handleSessionExpired();
        return;
      }
      setActionError(classifyCustomerError(err).message);
      void loadCart();
    } finally {
      setBusyItemId(null);
    }
  }

  async function handleClearAll() {
    if (isClearing) return;
    setIsClearing(true);
    setActionError('');
    try {
      const updated = await clearCart();
      setCart(updated);
      setConfirmClearOpen(false);
    } catch (err: unknown) {
      if (isUnauthorizedError(err)) {
        handleSessionExpired();
        return;
      }
      setConfirmClearOpen(false);
      setActionError(classifyCustomerError(err).message);
    } finally {
      setIsClearing(false);
    }
  }

  if (isAuthChecking || !currentUser) {
    return (
      <div className="customer-sales-page">
        <div className="customer-loading">Đang kiểm tra phiên đăng nhập...</div>
      </div>
    );
  }

  if (!isCustomer) {
    return (
      <div className="customer-sales-page">
        <div className="customer-panel">
          <div className="customer-error-state" role="alert">
            <ShieldAlert size={32} />
            <span className="customer-eyebrow">PHÂN QUYỀN TRUY CẬP</span>
            <h1>Chỉ dành cho tài khoản khách hàng</h1>
            <p>
              Giỏ hàng chỉ áp dụng cho tài khoản khách hàng (CUSTOMER).
              Tài khoản nội bộ không thể truy cập hoặc gọi API giỏ hàng.
            </p>
            <div className="customer-state-actions">
              <Link href="/products" className="customer-button customer-button-dark">
                Về khu vực quản trị
              </Link>
              <Link href="/shop/products" className="customer-button customer-button-outline">
                Xem cửa hàng
              </Link>
            </div>
          </div>
        </div>
      </div>
    );
  }

  const items = cart?.items ?? [];
  const hasUnavailable = items.some((item) => !item.available);
  const totalUnits = countCartItems(cart);

  return (
    <div className="customer-sales-page">
      <div className="customer-sales-heading">
        <div>
          <span className="customer-eyebrow">MUA SẮM TRỰC TUYẾN</span>
          <h1>Giỏ hàng của bạn</h1>
          <p>
            {items.length > 0
              ? `Đang có ${totalUnits} sản phẩm (${items.length} phân loại) trong giỏ.`
              : 'Thêm sản phẩm yêu thích để tiến hành đặt hàng.'}
          </p>
        </div>
        {items.length > 0 && (
          <button
            type="button"
            className="customer-button customer-button-outline"
            disabled={isClearing || busyItemId !== null}
            onClick={() => setConfirmClearOpen(true)}
          >
            <Trash2 size={15} />
            <span>Xóa toàn bộ giỏ</span>
          </button>
        )}
      </div>

      {actionError && (
        <div className="customer-error-message customer-banner-inline" role="alert">
          <AlertCircle size={16} />
          <span>{actionError}</span>
        </div>
      )}

      {hasUnavailable && (
        <div className="customer-error-message customer-banner-inline" role="alert">
          <AlertCircle size={16} />
          <span>
            Một số sản phẩm trong giỏ hiện đã ngừng kinh doanh. Vui lòng xóa các dòng đó trước khi đặt hàng.
          </span>
        </div>
      )}

      {isLoading ? (
        <div className="customer-loading">Đang tải giỏ hàng...</div>
      ) : loadError ? (
        <div className="customer-error-state" role="alert">
          <AlertCircle size={30} />
          <h3>
            {loadError.status
              ? `Lỗi kết nối API (${loadError.status})`
              : 'Không thể tải giỏ hàng'}
          </h3>
          <p>{loadError.message}</p>
          <button
            type="button"
            className="customer-button customer-button-dark"
            onClick={() => void loadCart()}
          >
            <RefreshCw size={15} /> Thử lại
          </button>
        </div>
      ) : items.length === 0 ? (
        <div className="customer-empty-state">
          <ShoppingCart size={34} strokeWidth={1.5} />
          <h3>Giỏ hàng của bạn đang trống</h3>
          <p>Khám phá danh mục sản phẩm để chọn màu sắc, kích thước và thêm vào giỏ.</p>
          <Link href="/shop/products" className="customer-button customer-button-dark">
            Khám phá sản phẩm
          </Link>
        </div>
      ) : (
        <div className="customer-sales-layout">
          <div className="customer-cart-list">
            {items.map((line) => {
              const meta = metaByVariantId[line.variant_id];
              const isBusy = busyItemId === line.cart_item_id || isClearing;
              return (
                <article
                  key={line.cart_item_id}
                  className={`customer-cart-item${line.available ? '' : ' is-unavailable'}`}
                >
                  <div className="customer-cart-thumb">
                    {meta?.imageUrl ? (
                      <img src={meta.imageUrl} alt={line.product_name} />
                    ) : (
                      <Package size={24} strokeWidth={1.5} />
                    )}
                  </div>

                  <div className="customer-cart-meta">
                    <Link
                      href={`/shop/products/${line.product_id}`}
                      className="customer-cart-title"
                    >
                      {line.product_name}
                    </Link>
                    <p className="customer-cart-sub">
                      SKU: {line.sku}
                      {meta?.color || meta?.size
                        ? ` · ${[meta?.color, meta?.size].filter(Boolean).join(' / ')}`
                        : ''}
                    </p>
                    <p className="customer-cart-price">{formatVnd(line.unit_price)}</p>
                    {!line.available && (
                      <span className="customer-badge is-danger" style={{ marginTop: 6 }}>
                        Ngừng bán – vui lòng xóa
                      </span>
                    )}
                  </div>

                  <div className="customer-cart-controls">
                    <div className="customer-qty-stepper">
                      <button
                        type="button"
                        aria-label={`Giảm số lượng ${line.product_name}`}
                        disabled={isBusy || line.quantity <= 1 || !line.available}
                        onClick={() => void handleQuantityChange(line, line.quantity - 1)}
                      >
                        −
                      </button>
                      <input
                        type="number"
                        min={1}
                        max={999}
                        value={line.quantity}
                        aria-label={`Số lượng ${line.product_name}`}
                        disabled={isBusy || !line.available}
                        onChange={(event) => {
                          const parsed = Number(event.target.value);
                          if (Number.isInteger(parsed) && parsed >= 1 && parsed <= 999) {
                            void handleQuantityChange(line, parsed);
                          }
                        }}
                      />
                      <button
                        type="button"
                        aria-label={`Tăng số lượng ${line.product_name}`}
                        disabled={isBusy || line.quantity >= 999 || !line.available}
                        onClick={() => void handleQuantityChange(line, line.quantity + 1)}
                      >
                        +
                      </button>
                    </div>

                    <div className="customer-cart-line-total">
                      {formatVnd(line.line_total)}
                    </div>

                    <button
                      type="button"
                      className="customer-text-action is-danger"
                      disabled={isBusy}
                      onClick={() => void handleRemoveItem(line)}
                    >
                      <Trash2 size={14} /> Xóa
                    </button>
                  </div>
                </article>
              );
            })}
          </div>

          <aside className="customer-summary-card">
            <h2>Tóm tắt giỏ hàng</h2>
            <div className="customer-summary-rows">
              <div className="customer-summary-row">
                <span>Tổng số lượng</span>
                <strong>{totalUnits} sản phẩm</strong>
              </div>
              <div className="customer-summary-row">
                <span>Tạm tính tiền hàng</span>
                <strong>{formatVnd(cart?.subtotal_amount)}</strong>
              </div>
            </div>
            <div className="customer-summary-total">
              <span>Dự kiến</span>
              <span>{formatVnd(cart?.subtotal_amount)}</span>
            </div>
            <p className="customer-field-hint" style={{ margin: '0 0 14px' }}>
              Tồn kho theo chi nhánh, mã giảm giá và phí vận chuyển sẽ được kiểm tra chính xác ở bước đặt hàng.
            </p>
            {hasUnavailable ? (
              <button
                type="button"
                className="customer-button customer-button-dark"
                style={{ width: '100%' }}
                disabled
              >
                Vui lòng xóa sản phẩm ngừng bán
              </button>
            ) : (
              <Link
                href="/shop/checkout"
                className="customer-button customer-button-dark"
                style={{ width: '100%' }}
              >
                <span>Tiến hành đặt hàng</span>
                <ArrowRight size={16} />
              </Link>
            )}
            <Link
              href="/shop/products"
              className="customer-button customer-button-outline"
              style={{ width: '100%', marginTop: 10 }}
            >
              Tiếp tục mua sắm
            </Link>
          </aside>
        </div>
      )}

      {confirmClearOpen && (
        <div
          className="customer-modal-backdrop"
          role="dialog"
          aria-modal="true"
          aria-labelledby="clear-cart-title"
          onClick={() => !isClearing && setConfirmClearOpen(false)}
        >
          <div
            className="customer-modal customer-modal-sm"
            onClick={(event) => event.stopPropagation()}
          >
            <div className="customer-modal-header">
              <h2 id="clear-cart-title">Xóa toàn bộ giỏ hàng?</h2>
              <button
                type="button"
                className="customer-modal-close"
                aria-label="Đóng"
                disabled={isClearing}
                onClick={() => setConfirmClearOpen(false)}
              >
                <X size={18} />
              </button>
            </div>
            <p className="customer-confirm-text">
              Tất cả {items.length} dòng sản phẩm ({totalUnits} đơn vị) sẽ bị xóa khỏi giỏ hàng của bạn.
            </p>
            <div className="customer-modal-actions">
              <button
                type="button"
                className="customer-button customer-button-outline"
                disabled={isClearing}
                onClick={() => setConfirmClearOpen(false)}
              >
                Hủy
              </button>
              <button
                type="button"
                className="customer-button customer-button-danger"
                disabled={isClearing}
                onClick={() => void handleClearAll()}
              >
                <Trash2 size={15} />
                <span>{isClearing ? 'Đang xóa...' : 'Xác nhận xóa hết'}</span>
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
