'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import {
  AlertCircle,
  ChevronLeft,
  ChevronRight,
  PackageCheck,
  RefreshCw,
} from 'lucide-react';
import { CustomerAccountShell } from '../../components/customer/CustomerAccountShell';
import { classifyCustomerError, type CustomerErrorInfo } from '../../services/customerCatalog';
import { isUnauthorizedError } from '../../services/customerAccount';
import {
  type OrderSummary,
  ORDER_STATUS_META,
  PAYMENT_METHOD_LABELS,
  fetchMyOrders,
  formatDateTimeVi,
  formatVnd,
  getPaymentDisplayLabel,
  getStatusMeta,
} from '../../services/customerSales';

function parsePositivePage(value: string | null): number {
  if (!value) return 1;
  const parsed = Number(value);
  return Number.isInteger(parsed) && parsed >= 1 ? parsed : 1;
}

function getPaginationItems(
  currentPage: number,
  totalPages: number
): Array<number | 'ellipsis'> {
  if (totalPages <= 7) {
    return Array.from({ length: totalPages }, (_, index) => index + 1);
  }
  const items: Array<number | 'ellipsis'> = [1];
  const start = Math.max(2, currentPage - 1);
  const end = Math.min(totalPages - 1, currentPage + 1);
  if (start > 2) items.push('ellipsis');
  for (let p = start; p <= end; p += 1) items.push(p);
  if (end < totalPages - 1) items.push('ellipsis');
  items.push(totalPages);
  return items;
}

