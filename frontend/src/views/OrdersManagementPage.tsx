'use client';

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import Link from 'next/link';
import {
  AlertTriangle,
  Banknote,
  CheckCircle2,
  Eye,
  Loader2,
  Package,
  RefreshCw,
  Search,
  ShoppingBag,
  Truck,
  XCircle,
} from 'lucide-react';
import {
  cancelStaffOrder,
  confirmStaffOrder,
  createShipment,
  getStaffOrderDetail,
  listAllStaffOrders,
  listStaffOrders,
  prepareStaffOrder,
  updateShipment,
} from '../services/adminV3Api';
import {
  ORDER_STATUS_META,
  PAYMENT_METHOD_LABELS,
  PAYMENT_STATUS_META,
  SHIPPING_STATUS_META,
  ShippingStatus,
  StaffOrderDetail,
  StaffOrderSummary,
} from '../types/adminV3';
import { formatNumber, formatVND } from '../utils/format';
import {
  FieldError,
  formatDateTimeVN,
  ModalDialog,
  PageHeader,
  PaginationBar,
  StatCard,
  StatePanel,
  StatusPill,
  ToastBanner,
} from '../components/admin/AdminUiPrimitives';

const CANCELLABLE_ORDER_STATUSES = new Set([
  'PENDING_PAYMENT',
  'PENDING_CONFIRMATION',
  'CONFIRMED',
  'PREPARING',
]);

