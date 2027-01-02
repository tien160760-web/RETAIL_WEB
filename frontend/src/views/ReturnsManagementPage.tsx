'use client';

import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  AlertTriangle,
  Banknote,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Eye,
  ImageIcon,
  Loader2,
  PackageCheck,
  RefreshCw,
  RotateCcw,
  XCircle,
} from 'lucide-react';
import {
  getStaffReturnDetail,
  listStaffReturns,
  receiveStaffReturn,
  refundStaffReturn,
  reviewStaffReturn,
} from '../services/adminV3Api';
import {
  CancelledOrderRefundItem,
  ITEM_CONDITION_LABELS,
  REFUND_STATUS_META,
  RETURN_STATUS_META,
  ReturnStatus,
  StaffReturnItem,
} from '../types/adminV3';
import { formatNumber, formatVND } from '../utils/format';
import {
  formatDateTimeVN,
  ModalDialog,
  PageHeader,
  StatCard,
  StatePanel,
  StatusPill,
  ToastBanner,
} from '../components/admin/AdminUiPrimitives';

const PAGE_LIMIT = 20;

interface ReceiveInputRow {
  receivedQty: string;
  restockQty: string;
}

export function ReturnsManagementPage() {
  const [activeTab, setActiveTab] = useState<'returns' | 'cancellations'>('returns');
  const [statusFilter, setStatusFilter] = useState<string>('all');
  const [offset, setOffset] = useState(0);

  const [returns, setReturns] = useState<StaffReturnItem[]>([]);
  const [cancellations, setCancellations] = useState<CancelledOrderRefundItem[]>([]);
  const [windowDays, setWindowDays] = useState<number | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [toast, setToast] = useState<{
    tone: 'success' | 'error' | 'warning';
    message: string;
  } | null>(null);

  const [detailReturn, setDetailReturn] = useState<StaffReturnItem | null>(null);
  const [loadedDetailId, setLoadedDetailId] = useState<number | null>(null);
  const [detailLoadError, setDetailLoadError] = useState<string | null>(null);
  const [isLoadingDetail, setIsLoadingDetail] = useState(false);
  const [previewImage, setPreviewImage] = useState<string | null>(null);

  const [rejectOpen, setRejectOpen] = useState(false);
  const [rejectReason, setRejectReason] = useState('');
  const [actionError, setActionError] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);

  const [receiveInputs, setReceiveInputs] = useState<Record<number, ReceiveInputRow>>({});
  const [simulateRefundFailure, setSimulateRefundFailure] = useState(false);
  const [refundingOrderId, setRefundingOrderId] = useState<number | null>(null);
  const [simulateCancelFailure, setSimulateCancelFailure] = useState(false);

  const queueRequestRef = useRef(0);
  const detailRequestRef = useRef(0);

  const fetchQueue = useCallback(async () => {
    const request = ++queueRequestRef.current;
    setIsLoading(true);
    setLoadError(null);
    const res = await listStaffReturns({
      status: statusFilter,
      offset,
    });
    if (request !== queueRequestRef.current) return;
    if (res.ok) {
      setReturns(res.data.items);
      setCancellations(res.data.cancellations);
      setWindowDays(res.data.windowDays);
    } else {
      setReturns([]);
      setCancellations([]);
      setLoadError(res.error.message);
    }
    setIsLoading(false);
  }, [statusFilter, offset]);

  useEffect(() => {
    void fetchQueue();
  }, [fetchQueue]);

  const initReceiveInputs = (record: StaffReturnItem) => {
    const map: Record<number, ReceiveInputRow> = {};
    record.items.forEach((it) => {
      map[it.orderItemId] = {
        receivedQty: String(it.requestedQty),
        restockQty: String(it.requestedQty),
      };
    });
    setReceiveInputs(map);
  };

  const isDetailReady =
    !isLoadingDetail &&
    detailReturn !== null &&
    loadedDetailId === detailReturn.returnId;

  const closeDetailModal = () => {
    if (isSubmitting) return;
    detailRequestRef.current += 1;
    setIsLoadingDetail(false);
    setLoadedDetailId(null);
    setDetailLoadError(null);
    setDetailReturn(null);
    setRejectOpen(false);
    setRejectReason('');
    setActionError(null);
  };

  const openDetailModal = async (item: StaffReturnItem) => {
    const request = ++detailRequestRef.current;
    setLoadedDetailId(null);
    setDetailLoadError(null);
    setDetailReturn(item);
    setRejectOpen(false);
    setRejectReason('');
    setActionError(null);
    setSimulateRefundFailure(false);
    initReceiveInputs(item);
    setIsLoadingDetail(true);
    const res = await getStaffReturnDetail(item.returnId);
    if (request !== detailRequestRef.current) return;
    setIsLoadingDetail(false);
    if (res.ok) {
      setDetailReturn(res.data);
      setLoadedDetailId(res.data.returnId);
      setDetailLoadError(null);
      initReceiveInputs(res.data);
    } else {
      setLoadedDetailId(null);
      setDetailLoadError(res.error.message);
    }
  };

  const reloadDetail = async (returnId: number, refreshQueue = true) => {
    const request = ++detailRequestRef.current;
    setIsLoadingDetail(true);
    setLoadedDetailId(null);
    setDetailLoadError(null);
    const detailRes = refreshQueue
      ? (await Promise.all([getStaffReturnDetail(returnId), fetchQueue()]))[0]
      : await getStaffReturnDetail(returnId);
    if (request !== detailRequestRef.current) return;
    setIsLoadingDetail(false);
    if (detailRes.ok) {
      setDetailReturn(detailRes.data);
      setLoadedDetailId(detailRes.data.returnId);
      setDetailLoadError(null);
      initReceiveInputs(detailRes.data);
    } else {
      setLoadedDetailId(null);
      setDetailLoadError(detailRes.error.message);
    }
  };

  const handleReview = async (decision: 'APPROVED' | 'REJECTED') => {
    if (!detailReturn || isSubmitting || !isDetailReady) return;
    if (decision === 'REJECTED' && !rejectReason.trim()) {
      setActionError('Vui lòng nhập lý do từ chối yêu cầu trả hàng.');
      return;
    }
    const targetReturnId = detailReturn.returnId;
    const targetReturnNumber = detailReturn.returnNumber;
    const actionRequest = ++detailRequestRef.current;
    setActionError(null);
    setIsSubmitting(true);
    const res = await reviewStaffReturn(
      targetReturnId,
      decision,
      decision === 'REJECTED' ? rejectReason.trim() : undefined
    );
    setIsSubmitting(false);

    if (!res.ok) {
      if (actionRequest !== detailRequestRef.current) return;
      setActionError(res.error.message);
      if (res.error.status === 409) {
        await reloadDetail(targetReturnId);
      }
      return;
    }

    setToast({
      tone: 'success',
      message:
        decision === 'APPROVED'
          ? `Đã chấp thuận yêu cầu ${targetReturnNumber}. Vui lòng kiểm nhận hàng trả về.`
          : `Đã từ chối yêu cầu ${targetReturnNumber}.`,
    });
    if (actionRequest !== detailRequestRef.current) {
      void fetchQueue();
      return;
    }
    setRejectOpen(false);
    setDetailReturn((prev) =>
      prev
        ? {
            ...res.data,
            evidenceImages: res.data.evidenceImages ?? prev.evidenceImages,
          }
        : prev
    );
    await reloadDetail(targetReturnId);
  };

  const handleReceiveSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!detailReturn || isSubmitting || !isDetailReady) return;
    setActionError(null);

    const payloadItems: Array<{
      order_item_id: number;
      received_qty: number;
      restock_qty: number;
    }> = [];
    let totalReceived = 0;

    for (const line of detailReturn.items) {
      const input = receiveInputs[line.orderItemId] ?? {
        receivedQty: '0',
        restockQty: '0',
      };
      const rec = Number(input.receivedQty.trim());
      const restock = Number(input.restockQty.trim());

      if (
        input.receivedQty.trim() === '' ||
        !Number.isInteger(rec) ||
        rec < 0 ||
        rec > line.requestedQty
      ) {
        setActionError(
          `Dòng #${line.orderItemId}: số lượng thực nhận phải từ 0 đến ${line.requestedQty}.`
        );
        return;
      }
      if (
        input.restockQty.trim() === '' ||
        !Number.isInteger(restock) ||
        restock < 0 ||
        restock > rec
      ) {
        setActionError(
          `Dòng #${line.orderItemId}: số lượng nhập lại kho phải từ 0 đến số thực nhận (${rec}).`
        );
        return;
      }
      totalReceived += rec;
      payloadItems.push({
        order_item_id: line.orderItemId,
        received_qty: rec,
        restock_qty: restock,
      });
    }

    if (totalReceived <= 0) {
      setActionError('Cần ghi nhận thực nhận ít nhất 1 sản phẩm trước khi hoàn tất nhận hàng.');
      return;
    }

    const targetReturnId = detailReturn.returnId;
    const targetReturnNumber = detailReturn.returnNumber;
    const actionRequest = ++detailRequestRef.current;
    setIsSubmitting(true);
    const res = await receiveStaffReturn(targetReturnId, payloadItems);
    setIsSubmitting(false);

    if (!res.ok) {
      if (actionRequest !== detailRequestRef.current) return;
      setActionError(res.error.message);
      if (res.error.status === 409) {
        await reloadDetail(targetReturnId);
      }
      return;
    }

    setToast({
      tone: 'success',
      message: `Đã nhận hàng trả cho phiếu ${targetReturnNumber}. Chỉ số lượng đủ điều kiện được cộng lại tồn kho.`,
    });
    if (actionRequest !== detailRequestRef.current) {
      void fetchQueue();
      return;
    }
    await reloadDetail(targetReturnId);
  };

  const handleRefundReturn = async () => {
    if (!detailReturn || isSubmitting || !isDetailReady) return;
    const targetReturnId = detailReturn.returnId;
    const targetReturnNumber = detailReturn.returnNumber;
    const actionRequest = ++detailRequestRef.current;
    setActionError(null);
    setIsSubmitting(true);
    const res = await refundStaffReturn(targetReturnId, {
      simulateFailure: simulateRefundFailure,
    });
    setIsSubmitting(false);

    if (!res.ok) {
      if (actionRequest !== detailRequestRef.current) return;
      setActionError(res.error.message);
      await reloadDetail(targetReturnId);
      return;
    }

    if (res.data.status === 'FAILED') {
      setToast({
        tone: 'warning',
        message: `Hoàn tiền cho phiếu ${targetReturnNumber} thất bại. Bạn có thể bỏ chọn mô phỏng lỗi và bấm Thử lại hoàn tiền.`,
      });
    } else {
      setToast({
        tone: 'success',
        message: `Đã hoàn tiền ${formatVND(res.data.amount)} cho phiếu ${targetReturnNumber}.`,
      });
    }
    if (actionRequest !== detailRequestRef.current) {
      void fetchQueue();
      return;
    }
    await reloadDetail(targetReturnId);
  };

  const handleRefundCancelledOrder = async (orderId: number) => {
    if (refundingOrderId !== null) return;
    setRefundingOrderId(orderId);
    const res = await refundStaffReturn(orderId, {
      cancelled: true,
      simulateFailure: simulateCancelFailure,
    });
    setRefundingOrderId(null);

    if (!res.ok) {
      setToast({ tone: 'error', message: res.error.message });
      if (res.error.status === 409) {
        void fetchQueue();
      }
      return;
    }

    if (res.data.status === 'FAILED') {
      setToast({
        tone: 'warning',
        message: `Hoàn tiền đơn hủy #${orderId} thất bại. Bạn có thể thử lại.`,
      });
    } else {
      setToast({
        tone: 'success',
        message: `Đã hoàn tiền ${formatVND(res.data.amount)} cho đơn hủy #${orderId}.`,
      });
    }
    void fetchQueue();
  };

  const pendingReviewCount = returns.filter((r) => r.status === 'REQUESTED').length;
  const pendingCancelRefundCount = cancellations.filter(
    (c) => !c.refund || c.refund.status !== 'COMPLETED'
  ).length;
  const currentPageNumber = Math.floor(offset / PAGE_LIMIT) + 1;
  const hasNextPage =
    activeTab === 'returns'
      ? returns.length >= PAGE_LIMIT
      : cancellations.length >= PAGE_LIMIT;

  return (
    <div className="space-y-5">
      <PageHeader
        title="Xử lý trả hàng & Hoàn tiền"
        description="Duyệt yêu cầu trả hàng, kiểm nhận thực tế, phân loại hàng nhập lại kho và xử lý hoàn tiền cho đơn trả hoặc đơn đã hủy."
        actions={
          <button
            type="button"
            onClick={() => void fetchQueue()}
            className="h-[36px] px-3.5 rounded-[8px] btn-glass text-[13px] font-medium inline-flex items-center gap-1.5 cursor-pointer"
          >
            <RefreshCw className="w-3.5 h-3.5" />
            <span>Làm mới</span>
          </button>
        }
      />

      {toast && (
        <ToastBanner
          tone={toast.tone}
          message={toast.message}
          onDismiss={() => setToast(null)}
        />
      )}

      {windowDays === null && !isLoading && !loadError && (
        <div
          role="status"
          className="p-3 rounded-[10px] bg-[#FFFBEB] border border-[#FDE68A] text-[12.5px] text-[#92400E] flex items-center gap-2"
        >
          <AlertTriangle className="w-4 h-4 shrink-0" />
          <span>
            Chưa cấu hình thời hạn trả hàng. Các phiếu đã gửi vẫn có thể xử lý bình thường.
          </span>
        </div>
      )}

      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3.5">
        <StatCard
          label="Phiếu trả hàng (trang này)"
          value={returns.length}
          hint={
            windowDays != null
              ? `Chính sách đổi trả: ${windowDays} ngày`
              : 'Thuộc chi nhánh được phân công'
          }
          icon={<RotateCcw className="w-4 h-4" />}
        />
        <StatCard
          label="Chờ duyệt yêu cầu"
          value={pendingReviewCount}
          hint="Cần kiểm tra lý do & ảnh minh chứng"
          icon={<PackageCheck className="w-4 h-4" />}
          tone="amber"
        />
        <StatCard
          label="Đơn hủy chờ hoàn tiền"
          value={pendingCancelRefundCount}
          hint="Đơn đã thanh toán nhưng bị hủy"
          icon={<Banknote className="w-4 h-4" />}
          tone="blue"
        />
      </div>

      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
        <div className="inline-flex p-1 rounded-[10px] bg-[#F4F4F5] border border-[#E4E4E7] self-start">
          <button
            type="button"
            onClick={() => {
              setActiveTab('returns');
              setOffset(0);
            }}
            className={`h-[34px] px-3.5 rounded-[7px] text-[13px] font-semibold inline-flex items-center gap-1.5 transition-colors cursor-pointer ${
              activeTab === 'returns'
                ? 'bg-white text-[#09090B] shadow-2xs'
                : 'text-[#52525B] hover:text-[#09090B]'
            }`}
          >
            <RotateCcw className="w-4 h-4" />
            <span>Yêu cầu trả hàng ({returns.length})</span>
          </button>
          <button
            type="button"
            onClick={() => {
              setActiveTab('cancellations');
              setOffset(0);
            }}
            className={`h-[34px] px-3.5 rounded-[7px] text-[13px] font-semibold inline-flex items-center gap-1.5 transition-colors cursor-pointer ${
              activeTab === 'cancellations'
                ? 'bg-white text-[#09090B] shadow-2xs'
                : 'text-[#52525B] hover:text-[#09090B]'
            }`}
          >
            <Banknote className="w-4 h-4" />
            <span>Hoàn tiền đơn hủy ({cancellations.length})</span>
          </button>
        </div>

        {activeTab === 'returns' ? (
          <select
            value={statusFilter}
            onChange={(e) => {
              setStatusFilter(e.target.value);
              setOffset(0);
            }}
            aria-label="Lọc trạng thái trả hàng"
            className="h-[36px] px-3 rounded-[8px] border border-[#E4E4E7] bg-white text-[13px] text-[#18181B] outline-none focus:border-[#18181B]"
          >
            <option value="all">Mọi trạng thái</option>
            <option value="REQUESTED">Chờ duyệt</option>
            <option value="APPROVED">Đã duyệt - Chờ nhận hàng</option>
            <option value="COMPLETED">Đã nhận hàng</option>
            <option value="REJECTED">Đã từ chối</option>
          </select>
        ) : (
          <label className="inline-flex items-center gap-2 text-[12.5px] text-[#52525B] cursor-pointer">
            <input
              type="checkbox"
              checked={simulateCancelFailure}
              onChange={(e) => setSimulateCancelFailure(e.target.checked)}
              className="accent-[#18181B]"
            />
            <span>Mô phỏng lỗi hoàn tiền</span>
          </label>
        )}
      </div>

      <div className="polaris-card overflow-hidden">
        {isLoading ? (
          <StatePanel
            kind="loading"
            title="Đang tải dữ liệu trả hàng & hoàn tiền..."
            description="Vui lòng chờ trong giây lát."
          />
        ) : loadError ? (
          <StatePanel
            kind="error"
            title="Không tải được danh sách xử lý trả hàng"
            description={loadError}
            onRetry={() => void fetchQueue()}
          />
        ) : activeTab === 'returns' ? (
          returns.length === 0 ? (
            <StatePanel
              kind="empty"
              title={
                offset > 0
                  ? 'Trang này không còn yêu cầu trả hàng nào'
                  : 'Chưa có yêu cầu trả hàng nào'
              }
              description={
                offset > 0
                  ? 'Bấm Trước để quay lại trang dữ liệu liền trước.'
                  : 'Khi khách gửi yêu cầu trả hàng cho đơn thuộc chi nhánh bạn, phiếu sẽ hiển thị tại đây.'
              }
            />
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="border-b border-[#E4E4E7] bg-[#FAFAFA] text-[11.5px] font-semibold uppercase tracking-wider text-[#71717A]">
                    <th className="px-4 py-3">Mã phiếu / Đơn</th>
                    <th className="px-4 py-3">Lý do khách gửi</th>
                    <th className="px-4 py-3 text-right">SL / Tiền hoàn dự kiến</th>
                    <th className="px-4 py-3">Trạng thái phiếu</th>
                    <th className="px-4 py-3">Hoàn tiền</th>
                    <th className="px-4 py-3">Ngày tạo</th>
                    <th className="px-4 py-3 text-right">Thao tác</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#E4E4E7] text-[13px]">
                  {returns.map((ret) => {
                    const meta =
                      RETURN_STATUS_META[ret.status as ReturnStatus] ??
                      RETURN_STATUS_META.REQUESTED;
                    const refundMeta = ret.refund
                      ? REFUND_STATUS_META[ret.refund.status] ?? REFUND_STATUS_META.PENDING
                      : null;
                    const totalReqQty = ret.items.reduce((s, i) => s + i.requestedQty, 0);
                    const totalRefundAmt = ret.items.reduce((s, i) => s + i.refundAmount, 0);
                    return (
                      <tr key={ret.returnId} className="hover:bg-[#FAFAFA]/80">
                        <td className="px-4 py-3">
                          <p className="font-mono font-bold text-[#09090B]">
                            {ret.returnNumber}
                          </p>
                          <p className="text-[11.5px] text-[#71717A]">Đơn #{ret.orderId}</p>
                        </td>
                        <td className="px-4 py-3 max-w-[260px] text-[12.5px] text-[#18181B]">
                          <p className="line-clamp-2">{ret.reason}</p>
                        </td>
                        <td className="px-4 py-3 text-right tabular-nums">
                          <p className="font-medium text-[#09090B]">
                            {formatNumber(totalReqQty)} SP
                          </p>
                          <p className="text-[12px] font-mono text-[#52525B]">
                            {formatVND(ret.refund?.amount ?? totalRefundAmt)}
                          </p>
                        </td>
                        <td className="px-4 py-3">
                          <StatusPill
                            label={meta.label}
                            bg={meta.bg}
                            border={meta.border}
                            text={meta.text}
                          />
                        </td>
                        <td className="px-4 py-3">
                          {refundMeta ? (
                            <StatusPill
                              label={refundMeta.label}
                              bg={refundMeta.bg}
                              border={refundMeta.border}
                              text={refundMeta.text}
                            />
                          ) : (
                            <span className="text-[12px] text-[#71717A]">Chưa hoàn</span>
                          )}
                        </td>
                        <td className="px-4 py-3 text-[12.5px] text-[#52525B]">
                          {formatDateTimeVN(ret.createdAt)}
                        </td>
                        <td className="px-4 py-3 text-right">
                          <button
                            type="button"
                            onClick={() => void openDetailModal(ret)}
                            className="h-[30px] px-2.5 rounded-[7px] btn-glass text-[12px] font-medium inline-flex items-center gap-1 cursor-pointer"
                          >
                            <Eye className="w-3.5 h-3.5" />
                            <span>Xử lý</span>
                          </button>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )
        ) : cancellations.length === 0 ? (
          <StatePanel
            kind="empty"
            title={
              offset > 0
                ? 'Trang này không còn đơn hủy nào'
                : 'Không có đơn hủy cần hoàn tiền'
            }
            description={
              offset > 0
                ? 'Bấm Trước để quay lại trang dữ liệu liền trước.'
                : 'Các đơn đã thanh toán trực tuyến rồi bị hủy thuộc chi nhánh sẽ xuất hiện tại đây.'
            }
          />
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-[#E4E4E7] bg-[#FAFAFA] text-[11.5px] font-semibold uppercase tracking-wider text-[#71717A]">
                  <th className="px-4 py-3">Mã đơn hàng</th>
                  <th className="px-4 py-3">Trạng thái hoàn tiền</th>
                  <th className="px-4 py-3 text-right">Số tiền hoàn</th>
                  <th className="px-4 py-3">Mã giao dịch / Thời điểm</th>
                  <th className="px-4 py-3 text-right">Thao tác</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#E4E4E7] text-[13px]">
                {cancellations.map((item) => {
                  const refund = item.refund;
                  const meta = refund
                    ? REFUND_STATUS_META[refund.status] ?? REFUND_STATUS_META.PENDING
                    : null;
                  const canTriggerRefund = !refund || refund.status !== 'COMPLETED';
                  const isBusy = refundingOrderId === item.orderId;
                  return (
                    <tr key={item.orderId} className="hover:bg-[#FAFAFA]/80">
                      <td className="px-4 py-3 font-mono font-bold text-[#09090B]">
                        Đơn #{item.orderId}
                      </td>
                      <td className="px-4 py-3">
                        {meta ? (
                          <StatusPill
                            label={meta.label}
                            bg={meta.bg}
                            border={meta.border}
                            text={meta.text}
                          />
                        ) : (
                          <StatusPill
                            label="Chờ hoàn tiền"
                            bg="#FFFBEB"
                            border="#FDE68A"
                            text="#B45309"
                          />
                        )}
                      </td>
                      <td className="px-4 py-3 text-right font-mono font-semibold tabular-nums text-[#09090B]">
                        {refund ? formatVND(refund.amount) : '—'}
                      </td>
                      <td className="px-4 py-3 text-[12.5px] text-[#52525B]">
                        {refund?.transactionRef ? (
                          <div>
                            <p className="font-mono text-[#18181B]">{refund.transactionRef}</p>
                            <p className="text-[11.5px] text-[#71717A]">
                              {formatDateTimeVN(refund.refundedAt)}
                            </p>
                          </div>
                        ) : (
                          '—'
                        )}
                      </td>
                      <td className="px-4 py-3 text-right">
                        {canTriggerRefund ? (
                          <button
                            type="button"
                            disabled={refundingOrderId !== null}
                            onClick={() => void handleRefundCancelledOrder(item.orderId)}
                            className="h-[30px] px-3 rounded-[7px] btn-blue-glow text-[12px] font-semibold inline-flex items-center gap-1.5 disabled:opacity-60 cursor-pointer"
                          >
                            {isBusy && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                            <span>
                              {refund?.status === 'FAILED' ? 'Thử lại hoàn tiền' : 'Hoàn tiền'}
                            </span>
                          </button>
                        ) : (
                          <span className="text-[12px] text-[#15803D] font-medium">Đã xong</span>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}

        {!isLoading && !loadError && (offset > 0 || hasNextPage) && (
          <div className="px-4 py-3 border-t border-[#E4E4E7] flex items-center justify-between text-[12.5px] text-[#52525B]">
            <span>Trang {currentPageNumber} (tối đa 20 mục / trang)</span>
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                disabled={offset === 0}
                onClick={() => setOffset((prev) => Math.max(0, prev - PAGE_LIMIT))}
                className="h-[30px] px-2.5 rounded-[7px] border border-[#E4E4E7] bg-white hover:bg-[#F4F4F5] disabled:opacity-45 disabled:cursor-not-allowed text-[#18181B] inline-flex items-center gap-1 cursor-pointer"
              >
                <ChevronLeft className="w-3.5 h-3.5" />
                <span>Trước</span>
              </button>
              <button
                type="button"
                disabled={!hasNextPage}
                onClick={() => setOffset((prev) => prev + PAGE_LIMIT)}
                className="h-[30px] px-2.5 rounded-[7px] border border-[#E4E4E7] bg-white hover:bg-[#F4F4F5] disabled:opacity-45 disabled:cursor-not-allowed text-[#18181B] inline-flex items-center gap-1 cursor-pointer"
              >
                <span>Sau</span>
                <ChevronRight className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>
        )}
      </div>

      <ModalDialog
        open={detailReturn !== null}
        title={
          detailReturn
            ? `Phiếu trả hàng ${detailReturn.returnNumber}`
            : 'Chi tiết phiếu trả hàng'
        }
        subtitle={detailReturn ? `Đơn hàng #${detailReturn.orderId} · Chi nhánh #${detailReturn.returnBranchId}` : undefined}
        maxWidthClass="max-w-[780px]"
        onClose={closeDetailModal}
        footer={
          detailReturn && (
            <div className="flex flex-wrap items-center justify-end gap-2 w-full">
              {detailReturn.status === 'REQUESTED' && !rejectOpen && (
                <>
                  <button
                    type="button"
                    disabled={isSubmitting || !isDetailReady}
                    onClick={() => {
                      if (!isDetailReady) return;
                      setRejectOpen(true);
                      setActionError(null);
                    }}
                    className="h-[36px] px-3.5 rounded-[8px] border border-[#FECACA] bg-[#FEF2F2] hover:bg-[#FEE2E2] text-[#B91C1C] text-[13px] font-medium inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
                  >
                    <XCircle className="w-4 h-4" />
                    <span>Từ chối</span>
                  </button>
                  <button
                    type="button"
                    disabled={isSubmitting || !isDetailReady}
                    onClick={() => void handleReview('APPROVED')}
                    className="h-[36px] px-4 rounded-[8px] btn-blue-glow text-[13px] font-semibold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
                  >
                    {(isSubmitting || isLoadingDetail) && (
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    )}
                    <CheckCircle2 className="w-4 h-4" />
                    <span>Chấp thuận trả hàng</span>
                  </button>
                </>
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
          )
        }
      >
        {detailReturn && (
          <div className="space-y-4">
            {isLoadingDetail && (
              <div className="flex items-center gap-2 text-[12.5px] text-[#71717A]">
                <Loader2 className="w-4 h-4 animate-spin" />
                <span>Đang tải chi tiết và ảnh minh chứng...</span>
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
                  Chưa tải được chi tiết mới nhất của phiếu trả hàng. Các thao tác đang tạm khóa cho đến khi tải lại thành công.
                </span>
                <button
                  type="button"
                  disabled={isSubmitting}
                  onClick={() => void reloadDetail(detailReturn.returnId, false)}
                  className="h-[30px] px-3 rounded-[7px] border border-[#F59E0B] bg-white hover:bg-[#FEF3C7] text-[#92400E] text-[12px] font-semibold inline-flex items-center gap-1.5 cursor-pointer shrink-0"
                >
                  <RefreshCw className="w-3.5 h-3.5" />
                  <span>Tải lại chi tiết</span>
                </button>
              </div>
            )}

            {actionError && (
              <ToastBanner
                tone="error"
                message={actionError}
                onDismiss={() => setActionError(null)}
              />
            )}

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 p-3.5 rounded-[10px] bg-[#FAFAFA] border border-[#E4E4E7] text-[12.5px]">
              <div>
                <p className="text-[#71717A]">Trạng thái phiếu</p>
                <div className="mt-1">
                  <StatusPill
                    label={
                      (
                        RETURN_STATUS_META[detailReturn.status as ReturnStatus] ??
                        RETURN_STATUS_META.REQUESTED
                      ).label
                    }
                    bg={
                      (
                        RETURN_STATUS_META[detailReturn.status as ReturnStatus] ??
                        RETURN_STATUS_META.REQUESTED
                      ).bg
                    }
                    border={
                      (
                        RETURN_STATUS_META[detailReturn.status as ReturnStatus] ??
                        RETURN_STATUS_META.REQUESTED
                      ).border
                    }
                    text={
                      (
                        RETURN_STATUS_META[detailReturn.status as ReturnStatus] ??
                        RETURN_STATUS_META.REQUESTED
                      ).text
                    }
                  />
                </div>
              </div>
              <div>
                <p className="text-[#71717A]">Ngày gửi yêu cầu</p>
                <p className="font-medium text-[#09090B] mt-1">
                  {formatDateTimeVN(detailReturn.createdAt)}
                </p>
              </div>
              <div className="sm:col-span-2">
                <p className="text-[#71717A]">Lý do khách hàng gửi</p>
                <p className="text-[#09090B] mt-0.5">{detailReturn.reason}</p>
              </div>
              {detailReturn.rejectionReason && (
                <div className="sm:col-span-2 pt-2 border-t border-[#E4E4E7]">
                  <p className="text-[#B91C1C] font-medium">Lý do từ chối</p>
                  <p className="text-[#991B1B] mt-0.5">{detailReturn.rejectionReason}</p>
                </div>
              )}
            </div>

            <div>
              <p className="text-[12.5px] font-semibold text-[#18181B] mb-2 inline-flex items-center gap-1.5">
                <ImageIcon className="w-4 h-4 text-[#71717A]" />
                <span>Ảnh minh chứng từ khách hàng</span>
              </p>
              {detailReturn.evidenceImages && detailReturn.evidenceImages.length > 0 ? (
                <div className="flex flex-wrap gap-2.5">
                  {detailReturn.evidenceImages.map((b64, idx) => {
                    const src = b64.startsWith('data:')
                      ? b64
                      : `data:image/jpeg;base64,${b64}`;
                    return (
                      <button
                        key={idx}
                        type="button"
                        onClick={() => setPreviewImage(src)}
                        className="w-[96px] h-[96px] rounded-[8px] border border-[#E4E4E7] overflow-hidden hover:ring-2 hover:ring-[#2563EB] cursor-pointer"
                      >
                        <img
                          src={src}
                          alt={`Ảnh minh chứng ${idx + 1}`}
                          className="w-full h-full object-cover"
                        />
                      </button>
                    );
                  })}
                </div>
              ) : (
                <p className="text-[12.5px] text-[#71717A]">Không có ảnh minh chứng đính kèm.</p>
              )}
            </div>

            {rejectOpen && detailReturn.status === 'REQUESTED' && (
              <div className="p-3.5 rounded-[10px] border border-[#FECACA] bg-[#FEF2F2]/60 space-y-2.5">
                <label className="block text-[12.5px] font-semibold text-[#991B1B]">
                  Lý do từ chối yêu cầu trả hàng <span className="text-[#DC2626]">*</span>
                </label>
                <textarea
                  rows={2}
                  maxLength={2000}
                  value={rejectReason}
                  onChange={(e) => setRejectReason(e.target.value)}
                  placeholder="VD: Sản phẩm đã qua sử dụng, không đủ điều kiện đổi trả..."
                  className="w-full p-2.5 rounded-[8px] border border-[#FECACA] bg-white text-[13px] outline-none focus:border-[#DC2626]"
                />
                <div className="flex items-center justify-end gap-2">
                  <button
                    type="button"
                    disabled={isSubmitting}
                    onClick={() => setRejectOpen(false)}
                    className="h-[32px] px-3 rounded-[7px] btn-glass text-[12.5px] font-medium cursor-pointer"
                  >
                    Hủy
                  </button>
                  <button
                    type="button"
                    disabled={isSubmitting || !isDetailReady}
                    onClick={() => void handleReview('REJECTED')}
                    className="h-[32px] px-3.5 rounded-[7px] bg-[#DC2626] hover:bg-[#B91C1C] text-white text-[12.5px] font-semibold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
                  >
                    {isSubmitting && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                    <span>Xác nhận từ chối</span>
                  </button>
                </div>
              </div>
            )}

            {detailReturn.status === 'APPROVED' ? (
              <form onSubmit={handleReceiveSubmit} className="space-y-3">
                <div className="p-3 rounded-[8px] bg-[#EFF6FF] border border-[#BFDBFE] text-[12.5px] text-[#1E40AF]">
                  Nhập <strong>Số thực nhận</strong> và <strong>Số nhập lại kho</strong> cho từng dòng. Phần chênh lệch (Thực nhận - Nhập kho) được tính là hàng hỏng và <strong>không cộng vào tồn bán</strong>.
                </div>

                <div className="rounded-[8px] border border-[#E4E4E7] overflow-hidden">
                  <table className="w-full text-left border-collapse text-[12.5px]">
                    <thead>
                      <tr className="bg-[#FAFAFA] border-b border-[#E4E4E7] text-[#71717A]">
                        <th className="px-3 py-2">Dòng / Biến thể</th>
                        <th className="px-3 py-2 text-right">Yêu cầu</th>
                        <th className="px-3 py-2 w-[110px]">Thực nhận</th>
                        <th className="px-3 py-2 w-[110px]">Nhập lại kho</th>
                        <th className="px-3 py-2 text-right">Hàng hỏng</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[#E4E4E7]">
                      {detailReturn.items.map((line) => {
                        const row = receiveInputs[line.orderItemId] ?? {
                          receivedQty: String(line.requestedQty),
                          restockQty: String(line.requestedQty),
                        };
                        const rec = Number(row.receivedQty);
                        const res = Number(row.restockQty);
                        const damaged =
                          Number.isFinite(rec) && Number.isFinite(res)
                            ? Math.max(0, rec - res)
                            : 0;
                        return (
                          <tr key={line.orderItemId}>
                            <td className="px-3 py-2 font-mono text-[#09090B]">
                              Dòng #{line.orderItemId} · Biến thể #{line.variantId}
                            </td>
                            <td className="px-3 py-2 text-right font-mono tabular-nums">
                              {line.requestedQty}
                            </td>
                            <td className="px-3 py-2">
                              <input
                                type="number"
                                min={0}
                                max={line.requestedQty}
                                step={1}
                                value={row.receivedQty}
                                onChange={(e) => {
                                  const nextRec = e.target.value;
                                  setReceiveInputs((prev) => {
                                    const curRestock = Number(prev[line.orderItemId]?.restockQty ?? 0);
                                    const nextRecNum = Number(nextRec);
                                    const shouldClamp =
                                      nextRec.trim() !== '' &&
                                      Number.isFinite(nextRecNum) &&
                                      curRestock > nextRecNum;
                                    return {
                                      ...prev,
                                      [line.orderItemId]: {
                                        receivedQty: nextRec,
                                        restockQty: shouldClamp
                                          ? String(Math.max(0, nextRecNum))
                                          : prev[line.orderItemId]?.restockQty ?? '0',
                                      },
                                    };
                                  });
                                }}
                                className="w-full h-[32px] px-2 rounded-[6px] border border-[#E4E4E7] text-right font-mono outline-none focus:border-[#18181B]"
                              />
                            </td>
                            <td className="px-3 py-2">
                              <input
                                type="number"
                                min={0}
                                max={Number.isFinite(rec) ? rec : line.requestedQty}
                                step={1}
                                value={row.restockQty}
                                onChange={(e) => {
                                  const nextRestock = e.target.value;
                                  setReceiveInputs((prev) => ({
                                    ...prev,
                                    [line.orderItemId]: {
                                      receivedQty:
                                        prev[line.orderItemId]?.receivedQty ??
                                        String(line.requestedQty),
                                      restockQty: nextRestock,
                                    },
                                  }));
                                }}
                                className="w-full h-[32px] px-2 rounded-[6px] border border-[#E4E4E7] text-right font-mono outline-none focus:border-[#18181B]"
                              />
                            </td>
                            <td
                              className={`px-3 py-2 text-right font-mono tabular-nums font-semibold ${
                                damaged > 0 ? 'text-[#B91C1C]' : 'text-[#52525B]'
                              }`}
                            >
                              {damaged}
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>

                <div className="flex justify-end">
                  <button
                    type="submit"
                    disabled={isSubmitting || !isDetailReady}
                    className="h-[36px] px-4 rounded-[8px] btn-blue-glow text-[13px] font-semibold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
                  >
                    {isSubmitting && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                    <PackageCheck className="w-4 h-4" />
                    <span>Xác nhận nhận hàng trả</span>
                  </button>
                </div>
              </form>
            ) : (
              <div className="rounded-[8px] border border-[#E4E4E7] overflow-hidden">
                <table className="w-full text-left border-collapse text-[12.5px]">
                  <thead>
                    <tr className="bg-[#FAFAFA] border-b border-[#E4E4E7] text-[#71717A]">
                      <th className="px-3 py-2">Dòng / Biến thể</th>
                      <th className="px-3 py-2 text-right">Yêu cầu</th>
                      <th className="px-3 py-2 text-right">Thực nhận</th>
                      <th className="px-3 py-2 text-right">Nhập kho / Hỏng</th>
                      <th className="px-3 py-2">Tình trạng</th>
                      <th className="px-3 py-2 text-right">Tiền hoàn</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#E4E4E7]">
                    {detailReturn.items.map((line) => (
                      <tr key={line.orderItemId}>
                        <td className="px-3 py-2 font-mono text-[#09090B]">
                          #{line.orderItemId} · Biến thể #{line.variantId}
                        </td>
                        <td className="px-3 py-2 text-right font-mono tabular-nums">
                          {line.requestedQty}
                        </td>
                        <td className="px-3 py-2 text-right font-mono tabular-nums">
                          {line.receivedQty ?? '—'}
                        </td>
                        <td className="px-3 py-2 text-right font-mono tabular-nums">
                          {line.restockQty != null
                            ? `${line.restockQty} / ${line.damagedQty}`
                            : '—'}
                        </td>
                        <td className="px-3 py-2 text-[#52525B]">
                          {line.itemCondition
                            ? ITEM_CONDITION_LABELS[line.itemCondition] ?? line.itemCondition
                            : '—'}
                        </td>
                        <td className="px-3 py-2 text-right font-mono font-semibold tabular-nums text-[#09090B]">
                          {formatVND(line.refundAmount)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}

            {detailReturn.status === 'COMPLETED' && (
              <div className="p-3.5 rounded-[10px] border border-[#E4E4E7] bg-[#FAFAFA] space-y-2.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <p className="text-[13px] font-bold text-[#09090B]">Thông tin hoàn tiền</p>
                    <p className="text-[12px] text-[#52525B]">
                      Tổng số tiền hoàn theo hàng thực nhận:{' '}
                      <strong className="font-mono text-[#09090B]">
                        {formatVND(
                          detailReturn.refund?.amount ??
                            detailReturn.items.reduce((s, i) => s + i.refundAmount, 0)
                        )}
                      </strong>
                    </p>
                  </div>
                  {detailReturn.refund && (
                    <StatusPill
                      label={
                        (
                          REFUND_STATUS_META[detailReturn.refund.status] ??
                          REFUND_STATUS_META.PENDING
                        ).label
                      }
                      bg={
                        (
                          REFUND_STATUS_META[detailReturn.refund.status] ??
                          REFUND_STATUS_META.PENDING
                        ).bg
                      }
                      border={
                        (
                          REFUND_STATUS_META[detailReturn.refund.status] ??
                          REFUND_STATUS_META.PENDING
                        ).border
                      }
                      text={
                        (
                          REFUND_STATUS_META[detailReturn.refund.status] ??
                          REFUND_STATUS_META.PENDING
                        ).text
                      }
                    />
                  )}
                </div>

                {detailReturn.refund?.transactionRef && (
                  <p className="text-[12px] text-[#52525B]">
                    Mã giao dịch: <code className="font-mono">{detailReturn.refund.transactionRef}</code> ·{' '}
                    {formatDateTimeVN(detailReturn.refund.refundedAt)}
                  </p>
                )}

                {(!detailReturn.refund || detailReturn.refund.status !== 'COMPLETED') && (
                  <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2.5 pt-2 border-t border-[#E4E4E7]">
                    <label className="inline-flex items-center gap-2 text-[12px] text-[#52525B] cursor-pointer">
                      <input
                        type="checkbox"
                        checked={simulateRefundFailure}
                        onChange={(e) => setSimulateRefundFailure(e.target.checked)}
                        className="accent-[#18181B]"
                      />
                      <span>Mô phỏng lỗi hoàn tiền</span>
                    </label>
                    <button
                      type="button"
                      disabled={isSubmitting || !isDetailReady}
                      onClick={() => void handleRefundReturn()}
                      className="h-[34px] px-4 rounded-[8px] btn-blue-glow text-[12.5px] font-semibold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
                    >
                      {isSubmitting && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                      <Banknote className="w-4 h-4" />
                      <span>
                        {detailReturn.refund?.status === 'FAILED'
                          ? 'Thử lại hoàn tiền'
                          : 'Xác nhận hoàn tiền'}
                      </span>
                    </button>
                  </div>
                )}
              </div>
            )}
          </div>
        )}
      </ModalDialog>

      <ModalDialog
        open={previewImage !== null}
        title="Ảnh minh chứng trả hàng"
        maxWidthClass="max-w-[680px]"
        onClose={() => setPreviewImage(null)}
      >
        {previewImage && (
          <img
            src={previewImage}
            alt="Ảnh minh chứng phóng to"
            className="w-full max-h-[70vh] object-contain rounded-[8px]"
          />
        )}
      </ModalDialog>
    </div>
  );
}
