'use client';

import React, { useCallback, useEffect, useMemo, useReducer, useRef, useState } from 'react';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import {
  ArrowRight,
  CheckCircle2,
  ClipboardCheck,
  Eye,
  History,
  Loader2,
  PackageCheck,
  RefreshCw,
  Search,
  Warehouse,
} from 'lucide-react';
import { useAdminContext } from '../context/AdminContext';
import {
  createPurchaseReceipt,
  getPurchaseOrderById,
  getPurchaseReceiptById,
  listAllProcurementBranches,
  listPurchaseOrders,
  listPurchaseReceipts,
} from '../services/adminV2Api';
import {
  BranchItem,
  CreatePurchaseReceiptInput,
  PO_STATUS_META,
  PurchaseOrderItem,
  PurchaseReceiptItem,
} from '../types/adminV2';
import { formatDateVN, formatVND } from '../utils/format';
import {
  ConfirmDialog,
  formatDateTimeVN,
  ModalDialog,
  PageHeader,
  PaginationBar,
  StatCard,
  StatePanel,
  StatusPill,
  ToastBanner,
} from '../components/admin/AdminUiPrimitives';

function createUuidV4(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (c) => {
    const r = (Math.random() * 16) | 0;
    const v = c === 'x' ? r : (r & 0x3) | 0x8;
    return v.toString(16);
  });
}