export function OrdersManagementPage() {
  const [orders, setOrders] = useState<StaffOrderSummary[]>([]);
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(15);
  const [statusFilter, setStatusFilter] = useState<string>('all');
  const [searchInput, setSearchInput] = useState('');
  const [debouncedQuery, setDebouncedQuery] = useState('');
  const [isLoading, setIsLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [toast, setToast] = useState<{
    tone: 'success' | 'error' | 'warning';
    message: string;
  } | null>(null);

  const [detailOrder, setDetailOrder] = useState<StaffOrderDetail | null>(null);
  const [loadedDetailId, setLoadedDetailId] = useState<number | null>(null);
  const [detailLoadError, setDetailLoadError] = useState<string | null>(null);
  const [isLoadingDetail, setIsLoadingDetail] = useState(false);
  const [detailError, setDetailError] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);

  const [carrierName, setCarrierName] = useState('');
  const [trackingNumber, setTrackingNumber] = useState('');
  const [shipmentFormErrors, setShipmentFormErrors] = useState<Record<string, string>>({});

  const [shipmentNote, setShipmentNote] = useState('');
  const [codCollected, setCodCollected] = useState(true);

  const [cancelOpen, setCancelOpen] = useState(false);
  const [cancelReason, setCancelReason] = useState('');

  useEffect(() => {
    const timer = setTimeout(() => {
      setDebouncedQuery(searchInput.trim().toLowerCase());
      setPage(1);
    }, 250);
    return () => clearTimeout(timer);
  }, [searchInput]);

  const hasClientFilter = statusFilter !== 'all' || Boolean(debouncedQuery);
  const listRequestRef = useRef(0);
  const detailRequestRef = useRef(0);

  const fetchOrders = useCallback(async () => {
    const request = ++listRequestRef.current;
    setIsLoading(true);
    setLoadError(null);

    if (!hasClientFilter) {
      const res = await listStaffOrders({ page, pageSize });
      if (request !== listRequestRef.current) return;
      if (res.ok) {
        if (page > 1 && res.data.items.length === 0 && res.data.total > 0) {
          setPage(Math.max(1, Math.ceil(res.data.total / pageSize)));
          setIsLoading(false);
          return;
        }
        setOrders(res.data.items);
        setTotal(res.data.total);
      } else {
        setOrders([]);
        setTotal(0);
        setLoadError(res.error.message);
      }
      setIsLoading(false);
      return;
    }

    const res = await listAllStaffOrders();
    if (request !== listRequestRef.current) return;
    if (!res.ok) {
      setOrders([]);
      setTotal(0);
      setLoadError(res.error.message);
      setIsLoading(false);
      return;
    }

    const filtered = res.data.filter((item) => {
      if (statusFilter === 'REFUND_PENDING') {
        if (item.paymentStatus !== 'REFUND_PENDING') return false;
      } else if (statusFilter !== 'all' && item.orderStatus !== statusFilter) {
        return false;
      }
      if (debouncedQuery) {
        const matchNumber = item.orderNumber.toLowerCase().includes(debouncedQuery);
        const matchId = String(item.orderId).includes(debouncedQuery);
        if (!matchNumber && !matchId) return false;
      }
      return true;
    });

    const maxPage = Math.max(1, Math.ceil(filtered.length / pageSize));
    const safePage = Math.min(page, maxPage);
    if (safePage !== page) {
      setPage(safePage);
    }
    const start = (safePage - 1) * pageSize;
    setOrders(filtered.slice(start, start + pageSize));
    setTotal(filtered.length);
    setIsLoading(false);
  }, [hasClientFilter, statusFilter, debouncedQuery, page, pageSize]);

  useEffect(() => {
    void fetchOrders();
  }, [fetchOrders]);

  const resetDetailForms = (order: StaffOrderDetail) => {
    setCarrierName('');
    setTrackingNumber('');
    setShipmentFormErrors({});
    setShipmentNote('');
    setCodCollected(
      order.paymentMethod === 'COD' &&
        order.paymentStatus !== 'PAID' &&
        order.totalAmount > 0
    );
    setCancelOpen(false);
    setCancelReason('');
  };

  const isDetailReady =
    !isLoadingDetail &&
    detailOrder !== null &&
    loadedDetailId === detailOrder.orderId;

  const closeDetailModal = () => {
    if (isSubmitting) return;
    detailRequestRef.current += 1;
    setIsLoadingDetail(false);
    setLoadedDetailId(null);
    setDetailLoadError(null);
    setDetailOrder(null);
    setCancelOpen(false);
    setCancelReason('');
    setDetailError(null);
  };

  const openDetailModal = async (order: StaffOrderSummary) => {
    const request = ++detailRequestRef.current;
    setLoadedDetailId(null);
    setDetailLoadError(null);
    setDetailError(null);
    setIsLoadingDetail(true);
    setDetailOrder({
      ...order,
      recipientName: '',
      recipientPhone: '',
      shippingAddress: '',
      cancelReason: null,
      couponId: null,
      items: [],
      shipment: null,
    });
    const res = await getStaffOrderDetail(order.orderId);
    if (request !== detailRequestRef.current) return;
    setIsLoadingDetail(false);
    if (res.ok) {
      setDetailOrder(res.data);
      setLoadedDetailId(res.data.orderId);
      setDetailLoadError(null);
      resetDetailForms(res.data);
    } else {
      setLoadedDetailId(null);
      setDetailLoadError(res.error.message);
    }
  };

  const reloadDetailAndList = async (
    orderId: number,
    refreshList = true,
    preserveForms = false
  ) => {
    const request = ++detailRequestRef.current;
    setIsLoadingDetail(true);
    setLoadedDetailId(null);
    setDetailLoadError(null);
    const detailRes = refreshList
      ? (await Promise.all([getStaffOrderDetail(orderId), fetchOrders()]))[0]
      : await getStaffOrderDetail(orderId);
    if (request !== detailRequestRef.current) return;
    setIsLoadingDetail(false);
    if (detailRes.ok) {
      setDetailOrder(detailRes.data);
      setLoadedDetailId(detailRes.data.orderId);
      setDetailLoadError(null);
      if (!preserveForms) {
        resetDetailForms(detailRes.data);
      } else {
        if (detailRes.data.orderStatus !== 'PREPARING' || detailRes.data.shipment) {
          setCarrierName('');
          setTrackingNumber('');
          setShipmentFormErrors({});
        }
        if (
          !['PENDING_CONFIRMATION', 'CONFIRMED', 'PREPARING'].includes(
            detailRes.data.orderStatus
          )
        ) {
          setCancelOpen(false);
          setCancelReason('');
        }
      }
    } else {
      setLoadedDetailId(null);
      setDetailLoadError(detailRes.error.message);
    }
  };

  const handleConfirmOrder = async () => {
    if (!detailOrder || isSubmitting || !isDetailReady) return;
    const targetOrderId = detailOrder.orderId;
    const actionRequest = ++detailRequestRef.current;
    setDetailError(null);
    setIsSubmitting(true);
    const res = await confirmStaffOrder(targetOrderId);
    setIsSubmitting(false);

    if (!res.ok) {
      if (actionRequest !== detailRequestRef.current) return;
      setDetailError(res.error.message);
      if (res.error.status === 409) await reloadDetailAndList(targetOrderId, true, true);
      return;
    }

    if (actionRequest === detailRequestRef.current) {
      setDetailOrder(res.data);
      setLoadedDetailId(res.data.orderId);
      setDetailLoadError(null);
      resetDetailForms(res.data);
    }
    setToast({
      tone: 'success',
      message: `Đã xác nhận đơn hàng ${res.data.orderNumber}.`,
    });
    void fetchOrders();
  };

  const handlePrepareOrder = async () => {
    if (!detailOrder || isSubmitting || !isDetailReady) return;
    const targetOrderId = detailOrder.orderId;
    const actionRequest = ++detailRequestRef.current;
    setDetailError(null);
    setIsSubmitting(true);
    const res = await prepareStaffOrder(targetOrderId);
    setIsSubmitting(false);

    if (!res.ok) {
      if (actionRequest !== detailRequestRef.current) return;
      setDetailError(res.error.message);
      if (res.error.status === 409) await reloadDetailAndList(targetOrderId, true, true);
      return;
    }

    if (actionRequest === detailRequestRef.current) {
      setDetailOrder(res.data);
      setLoadedDetailId(res.data.orderId);
      setDetailLoadError(null);
      resetDetailForms(res.data);
    }
    setToast({
      tone: 'success',
      message: `Đơn ${res.data.orderNumber} đã chuyển sang Đang chuẩn bị hàng.`,
    });
    void fetchOrders();
  };

  const handleCreateShipment = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!detailOrder || isSubmitting || !isDetailReady) return;
    setDetailError(null);

    const errors: Record<string, string> = {};
    if (!carrierName.trim()) {
      errors.carrierName = 'Vui lòng nhập tên đơn vị vận chuyển.';
    }
    if (!trackingNumber.trim()) {
      errors.trackingNumber = 'Vui lòng nhập mã vận đơn.';
    }
    setShipmentFormErrors(errors);
    if (Object.keys(errors).length > 0) return;

    const targetOrderId = detailOrder.orderId;
    const targetOrderNumber = detailOrder.orderNumber;
    const actionRequest = ++detailRequestRef.current;
    setIsSubmitting(true);
    const res = await createShipment({
      order_id: targetOrderId,
      carrier_name: carrierName,
      tracking_number: trackingNumber,
    });
    setIsSubmitting(false);

    if (!res.ok) {
      if (actionRequest !== detailRequestRef.current) return;
      setDetailError(res.error.message);
      if (res.error.status === 409) await reloadDetailAndList(targetOrderId, true, true);
      return;
    }

    setToast({
      tone: 'success',
      message: `Đã tạo vận đơn ${res.data.trackingNumber ?? ''} cho đơn ${targetOrderNumber}.`,
    });
    if (actionRequest !== detailRequestRef.current) {
      void fetchOrders();
      return;
    }
    await reloadDetailAndList(targetOrderId);
  };

  const handleUpdateShipment = async (
    nextStatus: Exclude<ShippingStatus, 'WAITING_PICKUP'>
  ) => {
    if (!detailOrder?.shipment || isSubmitting || !isDetailReady) return;
    setDetailError(null);

    const canCollectCod =
      nextStatus === 'DELIVERED' &&
      detailOrder.paymentMethod === 'COD' &&
      detailOrder.paymentStatus !== 'PAID' &&
      detailOrder.totalAmount > 0;

    const targetOrderId = detailOrder.orderId;
    const shipmentId = detailOrder.shipment.shipmentId;
    const actionRequest = ++detailRequestRef.current;
    setIsSubmitting(true);
    const res = await updateShipment(shipmentId, {
      shipping_status: nextStatus,
      cod_collected: canCollectCod ? codCollected : false,
      note: shipmentNote.trim() || undefined,
    });
    setIsSubmitting(false);

    if (!res.ok) {
      if (actionRequest !== detailRequestRef.current) return;
      setDetailError(res.error.message);
      if (res.error.status === 409) await reloadDetailAndList(targetOrderId, true, true);
      return;
    }

    const label = SHIPPING_STATUS_META[res.data.shippingStatus]?.label ?? res.data.shippingStatus;
    setToast({
      tone: 'success',
      message: `Đã cập nhật trạng thái giao hàng sang "${label}".`,
    });
    if (actionRequest !== detailRequestRef.current) {
      void fetchOrders();
      return;
    }
    await reloadDetailAndList(targetOrderId);
  };

  const handleCancelOrder = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!detailOrder || isSubmitting || !isDetailReady) return;
    if (!cancelReason.trim()) {
      setDetailError('Vui lòng nhập lý do hủy đơn hàng.');
      return;
    }
    const targetOrderId = detailOrder.orderId;
    const actionRequest = ++detailRequestRef.current;
    setDetailError(null);
    setIsSubmitting(true);
    const res = await cancelStaffOrder(targetOrderId, cancelReason);
    setIsSubmitting(false);

    if (!res.ok) {
      if (actionRequest !== detailRequestRef.current) return;
      setDetailError(res.error.message);
      if (res.error.status === 409) await reloadDetailAndList(targetOrderId, true, true);
      return;
    }

    if (actionRequest === detailRequestRef.current) {
      setDetailOrder(res.data);
      setLoadedDetailId(res.data.orderId);
      setDetailLoadError(null);
      resetDetailForms(res.data);
    }
    setToast({
      tone: res.data.paymentStatus === 'REFUND_PENDING' ? 'warning' : 'success',
      message:
        res.data.paymentStatus === 'REFUND_PENDING'
          ? `Đã hủy đơn ${res.data.orderNumber}. Đơn đã thanh toán trước nên cần xử lý hoàn tiền tại mục Trả hàng & Hoàn tiền.`
          : `Đã hủy đơn hàng ${res.data.orderNumber} và hoàn lại tồn giữ.`,
    });
    void fetchOrders();
  };

  const canCancelDetail = useMemo(() => {
    if (!detailOrder) return false;
    if (!CANCELLABLE_ORDER_STATUSES.has(detailOrder.orderStatus)) return false;
    if (
      detailOrder.shipment &&
      detailOrder.shipment.shippingStatus !== 'WAITING_PICKUP'
    ) {
      return false;
    }
    return true;
  }, [detailOrder]);

  const needConfirmCount = orders.filter(
    (o) => o.orderStatus === 'PENDING_CONFIRMATION' || o.orderStatus === 'CONFIRMED'
  ).length;
  const shippingCount = orders.filter((o) => o.orderStatus === 'SHIPPING').length;
  const refundPendingCount = orders.filter(
    (o) => o.paymentStatus === 'REFUND_PENDING'
  ).length;

  return (
    <div className="space-y-5">
      <PageHeader
        title="Quản lý Đơn bán & Giao hàng"
        description="Xác nhận đơn hàng thuộc chi nhánh, chuẩn bị hàng, lập vận đơn, cập nhật giao hàng, thu COD và xử lý hủy đơn."
        actions={
          <>
            <Link
              href="/returns"
              className="h-[36px] px-3.5 rounded-[8px] btn-glass text-[13px] font-medium inline-flex items-center gap-1.5"
            >
              <Banknote className="w-3.5 h-3.5" />
              <span>Trả hàng &amp; Hoàn tiền</span>
            </Link>
            <button
              type="button"
              onClick={() => void fetchOrders()}
              className="h-[36px] px-3.5 rounded-[8px] btn-glass text-[13px] font-medium inline-flex items-center gap-1.5 cursor-pointer"
            >
              <RefreshCw className="w-3.5 h-3.5" />
              <span>Làm mới</span>
            </button>
          </>
        }
      />

      {toast && (
        <ToastBanner
          tone={toast.tone}
          message={toast.message}
          onDismiss={() => setToast(null)}
        />
      )}

      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-3.5">
        <StatCard
          label="Tổng đơn hàng"
          value={total}
          hint="Theo bộ lọc hiện tại"
          icon={<ShoppingBag className="w-4 h-4" />}
        />
        <StatCard
          label="Chờ xác nhận / chuẩn bị"
          value={needConfirmCount}
          hint="Trên trang hiện tại"
          icon={<Package className="w-4 h-4" />}
          tone="amber"
        />
        <StatCard
          label="Đang giao hàng"
          value={shippingCount}
          hint="Trên trang hiện tại"
          icon={<Truck className="w-4 h-4" />}
          tone="blue"
        />
        <StatCard
          label="Đơn hủy cần hoàn tiền"
          value={refundPendingCount}
          hint="Trên trang hiện tại"
          icon={<Banknote className="w-4 h-4" />}
          tone={refundPendingCount > 0 ? 'red' : 'neutral'}
        />
      </div>

      <div className="polaris-card p-3.5 flex flex-col md:flex-row md:items-center gap-2.5">
        <div className="relative flex-1 min-w-0">
          <Search className="w-4 h-4 text-[#71717A] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input
            type="text"
            value={searchInput}
            maxLength={100}
            onChange={(e) => setSearchInput(e.target.value)}
            placeholder="Tìm theo mã đơn hàng..."
            className="w-full h-[36px] pl-9 pr-3 rounded-[8px] border border-[#E4E4E7] bg-white text-[13px] outline-none focus:border-[#18181B]"
          />
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <select
            value={statusFilter}
            onChange={(e) => {
              setStatusFilter(e.target.value);
              setPage(1);
            }}
            aria-label="Lọc theo trạng thái đơn"
            className="h-[36px] px-3 rounded-[8px] border border-[#E4E4E7] bg-white text-[13px] text-[#18181B] outline-none focus:border-[#18181B]"
          >
            <option value="all">Tất cả trạng thái</option>
            <option value="PENDING_PAYMENT">Chờ thanh toán</option>
            <option value="PENDING_CONFIRMATION">Chờ xác nhận</option>
            <option value="CONFIRMED">Đã xác nhận</option>
            <option value="PREPARING">Đang chuẩn bị hàng</option>
            <option value="SHIPPING">Đang giao hàng</option>
            <option value="COMPLETED">Hoàn thành</option>
            <option value="CANCELLED">Đã hủy</option>
            <option value="REFUND_PENDING">Đơn hủy cần hoàn tiền</option>
          </select>
        </div>
      </div>

      <div className="polaris-card overflow-hidden">
        {isLoading ? (
          <StatePanel
            kind="loading"
            title="Đang tải danh sách đơn bán hàng..."
            description="Vui lòng chờ trong giây lát."
          />
        ) : loadError ? (
          <StatePanel
            kind="error"
            title="Không tải được danh sách đơn hàng"
            description={loadError}
            onRetry={() => void fetchOrders()}
          />
        ) : orders.length === 0 ? (
          <StatePanel
            kind="empty"
            title="Chưa có đơn hàng nào phù hợp"
            description="Các đơn đặt tại chi nhánh được phân công sẽ hiển thị tại đây."
          />
        ) : (
          <>
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="border-b border-[#E4E4E7] bg-[#FAFAFA] text-[11.5px] font-semibold uppercase tracking-wider text-[#71717A]">
                    <th className="px-4 py-3">Mã đơn</th>
                    <th className="px-4 py-3">Trạng thái đơn</th>
                    <th className="px-4 py-3">Thanh toán</th>
                    <th className="px-4 py-3 text-right">Tổng tiền</th>
                    <th className="px-4 py-3">Thời điểm đặt</th>
                    <th className="px-4 py-3 text-right">Thao tác</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#E4E4E7] text-[13px]">
                  {orders.map((order) => {
                    const orderMeta =
                      ORDER_STATUS_META[order.orderStatus] ??
                      ORDER_STATUS_META.PENDING_CONFIRMATION;
                    const payMeta =
                      PAYMENT_STATUS_META[order.paymentStatus] ??
                      PAYMENT_STATUS_META.UNPAID;
                    return (
                      <tr key={order.orderId} className="hover:bg-[#FAFAFA]/80">
                        <td className="px-4 py-3">
                          <p className="font-mono font-bold text-[#09090B]">
                            {order.orderNumber}
                          </p>
                          <p className="text-[11.5px] text-[#71717A]">
                            Đơn #{order.orderId}
                          </p>
                        </td>
                        <td className="px-4 py-3">
                          <StatusPill
                            label={orderMeta.label}
                            bg={orderMeta.bg}
                            border={orderMeta.border}
                            text={orderMeta.text}
                          />
                        </td>
                        <td className="px-4 py-3">
                          <div className="flex flex-col items-start gap-1">
                            <StatusPill
                              label={payMeta.label}
                              bg={payMeta.bg}
                              border={payMeta.border}
                              text={payMeta.text}
                            />
                            <span className="text-[11.5px] text-[#71717A]">
                              {PAYMENT_METHOD_LABELS[order.paymentMethod] ?? order.paymentMethod}
                            </span>
                          </div>
                        </td>
                        <td className="px-4 py-3 text-right font-mono font-semibold tabular-nums text-[#09090B]">
                          {formatVND(order.totalAmount)}
                        </td>
                        <td className="px-4 py-3 text-[12.5px] text-[#52525B]">
                          {formatDateTimeVN(order.createdAt)}
                        </td>
                        <td className="px-4 py-3 text-right">
                          <div className="inline-flex items-center gap-1.5">
                            {order.paymentStatus === 'REFUND_PENDING' && (
                              <Link
                                href="/returns"
                                className="h-[30px] px-2.5 rounded-[7px] border border-[#F59E0B] bg-[#FFFBEB] text-[#B45309] text-[12px] font-semibold inline-flex items-center gap-1"
                              >
                                <Banknote className="w-3.5 h-3.5" />
                                <span>Hoàn tiền</span>
                              </Link>
                            )}
                            <button
                              type="button"
                              onClick={() => void openDetailModal(order)}
                              className="h-[30px] px-2.5 rounded-[7px] btn-glass text-[12px] font-medium inline-flex items-center gap-1 cursor-pointer"
                            >
                              <Eye className="w-3.5 h-3.5" />
                              <span>Xử lý</span>
                            </button>
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>

            <PaginationBar
              page={page}
              pageSize={pageSize}
              total={total}
              onPageChange={setPage}
              onPageSizeChange={(size) => {
                setPageSize(size);
                setPage(1);
              }}
            />
          </>
        )}
      </div>

      <ModalDialog
        open={detailOrder !== null}
        title={
          detailOrder ? `Chi tiết đơn hàng ${detailOrder.orderNumber}` : 'Chi tiết đơn hàng'
        }
        subtitle={
          detailOrder
            ? `Đơn #${detailOrder.orderId} · Chi nhánh #${detailOrder.branchId} · ${formatDateTimeVN(detailOrder.createdAt)}`
            : undefined
        }
        maxWidthClass="max-w-[820px]"
        onClose={closeDetailModal}
        footer={
          detailOrder && (
            <div className="flex flex-wrap items-center justify-between gap-2 w-full">
              <div>
                {canCancelDetail && !cancelOpen && (
                  <button
                    type="button"
                    disabled={isSubmitting || !isDetailReady}
                    onClick={() => {
                      if (!isDetailReady) return;
                      setCancelOpen(true);
                      setDetailError(null);
                    }}
                    className="h-[36px] px-3.5 rounded-[8px] border border-[#FECACA] bg-[#FEF2F2] hover:bg-[#FEE2E2] text-[#B91C1C] text-[13px] font-medium inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
                  >
                    <XCircle className="w-4 h-4" />
                    <span>Hủy đơn hàng</span>
                  </button>
                )}
              </div>

              <div className="flex flex-wrap items-center gap-2">
                {detailOrder.orderStatus === 'PENDING_CONFIRMATION' &&
                  (detailOrder.paymentMethod !== 'ONLINE_PAYMENT' ||
                    detailOrder.paymentStatus === 'PAID') && (
                    <button
                      type="button"
                      disabled={isSubmitting || !isDetailReady}
                      onClick={() => void handleConfirmOrder()}
                      className="h-[36px] px-4 rounded-[8px] btn-blue-glow text-[13px] font-semibold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
                    >
                      {isSubmitting && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                      <CheckCircle2 className="w-4 h-4" />
                      <span>Xác nhận đơn</span>
                    </button>
                  )}

                {detailOrder.orderStatus === 'CONFIRMED' && (
                  <button
                    type="button"
                    disabled={isSubmitting || !isDetailReady}
                    onClick={() => void handlePrepareOrder()}
                    className="h-[36px] px-4 rounded-[8px] btn-blue-glow text-[13px] font-semibold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
                  >
                    {isSubmitting && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                    <Package className="w-4 h-4" />
                    <span>Chuẩn bị hàng</span>
                  </button>
                )}

                <button
                  type="button"
                  disabled={isSubmitting}
                  onClick={closeDetailModal}
                  className="h-[36px] px-4 rounded-[8px] btn-glass text-[13px] font-medium cursor-pointer"
                >
                  Đóng
                </button>
              </div>
            </div>
          )
        }
      >
        {detailOrder && (
          <div className="space-y-4">
            {isLoadingDetail && (
              <div className="flex items-center gap-2 text-[12.5px] text-[#71717A]">
                <Loader2 className="w-4 h-4 animate-spin" />
                <span>Đang tải chi tiết đơn hàng...</span>
              </div>
            )}

            {detailLoadError && (
              <ToastBanner
                tone="error"
                message={detailLoadError}
                onDismiss={() => setDetailLoadError(null)}
              />
            )}

            {!isLoadingDetail && !isDetailReady && (
              <div className="flex flex-wrap items-center justify-between gap-2 p-3 rounded-[8px] bg-[#FFFBEB] border border-[#FDE68A] text-[12.5px] text-[#92400E]">
                <span>
                  Chưa tải được chi tiết mới nhất của đơn hàng. Các thao tác xử lý đang tạm khóa cho đến khi tải lại thành công.
                </span>
                <button
                  type="button"
                  disabled={isSubmitting}
                  onClick={() => void reloadDetailAndList(detailOrder.orderId, false)}
                  className="h-[30px] px-3 rounded-[7px] border border-[#F59E0B] bg-white hover:bg-[#FEF3C7] text-[#92400E] text-[12px] font-semibold inline-flex items-center gap-1.5 cursor-pointer shrink-0"
                >
                  <RefreshCw className="w-3.5 h-3.5" />
                  <span>Tải lại chi tiết</span>
                </button>
              </div>
            )}

            {detailError && (
              <ToastBanner
                tone="error"
                message={detailError}
                onDismiss={() => setDetailError(null)}
              />
            )}

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 p-3.5 rounded-[10px] bg-[#FAFAFA] border border-[#E4E4E7] text-[12.5px]">
              <div>
                <p className="text-[#71717A] mb-1">Trạng thái đơn</p>
                <StatusPill
                  label={
                    (
                      ORDER_STATUS_META[detailOrder.orderStatus] ??
                      ORDER_STATUS_META.PENDING_CONFIRMATION
                    ).label
                  }
                  bg={
                    (
                      ORDER_STATUS_META[detailOrder.orderStatus] ??
                      ORDER_STATUS_META.PENDING_CONFIRMATION
                    ).bg
                  }
                  border={
                    (
                      ORDER_STATUS_META[detailOrder.orderStatus] ??
                      ORDER_STATUS_META.PENDING_CONFIRMATION
                    ).border
                  }
                  text={
                    (
                      ORDER_STATUS_META[detailOrder.orderStatus] ??
                      ORDER_STATUS_META.PENDING_CONFIRMATION
                    ).text
                  }
                />
              </div>

              <div>
                <p className="text-[#71717A] mb-1">Thanh toán</p>
                <div className="flex flex-col items-start gap-1">
                  <StatusPill
                    label={
                      (
                        PAYMENT_STATUS_META[detailOrder.paymentStatus] ??
                        PAYMENT_STATUS_META.UNPAID
                      ).label
                    }
                    bg={
                      (
                        PAYMENT_STATUS_META[detailOrder.paymentStatus] ??
                        PAYMENT_STATUS_META.UNPAID
                      ).bg
                    }
                    border={
                      (
                        PAYMENT_STATUS_META[detailOrder.paymentStatus] ??
                        PAYMENT_STATUS_META.UNPAID
                      ).border
                    }
                    text={
                      (
                        PAYMENT_STATUS_META[detailOrder.paymentStatus] ??
                        PAYMENT_STATUS_META.UNPAID
                      ).text
                    }
                  />
                  <span className="text-[11.5px] text-[#52525B]">
                    {PAYMENT_METHOD_LABELS[detailOrder.paymentMethod] ?? detailOrder.paymentMethod}
                  </span>
                </div>
              </div>

              <div>
                <p className="text-[#71717A] mb-1">Giao hàng</p>
                {detailOrder.shipment ? (
                  <div className="flex flex-col items-start gap-1">
                    <StatusPill
                      label={
                        (
                          SHIPPING_STATUS_META[detailOrder.shipment.shippingStatus] ??
                          SHIPPING_STATUS_META.WAITING_PICKUP
                        ).label
                      }
                      bg={
                        (
                          SHIPPING_STATUS_META[detailOrder.shipment.shippingStatus] ??
                          SHIPPING_STATUS_META.WAITING_PICKUP
                        ).bg
                      }
                      border={
                        (
                          SHIPPING_STATUS_META[detailOrder.shipment.shippingStatus] ??
                          SHIPPING_STATUS_META.WAITING_PICKUP
                        ).border
                      }
                      text={
                        (
                          SHIPPING_STATUS_META[detailOrder.shipment.shippingStatus] ??
                          SHIPPING_STATUS_META.WAITING_PICKUP
                        ).text
                      }
                    />
                    <span className="text-[11.5px] text-[#52525B]">
                      {detailOrder.shipment.carrierName} ·{' '}
                      <strong className="font-mono">{detailOrder.shipment.trackingNumber}</strong>
                    </span>
                  </div>
                ) : (
                  <span className="text-[#71717A]">Chưa lập vận đơn</span>
                )}
              </div>
            </div>

            {detailOrder.orderStatus === 'PENDING_PAYMENT' && (
              <div className="p-3 rounded-[8px] bg-[#FFFBEB] border border-[#FDE68A] text-[12.5px] text-[#92400E] flex items-center gap-2">
                <AlertTriangle className="w-4 h-4 shrink-0" />
                <span>
                  Đơn thanh toán trực tuyến chưa hoàn tất thanh toán. Chỉ có thể xác nhận sau khi trạng thái thanh toán chuyển sang Đã thanh toán.
                </span>
              </div>
            )}

            {detailOrder.orderStatus === 'CANCELLED' &&
              detailOrder.paymentStatus === 'REFUND_PENDING' && (
                <div className="p-3 rounded-[8px] bg-[#FFFBEB] border border-[#F59E0B] text-[12.5px] text-[#92400E] flex flex-wrap items-center justify-between gap-2">
                  <span>
                    Đơn đã thanh toán trước khi hủy và đang chờ hoàn tiền.
                  </span>
                  <Link
                    href="/returns"
                    className="h-[30px] px-3 rounded-[7px] bg-[#B45309] hover:bg-[#92400E] text-white text-[12px] font-semibold inline-flex items-center gap-1.5"
                  >
                    <Banknote className="w-3.5 h-3.5" />
                    <span>Mở màn hình hoàn tiền</span>
                  </Link>
                </div>
              )}

            <div className="p-3.5 rounded-[10px] border border-[#E4E4E7] text-[12.5px] space-y-1">
              <p className="font-semibold text-[#09090B]">Thông tin người nhận</p>
              <p className="text-[#18181B]">
                {detailOrder.recipientName || '—'} ·{' '}
                <span className="font-mono">{detailOrder.recipientPhone || '—'}</span>
              </p>
              <p className="text-[#52525B]">{detailOrder.shippingAddress || '—'}</p>
              {detailOrder.cancelReason && (
                <p className="text-[#B91C1C] pt-1.5">
                  Lý do hủy: <strong>{detailOrder.cancelReason}</strong>
                </p>
              )}
            </div>

            {cancelOpen && canCancelDetail && (
              <form
                onSubmit={handleCancelOrder}
                className="p-3.5 rounded-[10px] border border-[#FECACA] bg-[#FEF2F2]/60 space-y-2.5"
              >
                <label className="block text-[12.5px] font-semibold text-[#991B1B]">
                  Lý do hủy đơn hàng <span className="text-[#DC2626]">*</span>
                </label>
                <textarea
                  rows={2}
                  maxLength={500}
                  value={cancelReason}
                  onChange={(e) => setCancelReason(e.target.value)}
                  placeholder="Nhập lý do hủy đơn (tối đa 500 ký tự)..."
                  className="w-full p-2.5 rounded-[8px] border border-[#FECACA] bg-white text-[13px] outline-none focus:border-[#DC2626]"
                />
                <div className="flex items-center justify-end gap-2">
                  <button
                    type="button"
                    disabled={isSubmitting}
                    onClick={() => setCancelOpen(false)}
                    className="h-[32px] px-3 rounded-[7px] btn-glass text-[12.5px] font-medium cursor-pointer"
                  >
                    Đóng
                  </button>
                  <button
                    type="submit"
                    disabled={isSubmitting || !isDetailReady}
                    className="h-[32px] px-3.5 rounded-[7px] bg-[#DC2626] hover:bg-[#B91C1C] text-white text-[12.5px] font-semibold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
                  >
                    {isSubmitting && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                    <span>Xác nhận hủy đơn</span>
                  </button>
                </div>
              </form>
            )}

            {detailOrder.orderStatus === 'PREPARING' && !detailOrder.shipment && (
              <form
                onSubmit={handleCreateShipment}
                className="p-3.5 rounded-[10px] border border-[#BFDBFE] bg-[#EFF6FF]/60 space-y-3"
              >
                <p className="text-[13px] font-bold text-[#1E3A8A]">Lập vận đơn giao hàng</p>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block text-[12px] font-semibold text-[#18181B] mb-1">
                      Đơn vị vận chuyển <span className="text-[#DC2626]">*</span>
                    </label>
                    <input
                      type="text"
                      maxLength={100}
                      value={carrierName}
                      onChange={(e) => {
                        setCarrierName(e.target.value);
                        setShipmentFormErrors((f) => ({ ...f, carrierName: '' }));
                      }}
                      placeholder="VD: Giao Hàng Nhanh, Viettel Post..."
                      className="w-full h-[36px] px-3 rounded-[8px] border border-[#E4E4E7] bg-white text-[13px] outline-none focus:border-[#18181B]"
                    />
                    <FieldError message={shipmentFormErrors.carrierName} />
                  </div>
                  <div>
                    <label className="block text-[12px] font-semibold text-[#18181B] mb-1">
                      Mã vận đơn <span className="text-[#DC2626]">*</span>
                    </label>
                    <input
                      type="text"
                      maxLength={100}
                      value={trackingNumber}
                      onChange={(e) => {
                        setTrackingNumber(e.target.value);
                        setShipmentFormErrors((f) => ({ ...f, trackingNumber: '' }));
                      }}
                      placeholder="VD: GHN-20261231-001"
                      className="w-full h-[36px] px-3 rounded-[8px] border border-[#E4E4E7] bg-white text-[13px] font-mono outline-none focus:border-[#18181B]"
                    />
                    <FieldError message={shipmentFormErrors.trackingNumber} />
                  </div>
                </div>
                <div className="flex justify-end">
                  <button
                    type="submit"
                    disabled={isSubmitting || !isDetailReady}
                    className="h-[34px] px-4 rounded-[8px] btn-blue-glow text-[12.5px] font-semibold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
                  >
                    {isSubmitting && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                    <Truck className="w-4 h-4" />
                    <span>Tạo vận đơn</span>
                  </button>
                </div>
              </form>
            )}

            {detailOrder.shipment &&
              detailOrder.orderStatus !== 'CANCELLED' &&
              detailOrder.shipment.shippingStatus !== 'DELIVERED' && (
                <div className="p-3.5 rounded-[10px] border border-[#E4E4E7] bg-[#FAFAFA] space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <p className="text-[13px] font-bold text-[#09090B]">
                      Cập nhật tiến độ giao hàng
                    </p>
                    <span className="text-[12px] text-[#52525B]">
                      {detailOrder.shipment.carrierName} ·{' '}
                      <strong className="font-mono">{detailOrder.shipment.trackingNumber}</strong>
                    </span>
                  </div>

                  <div>
                    <label className="block text-[12px] font-semibold text-[#18181B] mb-1">
                      Ghi chú giao hàng (tùy chọn)
                    </label>
                    <input
                      type="text"
                      maxLength={500}
                      value={shipmentNote}
                      onChange={(e) => setShipmentNote(e.target.value)}
                      placeholder="VD: Đã bàn giao shipper, khách hẹn giao lại buổi chiều..."
                      className="w-full h-[36px] px-3 rounded-[8px] border border-[#E4E4E7] bg-white text-[13px] outline-none focus:border-[#18181B]"
                    />
                  </div>

                  {detailOrder.shipment.shippingStatus === 'IN_TRANSIT' &&
                    detailOrder.paymentMethod === 'COD' &&
                    detailOrder.paymentStatus !== 'PAID' &&
                    detailOrder.totalAmount > 0 && (
                      <label className="flex items-center gap-2 text-[12.5px] text-[#18181B] cursor-pointer">
                        <input
                          type="checkbox"
                          checked={codCollected}
                          onChange={(e) => setCodCollected(e.target.checked)}
                          className="accent-[#18181B]"
                        />
                        <span>
                          Đã thu đủ tiền COD ({formatVND(detailOrder.totalAmount)}) khi giao thành công
                        </span>
                      </label>
                    )}

                  <div className="flex flex-wrap items-center justify-end gap-2">
                    {detailOrder.shipment.shippingStatus === 'WAITING_PICKUP' && (
                      <button
                        type="button"
                        disabled={isSubmitting || !isDetailReady}
                        onClick={() => void handleUpdateShipment('HANDED_TO_CARRIER')}
                        className="h-[34px] px-4 rounded-[8px] btn-blue-glow text-[12.5px] font-semibold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
                      >
                        {isSubmitting && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                        <Truck className="w-4 h-4" />
                        <span>Bàn giao đơn vị vận chuyển</span>
                      </button>
                    )}

                    {detailOrder.shipment.shippingStatus === 'HANDED_TO_CARRIER' && (
                      <button
                        type="button"
                        disabled={isSubmitting || !isDetailReady}
                        onClick={() => void handleUpdateShipment('IN_TRANSIT')}
                        className="h-[34px] px-4 rounded-[8px] btn-blue-glow text-[12.5px] font-semibold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
                      >
                        {isSubmitting && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                        <Truck className="w-4 h-4" />
                        <span>Chuyển Đang giao hàng</span>
                      </button>
                    )}

                    {detailOrder.shipment.shippingStatus === 'IN_TRANSIT' && (
                      <>
                        <button
                          type="button"
                          disabled={isSubmitting || !isDetailReady}
                          onClick={() => void handleUpdateShipment('DELIVERY_FAILED')}
                          className="h-[34px] px-3.5 rounded-[8px] border border-[#FECACA] bg-[#FEF2F2] hover:bg-[#FEE2E2] text-[#B91C1C] text-[12.5px] font-medium inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
                        >
                          <XCircle className="w-4 h-4" />
                          <span>Giao thất bại</span>
                        </button>
                        <button
                          type="button"
                          disabled={isSubmitting || !isDetailReady}
                          onClick={() => void handleUpdateShipment('DELIVERED')}
                          className="h-[34px] px-4 rounded-[8px] btn-blue-glow text-[12.5px] font-semibold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
                        >
                          {isSubmitting && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                          <CheckCircle2 className="w-4 h-4" />
                          <span>Giao thành công</span>
                        </button>
                      </>
                    )}

                    {detailOrder.shipment.shippingStatus === 'DELIVERY_FAILED' && (
                      <button
                        type="button"
                        disabled={isSubmitting || !isDetailReady}
                        onClick={() => void handleUpdateShipment('IN_TRANSIT')}
                        className="h-[34px] px-4 rounded-[8px] btn-blue-glow text-[12.5px] font-semibold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
                      >
                        {isSubmitting && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                        <RefreshCw className="w-4 h-4" />
                        <span>Giao lại</span>
                      </button>
                    )}
                  </div>
                </div>
              )}

            <div className="rounded-[8px] border border-[#E4E4E7] overflow-hidden">
              <table className="w-full text-left border-collapse text-[12.5px]">
                <thead>
                  <tr className="bg-[#FAFAFA] border-b border-[#E4E4E7] text-[#71717A]">
                    <th className="px-3 py-2">Sản phẩm / SKU</th>
                    <th className="px-3 py-2 text-right">SL</th>
                    <th className="px-3 py-2 text-right">Đơn giá</th>
                    <th className="px-3 py-2 text-right">Thành tiền</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#E4E4E7]">
                  {detailOrder.items.map((line) => (
                    <tr key={line.orderItemId}>
                      <td className="px-3 py-2">
                        <p className="font-medium text-[#09090B]">{line.productName}</p>
                        <p className="text-[11.5px] font-mono text-[#71717A]">{line.sku}</p>
                      </td>
                      <td className="px-3 py-2 text-right font-mono tabular-nums">
                        {formatNumber(line.quantity)}
                      </td>
                      <td className="px-3 py-2 text-right font-mono tabular-nums">
                        {formatVND(line.unitPrice)}
                      </td>
                      <td className="px-3 py-2 text-right font-mono font-semibold tabular-nums text-[#09090B]">
                        {formatVND(line.lineTotal)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>

              <div className="px-3.5 py-2.5 bg-[#FAFAFA] border-t border-[#E4E4E7] text-[12.5px] space-y-1">
                <div className="flex justify-between text-[#52525B]">
                  <span>Tạm tính tiền hàng</span>
                  <span className="font-mono tabular-nums">{formatVND(detailOrder.subtotalAmount)}</span>
                </div>
                {detailOrder.discountAmount > 0 && (
                  <div className="flex justify-between text-[#15803D]">
                    <span>Giảm giá</span>
                    <span className="font-mono tabular-nums">
                      -{formatVND(detailOrder.discountAmount)}
                    </span>
                  </div>
                )}
                <div className="flex justify-between text-[#52525B]">
                  <span>Phí vận chuyển</span>
                  <span className="font-mono tabular-nums">{formatVND(detailOrder.shippingFee)}</span>
                </div>
                <div className="flex justify-between text-[13.5px] font-bold text-[#09090B] pt-1 border-t border-[#E4E4E7]">
                  <span>Tổng thanh toán</span>
                  <span className="font-mono tabular-nums">{formatVND(detailOrder.totalAmount)}</span>
                </div>
              </div>
            </div>
          </div>
        )}
      </ModalDialog>
    </div>
  );
}
