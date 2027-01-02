'use client';

import { useCallback, useEffect, useMemo, useRef, useState, type ChangeEvent, type FormEvent } from 'react';
import Link from 'next/link';
import { useParams } from 'next/navigation';
import {
  AlertCircle,
  ArrowLeft,
  CheckCircle2,
  CreditCard,
  ImagePlus,
  RefreshCw,
  RotateCcw,
  Star,
  Truck,
  X,
} from 'lucide-react';
import { CustomerAccountShell } from '../../components/customer/CustomerAccountShell';
import { classifyCustomerError, type CustomerErrorInfo } from '../../services/customerCatalog';
import { isUnauthorizedError } from '../../services/customerAccount';
import {
  type OrderDetail,
  type OrderLine,
  type OrderTracking,
  type PaymentCallbackStatus,
  type PaymentRecord,
  ORDER_STATUS_META,
  PAYMENT_ATTEMPT_STATUS_META,
  PAYMENT_METHOD_LABELS,
  SHIPMENT_STATUS_META,
  cancelMyOrder,
  fetchOrderDetail,
  fetchOrderPayments,
  fetchOrderTracking,
  formatDateTimeVi,
  formatVnd,
  getPaymentDisplayLabel,
  getStatusMeta,
  startOnlinePayment,
  submitPaymentCallback,
} from '../../services/customerSales';
import {
  type CancellationRefund,
  type MyReview,
  type ReturnDetail,
  MAX_RETURN_IMAGES,
  REFUND_STATUS_META,
  RETURN_STATUS_META,
  createReturnRequest,
  fetchAllMyReturns,
  fetchAllMyReviews,
  generateReturnRequestId,
  readAndValidateReturnImageFile,
  submitProductReview,
} from '../../services/customerAfterSales';

interface SelectedEvidenceImage {
  name: string;
  base64: string;
  previewUrl: string;
}