export function PurchaseReceiptsPage() {
  const searchParams = useSearchParams();
  const initialPoIdParam = searchParams.get('po_id');
  const { currentUser } = useAdminContext();
  const isAdmin = currentUser?.role === 'ADMIN';

  const [activeTab, setActiveTab] = useState<'pending' | 'history'>('pending');
  const [branches, setBranches] = useState<BranchItem[]>([]);
  const [branchFilter, setBranchFilter] = useState<string>('all');

  const [pendingOrders, setPendingOrders] = useState<PurchaseOrderItem[]>([]);
  const [pendingStatusFilter, setPendingStatusFilter] = useState<
    'PENDING_RECEIPT' | 'PARTIALLY_RECEIVED'
  >('PENDING_RECEIPT');
  const [pendingPage, setPendingPage] = useState(1);
  const [pendingPageSize, setPendingPageSize] = useState(10);
  const [pendingReceiptTotal, setPendingReceiptTotal] = useState(0);
  const [partialReceiptTotal, setPartialReceiptTotal] = useState(0);
  const [isLoadingPending, setIsLoadingPending] = useState(true);
  const [pendingError, setPendingError] = useState<string | null>(null);

  const [selectedOrder, setSelectedOrder] = useState<PurchaseOrderItem | null>(null);
  const [loadingPoId, setLoadingPoId] = useState<number | null>(null);
  const isLoadingSelectedOrder = loadingPoId !== null;
  const [receiveQtyMap, setReceiveQtyMap] = useState<Record<number, string>>({});
  const [receiptNote, setReceiptNote] = useState('');
  const [validationError, setValidationError] = useState<string | null>(null);
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [isSubmittingReceipt, setIsSubmittingReceipt] = useState(false);
  const inFlightSubmitRef = useRef(false);
  const receiptAttemptRef = useRef<{
    key: string;
    payload: CreatePurchaseReceiptInput;
  } | null>(null);
  const [receiptOutcomeUnknown, setReceiptOutcomeUnknown] = useState(false);
  const receiptFormLocked = isSubmittingReceipt || receiptOutcomeUnknown;

  const [receiptResult, setReceiptResult] = useState<PurchaseReceiptItem | null>(null);
  const [toast, setToast] = useState<{
    tone: 'success' | 'error' | 'warning';
    message: string;
  } | null>(null);

  const [receipts, setReceipts] = useState<PurchaseReceiptItem[]>([]);
  const [receiptTotal, setReceiptTotal] = useState(0);
  const [receiptPage, setReceiptPage] = useState(1);
  const [receiptPageSize, setReceiptPageSize] = useState(10);
  const [receiptSearch, setReceiptSearch] = useState('');
  const [debouncedReceiptQuery, setDebouncedReceiptQuery] = useState('');
  const [isLoadingHistory, setIsLoadingHistory] = useState(false);
  const [historyError, setHistoryError] = useState<string | null>(null);
  const [detailReceipt, setDetailReceipt] = useState<PurchaseReceiptItem | null>(null);
  const [isLoadingDetailReceipt, setIsLoadingDetailReceipt] = useState(false);

  const resolveBranchId = (filter: string) => {
    if (filter !== 'all') return Number(filter);
    if (!isAdmin && currentUser?.branchIds.length === 1) {
      return currentUser.branchIds[0];
    }
    return null;
  };
  const resolvedBranchId = resolveBranchId(branchFilter);

  const handleBranchChange = (filter: string) => {
    // Keep an unconfirmed receipt and its retry key bound to the original PO.
    if (inFlightSubmitRef.current || receiptAttemptRef.current) return;
    setBranchFilter(filter);
    if (resolveBranchId(filter) === resolvedBranchId) return;

    setIsLoadingPending(true);
    setIsLoadingHistory(true);
    setPendingPage(1);
    setReceiptPage(1);
    setPendingReceiptTotal(0);
    setPartialReceiptTotal(0);
    setReceiptTotal(0);
    setLoadingPoId(null);
    setSelectedOrder(null);
    setReceiveQtyMap({});
    setReceiptNote('');
    setValidationError(null);
    setConfirmOpen(false);
    setDetailReceipt(null);
  };

  useEffect(() => {
    if (receiptSearch.trim() === debouncedReceiptQuery) return;
    const timer = setTimeout(() => {
      setDebouncedReceiptQuery(receiptSearch.trim());
      setReceiptPage(1);
    }, 300);
    return () => clearTimeout(timer);
  }, [receiptSearch, debouncedReceiptQuery]);

  useEffect(() => {
    const loadBranches = async () => {
      const res = await listAllProcurementBranches({ silentAuth: true });
      if (res.ok) setBranches(res.data);
      else setToast({ tone: 'error', message: res.error.message });
    };
    void loadBranches();
  }, []);

  // Refresh the current filters, even when a submission started on another page.
  const [pendingRevision, refreshPending] = useReducer((n: number) => n + 1, 0);
  const [historyRevision, refreshHistory] = useReducer((n: number) => n + 1, 0);

  useEffect(() => {
    let ignore = false;
    setIsLoadingPending(true);
    setPendingError(null);
    const otherStatus =
      pendingStatusFilter === 'PENDING_RECEIPT'
        ? 'PARTIALLY_RECEIVED'
        : 'PENDING_RECEIPT';

    void Promise.all([
      listPurchaseOrders({
        status: pendingStatusFilter,
        branchId: resolvedBranchId,
        page: pendingPage,
        pageSize: pendingPageSize,
      }),
      listPurchaseOrders({
        status: otherStatus,
        branchId: resolvedBranchId,
        page: 1,
        pageSize: 1,
      }),
    ]).then(([activeRes, otherRes]) => {
      if (ignore) return;

      const activeTotal = activeRes.ok ? activeRes.data.total : 0;
      const otherTotal = otherRes.ok ? otherRes.data.total : 0;
      const pending = pendingStatusFilter === 'PENDING_RECEIPT';
      setPendingReceiptTotal(pending ? activeTotal : otherTotal);
      setPartialReceiptTotal(pending ? otherTotal : activeTotal);

      if (!activeRes.ok) {
        setPendingOrders([]);
        setPendingError(activeRes.error.message);
      } else {
        const lastPage = Math.max(1, Math.ceil(activeTotal / pendingPageSize));
        if (pendingPage > lastPage) {
          setPendingPage(lastPage);
          return;
        }
        setPendingOrders(activeRes.data.items);
      }
      setIsLoadingPending(false);
    });

    return () => { ignore = true; };
  }, [resolvedBranchId, pendingStatusFilter, pendingPage, pendingPageSize, pendingRevision]);

  const totalReceivableOrders = pendingReceiptTotal + partialReceiptTotal;
  const activePendingTotal =
    pendingStatusFilter === 'PENDING_RECEIPT'
      ? pendingReceiptTotal
      : partialReceiptTotal;

  useEffect(() => {
    let ignore = false;
    setIsLoadingHistory(true);
    setHistoryError(null);
    // Invalidate the previous search immediately, including the debounce interval.
    if (receiptSearch.trim() !== debouncedReceiptQuery) return;

    void listPurchaseReceipts({
      branchId: resolvedBranchId,
      q: debouncedReceiptQuery,
      page: receiptPage,
      pageSize: receiptPageSize,
    }).then((res) => {
      if (ignore) return;

      if (res.ok) {
        const lastPage = Math.max(1, Math.ceil(res.data.total / receiptPageSize));
        if (receiptPage > lastPage) {
          setReceiptPage(lastPage);
          return;
        }
        setReceipts(res.data.items);
        setReceiptTotal(res.data.total);
      } else {
        setReceipts([]);
        setReceiptTotal(0);
        setHistoryError(res.error.message);
      }
      setIsLoadingHistory(false);
    });

    return () => { ignore = true; };
  }, [resolvedBranchId, receiptSearch, debouncedReceiptQuery, receiptPage, receiptPageSize, historyRevision]);

  const openOrderForReceiving = useCallback((poId: number) => {
    if (inFlightSubmitRef.current || receiptAttemptRef.current) return;
    setActiveTab('pending');
    setSelectedOrder(null);
    setLoadingPoId(poId);
    setValidationError(null);
    setReceiptNote('');
  }, []);

  useEffect(() => {
    if (loadingPoId === null) return;
    let ignore = false;
    void getPurchaseOrderById(loadingPoId).then((res) => {
      if (ignore) return;
      setLoadingPoId(null);
      if (!res.ok) {
        setToast({ tone: 'error', message: res.error.message });
        return;
      }
      const order = res.data;
      if (resolvedBranchId !== null && order.branchId !== resolvedBranchId) {
        setToast({ tone: 'error', message: 'Đơn nhập không thuộc chi nhánh đang chọn.' });
        return;
      }
      setSelectedOrder(order);
      const initMap: Record<number, string> = {};
      order.items.forEach((item) => {
        initMap[item.poItemId] = String(Math.max(0, item.orderedQty - item.receivedQty));
      });
      setReceiveQtyMap(initMap);
    });
    return () => { ignore = true; };
  }, [loadingPoId, resolvedBranchId]);

  // Auto-open PO from ?po_id=... query param
  useEffect(() => {
    if (initialPoIdParam && /^\d+$/.test(initialPoIdParam)) {
      openOrderForReceiving(Number(initialPoIdParam));
    }
  }, [initialPoIdParam, openOrderForReceiving]);

  const handleFillAllRemaining = () => {
    if (!selectedOrder || inFlightSubmitRef.current || receiptAttemptRef.current) return;
    const next: Record<number, string> = {};
    selectedOrder.items.forEach((item) => {
      next[item.poItemId] = String(Math.max(0, item.orderedQty - item.receivedQty));
    });
    setReceiveQtyMap(next);
    setValidationError(null);
  };

  const handleClearAllQuantities = () => {
    if (!selectedOrder || inFlightSubmitRef.current || receiptAttemptRef.current) return;
    const next: Record<number, string> = {};
    selectedOrder.items.forEach((item) => {
      next[item.poItemId] = '0';
    });
    setReceiveQtyMap(next);
    setValidationError(null);
  };

  const preparedReceiptLines = useMemo(() => {
    if (!selectedOrder) return [];
    return selectedOrder.items
      .map((item) => {
        const raw = receiveQtyMap[item.poItemId] ?? '0';
        const qty = Number(raw);
        const remaining = Math.max(0, item.orderedQty - item.receivedQty);
        return {
          item,
          remaining,
          raw,
          qty,
        };
      });
  }, [selectedOrder, receiveQtyMap]);

  const activeReceiptLines = useMemo(
    () => preparedReceiptLines.filter((r) => Number.isInteger(r.qty) && r.qty > 0),
    [preparedReceiptLines]
  );

  const summaryReceiveQty = activeReceiptLines.reduce((s, r) => s + r.qty, 0);
  const summaryReceiveAmount = activeReceiptLines.reduce(
    (s, r) => s + r.qty * r.item.unitCost,
    0
  );

  const validateBeforeConfirm = (): boolean => {
    if (!selectedOrder) return false;
    if (resolvedBranchId !== null && selectedOrder.branchId !== resolvedBranchId) {
      setValidationError('Đơn nhập không thuộc chi nhánh đang chọn.');
      return false;
    }
    if (
      selectedOrder.status !== 'PENDING_RECEIPT' &&
      selectedOrder.status !== 'PARTIALLY_RECEIVED'
    ) {
      setValidationError('Đơn nhập hàng này không ở trạng thái cho phép nhận hàng.');
      return false;
    }

    let totalReceiving = 0;
    for (const row of preparedReceiptLines) {
      if (row.raw.trim() === '') continue;
      if (!Number.isInteger(row.qty) || row.qty < 0) {
        setValidationError(
          `Số lượng thực nhận của SKU ${row.item.sku} phải là số nguyên không âm.`
        );
        return false;
      }
      if (row.qty > row.remaining) {
        setValidationError(
          `SKU ${row.item.sku}: số lượng thực nhận (${row.qty}) vượt quá số lượng còn lại (${row.remaining}).`
        );
        return false;
      }
      totalReceiving += row.qty;
    }

    if (totalReceiving <= 0) {
      setValidationError('Vui lòng nhập số lượng thực nhận lớn hơn 0 cho ít nhất một dòng hàng.');
      return false;
    }

    setValidationError(null);
    return true;
  };

  const handleRequestSubmitReceipt = () => {
    if (inFlightSubmitRef.current || isSubmittingReceipt || isLoadingSelectedOrder) return;
    if (!receiptAttemptRef.current && !validateBeforeConfirm()) return;
    setConfirmOpen(true);
  };

  const handleConfirmSubmitReceipt = async () => {
    if (
      !selectedOrder ||
      inFlightSubmitRef.current ||
      isSubmittingReceipt ||
      isLoadingSelectedOrder
    ) return;
    if (!receiptAttemptRef.current && !validateBeforeConfirm()) return;
    if (!receiptAttemptRef.current) {
      receiptAttemptRef.current = {
        key: createUuidV4(),
        payload: {
          po_id: selectedOrder.poId,
          note: receiptNote.trim() || null,
          items: activeReceiptLines.map((row) => ({
            po_item_id: row.item.poItemId,
            variant_id: row.item.variantId,
            received_qty: row.qty,
          })),
        },
      };
    }
    const attempt = receiptAttemptRef.current;
    inFlightSubmitRef.current = true;
    setIsSubmittingReceipt(true);
    let saved = false;

    try {
      const res = await createPurchaseReceipt(attempt.payload, attempt.key);
      setConfirmOpen(false);
      if (!res.ok) {
        const status = res.error.status;
        const definiteRejection =
          status >= 400 && status < 500 && ![408, 425, 429].includes(status);
        if (definiteRejection) {
          receiptAttemptRef.current = null;
          setReceiptOutcomeUnknown(false);
          setValidationError(res.error.message);
          setToast({ tone: 'error', message: res.error.message });
        } else {
          setReceiptOutcomeUnknown(true);
          setValidationError(
            'Chưa rõ kết quả nhập kho. Thử lại phiếu này hoặc kiểm tra lịch sử trước khi tạo phiếu mới.'
          );
          setToast({ tone: 'warning', message: res.error.message });
        }
        return;
      }

      saved = true;
      receiptAttemptRef.current = null;
      setReceiptOutcomeUnknown(false);
      setValidationError(null);

      const mergedResult: PurchaseReceiptItem = {
        ...res.data,
        poNumber:
          res.data.poNumber && !res.data.poNumber.startsWith('PO-0')
            ? res.data.poNumber
            : selectedOrder.poNumber,
        branchName:
          res.data.branchName && !res.data.branchName.startsWith('Chi nhánh #0')
            ? res.data.branchName
            : selectedOrder.branchName,
        totalReceivedQty:
          res.data.totalReceivedQty > 0 ? res.data.totalReceivedQty : summaryReceiveQty,
        totalAmount:
          res.data.totalAmount > 0 ? res.data.totalAmount : summaryReceiveAmount,
      };
      setReceiptResult(mergedResult);
      setToast({
        tone: 'success',
        message: `Đã nhập kho thành công phiếu ${mergedResult.receiptNumber}. Tồn kho chi nhánh và trạng thái đơn nhập đã được cập nhật.`,
      });

      refreshPending();
      refreshHistory();
      const updatedPoRes = await getPurchaseOrderById(attempt.payload.po_id);
      if (updatedPoRes.ok) {
        const updatedPo = updatedPoRes.data;
        if (updatedPo.status === 'PENDING_RECEIPT' || updatedPo.status === 'PARTIALLY_RECEIVED') {
          setSelectedOrder(updatedPo);
          const nextMap: Record<number, string> = {};
          updatedPo.items.forEach((it) => {
            nextMap[it.poItemId] = String(Math.max(0, it.orderedQty - it.receivedQty));
          });
          setReceiveQtyMap(nextMap);
        } else {
          setSelectedOrder(null);
        }
      } else {
        setSelectedOrder(null);
      }
    } catch {
      setConfirmOpen(false);
      if (saved) {
        setSelectedOrder(null);
        setToast({
          tone: 'warning',
          message: 'Phiếu đã lưu nhưng chưa tải được đơn nhập. Vui lòng làm mới dữ liệu.',
        });
      } else {
        setReceiptOutcomeUnknown(true);
        setValidationError(
          'Chưa rõ kết quả nhập kho. Thử lại phiếu này trước khi tạo phiếu mới.'
        );
      }
    } finally {
      inFlightSubmitRef.current = false;
      setIsSubmittingReceipt(false);
    }
  };

  const detailReceiptId = detailReceipt?.receiptId;
  useEffect(() => {
    if (detailReceiptId === undefined) return;
    let ignore = false;
    setIsLoadingDetailReceipt(true);
    void getPurchaseReceiptById(detailReceiptId).then((res) => {
      if (ignore) return;
      setIsLoadingDetailReceipt(false);
      if (res.ok) setDetailReceipt(res.data);
    });
    return () => { ignore = true; };
  }, [detailReceiptId]);

  return (
    <div className="space-y-5">
      <PageHeader
        title="Nhận hàng & Nhập kho"
        description="Tiếp nhận hàng từ đơn nhập, ghi nhận số lượng thực nhận và cập nhật tồn kho chi nhánh."
        actions={
          <button
            type="button"
            onClick={() => {
              refreshPending();
              refreshHistory();
            }}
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

      {receiptOutcomeUnknown && (
        <div role="alert" className="p-3 rounded-[8px] border border-[#F59E0B] bg-[#FFFBEB] text-[13px] text-[#92400E]">
          Phiếu trước chưa rõ kết quả. Không tải lại hoặc đóng trang; hãy thử lại để dùng cùng mã và dữ liệu.
        </div>
      )}

      {/* Backend Receipt Result Highlight Card */}
      {receiptResult && (
        <div className="p-4 rounded-[12px] bg-[#F0FDF4] border border-[#BBF7D0] flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
          <div className="flex items-start gap-3">
            <div className="w-9 h-9 rounded-full bg-white border border-[#BBF7D0] text-[#16A34A] flex items-center justify-center shrink-0">
              <CheckCircle2 className="w-5 h-5" />
            </div>
            <div className="text-[13px] text-[#166534]">
              <p className="font-bold text-[#14532D]">
                Nhập kho thành công · Phiếu {receiptResult.receiptNumber}
              </p>
              <p className="mt-0.5">
                Đơn nhập <strong>{receiptResult.poNumber}</strong> · Chi nhánh{' '}
                <strong>{receiptResult.branchName}</strong> · Tổng thực nhận:{' '}
                <strong>{receiptResult.totalReceivedQty}</strong> sản phẩm (
                {formatVND(receiptResult.totalAmount)}).
              </p>
            </div>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <Link
              href="/inventory"
              className="h-[34px] px-3.5 rounded-[8px] bg-[#15803D] hover:bg-[#166534] text-white text-[12.5px] font-semibold inline-flex items-center gap-1.5"
            >
              <Warehouse className="w-3.5 h-3.5" />
              <span>Xem tồn kho</span>
            </Link>
            <button
              type="button"
              onClick={() => setReceiptResult(null)}
              className="h-[34px] px-3 rounded-[8px] border border-[#BBF7D0] bg-white text-[#166534] text-[12.5px] font-medium cursor-pointer"
            >
              Ẩn
            </button>
          </div>
        </div>
      )}

      {/* KPIs */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3.5">
        <StatCard
          label="Đơn nhập chờ tiếp nhận"
          value={totalReceivableOrders}
          hint="Trạng thái Chờ nhận / Nhận một phần"
          icon={<PackageCheck className="w-4 h-4" />}
          tone="amber"
        />
        <StatCard
          label="Phiếu nhập kho đã lập"
          value={receiptTotal}
          hint="Lịch sử nhập kho đã ghi nhận"
          icon={<ClipboardCheck className="w-4 h-4" />}
          tone="green"
        />
        <StatCard
          label="Chi nhánh thao tác"
          value={
            isAdmin
              ? branchFilter === 'all'
                ? 'Toàn hệ thống'
                : `Chi nhánh #${branchFilter}`
              : currentUser?.branchIds.length
                ? currentUser.branchIds.map((id) => `#${id}`).join(', ')
                : 'Chưa gán'
          }
          hint="Kiểm soát phân quyền theo chi nhánh"
          icon={<Warehouse className="w-4 h-4" />}
          tone="blue"
        />
      </div>

      {/* Tabs + Branch filter */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
        <div className="inline-flex p-1 rounded-[10px] bg-[#F4F4F5] border border-[#E4E4E7] self-start">
          <button
            type="button"
            onClick={() => setActiveTab('pending')}
            className={`h-[34px] px-3.5 rounded-[7px] text-[13px] font-semibold inline-flex items-center gap-1.5 transition-colors cursor-pointer ${
              activeTab === 'pending'
                ? 'bg-white text-[#09090B] shadow-2xs'
                : 'text-[#52525B] hover:text-[#09090B]'
            }`}
          >
            <PackageCheck className="w-4 h-4" />
            <span>Đơn cần nhận hàng ({totalReceivableOrders})</span>
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('history')}
            className={`h-[34px] px-3.5 rounded-[7px] text-[13px] font-semibold inline-flex items-center gap-1.5 transition-colors cursor-pointer ${
              activeTab === 'history'
                ? 'bg-white text-[#09090B] shadow-2xs'
                : 'text-[#52525B] hover:text-[#09090B]'
            }`}
          >
            <History className="w-4 h-4" />
            <span>Lịch sử phiếu nhận ({receiptTotal})</span>
          </button>
        </div>

        <select
          value={branchFilter}
          disabled={receiptFormLocked}
          onChange={(e) => handleBranchChange(e.target.value)}
          aria-label="Lọc theo chi nhánh"
          className="h-[36px] px-3 rounded-[8px] border border-[#E4E4E7] bg-white text-[13px] text-[#18181B] outline-none focus:border-[#18181B]"
        >
          <option value="all">
            {isAdmin ? 'Tất cả chi nhánh' : 'Chi nhánh được phân công'}
          </option>
          {branches.map((b) => (
            <option key={b.branchId} value={String(b.branchId)}>
              {b.branchCode ? `${b.branchCode} - ` : ''}
              {b.branchName}
            </option>
          ))}
        </select>
      </div>

      {/* TAB 1: PENDING POs + RECEIPT WORKSPACE */}
      {activeTab === 'pending' ? (
        <div className="grid grid-cols-1 xl:grid-cols-12 gap-5 items-start">
          {/* Left: Receivable POs list */}
          <div className="xl:col-span-5 polaris-card overflow-hidden">
            <div className="px-4 py-3 border-b border-[#E4E4E7] bg-[#FAFAFA] space-y-2.5">
              <div>
                <h2 className="text-[13.5px] font-bold text-[#09090B]">
                  Danh sách đơn nhập chờ nhận hàng
                </h2>
                <p className="text-[12px] text-[#71717A] mt-0.5">
                  Chọn một đơn nhập để kiểm đếm và tạo phiếu nhập kho.
                </p>
              </div>
              <div className="inline-flex p-0.5 rounded-[8px] bg-[#F4F4F5] border border-[#E4E4E7]">
                <button
                  type="button"
                  onClick={() => {
                    setLoadingPoId(null);
                    setPendingStatusFilter('PENDING_RECEIPT');
                    setPendingPage(1);
                  }}
                  className={`h-[30px] px-2.5 rounded-[6px] text-[12px] font-semibold transition-colors cursor-pointer ${
                    pendingStatusFilter === 'PENDING_RECEIPT'
                      ? 'bg-white text-[#09090B] shadow-2xs'
                      : 'text-[#52525B] hover:text-[#09090B]'
                  }`}
                >
                  Chờ nhận ({pendingReceiptTotal})
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setLoadingPoId(null);
                    setPendingStatusFilter('PARTIALLY_RECEIVED');
                    setPendingPage(1);
                  }}
                  className={`h-[30px] px-2.5 rounded-[6px] text-[12px] font-semibold transition-colors cursor-pointer ${
                    pendingStatusFilter === 'PARTIALLY_RECEIVED'
                      ? 'bg-white text-[#09090B] shadow-2xs'
                      : 'text-[#52525B] hover:text-[#09090B]'
                  }`}
                >
                  Nhận một phần ({partialReceiptTotal})
                </button>
              </div>
            </div>

            {isLoadingPending ? (
              <StatePanel
                kind="loading"
                title="Đang tải đơn nhập chờ nhận..."
                description="Vui lòng chờ trong giây lát."
              />
            ) : pendingError ? (
              <StatePanel
                kind="error"
                title="Không thể tải đơn nhập chờ nhận"
                description={pendingError}
                onRetry={refreshPending}
              />
            ) : pendingOrders.length === 0 ? (
              <StatePanel
                kind="empty"
                title="Không có đơn nhập nào đang chờ nhận"
                description="Tất cả đơn nhập trong phạm vi đã hoàn thành hoặc chưa có đơn mới."
                action={
                  <Link
                    href="/purchase-orders"
                    className="h-[34px] px-3.5 rounded-[8px] btn-glass text-[12.5px] font-semibold inline-flex items-center gap-1.5"
                  >
                    <span>Đi tới Đơn nhập hàng</span>
                    <ArrowRight className="w-3.5 h-3.5" />
                  </Link>
                }
              />
            ) : (
              <div className="divide-y divide-[#E4E4E7] max-h-[580px] overflow-y-auto admin-scroll">
                {pendingOrders.map((order) => {
                  const isSelected = selectedOrder?.poId === order.poId;
                  const meta =
                    PO_STATUS_META[order.status] ?? PO_STATUS_META.PENDING_RECEIPT;
                  return (
                    <button
                      key={order.poId}
                      type="button"
                      disabled={receiptFormLocked || isLoadingSelectedOrder}
                      onClick={() => openOrderForReceiving(order.poId)}
                      className={`w-full text-left p-4 transition-colors cursor-pointer ${
                        isSelected
                          ? 'bg-[#EFF6FF]/80 border-l-[3px] border-l-[#2563EB]'
                          : 'hover:bg-[#FAFAFA]'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-mono font-bold text-[13.5px] text-[#09090B]">
                          {order.poNumber}
                        </span>
                        <StatusPill
                          label={meta.label}
                          bg={meta.bg}
                          border={meta.border}
                          text={meta.text}
                        />
                      </div>
                      <p className="text-[12.5px] font-medium text-[#18181B] mt-1">
                        {order.supplierName}
                      </p>
                      <div className="mt-1.5 flex items-center justify-between text-[12px] text-[#71717A]">
                        <span>Kho: {order.branchName}</span>
                        <span className="font-mono font-semibold text-[#09090B]">
                          {formatVND(order.totalAmount)}
                        </span>
                      </div>
                      {order.expectedDeliveryDate && (
                        <p className="text-[11.5px] text-[#71717A] mt-1">
                          Dự kiến giao: {formatDateVN(order.expectedDeliveryDate.slice(0, 10))}
                        </p>
                      )}
                    </button>
                  );
                })}
              </div>
            )}

            {!isLoadingPending && !pendingError && activePendingTotal > 0 && (
              <PaginationBar
                page={pendingPage}
                pageSize={pendingPageSize}
                total={activePendingTotal}
                onPageChange={(page) => {
                  setLoadingPoId(null);
                  setPendingPage(page);
                }}
                onPageSizeChange={(size) => {
                  setLoadingPoId(null);
                  setPendingPageSize(size);
                  setPendingPage(1);
                }}
              />
            )}
          </div>

          {/* Right: Create Purchase Receipt form */}
          <div className="xl:col-span-7 polaris-card overflow-hidden">
            <div className="px-4 py-3 border-b border-[#E4E4E7] bg-[#FAFAFA] flex items-center justify-between gap-2">
              <div>
                <h2 className="text-[13.5px] font-bold text-[#09090B]">
                  Lập phiếu nhận hàng &amp; Nhập kho
                </h2>
                <p className="text-[12px] text-[#71717A] mt-0.5">
                  Nhập số lượng thực nhận từng biến thể SKU (hỗ trợ nhận nhiều đợt).
                </p>
              </div>
              {selectedOrder && (
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    disabled={receiptFormLocked}
                    onClick={handleFillAllRemaining}
                    className="h-[30px] px-2.5 rounded-[7px] btn-glass text-[12px] font-medium cursor-pointer"
                  >
                    Điền đủ còn lại
                  </button>
                  <button
                    type="button"
                    disabled={receiptFormLocked}
                    onClick={handleClearAllQuantities}
                    className="h-[30px] px-2.5 rounded-[7px] btn-glass text-[12px] font-medium cursor-pointer"
                  >
                    Đặt về 0
                  </button>
                </div>
              )}
            </div>

            {isLoadingSelectedOrder ? (
              <StatePanel
                kind="loading"
                title="Đang tải chi tiết đơn nhập..."
                description="Đang lấy danh sách biến thể và số lượng còn lại."
              />
            ) : !selectedOrder ? (
              <StatePanel
                kind="empty"
                title="Chưa chọn đơn nhập hàng"
                description="Chọn một đơn nhập ở cột bên trái để đối chiếu số lượng thực nhận và tạo phiếu nhập kho."
              />
            ) : (
              <div className="p-4 space-y-4">
                {selectedOrder.status !== 'PENDING_RECEIPT' &&
                  selectedOrder.status !== 'PARTIALLY_RECEIVED' && (
                    <ToastBanner
                      tone="warning"
                      message={`Đơn nhập ${selectedOrder.poNumber} hiện ở trạng thái "${(PO_STATUS_META[selectedOrder.status] ?? PO_STATUS_META.PENDING_RECEIPT).label}", không thể lập thêm phiếu nhận hàng.`}
                      onDismiss={() => {}}
                    />
                  )}

                {validationError && (
                  <ToastBanner
                    tone="error"
                    message={validationError}
                    onDismiss={() => setValidationError(null)}
                  />
                )}

                <div className="grid grid-cols-2 sm:grid-cols-3 gap-3 p-3.5 rounded-[10px] bg-[#FAFAFA] border border-[#E4E4E7] text-[12.5px]">
                  <div>
                    <p className="text-[#71717A]">Đơn nhập hàng</p>
                    <p className="font-mono font-bold text-[#09090B] mt-0.5">
                      {selectedOrder.poNumber}
                    </p>
                  </div>
                  <div>
                    <p className="text-[#71717A]">Nhà cung cấp</p>
                    <p className="font-semibold text-[#09090B] mt-0.5">
                      {selectedOrder.supplierName}
                    </p>
                  </div>
                  <div>
                    <p className="text-[#71717A]">Chi nhánh nhập kho</p>
                    <p className="font-semibold text-[#09090B] mt-0.5">
                      {selectedOrder.branchName}
                    </p>
                  </div>
                </div>

                {/* Comparison table */}
                <div className="border border-[#E4E4E7] rounded-[10px] overflow-hidden">
                  <div className="overflow-x-auto">
                    <table className="w-full text-left border-collapse">
                      <thead>
                        <tr className="border-b border-[#E4E4E7] bg-[#FAFAFA] text-[11.5px] font-semibold text-[#71717A]">
                          <th className="px-3 py-2.5">Biến thể (SKU)</th>
                          <th className="px-3 py-2.5 text-right">Đặt</th>
                          <th className="px-3 py-2.5 text-right">Đã nhận</th>
                          <th className="px-3 py-2.5 text-right">Còn lại</th>
                          <th className="px-3 py-2.5 text-right w-[130px]">
                            Thực nhận đợt này
                          </th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-[#E4E4E7] text-[12.5px]">
                        {preparedReceiptLines.map(({ item, remaining, raw, qty }) => {
                          const isInvalid =
                            raw.trim() !== '' &&
                            (!Number.isInteger(qty) || qty < 0 || qty > remaining);
                          return (
                            <tr key={item.poItemId}>
                              <td className="px-3 py-2.5">
                                <p className="font-semibold text-[#09090B]">
                                  {item.productName}
                                </p>
                                <p className="text-[11.5px] text-[#71717A] font-mono">
                                  {item.sku}
                                  {item.color || item.size
                                    ? ` · ${[item.color, item.size].filter(Boolean).join(' / ')}`
                                    : ''}{' '}
                                  · {formatVND(item.unitCost)}
                                </p>
                              </td>
                              <td className="px-3 py-2.5 text-right font-mono tabular-nums">
                                {item.orderedQty}
                              </td>
                              <td className="px-3 py-2.5 text-right font-mono tabular-nums text-[#15803D]">
                                {item.receivedQty}
                              </td>
                              <td className="px-3 py-2.5 text-right font-mono tabular-nums font-semibold">
                                {remaining}
                              </td>
                              <td className="px-3 py-2.5">
                                <input
                                  type="number"
                                  min={0}
                                  max={remaining}
                                  step={1}
                                  disabled={remaining === 0 || receiptFormLocked}
                                  value={raw}
                                  onChange={(e) => {
                                    setReceiveQtyMap((prev) => ({
                                      ...prev,
                                      [item.poItemId]: e.target.value,
                                    }));
                                    setValidationError(null);
                                  }}
                                  className={`w-full h-[34px] px-2.5 rounded-[7px] border text-right font-mono tabular-nums outline-none disabled:bg-[#F4F4F5] ${
                                    isInvalid
                                      ? 'border-[#DC2626] bg-[#FEF2F2] text-[#991B1B]'
                                      : 'border-[#E4E4E7] bg-white focus:border-[#18181B]'
                                  }`}
                                />
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                </div>

                <div>
                  <label className="block text-[12.5px] font-semibold text-[#18181B] mb-1">
                    Ghi chú phiếu nhận hàng
                  </label>
                  <input
                    type="text"
                    value={receiptNote}
                    disabled={receiptFormLocked}
                    onChange={(e) => setReceiptNote(e.target.value)}
                    placeholder="VD: Đã kiểm đếm đủ kiện, hàng nguyên tem mác..."
                    className="w-full h-[38px] px-3 rounded-[8px] border border-[#E4E4E7] bg-white text-[13px] outline-none focus:border-[#18181B]"
                  />
                </div>

                <div className="pt-2 border-t border-[#E4E4E7] flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
                  <div className="text-[13px] text-[#52525B]">
                    Tổng nhập đợt này:{' '}
                    <strong className="font-mono text-[#09090B]">
                      {summaryReceiveQty} SP
                    </strong>{' '}
                    · Giá trị:{' '}
                    <strong className="font-mono text-[#09090B]">
                      {formatVND(summaryReceiveAmount)}
                    </strong>
                  </div>

                  <button
                    type="button"
                    disabled={
                      isSubmittingReceipt || isLoadingSelectedOrder ||
                      (!receiptOutcomeUnknown && selectedOrder.status !== 'PENDING_RECEIPT' &&
                        selectedOrder.status !== 'PARTIALLY_RECEIVED')
                    }
                    onClick={handleRequestSubmitReceipt}
                    className="h-[38px] px-5 rounded-[8px] btn-blue-glow text-[13px] font-semibold inline-flex items-center justify-center gap-1.5 disabled:opacity-55 cursor-pointer"
                  >
                    {isSubmittingReceipt ? (
                      <Loader2 className="w-4 h-4 animate-spin" />
                    ) : (
                      <PackageCheck className="w-4 h-4" />
                    )}
                    <span>{receiptOutcomeUnknown ? 'Thử lại phiếu này' : 'Xác nhận nhập kho'}</span>
                  </button>
                </div>
              </div>
            )}
          </div>
        </div>
      ) : (
        /* TAB 2: RECEIPT HISTORY */
        <div className="space-y-3.5">
          <div className="polaris-card p-3.5 flex items-center gap-2.5">
            <div className="relative flex-1 min-w-0">
              <Search className="w-4 h-4 text-[#71717A] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="text"
                value={receiptSearch}
                maxLength={120}
                onChange={(e) => setReceiptSearch(e.target.value)}
                placeholder="Tìm theo mã phiếu nhận (PR/GRN), mã đơn nhập (PO) hoặc ghi chú..."
                className="w-full h-[36px] pl-9 pr-3 rounded-[8px] border border-[#E4E4E7] bg-white text-[13px] outline-none focus:border-[#18181B]"
              />
            </div>
          </div>

          <div className="polaris-card overflow-hidden">
            {isLoadingHistory ? (
              <StatePanel
                kind="loading"
                title="Đang tải lịch sử phiếu nhận hàng..."
                description="Vui lòng chờ trong giây lát."
              />
            ) : historyError ? (
              <StatePanel
                kind="error"
                title="Không thể tải lịch sử phiếu nhận hàng"
                description={historyError}
                onRetry={refreshHistory}
              />
            ) : receipts.length === 0 ? (
              <StatePanel
                kind="empty"
                title="Chưa có phiếu nhận hàng nào"
                description="Các phiếu nhập kho đã hoàn tất sẽ được lưu trữ đầy đủ tại đây."
              />
            ) : (
              <>
                <div className="overflow-x-auto">
                  <table className="w-full text-left border-collapse">
                    <thead>
                      <tr className="border-b border-[#E4E4E7] bg-[#FAFAFA] text-[11.5px] font-semibold uppercase tracking-[0.04em] text-[#71717A]">
                        <th className="px-4 py-3">Mã phiếu nhận</th>
                        <th className="px-4 py-3">Đơn nhập &amp; Chi nhánh</th>
                        <th className="px-4 py-3">Người tiếp nhận</th>
                        <th className="px-4 py-3 text-right">Tổng SL nhập</th>
                        <th className="px-4 py-3 text-right">Giá trị nhập</th>
                        <th className="px-4 py-3 text-right">Thao tác</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[#E4E4E7] text-[13px]">
                      {receipts.map((rec) => (
                        <tr
                          key={rec.receiptId}
                          className="hover:bg-[#FAFAFA]/80 transition-colors"
                        >
                          <td className="px-4 py-3.5">
                            <span className="font-mono font-bold text-[#09090B]">
                              {rec.receiptNumber}
                            </span>
                            <p className="text-[11.5px] text-[#71717A] mt-0.5">
                              {formatDateTimeVN(rec.receivedAt)}
                            </p>
                          </td>
                          <td className="px-4 py-3.5">
                            <p className="font-mono font-semibold text-[#18181B]">
                              {rec.poNumber}
                            </p>
                            <p className="text-[12px] text-[#52525B] mt-0.5">
                              {rec.branchName}
                            </p>
                          </td>
                          <td className="px-4 py-3.5 text-[#18181B]">
                            {rec.receivedByName ||
                              (rec.receivedBy ? `User #${rec.receivedBy}` : '—')}
                          </td>
                          <td className="px-4 py-3.5 text-right font-mono font-semibold tabular-nums text-[#15803D]">
                            +{rec.totalReceivedQty}
                          </td>
                          <td className="px-4 py-3.5 text-right font-mono font-semibold tabular-nums text-[#09090B]">
                            {formatVND(rec.totalAmount)}
                          </td>
                          <td className="px-4 py-3.5 text-right">
                            <button
                              type="button"
                              onClick={() => setDetailReceipt(rec)}
                              className="h-[30px] px-2.5 rounded-[7px] btn-glass text-[12px] font-medium inline-flex items-center gap-1 cursor-pointer"
                            >
                              <Eye className="w-3.5 h-3.5" />
                              <span>Chi tiết</span>
                            </button>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>

                <PaginationBar
                  page={receiptPage}
                  pageSize={receiptPageSize}
                  total={receiptTotal}
                  onPageChange={setReceiptPage}
                  onPageSizeChange={(size) => {
                    setReceiptPageSize(size);
                    setReceiptPage(1);
                  }}
                />
              </>
            )}
          </div>
        </div>
      )}

      {/* Confirmation dialog before committing receipt */}
      <ConfirmDialog
        open={confirmOpen && selectedOrder !== null}
        title="Xác nhận lập phiếu nhận hàng & cộng tồn kho"
        confirmLabel={receiptOutcomeUnknown ? 'Thử lại phiếu này' : 'Xác nhận nhập kho'}
        isSubmitting={isSubmittingReceipt}
        onClose={() => setConfirmOpen(false)}
        onConfirm={() => void handleConfirmSubmitReceipt()}
        description={
          selectedOrder && (
            <div className="space-y-2.5">
              <p>
                Bạn sắp xác nhận nhập kho cho đơn{' '}
                <strong>{selectedOrder.poNumber}</strong> tại{' '}
                <strong>{selectedOrder.branchName}</strong>:
              </p>
              <ul className="list-disc pl-5 space-y-1 text-[13px]">
                <li>
                  Số mặt hàng thực nhận:{' '}
                  <strong>{activeReceiptLines.length} dòng biến thể</strong>
                </li>
                <li>
                  Tổng số lượng cộng tồn kho:{' '}
                  <strong className="text-[#15803D]">+{summaryReceiveQty}</strong>
                </li>
                <li>
                  Tổng giá trị nhập đợt này:{' '}
                  <strong>{formatVND(summaryReceiveAmount)}</strong>
                </li>
              </ul>
              <p className="text-[12px] text-[#71717A]">
                Hệ thống sẽ ghi nhận phiếu nhập, tăng tồn kho thực tế, ghi lịch sử biến động kho và cập nhật trạng thái đơn nhập trong cùng một giao dịch.
              </p>
            </div>
          )
        }
      />

      {/* Receipt Detail Modal */}
      <ModalDialog
        open={detailReceipt !== null}
        title={
          detailReceipt
            ? `Chi tiết phiếu nhận: ${detailReceipt.receiptNumber}`
            : 'Chi tiết phiếu nhận'
        }
        subtitle={
          detailReceipt
            ? `Đơn nhập ${detailReceipt.poNumber} · ${detailReceipt.branchName}`
            : undefined
        }
        onClose={() => setDetailReceipt(null)}
        maxWidthClass="max-w-[700px]"
        footer={
          <button
            type="button"
            onClick={() => setDetailReceipt(null)}
            className="h-[36px] px-4 rounded-[8px] btn-glass text-[13px] font-medium cursor-pointer"
          >
            Đóng
          </button>
        }
      >
        {detailReceipt && (
          <div className="space-y-4 text-[13px]">
            {isLoadingDetailReceipt && (
              <p className="text-[12px] text-[#2563EB] flex items-center gap-1.5">
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
                Đang tải chi tiết phiếu nhận...
              </p>
            )}
            <div className="grid grid-cols-2 gap-3 p-3.5 rounded-[10px] bg-[#FAFAFA] border border-[#E4E4E7]">
              <div>
                <p className="text-[11.5px] text-[#71717A]">Thời gian nhập kho</p>
                <p className="font-medium text-[#09090B] mt-0.5">
                  {formatDateTimeVN(detailReceipt.receivedAt)}
                </p>
              </div>
              <div>
                <p className="text-[11.5px] text-[#71717A]">Người tiếp nhận</p>
                <p className="font-medium text-[#09090B] mt-0.5">
                  {detailReceipt.receivedByName ||
                    (detailReceipt.receivedBy ? `User #${detailReceipt.receivedBy}` : '—')}
                </p>
              </div>
              {detailReceipt.note && (
                <div className="col-span-2">
                  <p className="text-[11.5px] text-[#71717A]">Ghi chú</p>
                  <p className="text-[#18181B] mt-0.5">{detailReceipt.note}</p>
                </div>
              )}
            </div>

            <div className="border border-[#E4E4E7] rounded-[10px] overflow-hidden">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="border-b border-[#E4E4E7] bg-[#FAFAFA] text-[11.5px] font-semibold text-[#71717A]">
                    <th className="px-3 py-2.5">SKU / Biến thể</th>
                    <th className="px-3 py-2.5 text-right">SL thực nhận</th>
                    <th className="px-3 py-2.5 text-right">Đơn giá</th>
                    <th className="px-3 py-2.5 text-right">Thành tiền</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#E4E4E7] text-[12.5px]">
                  {detailReceipt.items.map((it) => (
                    <tr key={it.receiptItemId || it.variantId}>
                      <td className="px-3 py-2.5">
                        <p className="font-semibold text-[#09090B]">{it.productName}</p>
                        <p className="text-[11.5px] text-[#71717A] font-mono">
                          {it.sku}
                          {it.color || it.size
                            ? ` · ${[it.color, it.size].filter(Boolean).join(' / ')}`
                            : ''}
                        </p>
                      </td>
                      <td className="px-3 py-2.5 text-right font-mono font-semibold text-[#15803D]">
                        +{it.receivedQty}
                      </td>
                      <td className="px-3 py-2.5 text-right font-mono tabular-nums">
                        {formatVND(it.unitCost)}
                      </td>
                      <td className="px-3 py-2.5 text-right font-mono font-semibold tabular-nums">
                        {formatVND(it.lineTotal)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )}
      </ModalDialog>
    </div>
  );
}
