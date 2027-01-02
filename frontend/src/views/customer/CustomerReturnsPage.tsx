'use client';

import { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import {
  AlertCircle,
  ChevronLeft,
  ChevronRight,
  Eye,
  RefreshCw,
  RotateCcw,
  X,
} from 'lucide-react';
import { CustomerAccountShell } from '../../components/customer/CustomerAccountShell';
import { classifyCustomerError, type CustomerErrorInfo } from '../../services/customerCatalog';
import { isUnauthorizedError } from '../../services/customerAccount';
import {
  type CancellationRefund,
  type ReturnDetail,
  ITEM_CONDITION_LABELS,
  REFUND_STATUS_META,
  RETURN_STATUS_META,
  fetchMyReturns,
  fetchReturnDetail,
} from '../../services/customerAfterSales';
import {
  formatDateTimeVi,
  formatVnd,
  getStatusMeta,
} from '../../services/customerSales';

function parsePositivePage(value: string | null): number {
  if (!value) return 1;
  const parsed = Number(value);
  return Number.isInteger(parsed) && parsed >= 1 ? parsed : 1;
}

function ReturnsContent({
  handleSessionExpired,
}: {
  handleSessionExpired: () => void;
}) {
  const router = useRouter();
  const searchParams = useSearchParams();
  const currentPage = parsePositivePage(searchParams.get('page'));
  const offset = (currentPage - 1) * 20;

  const [items, setItems] = useState<ReturnDetail[]>([]);
  const [cancellations, setCancellations] = useState<CancellationRefund[]>([]);
  const [windowDays, setWindowDays] = useState<number | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [loadError, setLoadError] = useState<CustomerErrorInfo | null>(null);

  // Detail modal with base64 evidence images
  const [detailTarget, setDetailTarget] = useState<ReturnDetail | null>(null);
  const [detailLoading, setDetailLoading] = useState(false);
  const [detailError, setDetailError] = useState('');

  const loadReturns = useCallback(async () => {
    setIsLoading(true);
    setLoadError(null);
    try {
      const data = await fetchMyReturns(offset);
      setItems(data.items);
      setCancellations(data.cancellations);
      setWindowDays(data.window_days);
    } catch (err: unknown) {
      if (isUnauthorizedError(err)) {
        handleSessionExpired();
        return;
      }
      setLoadError(classifyCustomerError(err));
    } finally {
      setIsLoading(false);
    }
  }, [handleSessionExpired, offset]);

  useEffect(() => {
    void loadReturns();
  }, [loadReturns]);

  async function openReturnDetail(returnId: number) {
    setDetailLoading(true);
    setDetailError('');
    setDetailTarget(null);
    try {
      const detail = await fetchReturnDetail(returnId);
      setDetailTarget(detail);
    } catch (err: unknown) {
      if (isUnauthorizedError(err)) {
        handleSessionExpired();
        return;
      }
      setDetailError(classifyCustomerError(err).message);
    } finally {
      setDetailLoading(false);
    }
  }

  const hasMore = items.length === 20 || cancellations.length === 20;
  const goToPage = (nextPage: number) => {
    const safe = Math.max(1, nextPage);
    if (safe === currentPage) return;
    router.replace(safe <= 1 ? '/customer/returns' : `/customer/returns?page=${safe}`);
  };

  return (
    <div className="customer-stack">
      <div className="customer-account-card">
        <div className="customer-account-card-header">
          <div>
            <span className="customer-eyebrow">HẬU MÃI &amp; HOÀN TIỀN</span>
            <h1>Trả hàng &amp; hoàn tiền</h1>
            <p>Theo dõi yêu cầu trả hàng, hình ảnh minh chứng, tiến độ nhận lại và hoàn tiền đơn đã hủy.</p>
          </div>
          <button
            type="button"
            className="customer-button customer-button-outline"
            disabled={isLoading}
            onClick={() => void loadReturns()}
          >
            <RefreshCw size={15} /> Làm mới
          </button>
        </div>

        <div className="customer-data-notice" role="note" style={{ marginBottom: 16 }}>
          {windowDays !== null ? (
            <>
              Chính sách hiện tại: hỗ trợ yêu cầu trả hàng trong vòng{' '}
              <strong>{windowDays} ngày</strong> kể từ khi đơn hàng được giao thành công.
            </>
          ) : (
            <>
              Hệ thống hiện chưa cấu hình biến <code>RETURN_WINDOW_DAYS</code>; chức năng tạo yêu cầu trả hàng mới tạm thời bị khóa.
            </>
          )}
        </div>

        {detailError && (
          <div className="customer-error-message customer-banner-inline" role="alert">
            <AlertCircle size={16} />
            <span>{detailError}</span>
          </div>
        )}

        {isLoading ? (
          <div className="customer-loading">Đang tải danh sách trả hàng &amp; hoàn tiền...</div>
        ) : loadError ? (
          <div className="customer-error-state" role="alert">
            <AlertCircle size={30} />
            <h3>Không thể tải dữ liệu trả hàng</h3>
            <p>{loadError.message}</p>
            <button
              type="button"
              className="customer-button customer-button-dark"
              onClick={() => void loadReturns()}
            >
              <RefreshCw size={15} /> Thử lại
            </button>
          </div>
        ) : items.length === 0 && cancellations.length === 0 ? (
          <div className="customer-empty-state">
            <RotateCcw size={32} strokeWidth={1.5} />
            <h3>Chưa có yêu cầu trả hàng hoặc hoàn tiền nào</h3>
            <p>Bạn có thể gửi yêu cầu trả hàng từ chi tiết đơn hàng đã giao thành công.</p>
            <Link href="/customer/orders" className="customer-button customer-button-dark">
              Xem đơn hàng của tôi
            </Link>
          </div>
        ) : (
          <>
            {items.length > 0 && (
              <div style={{ marginBottom: cancellations.length > 0 ? 24 : 0 }}>
                <h2 style={{ fontSize: 16, margin: '0 0 12px' }}>Yêu cầu trả hàng</h2>
                <div className="customer-order-list">
                  {items.map((ret) => {
                    const meta = getStatusMeta(RETURN_STATUS_META, ret.status);
                    return (
                      <article key={ret.return_id} className="customer-order-card">
                        <div className="customer-order-card-top">
                          <div>
                            <span className="customer-order-code">{ret.return_number}</span>
                            <div style={{ fontSize: 12, color: '#7a8477', marginTop: 2 }}>
                              Đơn #{ret.order_id} · Tạo lúc {formatDateTimeVi(ret.created_at)}
                            </div>
                          </div>
                          <span className={`customer-badge is-${meta.tone}`}>{meta.label}</span>
                        </div>
                        <p style={{ margin: 0, fontSize: 13 }}>
                          <strong>Lý do:</strong> {ret.reason}
                        </p>
                        {ret.rejection_reason && (
                          <div className="customer-error-message" style={{ margin: 0 }}>
                            <strong>Lý do từ chối:</strong> {ret.rejection_reason}
                          </div>
                        )}
                        <div className="customer-order-card-actions">
                          <div style={{ fontSize: 12.5 }}>
                            {ret.refund ? (
                              <>
                                Hoàn tiền:{' '}
                                <span
                                  className={`customer-badge is-${
                                    getStatusMeta(REFUND_STATUS_META, ret.refund.status).tone
                                  }`}
                                >
                                  {getStatusMeta(REFUND_STATUS_META, ret.refund.status).label}
                                </span>{' '}
                                <strong>{formatVnd(ret.refund.amount)}</strong>
                              </>
                            ) : (
                              <span style={{ color: '#7a8477' }}>Chưa phát sinh hoàn tiền</span>
                            )}
                          </div>
                          <div style={{ display: 'flex', gap: 10, alignItems: 'center' }}>
                            <Link
                              href={`/customer/orders/${ret.order_id}`}
                              className="customer-text-action"
                            >
                              Xem đơn hàng
                            </Link>
                            <button
                              type="button"
                              className="customer-button customer-button-outline"
                              style={{ minHeight: 36, padding: '0 12px' }}
                              disabled={detailLoading}
                              onClick={() => void openReturnDetail(ret.return_id)}
                            >
                              <Eye size={14} /> Chi tiết &amp; ảnh
                            </button>
                          </div>
                        </div>
                      </article>
                    );
                  })}
                </div>
              </div>
            )}

            {cancellations.length > 0 && (
              <div>
                <h2 style={{ fontSize: 16, margin: '0 0 12px' }}>Hoàn tiền đơn đã hủy</h2>
                <div className="customer-table-wrap">
                  <table className="customer-table">
                    <thead>
                      <tr>
                        <th>Mã đơn</th>
                        <th>Trạng thái hoàn tiền</th>
                        <th>Số tiền hoàn</th>
                        <th>Thời gian</th>
                        <th>Thao tác</th>
                      </tr>
                    </thead>
                    <tbody>
                      {cancellations.map((c) => {
                        const r = c.refund;
                        return (
                          <tr key={c.order_id}>
                            <td className="customer-order-code">Đơn #{c.order_id}</td>
                            <td>
                              {r ? (
                                <span
                                  className={`customer-badge is-${
                                    getStatusMeta(REFUND_STATUS_META, r.status).tone
                                  }`}
                                >
                                  {getStatusMeta(REFUND_STATUS_META, r.status).label}
                                </span>
                              ) : (
                                <span className="customer-badge is-warning">
                                  Chờ hoàn tiền
                                </span>
                              )}
                            </td>
                            <td>{r ? <strong>{formatVnd(r.amount)}</strong> : '—'}</td>
                            <td>{r?.refunded_at ? formatDateTimeVi(r.refunded_at) : '—'}</td>
                            <td>
                              <Link
                                href={`/customer/orders/${c.order_id}`}
                                className="customer-text-action is-primary"
                              >
                                Xem đơn
                              </Link>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              </div>
            )}

            {(currentPage > 1 || hasMore) && (
              <nav className="customer-pagination" aria-label="Phân trang trả hàng">
                <button
                  type="button"
                  className="customer-pagination-nav"
                  disabled={currentPage <= 1 || isLoading}
                  onClick={() => goToPage(currentPage - 1)}
                >
                  <ChevronLeft size={16} />
                  <span>Trang trước</span>
                </button>
                <span style={{ fontSize: 12, color: '#566254' }}>Trang {currentPage}</span>
                <button
                  type="button"
                  className="customer-pagination-nav"
                  disabled={!hasMore || isLoading}
                  onClick={() => goToPage(currentPage + 1)}
                >
                  <span>Trang sau</span>
                  <ChevronRight size={16} />
                </button>
              </nav>
            )}
          </>
        )}
      </div>

      {/* Modal chi tiết phiếu trả & ảnh minh chứng base64 */}
      {(detailLoading || detailTarget) && (
        <div
          className="customer-modal-backdrop"
          role="dialog"
          aria-modal="true"
          aria-labelledby="return-detail-title"
          onClick={() => !detailLoading && setDetailTarget(null)}
        >
          <div className="customer-modal" onClick={(e) => e.stopPropagation()}>
            <div className="customer-modal-header">
              <h2 id="return-detail-title">
                {detailTarget
                  ? `Chi tiết yêu cầu ${detailTarget.return_number}`
                  : 'Đang tải chi tiết...'}
              </h2>
              <button
                type="button"
                className="customer-modal-close"
                aria-label="Đóng"
                onClick={() => setDetailTarget(null)}
              >
                <X size={18} />
              </button>
            </div>
            {detailLoading ? (
              <div className="customer-loading">Đang tải thông tin và hình ảnh...</div>
            ) : detailTarget ? (
              <div className="customer-stack">
                <div className="customer-order-meta-grid">
                  <div>
                    <small>Trạng thái</small>
                    <span
                      className={`customer-badge is-${
                        getStatusMeta(RETURN_STATUS_META, detailTarget.status).tone
                      }`}
                    >
                      {getStatusMeta(RETURN_STATUS_META, detailTarget.status).label}
                    </span>
                  </div>
                  <div>
                    <small>Đơn hàng</small>
                    <strong>#{detailTarget.order_id}</strong>
                  </div>
                  <div>
                    <small>Chi nhánh tiếp nhận</small>
                    <strong>#{detailTarget.return_branch_id}</strong>
                  </div>
                </div>
                <p style={{ margin: 0, fontSize: 13 }}>
                  <strong>Lý do trả hàng:</strong> {detailTarget.reason}
                </p>
                {detailTarget.rejection_reason && (
                  <div className="customer-error-message" style={{ margin: 0 }}>
                    <strong>Lý do từ chối:</strong> {detailTarget.rejection_reason}
                  </div>
                )}

                <div className="customer-table-wrap">
                  <table className="customer-table">
                    <thead>
                      <tr>
                        <th>Dòng đơn</th>
                        <th>YC trả</th>
                        <th>Đã nhận</th>
                        <th>Nhập lại kho</th>
                        <th>Hỏng</th>
                        <th>Tình trạng</th>
                        <th>Hoàn dự kiến</th>
                      </tr>
                    </thead>
                    <tbody>
                      {detailTarget.items.map((line) => (
                        <tr key={line.order_item_id}>
                          <td>#{line.order_item_id} (BT #{line.variant_id})</td>
                          <td>{line.requested_qty}</td>
                          <td>{line.received_qty ?? '—'}</td>
                          <td>{line.restock_qty ?? '—'}</td>
                          <td>{line.damaged_qty}</td>
                          <td>
                            {line.item_condition
                              ? ITEM_CONDITION_LABELS[line.item_condition] ?? line.item_condition
                              : '—'}
                          </td>
                          <td><strong>{formatVnd(line.refund_amount)}</strong></td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>

                {detailTarget.evidence_images && detailTarget.evidence_images.length > 0 && (
                  <div>
                    <strong style={{ fontSize: 13 }}>Ảnh minh chứng</strong>
                    <div className="customer-evidence-grid">
                      {detailTarget.evidence_images.map((b64, idx) => (
                        <div key={idx} className="customer-evidence-item">
                          <img
                            src={
                              b64.startsWith('data:')
                                ? b64
                                : `data:image/jpeg;base64,${b64}`
                            }
                            alt={`Ảnh minh chứng ${idx + 1}`}
                          />
                        </div>
                      ))}
                    </div>
                  </div>
                )}

                {detailTarget.refund && (
                  <div className="customer-data-notice">
                    <strong>Thông tin hoàn tiền:</strong>{' '}
                    <span
                      className={`customer-badge is-${
                        getStatusMeta(REFUND_STATUS_META, detailTarget.refund.status).tone
                      }`}
                    >
                      {getStatusMeta(REFUND_STATUS_META, detailTarget.refund.status).label}
                    </span>{' '}
                    — <strong>{formatVnd(detailTarget.refund.amount)}</strong>
                    {detailTarget.refund.refunded_at
                      ? ` · ${formatDateTimeVi(detailTarget.refund.refunded_at)}`
                      : ''}
                  </div>
                )}

                <div className="customer-modal-actions">
                  <button
                    type="button"
                    className="customer-button customer-button-dark"
                    onClick={() => setDetailTarget(null)}
                  >
                    Đóng
                  </button>
                </div>
              </div>
            ) : null}
          </div>
        </div>
      )}
    </div>
  );
}

export function CustomerReturnsPage() {
  return (
    <CustomerAccountShell requireCustomerOnly>
      {({ handleSessionExpired }) => (
        <ReturnsContent handleSessionExpired={handleSessionExpired} />
      )}
    </CustomerAccountShell>
  );
}