function OrderDetailContent({
  handleSessionExpired,
}: {
  handleSessionExpired: () => void;
}) {
  const params = useParams<{ id?: string | string[] }>();
  const orderId = Array.isArray(params?.id) ? params.id[0] ?? '' : params?.id ?? '';

  const [order, setOrder] = useState<OrderDetail | null>(null);
  const [tracking, setTracking] = useState<OrderTracking | null>(null);
  const [payments, setPayments] = useState<PaymentRecord[]>([]);
  const [myReviews, setMyReviews] = useState<MyReview[]>([]);
  const [orderReturns, setOrderReturns] = useState<ReturnDetail[]>([]);
  const [cancellationRefund, setCancellationRefund] = useState<CancellationRefund | null>(null);
  const [windowDays, setWindowDays] = useState<number | null>(null);

  const [isLoading, setIsLoading] = useState(true);
  const [loadError, setLoadError] = useState<CustomerErrorInfo | null>(null);
  const [bannerSuccess, setBannerSuccess] = useState('');
  const [bannerError, setBannerError] = useState('');

  // Online payment retry state
  const [paymentBusy, setPaymentBusy] = useState(false);

  // Cancel modal state
  const [cancelOpen, setCancelOpen] = useState(false);
  const [cancelReason, setCancelReason] = useState('');
  const [cancelError, setCancelError] = useState('');
  const [isCancelling, setIsCancelling] = useState(false);

  // Review modal state
  const [reviewLine, setReviewLine] = useState<OrderLine | null>(null);
  const [reviewRating, setReviewRating] = useState(5);
  const [reviewComment, setReviewComment] = useState('');
  const [reviewError, setReviewError] = useState('');
  const [isReviewing, setIsReviewing] = useState(false);

  // Return request modal state
  const [returnOpen, setReturnOpen] = useState(false);
  const [returnReason, setReturnReason] = useState('');
  const [returnSelected, setReturnSelected] = useState<Record<number, number>>({});
  const [returnImages, setReturnImages] = useState<SelectedEvidenceImage[]>([]);
  const [returnError, setReturnError] = useState('');
  const [isSubmittingReturn, setIsSubmittingReturn] = useState(false);
  const returnRequestIdRef = useRef<string>(generateReturnRequestId());

  const loadAll = useCallback(async () => {
    if (!orderId || !/^\d+$/.test(orderId)) {
      setLoadError({
        kind: 'not_found',
        status: 404,
        code: 'ORDER_NOT_FOUND',
        message: 'Mã đơn hàng không hợp lệ.',
      });
      setIsLoading(false);
      return;
    }

    setIsLoading(true);
    setLoadError(null);
    try {
      const [detailData, trackingData, paymentList, reviewsList, returnsListing] =
        await Promise.all([
          fetchOrderDetail(orderId),
          fetchOrderTracking(orderId),
          fetchOrderPayments(orderId),
          fetchAllMyReviews().catch(() => [] as MyReview[]),
          fetchAllMyReturns().catch(() => ({
            items: [] as ReturnDetail[],
            cancellations: [] as CancellationRefund[],
            window_days: null as number | null,
          })),
        ]);

      const numericOrderId = Number(orderId);
      setOrder(detailData);
      setTracking(trackingData);
      setPayments(paymentList);
      setMyReviews(reviewsList);
      setWindowDays(returnsListing.window_days);
      setOrderReturns(
        returnsListing.items.filter((r) => r.order_id === numericOrderId)
      );
      setCancellationRefund(
        returnsListing.cancellations.find((c) => c.order_id === numericOrderId) ?? null
      );
    } catch (err: unknown) {
      if (isUnauthorizedError(err)) {
        handleSessionExpired();
        return;
      }
      setLoadError(classifyCustomerError(err));
    } finally {
      setIsLoading(false);
    }
  }, [handleSessionExpired, orderId]);

  useEffect(() => {
    void loadAll();
  }, [loadAll]);

  const reviewedItemIds = useMemo(
    () => new Set(myReviews.map((r) => r.order_item_id)),
    [myReviews]
  );

  // Remaining returnable qty per order_item_id (excluding REJECTED returns)
  const returnableByItemId = useMemo(() => {
    const map: Record<number, number> = {};
    if (!order) return map;
    for (const item of order.items) {
      let used = 0;
      for (const ret of orderReturns) {
        if (ret.status === 'REJECTED') continue;
        const matched = ret.items.find((ri) => ri.order_item_id === item.order_item_id);
        if (!matched) continue;
        if (ret.status === 'COMPLETED' && matched.received_qty !== null) {
          used += matched.received_qty;
        } else {
          used += matched.requested_qty;
        }
      }
      map[item.order_item_id] = Math.max(0, item.quantity - used);
    }
    return map;
  }, [order, orderReturns]);

  const isDeliveredCompleted =
    order?.order_status === 'COMPLETED' &&
    order?.shipment?.shipping_status === 'DELIVERED';

  const isWithinReturnWindow = useMemo(() => {
    if (!isDeliveredCompleted || !windowDays || !order?.shipment?.delivered_at) {
      return false;
    }
    const deliveredMs = new Date(order.shipment.delivered_at).getTime();
    if (Number.isNaN(deliveredMs)) return false;
    const deadlineMs = deliveredMs + windowDays * 24 * 60 * 60 * 1000;
    return Date.now() <= deadlineMs;
  }, [isDeliveredCompleted, order?.shipment?.delivered_at, windowDays]);

  const hasAnyReturnableItem = useMemo(
    () => Object.values(returnableByItemId).some((qty) => qty > 0),
    [returnableByItemId]
  );

  const canCancel =
    order?.order_status === 'PENDING_PAYMENT' ||
    order?.order_status === 'PENDING_CONFIRMATION';

  const canRetryOnline =
    order?.payment_method === 'ONLINE_PAYMENT' &&
    order?.payment_status === 'UNPAID' &&
    order?.order_status === 'PENDING_PAYMENT';

  const pendingPayment = payments.find((p) => p.status === 'PENDING') ?? null;

  async function handleStartPayment() {
    if (!order || paymentBusy) return;
    setPaymentBusy(true);
    setBannerError('');
    setBannerSuccess('');
    try {
      await startOnlinePayment(order.order_id);
      setBannerSuccess('Đã khởi tạo giao dịch thanh toán trực tuyến mô phỏng.');
      await loadAll();
    } catch (err: unknown) {
      if (isUnauthorizedError(err)) {
        handleSessionExpired();
        return;
      }
      setBannerError(classifyCustomerError(err).message);
    } finally {
      setPaymentBusy(false);
    }
  }

  async function handlePaymentCallback(
    payment: PaymentRecord,
    status: PaymentCallbackStatus
  ) {
    if (!order || !payment.transaction_ref || paymentBusy) return;
    setPaymentBusy(true);
    setBannerError('');
    setBannerSuccess('');
    try {
      await submitPaymentCallback({
        orderId: order.order_id,
        transactionRef: payment.transaction_ref,
        amount: payment.amount,
        status,
      });
      setBannerSuccess(
        status === 'SUCCESS'
          ? 'Thanh toán trực tuyến mô phỏng thành công! Đơn hàng đang chờ xác nhận.'
          : 'Đã ghi nhận giao dịch thất bại. Bạn có thể thử tạo giao dịch mới nếu còn hạn.'
      );
      await loadAll();
    } catch (err: unknown) {
      if (isUnauthorizedError(err)) {
        handleSessionExpired();
        return;
      }
      setBannerError(classifyCustomerError(err).message);
    } finally {
      setPaymentBusy(false);
    }
  }

  async function handleConfirmCancel(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!order || isCancelling) return;
    const reason = cancelReason.trim();
    if (!reason) {
      setCancelError('Vui lòng nhập lý do hủy đơn (1–500 ký tự).');
      return;
    }

    setIsCancelling(true);
    setCancelError('');
    setBannerSuccess('');
    setBannerError('');
    try {
      const updated = await cancelMyOrder(order.order_id, reason);
      setCancelOpen(false);
      setCancelReason('');
      setBannerSuccess(
        updated.payment_status === 'REFUND_PENDING'
          ? 'Đã hủy đơn hàng. Đơn đã thanh toán nên đã chuyển sang trạng thái Chờ hoàn tiền.'
          : 'Đã hủy đơn hàng và giải phóng số lượng hàng đang giữ.'
      );
      await loadAll();
    } catch (err: unknown) {
      if (isUnauthorizedError(err)) {
        handleSessionExpired();
        return;
      }
      setCancelError(classifyCustomerError(err).message);
    } finally {
      setIsCancelling(false);
    }
  }

  async function handleSubmitReview(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!reviewLine || isReviewing) return;
    const comment = reviewComment.trim();
    if (!comment) {
      setReviewError('Vui lòng nhập nội dung nhận xét (1–2000 ký tự).');
      return;
    }

    setIsReviewing(true);
    setReviewError('');
    setBannerSuccess('');
    try {
      await submitProductReview(reviewLine.product_id, {
        orderItemId: reviewLine.order_item_id,
        rating: reviewRating,
        comment,
      });
      setReviewLine(null);
      setReviewComment('');
      setReviewRating(5);
      setBannerSuccess('Đã gửi đánh giá sản phẩm thành công. Cảm ơn bạn!');
      await loadAll();
    } catch (err: unknown) {
      if (isUnauthorizedError(err)) {
        handleSessionExpired();
        return;
      }
      setReviewError(classifyCustomerError(err).message);
    } finally {
      setIsReviewing(false);
    }
  }

  function openReturnModal() {
    returnRequestIdRef.current = generateReturnRequestId();
    setReturnReason('');
    setReturnImages([]);
    setReturnError('');
    setReturnSelected({});
    setReturnOpen(true);
  }

  async function handlePickReturnImages(event: ChangeEvent<HTMLInputElement>) {
    const files = Array.from(event.target.files ?? []);
    event.target.value = '';
    if (files.length === 0) return;

    setReturnError('');
    const remainingSlots = MAX_RETURN_IMAGES - returnImages.length;
    if (files.length > remainingSlots) {
      setReturnError(`Chỉ được đính kèm tối đa ${MAX_RETURN_IMAGES} ảnh minh chứng.`);
      return;
    }

    try {
      const processed = await Promise.all(
        files.map((file) => readAndValidateReturnImageFile(file))
      );
      setReturnImages((prev) => [...prev, ...processed]);
    } catch (err: unknown) {
      setReturnError(
        err instanceof Error ? err.message : 'Không thể đọc tệp ảnh minh chứng.'
      );
    }
  }

  async function handleSubmitReturn(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!order || isSubmittingReturn) return;

    const chosenItems = Object.entries(returnSelected)
      .map(([itemId, qty]) => ({
        orderItemId: Number(itemId),
        requestedQty: Number(qty),
      }))
      .filter((entry) => entry.requestedQty > 0);

    if (chosenItems.length === 0) {
      setReturnError('Vui lòng chọn ít nhất một sản phẩm và số lượng cần trả.');
      return;
    }
    const reason = returnReason.trim();
    if (!reason) {
      setReturnError('Vui lòng nhập lý do trả hàng (1–2000 ký tự).');
      return;
    }

    setIsSubmittingReturn(true);
    setReturnError('');
    setBannerSuccess('');
    try {
      await createReturnRequest({
        requestId: returnRequestIdRef.current,
        orderId: order.order_id,
        reason,
        items: chosenItems,
        evidenceImages: returnImages.map((img) => img.base64),
      });
      setReturnOpen(false);
      setBannerSuccess('Đã gửi yêu cầu trả hàng thành công. Vui lòng theo dõi tiến độ tại mục Trả hàng & hoàn tiền.');
      await loadAll();
    } catch (err: unknown) {
      if (isUnauthorizedError(err)) {
        handleSessionExpired();
        return;
      }
      setReturnError(classifyCustomerError(err).message);
    } finally {
      setIsSubmittingReturn(false);
    }
  }

  if (isLoading) {
    return (
      <div className="customer-account-card">
        <div className="customer-loading">Đang tải chi tiết đơn hàng...</div>
      </div>
    );
  }

  if (loadError || !order) {
    return (
      <div className="customer-account-card">
        <div className="customer-error-state" role="alert">
          <AlertCircle size={32} />
          <h3>
            {loadError?.kind === 'not_found'
              ? 'Không tìm thấy đơn hàng'
              : 'Không thể tải chi tiết đơn hàng'}
          </h3>
          <p>{loadError?.message || 'Đơn hàng không tồn tại hoặc không thuộc tài khoản của bạn.'}</p>
          <div className="customer-state-actions">
            <Link href="/customer/orders" className="customer-button customer-button-dark">
              <ArrowLeft size={15} /> Quay lại danh sách đơn
            </Link>
            {loadError?.kind !== 'not_found' && (
              <button
                type="button"
                className="customer-button customer-button-outline"
                onClick={() => void loadAll()}
              >
                <RefreshCw size={15} /> Thử lại
              </button>
            )}
          </div>
        </div>
      </div>
    );
  }

  const orderMeta = getStatusMeta(ORDER_STATUS_META, order.order_status);
  const payLabel = getPaymentDisplayLabel(order.payment_method, order.payment_status);
  const shipmentMeta = order.shipment
    ? getStatusMeta(SHIPMENT_STATUS_META, order.shipment.shipping_status)
    : null;

  return (
    <div className="customer-stack">
      <div className="customer-account-card">
        <div className="customer-account-card-header">
          <div>
            <Link
              href="/customer/orders"
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                gap: 6,
                fontSize: 12,
                color: '#5c6a58',
                marginBottom: 8,
              }}
            >
              <ArrowLeft size={14} /> Quay lại lịch sử đơn hàng
            </Link>
            <h1>
              Đơn hàng <span className="customer-order-code">{order.order_number}</span>
            </h1>
            <p>Đặt lúc {formatDateTimeVi(order.created_at)} · Chi nhánh #{order.branch_id}</p>
          </div>
          <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
            <span className={`customer-badge is-${orderMeta.tone}`}>{orderMeta.label}</span>
            <button
              type="button"
              className="customer-button customer-button-outline"
              style={{ minHeight: 36, padding: '0 12px' }}
              onClick={() => void loadAll()}
            >
              <RefreshCw size={14} /> Tải lại
            </button>
          </div>
        </div>

        {bannerSuccess && (
          <div className="customer-success-message customer-banner-inline" role="status">
            <CheckCircle2 size={16} />
            <span>{bannerSuccess}</span>
          </div>
        )}
        {bannerError && (
          <div className="customer-error-message customer-banner-inline" role="alert">
            <AlertCircle size={16} />
            <span>{bannerError}</span>
          </div>
        )}

        <div className="customer-profile-meta">
          <div>
            <small>Người nhận</small>
            <strong>{order.recipient_name}</strong>
          </div>
          <div>
            <small>Số điện thoại</small>
            <strong>{order.recipient_phone}</strong>
          </div>
          <div>
            <small>Phương thức</small>
            <strong>{PAYMENT_METHOD_LABELS[order.payment_method] ?? order.payment_method}</strong>
          </div>
          <div>
            <small>Trạng thái thanh toán</small>
            <strong>{payLabel}</strong>
          </div>
        </div>

        <p style={{ margin: '0 0 14px', fontSize: 13, color: '#475445' }}>
          <strong>Địa chỉ giao hàng:</strong> {order.shipping_address}
        </p>

        {order.cancel_reason && (
          <div className="customer-error-message" role="note" style={{ marginBottom: 14 }}>
            <strong>Lý do hủy đơn:</strong> {order.cancel_reason}
          </div>
        )}

        {order.order_status === 'CANCELLED' && cancellationRefund && (
          <div className="customer-data-notice" role="note" style={{ marginBottom: 14 }}>
            <strong>Hoàn tiền đơn đã hủy:</strong>{' '}
            {cancellationRefund.refund ? (
              <>
                <span
                  className={`customer-badge is-${
                    getStatusMeta(REFUND_STATUS_META, cancellationRefund.refund.status).tone
                  }`}
                >
                  {getStatusMeta(REFUND_STATUS_META, cancellationRefund.refund.status).label}
                </span>{' '}
                — Số tiền: <strong>{formatVnd(cancellationRefund.refund.amount)}</strong>
              </>
            ) : (
              'Đang chờ nhân viên xử lý hoàn tiền.'
            )}
          </div>
        )}

        {canRetryOnline && (
          <div className="customer-payment-box" style={{ marginBottom: 18 }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
              <CreditCard size={18} color="#1d4e89" />
              <strong>Thanh toán trực tuyến mô phỏng đang chờ</strong>
            </div>
            {tracking?.payment_deadline && (
              <small style={{ color: '#334155' }}>
                Hạn thanh toán: <strong>{formatDateTimeVi(tracking.payment_deadline)}</strong>
              </small>
            )}
            {pendingPayment ? (
              <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap', alignItems: 'center' }}>
                <small>
                  Giao dịch <strong className="customer-order-code">{pendingPayment.transaction_ref}</strong> —{' '}
                  {formatVnd(pendingPayment.amount)}
                </small>
                <button
                  type="button"
                  className="customer-button customer-button-dark"
                  disabled={paymentBusy}
                  onClick={() => void handlePaymentCallback(pendingPayment, 'SUCCESS')}
                >
                  Mô phỏng thành công
                </button>
                <button
                  type="button"
                  className="customer-button customer-button-outline"
                  disabled={paymentBusy}
                  onClick={() => void handlePaymentCallback(pendingPayment, 'FAILED')}
                >
                  Mô phỏng thất bại
                </button>
              </div>
            ) : (
              <button
                type="button"
                className="customer-button customer-button-dark"
                disabled={paymentBusy}
                onClick={() => void handleStartPayment()}
              >
                {paymentBusy ? 'Đang khởi tạo...' : 'Thử thanh toán lại'}
              </button>
            )}
          </div>
        )}

        {/* Action buttons */}
        <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap' }}>
          {canCancel && (
            <button
              type="button"
              className="customer-button customer-button-danger"
              onClick={() => {
                setCancelReason('');
                setCancelError('');
                setCancelOpen(true);
              }}
            >
              Hủy đơn hàng
            </button>
          )}
          {isDeliveredCompleted && hasAnyReturnableItem && (
            <button
              type="button"
              className="customer-button customer-button-outline"
              disabled={!isWithinReturnWindow}
              onClick={openReturnModal}
              title={
                windowDays === null
                  ? 'Hệ thống chưa cấu hình chính sách thời hạn trả hàng'
                  : !isWithinReturnWindow
                    ? 'Đơn hàng đã quá thời hạn yêu cầu trả hàng'
                    : undefined
              }
            >
              <RotateCcw size={15} />
              <span>
                {windowDays === null
                  ? 'Chưa mở yêu cầu trả hàng'
                  : isWithinReturnWindow
                    ? 'Yêu cầu trả hàng'
                    : 'Đã quá hạn trả hàng'}
              </span>
            </button>
          )}
        </div>
      </div>

      {/* Sản phẩm trong đơn */}
      <section className="customer-account-card">
        <div className="customer-panel-header">
          <h2>Sản phẩm đã đặt</h2>
        </div>
        <div className="customer-table-wrap">
          <table className="customer-table">
            <thead>
              <tr>
                <th>Sản phẩm</th>
                <th>Đơn giá</th>
                <th>SL</th>
                <th>Thành tiền</th>
                <th>Thao tác</th>
              </tr>
            </thead>
            <tbody>
              {order.items.map((line) => {
                const alreadyReviewed = reviewedItemIds.has(line.order_item_id);
                return (
                  <tr key={line.order_item_id}>
                    <td>
                      <Link
                        href={`/shop/products/${line.product_id}`}
                        style={{ fontWeight: 700, color: '#1b2a1d' }}
                      >
                        {line.product_name}
                      </Link>
                      <div style={{ fontSize: 11, color: '#7a8477' }}>SKU: {line.sku}</div>
                    </td>
                    <td>{formatVnd(line.unit_price)}</td>
                    <td>{line.quantity}</td>
                    <td>
                      <strong>{formatVnd(line.line_total)}</strong>
                    </td>
                    <td>
                      {isDeliveredCompleted ? (
                        alreadyReviewed ? (
                          <span className="customer-badge is-success">Đã đánh giá</span>
                        ) : (
                          <button
                            type="button"
                            className="customer-text-action is-primary"
                            onClick={() => {
                              setReviewLine(line);
                              setReviewRating(5);
                              setReviewComment('');
                              setReviewError('');
                            }}
                          >
                            <Star size={14} /> Viết đánh giá
                          </button>
                        )
                      ) : (
                        <span style={{ fontSize: 11.5, color: '#8a9387' }}>—</span>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>

        <div className="customer-summary-rows" style={{ marginTop: 14, borderBottom: 0, paddingBottom: 0 }}>
          <div className="customer-summary-row">
            <span>Tiền hàng</span>
            <strong>{formatVnd(order.subtotal_amount)}</strong>
          </div>
          <div className="customer-summary-row is-discount">
            <span>Giảm giá</span>
            <strong>−{formatVnd(order.discount_amount)}</strong>
          </div>
          <div className="customer-summary-row">
            <span>Phí vận chuyển</span>
            <strong>{formatVnd(order.shipping_fee)}</strong>
          </div>
          <div className="customer-summary-total" style={{ paddingBottom: 0 }}>
            <span>Tổng cộng</span>
            <span>{formatVnd(order.total_amount)}</span>
          </div>
        </div>
      </section>

      {/* Tiến trình giao hàng */}
      <section className="customer-account-card">
        <div className="customer-panel-header">
          <h2>Tiến trình đơn hàng &amp; vận chuyển</h2>
          {shipmentMeta && (
            <span className={`customer-badge is-${shipmentMeta.tone}`}>
              <Truck size={13} /> {shipmentMeta.label}
            </span>
          )}
        </div>

        {order.shipment && (
          <div className="customer-profile-meta" style={{ marginBottom: 16 }}>
            <div>
              <small>Đơn vị vận chuyển</small>
              <strong>{order.shipment.carrier_name || '—'}</strong>
            </div>
            <div>
              <small>Mã vận đơn</small>
              <strong className="customer-order-code">
                {order.shipment.tracking_number || '—'}
              </strong>
            </div>
            <div>
              <small>Ngày bàn giao</small>
              <strong>{formatDateTimeVi(order.shipment.shipped_at)}</strong>
            </div>
            <div>
              <small>Ngày giao thành công</small>
              <strong>{formatDateTimeVi(order.shipment.delivered_at)}</strong>
            </div>
          </div>
        )}

        {tracking && tracking.history.length > 0 ? (
          <div className="customer-timeline">
            {tracking.history.map((entry, idx) => {
              const meta = getStatusMeta(ORDER_STATUS_META, entry.status);
              return (
                <div key={`${entry.status}-${entry.changed_at}-${idx}`} className="customer-timeline-item">
                  <span className="customer-timeline-dot" aria-hidden="true" />
                  <strong>{meta.label}</strong>
                  <small>{formatDateTimeVi(entry.changed_at)}</small>
                  {entry.note && <p>{entry.note}</p>}
                </div>
              );
            })}
          </div>
        ) : (
          <p className="customer-field-hint">Chưa có lịch sử cập nhật tiến trình.</p>
        )}
      </section>

      {/* Lịch sử thanh toán */}
      <section className="customer-account-card">
        <div className="customer-panel-header">
          <h2>Lịch sử thanh toán</h2>
        </div>
        {payments.length === 0 ? (
          <p className="customer-field-hint" style={{ margin: 0 }}>
            {order.payment_method === 'COD'
              ? 'Chưa phát sinh giao dịch thu tiền (COD – thanh toán khi nhận hàng).'
              : 'Chưa có giao dịch thanh toán nào.'}
          </p>
        ) : (
          <div className="customer-table-wrap">
            <table className="customer-table">
              <thead>
                <tr>
                  <th>Mã giao dịch</th>
                  <th>Phương thức</th>
                  <th>Số tiền</th>
                  <th>Trạng thái</th>
                  <th>Thời gian</th>
                </tr>
              </thead>
              <tbody>
                {payments.map((pay) => {
                  const meta = getStatusMeta(PAYMENT_ATTEMPT_STATUS_META, pay.status);
                  return (
                    <tr key={pay.payment_id}>
                      <td className="customer-order-code">{pay.transaction_ref || `#${pay.payment_id}`}</td>
                      <td>{PAYMENT_METHOD_LABELS[pay.payment_method] ?? pay.payment_method}</td>
                      <td><strong>{formatVnd(pay.amount)}</strong></td>
                      <td><span className={`customer-badge is-${meta.tone}`}>{meta.label}</span></td>
                      <td>{formatDateTimeVi(pay.paid_at || pay.created_at)}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>

      {/* Yêu cầu trả hàng liên quan */}
      {orderReturns.length > 0 && (
        <section className="customer-account-card">
          <div className="customer-panel-header">
            <h2>Yêu cầu trả hàng của đơn này</h2>
            <Link href="/customer/returns" className="customer-text-action is-primary">
              Xem tất cả yêu cầu trả
            </Link>
          </div>
          <div className="customer-inline-list">
            {orderReturns.map((ret) => {
              const meta = getStatusMeta(RETURN_STATUS_META, ret.status);
              return (
                <article key={ret.return_id} className="customer-order-card">
                  <div className="customer-order-card-top">
                    <span className="customer-order-code">{ret.return_number}</span>
                    <span className={`customer-badge is-${meta.tone}`}>{meta.label}</span>
                  </div>
                  <p style={{ margin: 0, fontSize: 13 }}>
                    <strong>Lý do:</strong> {ret.reason}
                  </p>
                  {ret.rejection_reason && (
                    <p style={{ margin: 0, fontSize: 12.5, color: '#9a4135' }}>
                      <strong>Lý do từ chối:</strong> {ret.rejection_reason}
                    </p>
                  )}
                  {ret.refund && (
                    <div style={{ fontSize: 12.5 }}>
                      Hoàn tiền:{' '}
                      <span
                        className={`customer-badge is-${
                          getStatusMeta(REFUND_STATUS_META, ret.refund.status).tone
                        }`}
                      >
                        {getStatusMeta(REFUND_STATUS_META, ret.refund.status).label}
                      </span>{' '}
                      <strong>{formatVnd(ret.refund.amount)}</strong>
                    </div>
                  )}
                </article>
              );
            })}
          </div>
        </section>
      )}

      {/* Modal hủy đơn (UC19) */}
      {cancelOpen && (
        <div
          className="customer-modal-backdrop"
          role="dialog"
          aria-modal="true"
          aria-labelledby="cancel-order-title"
          onClick={() => !isCancelling && setCancelOpen(false)}
        >
          <div className="customer-modal customer-modal-sm" onClick={(e) => e.stopPropagation()}>
            <div className="customer-modal-header">
              <h2 id="cancel-order-title">Xác nhận hủy đơn hàng</h2>
              <button
                type="button"
                className="customer-modal-close"
                aria-label="Đóng"
                disabled={isCancelling}
                onClick={() => setCancelOpen(false)}
              >
                <X size={18} />
              </button>
            </div>
            {cancelError && (
              <div className="customer-error-message customer-banner-inline" role="alert">
                <AlertCircle size={16} />
                <span>{cancelError}</span>
              </div>
            )}
            <form className="customer-account-form" onSubmit={handleConfirmCancel}>
              <p className="customer-confirm-text">
                Đơn <strong>{order.order_number}</strong> sẽ bị hủy.{' '}
                {order.payment_status === 'PAID'
                  ? 'Vì đơn đã thanh toán, hệ thống sẽ chuyển sang trạng thái Chờ hoàn tiền.'
                  : 'Tồn kho đang giữ và lượt mã giảm giá (nếu có) sẽ được giải phóng.'}
              </p>
              <div className="customer-field">
                <label htmlFor="cancel-reason">
                  Lý do hủy đơn <span className="customer-required">*</span>
                </label>
                <textarea
                  id="cancel-reason"
                  rows={3}
                  maxLength={500}
                  className="customer-textarea"
                  value={cancelReason}
                  onChange={(e) => setCancelReason(e.target.value)}
                  placeholder="VD: Tôi muốn đổi địa chỉ giao hàng hoặc chọn sản phẩm khác..."
                />
              </div>
              <div className="customer-modal-actions">
                <button
                  type="button"
                  className="customer-button customer-button-outline"
                  disabled={isCancelling}
                  onClick={() => setCancelOpen(false)}
                >
                  Đóng
                </button>
                <button
                  type="submit"
                  className="customer-button customer-button-danger"
                  disabled={isCancelling}
                >
                  {isCancelling ? 'Đang hủy...' : 'Xác nhận hủy đơn'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Modal đánh giá sản phẩm (UC22) */}
      {reviewLine && (
        <div
          className="customer-modal-backdrop"
          role="dialog"
          aria-modal="true"
          aria-labelledby="review-modal-title"
          onClick={() => !isReviewing && setReviewLine(null)}
        >
          <div className="customer-modal customer-modal-sm" onClick={(e) => e.stopPropagation()}>
            <div className="customer-modal-header">
              <h2 id="review-modal-title">Đánh giá sản phẩm</h2>
              <button
                type="button"
                className="customer-modal-close"
                aria-label="Đóng"
                disabled={isReviewing}
                onClick={() => setReviewLine(null)}
              >
                <X size={18} />
              </button>
            </div>
            {reviewError && (
              <div className="customer-error-message customer-banner-inline" role="alert">
                <AlertCircle size={16} />
                <span>{reviewError}</span>
              </div>
            )}
            <form className="customer-account-form" onSubmit={handleSubmitReview}>
              <p className="customer-confirm-address">
                <strong>{reviewLine.product_name}</strong> ({reviewLine.sku})
              </p>
              <div className="customer-field">
                <label>Số sao đánh giá</label>
                <div style={{ display: 'flex', gap: 4 }}>
                  {[1, 2, 3, 4, 5].map((star) => (
                    <button
                      key={star}
                      type="button"
                      className={`customer-star-btn${star <= reviewRating ? ' is-active' : ''}`}
                      aria-label={`${star} sao`}
                      onClick={() => setReviewRating(star)}
                    >
                      <Star
                        size={26}
                        fill={star <= reviewRating ? '#d29112' : 'none'}
                        color={star <= reviewRating ? '#d29112' : '#cbd2c8'}
                      />
                    </button>
                  ))}
                </div>
              </div>
              <div className="customer-field">
                <label htmlFor="review-comment">
                  Nội dung nhận xét <span className="customer-required">*</span>
                </label>
                <textarea
                  id="review-comment"
                  rows={4}
                  maxLength={2000}
                  className="customer-textarea"
                  value={reviewComment}
                  onChange={(e) => setReviewComment(e.target.value)}
                  placeholder="Chia sẻ trải nghiệm thực tế của bạn về sản phẩm..."
                />
              </div>
              <div className="customer-modal-actions">
                <button
                  type="button"
                  className="customer-button customer-button-outline"
                  disabled={isReviewing}
                  onClick={() => setReviewLine(null)}
                >
                  Hủy
                </button>
                <button
                  type="submit"
                  className="customer-button customer-button-dark"
                  disabled={isReviewing}
                >
                  {isReviewing ? 'Đang gửi...' : 'Gửi đánh giá'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Modal yêu cầu trả hàng (UC23) */}
      {returnOpen && (
        <div
          className="customer-modal-backdrop"
          role="dialog"
          aria-modal="true"
          aria-labelledby="return-modal-title"
          onClick={() => !isSubmittingReturn && setReturnOpen(false)}
        >
          <div className="customer-modal" onClick={(e) => e.stopPropagation()}>
            <div className="customer-modal-header">
              <h2 id="return-modal-title">Gửi yêu cầu trả hàng</h2>
              <button
                type="button"
                className="customer-modal-close"
                aria-label="Đóng"
                disabled={isSubmittingReturn}
                onClick={() => setReturnOpen(false)}
              >
                <X size={18} />
              </button>
            </div>
            {returnError && (
              <div className="customer-error-message customer-banner-inline" role="alert">
                <AlertCircle size={16} />
                <span>{returnError}</span>
              </div>
            )}
            <form className="customer-account-form" onSubmit={handleSubmitReturn}>
              <div className="customer-field">
                <label>Chọn sản phẩm &amp; số lượng muốn trả</label>
                <div className="customer-return-line-picker">
                  {order.items.map((line) => {
                    const maxReturnable = returnableByItemId[line.order_item_id] ?? 0;
                    const checked = (returnSelected[line.order_item_id] ?? 0) > 0;
                    return (
                      <div key={line.order_item_id} className="customer-return-line-row">
                        <label>
                          <input
                            type="checkbox"
                            disabled={maxReturnable <= 0}
                            checked={checked}
                            onChange={(e) =>
                              setReturnSelected((prev) => ({
                                ...prev,
                                [line.order_item_id]: e.target.checked ? 1 : 0,
                              }))
                            }
                          />
                          <span>
                            <strong>{line.product_name}</strong> ({line.sku})
                            <br />
                            <small style={{ color: '#6b7568' }}>
                              Đã mua: {line.quantity} · Còn có thể trả: {maxReturnable}
                            </small>
                          </span>
                        </label>
                        <input
                          type="number"
                          min={1}
                          max={Math.max(1, maxReturnable)}
                          disabled={!checked || maxReturnable <= 0}
                          value={checked ? returnSelected[line.order_item_id] : 0}
                          aria-label={`Số lượng trả cho ${line.product_name}`}
                          onChange={(e) => {
                            const val = Math.max(
                              1,
                              Math.min(maxReturnable, Number(e.target.value) || 1)
                            );
                            setReturnSelected((prev) => ({
                              ...prev,
                              [line.order_item_id]: val,
                            }));
                          }}
                        />
                      </div>
                    );
                  })}
                </div>
              </div>

              <div className="customer-field">
                <label htmlFor="return-reason">
                  Lý do trả hàng <span className="customer-required">*</span>
                </label>
                <textarea
                  id="return-reason"
                  rows={3}
                  maxLength={2000}
                  className="customer-textarea"
                  value={returnReason}
                  onChange={(e) => setReturnReason(e.target.value)}
                  placeholder="Mô tả rõ tình trạng sản phẩm hoặc lý do đổi trả..."
                />
              </div>

              <div className="customer-field">
                <label htmlFor="return-images">
                  Ảnh minh chứng (PNG/JPEG, tối đa {MAX_RETURN_IMAGES} ảnh, mỗi ảnh ≤ 2 MiB &amp; ≤ 8MP)
                </label>
                {returnImages.length < MAX_RETURN_IMAGES && (
                  <label
                    htmlFor="return-images"
                    className="customer-button customer-button-outline"
                    style={{ width: 'fit-content', cursor: 'pointer' }}
                  >
                    <ImagePlus size={16} />
                    <span>Chọn ảnh minh chứng ({returnImages.length}/{MAX_RETURN_IMAGES})</span>
                  </label>
                )}
                <input
                  id="return-images"
                  type="file"
                  accept="image/png,image/jpeg"
                  multiple
                  style={{ display: 'none' }}
                  onChange={(e) => void handlePickReturnImages(e)}
                />
                {returnImages.length > 0 && (
                  <div className="customer-evidence-grid">
                    {returnImages.map((img, idx) => (
                      <div key={`${img.name}-${idx}`} className="customer-evidence-item">
                        <img src={img.previewUrl} alt={img.name} />
                        <button
                          type="button"
                          className="customer-evidence-remove"
                          aria-label={`Xóa ảnh ${img.name}`}
                          onClick={() =>
                            setReturnImages((prev) => prev.filter((_, i) => i !== idx))
                          }
                        >
                          <X size={13} />
                        </button>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              <div className="customer-modal-actions">
                <button
                  type="button"
                  className="customer-button customer-button-outline"
                  disabled={isSubmittingReturn}
                  onClick={() => setReturnOpen(false)}
                >
                  Hủy
                </button>
                <button
                  type="submit"
                  className="customer-button customer-button-dark"
                  disabled={isSubmittingReturn}
                >
                  {isSubmittingReturn ? 'Đang gửi yêu cầu...' : 'Gửi yêu cầu trả hàng'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}

export function CustomerOrderDetailPage() {
  return (
    <CustomerAccountShell requireCustomerOnly>
      {({ handleSessionExpired }) => (
        <OrderDetailContent handleSessionExpired={handleSessionExpired} />
      )}
    </CustomerAccountShell>
  );
}