function OrdersContent({
  handleSessionExpired,
}: {
  handleSessionExpired: () => void;
}) {
  const router = useRouter();
  const searchParams = useSearchParams();
  const currentPage = parsePositivePage(searchParams.get('page'));

  const [orders, setOrders] = useState<OrderSummary[]>([]);
  const [page, setPage] = useState(currentPage);
  const [pageSize, setPageSize] = useState(20);
  const [total, setTotal] = useState(0);
  const [totalPages, setTotalPages] = useState(1);
  const [isLoading, setIsLoading] = useState(true);
  const [loadError, setLoadError] = useState<CustomerErrorInfo | null>(null);

  const loadOrders = useCallback(
    async (targetPage: number = currentPage) => {
      setIsLoading(true);
      setLoadError(null);
      try {
        const result = await fetchMyOrders({ page: targetPage, pageSize: 20 });
        if (result.total === 0 && targetPage > 1) {
          router.replace('/customer/orders');
          if (targetPage === currentPage) return;
        } else if (result.total > 0 && targetPage > result.totalPages) {
          router.replace(
            result.totalPages === 1
              ? '/customer/orders'
              : `/customer/orders?page=${result.totalPages}`
          );
          if (targetPage === currentPage) return;
        }
        setOrders(result.items);
        setPage(result.page);
        setPageSize(result.page_size);
        setTotal(result.total);
        setTotalPages(result.totalPages);
      } catch (err: unknown) {
        if (isUnauthorizedError(err)) {
          handleSessionExpired();
          return;
        }
        setLoadError(classifyCustomerError(err));
      } finally {
        setIsLoading(false);
      }
    },
    [currentPage, handleSessionExpired, router]
  );

  useEffect(() => {
    void loadOrders(currentPage);
  }, [currentPage, loadOrders]);

  const paginationItems = useMemo(
    () => getPaginationItems(page, totalPages),
    [page, totalPages]
  );

  const goToPage = (nextPage: number) => {
    const clamped = Math.max(1, Math.min(totalPages, nextPage));
    if (clamped === currentPage) return;
    router.replace(clamped <= 1 ? '/customer/orders' : `/customer/orders?page=${clamped}`);
  };

  const rangeStart = total === 0 ? 0 : (page - 1) * pageSize + 1;
  const rangeEnd = total === 0 ? 0 : Math.min(total, rangeStart + orders.length - 1);

  return (
    <div className="customer-account-card">
      <div className="customer-account-card-header">
        <div>
          <span className="customer-eyebrow">LỊCH SỬ MUA HÀNG</span>
          <h1>Đơn hàng của tôi</h1>
          <p>Theo dõi tiến trình giao hàng, trạng thái thanh toán, đánh giá sản phẩm hoặc yêu cầu trả hàng.</p>
        </div>
        <button
          type="button"
          className="customer-button customer-button-outline"
          disabled={isLoading}
          onClick={() => void loadOrders(currentPage)}
        >
          <RefreshCw size={15} /> Làm mới
        </button>
      </div>

      {isLoading ? (
        <div className="customer-loading">Đang tải danh sách đơn hàng...</div>
      ) : loadError ? (
        <div className="customer-error-state" role="alert">
          <AlertCircle size={30} />
          <h3>
            {loadError.status
              ? `Lỗi kết nối API (${loadError.status})`
              : 'Không thể tải danh sách đơn hàng'}
          </h3>
          <p>{loadError.message}</p>
          <button
            type="button"
            className="customer-button customer-button-dark"
            onClick={() => void loadOrders(currentPage)}
          >
            <RefreshCw size={15} /> Thử lại
          </button>
        </div>
      ) : total === 0 ? (
        <div className="customer-empty-state">
          <PackageCheck size={32} strokeWidth={1.5} />
          <h3>Bạn chưa có đơn hàng nào</h3>
          <p>Hãy chọn sản phẩm yêu thích và đặt đơn hàng đầu tiên của bạn.</p>
          <Link href="/shop/products" className="customer-button customer-button-dark">
            Khám phá sản phẩm
          </Link>
        </div>
      ) : (
        <>
          <div className="customer-results-heading">
            <span>
              {totalPages > 1
                ? `Hiển thị ${rangeStart}–${rangeEnd} / ${total} đơn hàng · Trang ${page}/${totalPages}`
                : `Tổng cộng ${total} đơn hàng`}
            </span>
          </div>

          <div className="customer-order-list">
            {orders.map((order) => {
              const orderMeta = getStatusMeta(ORDER_STATUS_META, order.order_status);
              const payLabel = getPaymentDisplayLabel(
                order.payment_method,
                order.payment_status
              );
              return (
                <article key={order.order_id} className="customer-order-card">
                  <div className="customer-order-card-top">
                    <div>
                      <span className="customer-order-code">{order.order_number}</span>
                      <div style={{ fontSize: 12, color: '#7a8477', marginTop: 2 }}>
                        Đặt lúc {formatDateTimeVi(order.created_at)}
                      </div>
                    </div>
                    <span className={`customer-badge is-${orderMeta.tone}`}>
                      {orderMeta.label}
                    </span>
                  </div>

                  <div className="customer-order-meta-grid">
                    <div>
                      <small>Phương thức</small>
                      <strong>
                        {PAYMENT_METHOD_LABELS[order.payment_method] ?? order.payment_method}
                      </strong>
                    </div>
                    <div>
                      <small>Thanh toán</small>
                      <strong>{payLabel}</strong>
                    </div>
                    <div>
                      <small>Tổng tiền</small>
                      <strong>{formatVnd(order.total_amount)}</strong>
                    </div>
                  </div>

                  <div className="customer-order-card-actions">
                    <span style={{ fontSize: 12, color: '#7a8477' }}>
                      Chi nhánh #{order.branch_id}
                    </span>
                    <Link
                      href={`/customer/orders/${order.order_id}`}
                      className="customer-button customer-button-dark"
                      style={{ minHeight: 38, padding: '0 14px' }}
                    >
                      Xem chi tiết
                    </Link>
                  </div>
                </article>
              );
            })}
          </div>

          {totalPages > 1 && (
            <nav className="customer-pagination" aria-label="Phân trang đơn hàng">
              <button
                type="button"
                className="customer-pagination-nav"
                disabled={page <= 1 || isLoading}
                onClick={() => goToPage(page - 1)}
              >
                <ChevronLeft size={16} />
                <span>Trang trước</span>
              </button>
              <div className="customer-pagination-pages">
                {paginationItems.map((item, idx) =>
                  item === 'ellipsis' ? (
                    <span key={`e-${idx}`} className="customer-pagination-ellipsis">
                      …
                    </span>
                  ) : (
                    <button
                      key={item}
                      type="button"
                      className={`customer-pagination-page${item === page ? ' is-active' : ''}`}
                      aria-current={item === page ? 'page' : undefined}
                      onClick={() => goToPage(item)}
                    >
                      {item}
                    </button>
                  )
                )}
              </div>
              <button
                type="button"
                className="customer-pagination-nav"
                disabled={page >= totalPages || isLoading}
                onClick={() => goToPage(page + 1)}
              >
                <span>Trang sau</span>
                <ChevronRight size={16} />
              </button>
            </nav>
          )}
        </>
      )}
    </div>
  );
}

export function CustomerOrdersPage() {
  return (
    <CustomerAccountShell requireCustomerOnly>
      {({ handleSessionExpired }) => (
        <OrdersContent handleSessionExpired={handleSessionExpired} />
      )}
    </CustomerAccountShell>
  );
}
