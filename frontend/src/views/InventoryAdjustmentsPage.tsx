'use client';

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import Link from 'next/link';
import {
  AlertTriangle,
  CheckCircle2,
  ClipboardCheck,
  Eye,
  Loader2,
  Plus,
  RefreshCw,
  Search,
  Trash2,
  XCircle,
} from 'lucide-react';
import { useAdminContext } from '../context/AdminContext';
import {
  listAllInventory,
  listAllProcurementBranches,
} from '../services/adminV2Api';
import {
  createInventoryAdjustment,
  decideInventoryAdjustment,
  getInventoryAdjustmentById,
  listAllInventoryAdjustments,
  listInventoryAdjustments,
} from '../services/adminV3Api';
import { BranchItem, InventoryLevelItem } from '../types/adminV2';
import {
  ADJUSTMENT_STATUS_META,
  StockAdjustmentItem,
} from '../types/adminV3';
import { formatNumber } from '../utils/format';
import {
  ConfirmDialog,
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

interface DraftCountLine {
  branchId: number;
  variantId: number;
  sku: string;
  productName: string;
  systemQty: number;
  reservedQty: number;
  actualQty: string;
}

export function InventoryAdjustmentsPage() {
  const { currentUser } = useAdminContext();
  const isAdmin = currentUser?.role === 'ADMIN';
  const canApprove =
    currentUser?.role === 'ADMIN' || currentUser?.role === 'BRANCH_MANAGER';
  const userBranchIds = useMemo(
    () => currentUser?.branchIds ?? [],
    [currentUser?.branchIds]
  );

  const [branches, setBranches] = useState<BranchItem[]>([]);
  const [branchError, setBranchError] = useState<string | null>(null);

  const [adjustments, setAdjustments] = useState<StockAdjustmentItem[]>([]);
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(15);
  const [searchInput, setSearchInput] = useState('');
  const [debouncedQuery, setDebouncedQuery] = useState('');
  const [branchFilter, setBranchFilter] = useState<string>('all');
  const [statusFilter, setStatusFilter] = useState<string>('all');
  const [isLoading, setIsLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [toast, setToast] = useState<{
    tone: 'success' | 'error' | 'warning';
    message: string;
  } | null>(null);

  const [createOpen, setCreateOpen] = useState(false);
  const [createBranchId, setCreateBranchId] = useState('');
  const [createReason, setCreateReason] = useState('');
  const [skuSearch, setSkuSearch] = useState('');
  const [inventoryOptions, setInventoryOptions] = useState<InventoryLevelItem[]>([]);
  const [loadedStockBranchId, setLoadedStockBranchId] = useState<number | null>(null);
  const [stockLoadError, setStockLoadError] = useState<string | null>(null);
  const [isSearchingStock, setIsSearchingStock] = useState(false);
  const [draftLines, setDraftLines] = useState<DraftCountLine[]>([]);
  const stockSearchRequestRef = useRef(0);
  const [formErrors, setFormErrors] = useState<Record<string, string>>({});
  const [formServerError, setFormServerError] = useState<string | null>(null);
  const [isSubmittingCreate, setIsSubmittingCreate] = useState(false);

  const [detailAdj, setDetailAdj] = useState<StockAdjustmentItem | null>(null);
  const [loadedDetailId, setLoadedDetailId] = useState<number | null>(null);
  const [detailLoadError, setDetailLoadError] = useState<string | null>(null);
  const [detailActionError, setDetailActionError] = useState<string | null>(null);
  const [isLoadingDetail, setIsLoadingDetail] = useState(false);
  const [variantMetaMap, setVariantMetaMap] = useState<
    Record<number, { sku: string; productName: string }>
  >({});
  const variantMetaRef = useRef<Record<number, { sku: string; productName: string }>>({});
  const [conflictHint, setConflictHint] = useState<string | null>(null);
  const [rejectOpen, setRejectOpen] = useState(false);
  const [rejectReason, setRejectReason] = useState('');
  const [rejectError, setRejectError] = useState<string | null>(null);
  const [approveConfirmOpen, setApproveConfirmOpen] = useState(false);
  const [isSubmittingDecision, setIsSubmittingDecision] = useState(false);

  const branchNameMap = useMemo(() => {
    const map = new Map<number, string>();
    branches.forEach((b) => {
      map.set(b.branchId, b.branchCode ? `${b.branchCode} - ${b.branchName}` : b.branchName);
    });
    return map;
  }, [branches]);

  const formatBranchLabel = useCallback(
    (id: number) => branchNameMap.get(id) ?? `Chi nhánh #${id}`,
    [branchNameMap]
  );

  const mergeVariantMeta = useCallback(
    (entries: Array<{ variantId: number; sku: string; productName: string }>) => {
      if (entries.length === 0) return;
      let changed = false;
      const next = { ...variantMetaRef.current };
      for (const entry of entries) {
        if (!entry.variantId || !entry.sku) continue;
        const prev = next[entry.variantId];
        if (!prev || prev.sku !== entry.sku || prev.productName !== entry.productName) {
          next[entry.variantId] = {
            sku: entry.sku,
            productName: entry.productName,
          };
          changed = true;
        }
      }
      if (changed) {
        variantMetaRef.current = next;
        setVariantMetaMap(next);
      }
    },
    []
  );

  const activeBranches = useMemo(
    () => branches.filter((b) => b.isActive),
    [branches]
  );

  const activeBranchIds = useMemo(
    () => new Set(activeBranches.map((b) => b.branchId)),
    [activeBranches]
  );

  const selectedBranchId = branchFilter !== 'all' ? Number(branchFilter) : null;
  const canQuerySelectedBranchOnServer =
    selectedBranchId !== null &&
    activeBranchIds.has(selectedBranchId) &&
    (isAdmin || userBranchIds.includes(selectedBranchId));
  const needsClientBranchFilter =
    selectedBranchId !== null && !canQuerySelectedBranchOnServer;

  useEffect(() => {
    const timer = setTimeout(() => {
      setDebouncedQuery(searchInput.trim());
      setPage(1);
    }, 300);
    return () => clearTimeout(timer);
  }, [searchInput]);

  useEffect(() => {
    const loadBranches = async () => {
      const res = await listAllProcurementBranches({ silentAuth: true });
      if (res.ok) setBranches(res.data);
      else setBranchError(res.error.message);
    };
    const loadVariantDirectory = async () => {
      const res = await listAllInventory();
      if (res.ok) {
        mergeVariantMeta(
          res.data.map((inv) => ({
            variantId: inv.variantId,
            sku: inv.sku,
            productName: inv.productName,
          }))
        );
      }
    };
    void loadBranches();
    void loadVariantDirectory();
  }, [mergeVariantMeta]);

  const listRequestRef = useRef(0);
  const detailRequestRef = useRef(0);

  const fetchAdjustments = useCallback(async () => {
    const request = ++listRequestRef.current;
    setIsLoading(true);
    setLoadError(null);

    if (!needsClientBranchFilter) {
      const res = await listInventoryAdjustments({
        branchId: canQuerySelectedBranchOnServer ? selectedBranchId : null,
        status: statusFilter,
        q: debouncedQuery,
        page,
        pageSize,
      });
      if (request !== listRequestRef.current) return;
      if (res.ok) {
        if (page > 1 && res.data.items.length === 0 && res.data.total > 0) {
          setPage(Math.max(1, Math.ceil(res.data.total / pageSize)));
          setIsLoading(false);
          return;
        }
        setAdjustments(res.data.items);
        setTotal(res.data.total);
      } else {
        setAdjustments([]);
        setTotal(0);
        setLoadError(res.error.message);
      }
      setIsLoading(false);
      return;
    }

    const res = await listAllInventoryAdjustments({
      branchId: null,
      status: statusFilter,
      q: debouncedQuery,
    });
    if (request !== listRequestRef.current) return;
    if (!res.ok) {
      setAdjustments([]);
      setTotal(0);
      setLoadError(res.error.message);
      setIsLoading(false);
      return;
    }

    const filtered = res.data.filter((item) => item.branchId === selectedBranchId);
    const maxPage = Math.max(1, Math.ceil(filtered.length / pageSize));
    const safePage = Math.min(page, maxPage);
    if (safePage !== page) {
      setPage(safePage);
    }
    const start = (safePage - 1) * pageSize;
    setAdjustments(filtered.slice(start, start + pageSize));
    setTotal(filtered.length);
    setIsLoading(false);
  }, [
    needsClientBranchFilter,
    canQuerySelectedBranchOnServer,
    selectedBranchId,
    statusFilter,
    debouncedQuery,
    page,
    pageSize,
  ]);

  useEffect(() => {
    void fetchAdjustments();
  }, [fetchAdjustments]);

  const selectedCreateBranchId = /^\d+$/.test(createBranchId)
    ? Number(createBranchId)
    : null;
  const isStockReadyForBranch =
    selectedCreateBranchId !== null &&
    !isSearchingStock &&
    loadedStockBranchId === selectedCreateBranchId;

  useEffect(() => {
    const request = ++stockSearchRequestRef.current;
    if (!createOpen || selectedCreateBranchId === null) {
      setInventoryOptions([]);
      setLoadedStockBranchId(null);
      setStockLoadError(null);
      setIsSearchingStock(false);
      return;
    }
    let active = true;
    const targetBranchId = selectedCreateBranchId;
    setInventoryOptions([]);
    setLoadedStockBranchId(null);
    setStockLoadError(null);
    setIsSearchingStock(true);
    const timer = setTimeout(async () => {
      const res = await listAllInventory({
        branchId: targetBranchId,
        q: skuSearch.trim(),
      });
      if (!active || request !== stockSearchRequestRef.current) return;
      if (res.ok) {
        const scoped = res.data
          .filter((inv) => inv.branchId === 0 || inv.branchId === targetBranchId)
          .map((inv) =>
            inv.branchId === 0 ? { ...inv, branchId: targetBranchId } : inv
          );
        mergeVariantMeta(
          scoped.map((inv) => ({
            variantId: inv.variantId,
            sku: inv.sku,
            productName: inv.productName,
          }))
        );
        setInventoryOptions(scoped);
        setLoadedStockBranchId(targetBranchId);
        setStockLoadError(null);
      } else {
        setInventoryOptions([]);
        setLoadedStockBranchId(null);
        setStockLoadError(res.error.message);
      }
      setIsSearchingStock(false);
    }, 250);
    return () => {
      active = false;
      clearTimeout(timer);
    };
  }, [createOpen, selectedCreateBranchId, skuSearch, mergeVariantMeta]);

  const openCreateModal = () => {
    const defaultBranch = activeBranches[0] ? String(activeBranches[0].branchId) : '';
    stockSearchRequestRef.current += 1;
    setCreateBranchId(defaultBranch);
    setCreateReason('');
    setSkuSearch('');
    setInventoryOptions([]);
    setLoadedStockBranchId(null);
    setStockLoadError(null);
    setIsSearchingStock(Boolean(defaultBranch));
    setDraftLines([]);
    setFormErrors({});
    setFormServerError(null);
    setCreateOpen(true);
  };

  const handleAddLine = (inv: InventoryLevelItem) => {
    if (
      !isStockReadyForBranch ||
      selectedCreateBranchId === null ||
      inv.branchId !== selectedCreateBranchId
    ) {
      return;
    }
    mergeVariantMeta([
      {
        variantId: inv.variantId,
        sku: inv.sku,
        productName: inv.productName,
      },
    ]);
    if (draftLines.some((l) => l.variantId === inv.variantId)) return;
    setDraftLines((prev) => [
      ...prev,
      {
        branchId: inv.branchId,
        variantId: inv.variantId,
        sku: inv.sku,
        productName: inv.productName,
        systemQty: inv.onHandQty,
        reservedQty: inv.reservedQty,
        actualQty: String(inv.onHandQty),
      },
    ]);
    setFormErrors((prev) => ({ ...prev, items: '' }));
  };

  const handleCreateSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isSubmittingCreate || !isStockReadyForBranch || selectedCreateBranchId === null) {
      return;
    }
    setFormServerError(null);

    const errors: Record<string, string> = {};
    const bId = selectedCreateBranchId;
    if (!Number.isInteger(bId) || bId < 1) {
      errors.branchId = 'Vui lòng chọn chi nhánh kiểm kê.';
    }
    if (!createReason.trim()) {
      errors.reason = 'Vui lòng nhập lý do kiểm kê / điều chỉnh.';
    }
    if (draftLines.length === 0) {
      errors.items = 'Cần chọn ít nhất 1 biến thể để ghi nhận số kiểm đếm.';
    } else if (draftLines.some((line) => line.branchId !== bId)) {
      errors.items = 'Danh sách biến thể không khớp với chi nhánh đang chọn. Vui lòng chọn lại.';
    } else {
      for (const line of draftLines) {
        const raw = line.actualQty.trim();
        const qty = Number(raw);
        if (raw === '' || !Number.isInteger(qty) || qty < 0) {
          errors.items = `Số lượng thực tế của SKU ${line.sku} phải là số nguyên >= 0.`;
          break;
        }
        if (qty < line.reservedQty) {
          errors.items = `SKU ${line.sku}: số thực tế (${qty}) không thể nhỏ hơn lượng đang giữ cho đơn hàng (${line.reservedQty}).`;
          break;
        }
      }
    }

    setFormErrors(errors);
    if (Object.keys(errors).length > 0) return;

    setIsSubmittingCreate(true);
    const res = await createInventoryAdjustment({
      branch_id: bId,
      reason: createReason.trim(),
      items: draftLines.map((line) => ({
        variant_id: line.variantId,
        actual_qty: Math.trunc(Number(line.actualQty)),
      })),
    });
    setIsSubmittingCreate(false);

    if (!res.ok) {
      setFormServerError(res.error.message);
      return;
    }

    setCreateOpen(false);
    setToast({
      tone: 'success',
      message: `Đã lập phiếu kiểm kê ${res.data.adjustmentNumber}. Chờ quản lý chi nhánh phê duyệt.`,
    });
    void fetchAdjustments();
  };

  const isDetailReady =
    !isLoadingDetail &&
    detailAdj !== null &&
    loadedDetailId === detailAdj.adjustmentId;

  const closeDetailModal = () => {
    if (isSubmittingDecision) return;
    detailRequestRef.current += 1;
    setIsLoadingDetail(false);
    setLoadedDetailId(null);
    setDetailLoadError(null);
    setDetailActionError(null);
    setDetailAdj(null);
    setConflictHint(null);
    setRejectOpen(false);
    setRejectReason('');
    setRejectError(null);
    setApproveConfirmOpen(false);
  };

  const openDetailModal = async (adj: StockAdjustmentItem) => {
    const request = ++detailRequestRef.current;
    setLoadedDetailId(null);
    setDetailLoadError(null);
    setDetailActionError(null);
    setDetailAdj(adj);
    setConflictHint(null);
    setRejectOpen(false);
    setRejectReason('');
    setRejectError(null);
    setIsLoadingDetail(true);
    const res = await getInventoryAdjustmentById(adj.adjustmentId);
    if (request !== detailRequestRef.current) return;
    setIsLoadingDetail(false);
    if (res.ok) {
      setDetailAdj(res.data);
      setLoadedDetailId(res.data.adjustmentId);
      setDetailLoadError(null);
    } else {
      setLoadedDetailId(null);
      setDetailLoadError(res.error.message);
    }
  };

  const refreshDetailAndList = async (adjustmentId: number, refreshList = true) => {
    const request = ++detailRequestRef.current;
    setIsLoadingDetail(true);
    setLoadedDetailId(null);
    setDetailLoadError(null);
    const detailRes = refreshList
      ? (await Promise.all([getInventoryAdjustmentById(adjustmentId), fetchAdjustments()]))[0]
      : await getInventoryAdjustmentById(adjustmentId);
    if (request !== detailRequestRef.current) return;
    setIsLoadingDetail(false);
    if (detailRes.ok) {
      setDetailAdj(detailRes.data);
      setLoadedDetailId(detailRes.data.adjustmentId);
      setDetailLoadError(null);
      if (detailRes.data.status !== 'PENDING_APPROVAL') {
        setRejectOpen(false);
        setApproveConfirmOpen(false);
      }
    } else {
      setLoadedDetailId(null);
      setDetailLoadError(detailRes.error.message);
    }
  };

  const handleApprove = async () => {
    if (!detailAdj || isSubmittingDecision || !isDetailReady) return;
    const targetAdjId = detailAdj.adjustmentId;
    const actionRequest = ++detailRequestRef.current;
    setDetailActionError(null);
    setIsSubmittingDecision(true);
    const res = await decideInventoryAdjustment(targetAdjId, 'APPROVED');
    setIsSubmittingDecision(false);
    setApproveConfirmOpen(false);

    if (!res.ok) {
      if (actionRequest !== detailRequestRef.current) return;
      const code = res.error.code;
      if (code === 'STALE_STOCK' || code === 'RESERVED_STOCK') {
        setConflictHint(
          `${res.error.message}. Tồn kho đã thay đổi sau lúc lập phiếu, hãy kiểm tra lại tồn hiện tại rồi từ chối phiếu cũ và lập lại.`
        );
      } else {
        setDetailActionError(res.error.message);
      }
      if (res.error.status === 409) {
        await refreshDetailAndList(targetAdjId);
      }
      return;
    }

    if (actionRequest === detailRequestRef.current) {
      setDetailAdj(res.data);
      setLoadedDetailId(res.data.adjustmentId);
      setDetailLoadError(null);
      setDetailActionError(null);
      setConflictHint(null);
    }
    setToast({
      tone: 'success',
      message: `Đã phê duyệt phiếu ${res.data.adjustmentNumber}. Tồn kho và sổ biến động đã được cập nhật.`,
    });
    void fetchAdjustments();
  };

  const handleReject = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!detailAdj || isSubmittingDecision || !isDetailReady) return;
    if (!rejectReason.trim()) {
      setRejectError('Vui lòng nhập lý do từ chối phiếu kiểm kê.');
      return;
    }
    const targetAdjId = detailAdj.adjustmentId;
    const actionRequest = ++detailRequestRef.current;
    setRejectError(null);
    setIsSubmittingDecision(true);
    const res = await decideInventoryAdjustment(
      targetAdjId,
      'REJECTED',
      rejectReason.trim()
    );
    setIsSubmittingDecision(false);

    if (!res.ok) {
      if (actionRequest !== detailRequestRef.current) return;
      setRejectError(res.error.message);
      if (res.error.status === 409) {
        await refreshDetailAndList(targetAdjId);
      }
      return;
    }

    if (actionRequest === detailRequestRef.current) {
      setDetailAdj(res.data);
      setLoadedDetailId(res.data.adjustmentId);
      setDetailLoadError(null);
      setRejectOpen(false);
      setConflictHint(null);
    }
    setToast({
      tone: 'success',
      message: `Đã từ chối phiếu kiểm kê ${res.data.adjustmentNumber}. Tồn kho giữ nguyên.`,
    });
    void fetchAdjustments();
  };

  const canDecideAdj = (adj: StockAdjustmentItem) =>
    canApprove &&
    adj.status === 'PENDING_APPROVAL' &&
    (isAdmin || userBranchIds.includes(adj.branchId));

  const pendingCount = adjustments.filter((a) => a.status === 'PENDING_APPROVAL').length;
  const approvedCount = adjustments.filter((a) => a.status === 'APPROVED').length;

  return (
    <div className="space-y-5">
      <PageHeader
        title="Kiểm kê & Điều chỉnh tồn kho"
        description="Ghi nhận số kiểm đếm thực tế theo chi nhánh, theo dõi độ lệch và phê duyệt đồng bộ tồn kho."
        actions={
          <>
            <Link
              href="/inventory"
              className="h-[36px] px-3.5 rounded-[8px] btn-glass text-[13px] font-medium inline-flex items-center gap-1.5"
            >
              <span>Xem tồn kho</span>
            </Link>
            <button
              type="button"
              onClick={() => void fetchAdjustments()}
              className="h-[36px] px-3.5 rounded-[8px] btn-glass text-[13px] font-medium inline-flex items-center gap-1.5 cursor-pointer"
            >
              <RefreshCw className="w-3.5 h-3.5" />
              <span>Làm mới</span>
            </button>
            <button
              type="button"
              onClick={openCreateModal}
              className="h-[36px] px-4 rounded-[8px] btn-blue-glow text-[13px] font-semibold inline-flex items-center gap-1.5 cursor-pointer"
            >
              <Plus className="w-4 h-4" />
              <span>Lập phiếu kiểm kê</span>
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

      {branchError && (
        <ToastBanner
          tone="warning"
          message={branchError}
          onDismiss={() => setBranchError(null)}
        />
      )}

      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3.5">
        <StatCard
          label="Tổng phiếu kiểm kê"
          value={total}
          hint="Theo bộ lọc hiện tại"
          icon={<ClipboardCheck className="w-4 h-4" />}
        />
        <StatCard
          label="Chờ phê duyệt (trang này)"
          value={pendingCount}
          hint="Chưa thay đổi tồn kho hệ thống"
          icon={<AlertTriangle className="w-4 h-4" />}
          tone="amber"
        />
        <StatCard
          label="Đã phê duyệt (trang này)"
          value={approvedCount}
          hint="Đã đồng bộ tồn kho & sổ kho"
          icon={<CheckCircle2 className="w-4 h-4" />}
          tone="green"
        />
      </div>

      <div className="polaris-card p-3.5 flex flex-col md:flex-row md:items-center gap-2.5">
        <div className="relative flex-1 min-w-0">
          <Search className="w-4 h-4 text-[#71717A] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input
            type="text"
            value={searchInput}
            maxLength={120}
            onChange={(e) => setSearchInput(e.target.value)}
            placeholder="Tìm theo mã phiếu kiểm kê..."
            className="w-full h-[36px] pl-9 pr-3 rounded-[8px] border border-[#E4E4E7] bg-white text-[13px] outline-none focus:border-[#18181B]"
          />
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <select
            value={branchFilter}
            onChange={(e) => {
              setBranchFilter(e.target.value);
              setPage(1);
            }}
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

          <select
            value={statusFilter}
            onChange={(e) => {
              setStatusFilter(e.target.value);
              setPage(1);
            }}
            aria-label="Lọc theo trạng thái"
            className="h-[36px] px-3 rounded-[8px] border border-[#E4E4E7] bg-white text-[13px] text-[#18181B] outline-none focus:border-[#18181B]"
          >
            <option value="all">Mọi trạng thái</option>
            <option value="PENDING_APPROVAL">Chờ phê duyệt</option>
            <option value="APPROVED">Đã phê duyệt</option>
            <option value="REJECTED">Đã từ chối</option>
          </select>
        </div>
      </div>

      <div className="polaris-card overflow-hidden">
        {isLoading ? (
          <StatePanel
            kind="loading"
            title="Đang tải danh sách phiếu kiểm kê..."
            description="Vui lòng chờ trong giây lát."
          />
        ) : loadError ? (
          <StatePanel
            kind="error"
            title="Không tải được danh sách kiểm kê"
            description={loadError}
            onRetry={() => void fetchAdjustments()}
          />
        ) : adjustments.length === 0 ? (
          <StatePanel
            kind="empty"
            title="Chưa có phiếu kiểm kê nào"
            description="Lập phiếu kiểm kê để đối chiếu tồn thực tế với hệ thống."
            action={
              <button
                type="button"
                onClick={openCreateModal}
                className="h-[34px] px-3.5 rounded-[8px] btn-blue-glow text-[12.5px] font-semibold inline-flex items-center gap-1.5 cursor-pointer"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>Lập phiếu kiểm kê</span>
              </button>
            }
          />
        ) : (
          <>
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="border-b border-[#E4E4E7] bg-[#FAFAFA] text-[11.5px] font-semibold uppercase tracking-wider text-[#71717A]">
                    <th className="px-4 py-3">Mã phiếu</th>
                    <th className="px-4 py-3">Chi nhánh</th>
                    <th className="px-4 py-3">Lý do</th>
                    <th className="px-4 py-3 text-right">Số dòng / Tổng lệch</th>
                    <th className="px-4 py-3">Trạng thái</th>
                    <th className="px-4 py-3">Ngày lập</th>
                    <th className="px-4 py-3 text-right">Thao tác</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#E4E4E7] text-[13px]">
                  {adjustments.map((adj) => {
                    const meta =
                      ADJUSTMENT_STATUS_META[adj.status] ??
                      ADJUSTMENT_STATUS_META.PENDING_APPROVAL;
                    const netDiff = adj.items.reduce((s, i) => s + i.diffQty, 0);
                    return (
                      <tr key={adj.adjustmentId} className="hover:bg-[#FAFAFA]/80">
                        <td className="px-4 py-3 font-mono font-bold text-[#09090B]">
                          {adj.adjustmentNumber}
                        </td>
                        <td className="px-4 py-3 text-[12.5px] font-medium text-[#18181B]">
                          {formatBranchLabel(adj.branchId)}
                        </td>
                        <td className="px-4 py-3 text-[12.5px] text-[#52525B] max-w-[260px]">
                          <p className="line-clamp-2">{adj.reason}</p>
                        </td>
                        <td className="px-4 py-3 text-right tabular-nums">
                          <span className="text-[#09090B] font-medium">
                            {adj.items.length} dòng
                          </span>
                          <span
                            className={`ml-1.5 font-mono font-semibold ${
                              netDiff > 0
                                ? 'text-[#15803D]'
                                : netDiff < 0
                                  ? 'text-[#DC2626]'
                                  : 'text-[#71717A]'
                            }`}
                          >
                            ({netDiff > 0 ? `+${netDiff}` : netDiff})
                          </span>
                        </td>
                        <td className="px-4 py-3">
                          <StatusPill
                            label={meta.label}
                            bg={meta.bg}
                            border={meta.border}
                            text={meta.text}
                          />
                        </td>
                        <td className="px-4 py-3 text-[12.5px] text-[#52525B]">
                          {formatDateTimeVN(adj.createdAt)}
                        </td>
                        <td className="px-4 py-3 text-right">
                          <button
                            type="button"
                            onClick={() => void openDetailModal(adj)}
                            className="h-[30px] px-2.5 rounded-[7px] btn-glass text-[12px] font-medium inline-flex items-center gap-1 cursor-pointer"
                          >
                            <Eye className="w-3.5 h-3.5" />
                            <span>Chi tiết</span>
                          </button>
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
        open={createOpen}
        title="Lập phiếu kiểm kê tồn kho"
        subtitle="Tồn hệ thống được ghi nhận từ dữ liệu tồn kho hiện tại. Phiếu mới sẽ chờ quản lý chi nhánh phê duyệt trước khi cập nhật tồn kho."
        maxWidthClass="max-w-[780px]"
        onClose={() => !isSubmittingCreate && setCreateOpen(false)}
        footer={
          <>
            <button
              type="button"
              disabled={isSubmittingCreate}
              onClick={() => setCreateOpen(false)}
              className="h-[36px] px-4 rounded-[8px] btn-glass text-[13px] font-medium cursor-pointer"
            >
              Hủy
            </button>
            <button
              type="submit"
              form="create-adjustment-form"
              disabled={isSubmittingCreate || !isStockReadyForBranch}
              className="h-[36px] px-4 rounded-[8px] btn-blue-glow text-[13px] font-semibold inline-flex items-center gap-1.5 disabled:opacity-60 disabled:cursor-not-allowed cursor-pointer"
            >
              {isSubmittingCreate && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
              <span>Gửi phiếu kiểm kê</span>
            </button>
          </>
        }
      >
        <form id="create-adjustment-form" onSubmit={handleCreateSubmit} className="space-y-4">
          {formServerError && (
            <ToastBanner
              tone="error"
              message={formServerError}
              onDismiss={() => setFormServerError(null)}
            />
          )}

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-[12.5px] font-semibold text-[#18181B] mb-1">
                Chi nhánh kiểm kê <span className="text-[#DC2626]">*</span>
              </label>
              <select
                value={createBranchId}
                disabled={isSubmittingCreate}
                onChange={(e) => {
                  const nextBranch = e.target.value;
                  stockSearchRequestRef.current += 1;
                  setCreateBranchId(nextBranch);
                  setInventoryOptions([]);
                  setLoadedStockBranchId(null);
                  setStockLoadError(null);
                  setIsSearchingStock(Boolean(nextBranch));
                  setDraftLines([]);
                  setFormErrors((f) => ({ ...f, branchId: '', items: '' }));
                }}
                className="w-full h-[38px] px-3 rounded-[8px] border border-[#E4E4E7] bg-white text-[13px] outline-none focus:border-[#18181B]"
              >
                <option value="">-- Chọn chi nhánh --</option>
                {activeBranches.map((b) => (
                  <option key={b.branchId} value={String(b.branchId)}>
                    {b.branchCode} - {b.branchName}
                  </option>
                ))}
              </select>
              <FieldError message={formErrors.branchId} />
            </div>

            <div>
              <label className="block text-[12.5px] font-semibold text-[#18181B] mb-1">
                Lý do kiểm kê / điều chỉnh <span className="text-[#DC2626]">*</span>
              </label>
              <input
                type="text"
                maxLength={2000}
                value={createReason}
                onChange={(e) => {
                  setCreateReason(e.target.value);
                  setFormErrors((f) => ({ ...f, reason: '' }));
                }}
                placeholder="VD: Kiểm kê cuối ngày, hàng hư hỏng, thất thoát..."
                className="w-full h-[38px] px-3 rounded-[8px] border border-[#E4E4E7] bg-white text-[13px] outline-none focus:border-[#18181B]"
              />
              <FieldError message={formErrors.reason} />
            </div>
          </div>

          <div className="space-y-2">
            <label className="block text-[12.5px] font-semibold text-[#18181B]">
              Chọn biến thể cần kiểm kê từ tồn kho chi nhánh
            </label>
            <div className="relative">
              <Search className="w-3.5 h-3.5 text-[#71717A] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="text"
                value={skuSearch}
                onChange={(e) => setSkuSearch(e.target.value)}
                disabled={!createBranchId}
                placeholder="Tìm theo mã SKU hoặc tên sản phẩm..."
                className="w-full h-[36px] pl-8 pr-8 rounded-[8px] border border-[#E4E4E7] bg-white text-[13px] outline-none focus:border-[#18181B]"
              />
              {isSearchingStock && (
                <Loader2 className="w-3.5 h-3.5 text-[#71717A] animate-spin absolute right-3 top-1/2 -translate-y-1/2" />
              )}
            </div>

            {createBranchId && (
              <div className="max-h-[160px] overflow-y-auto rounded-[8px] border border-[#E4E4E7] divide-y divide-[#E4E4E7]">
                {isSearchingStock ? (
                  <p className="p-3 text-[12.5px] text-[#71717A] text-center">
                    Đang tải tồn kho của chi nhánh đã chọn...
                  </p>
                ) : stockLoadError ? (
                  <p className="p-3 text-[12.5px] text-[#DC2626] text-center">
                    {stockLoadError}
                  </p>
                ) : inventoryOptions.length === 0 ? (
                  <p className="p-3 text-[12.5px] text-[#71717A] text-center">
                    Không tìm thấy dòng tồn kho phù hợp tại chi nhánh này.
                  </p>
                ) : (
                  inventoryOptions.map((inv) => {
                    const added = draftLines.some((l) => l.variantId === inv.variantId);
                    const canAdd =
                      !added &&
                      isStockReadyForBranch &&
                      inv.branchId === selectedCreateBranchId;
                    return (
                      <div
                        key={inv.variantId}
                        className="px-3 py-2 flex items-center justify-between gap-2 text-[12.5px] hover:bg-[#FAFAFA]"
                      >
                        <div className="min-w-0">
                          <span className="font-mono font-semibold text-[#09090B]">
                            {inv.sku}
                          </span>
                          <span className="text-[#52525B] ml-2">{inv.productName}</span>
                          <span className="text-[#71717A] ml-2">
                            (Hệ thống: <strong>{inv.onHandQty}</strong>, Giữ đơn: {inv.reservedQty})
                          </span>
                        </div>
                        <button
                          type="button"
                          disabled={!canAdd}
                          onClick={() => handleAddLine(inv)}
                          className="h-[28px] px-2.5 rounded-[6px] btn-glass text-[12px] font-medium disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer shrink-0"
                        >
                          {added ? 'Đã thêm' : 'Thêm'}
                        </button>
                      </div>
                    );
                  })
                )}
              </div>
            )}
          </div>

          <div className="space-y-1.5">
            <p className="text-[12.5px] font-semibold text-[#18181B]">
              Bảng đối chiếu kiểm đếm ({draftLines.length} dòng)
            </p>
            <div className="rounded-[8px] border border-[#E4E4E7] overflow-hidden">
              <table className="w-full text-left border-collapse text-[12.5px]">
                <thead>
                  <tr className="bg-[#FAFAFA] border-b border-[#E4E4E7] text-[#71717A]">
                    <th className="px-3 py-2">SKU / Sản phẩm</th>
                    <th className="px-3 py-2 text-right">Hệ thống</th>
                    <th className="px-3 py-2 text-right">Đang giữ</th>
                    <th className="px-3 py-2 w-[115px]">Thực tế</th>
                    <th className="px-3 py-2 text-right">Độ lệch</th>
                    <th className="px-3 py-2 w-[45px]" />
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#E4E4E7]">
                  {draftLines.length === 0 ? (
                    <tr>
                      <td colSpan={6} className="px-3 py-5 text-center text-[#71717A]">
                        Chưa chọn biến thể nào.
                      </td>
                    </tr>
                  ) : (
                    draftLines.map((line) => {
                      const parsed = Number(line.actualQty);
                      const valid = line.actualQty.trim() !== '' && Number.isFinite(parsed);
                      const diff = valid ? parsed - line.systemQty : null;
                      return (
                        <tr key={line.variantId}>
                          <td className="px-3 py-2">
                            <p className="font-mono font-semibold text-[#09090B]">{line.sku}</p>
                            <p className="text-[11.5px] text-[#71717A]">{line.productName}</p>
                          </td>
                          <td className="px-3 py-2 text-right font-mono tabular-nums">
                            {line.systemQty}
                          </td>
                          <td className="px-3 py-2 text-right font-mono tabular-nums text-[#71717A]">
                            {line.reservedQty}
                          </td>
                          <td className="px-3 py-2">
                            <input
                              type="number"
                              min={line.reservedQty}
                              step={1}
                              value={line.actualQty}
                              onChange={(e) => {
                                const val = e.target.value;
                                setDraftLines((prev) =>
                                  prev.map((it) =>
                                    it.variantId === line.variantId
                                      ? { ...it, actualQty: val }
                                      : it
                                  )
                                );
                              }}
                              className="w-full h-[32px] px-2 rounded-[6px] border border-[#E4E4E7] text-right font-mono outline-none focus:border-[#18181B]"
                            />
                          </td>
                          <td
                            className={`px-3 py-2 text-right font-mono tabular-nums font-semibold ${
                              diff == null || diff === 0
                                ? 'text-[#71717A]'
                                : diff > 0
                                  ? 'text-[#15803D]'
                                  : 'text-[#DC2626]'
                            }`}
                          >
                            {diff == null ? '—' : diff > 0 ? `+${diff}` : diff}
                          </td>
                          <td className="px-3 py-2 text-center">
                            <button
                              type="button"
                              onClick={() =>
                                setDraftLines((prev) =>
                                  prev.filter((it) => it.variantId !== line.variantId)
                                )
                              }
                              aria-label="Xóa dòng"
                              className="text-[#DC2626] hover:bg-[#FEF2F2] p-1 rounded cursor-pointer"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          </td>
                        </tr>
                      );
                    })
                  )}
                </tbody>
              </table>
            </div>
            <FieldError message={formErrors.items} />
          </div>
        </form>
      </ModalDialog>

      <ModalDialog
        open={detailAdj !== null}
        title={
          detailAdj
            ? `Chi tiết phiếu kiểm kê ${detailAdj.adjustmentNumber}`
            : 'Chi tiết phiếu kiểm kê'
        }
        maxWidthClass="max-w-[740px]"
        onClose={closeDetailModal}
        footer={
          detailAdj && (
            <div className="flex flex-wrap items-center justify-end gap-2 w-full">
              {canDecideAdj(detailAdj) && !rejectOpen && (
                <>
                  <button
                    type="button"
                    disabled={isSubmittingDecision || !isDetailReady}
                    onClick={() => {
                      if (!isDetailReady) return;
                      setRejectOpen(true);
                      setRejectError(null);
                    }}
                    className="h-[36px] px-3.5 rounded-[8px] border border-[#FECACA] bg-[#FEF2F2] hover:bg-[#FEE2E2] text-[#B91C1C] text-[13px] font-medium inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
                  >
                    <XCircle className="w-4 h-4" />
                    <span>Từ chối</span>
                  </button>
                  <button
                    type="button"
                    disabled={isSubmittingDecision || !isDetailReady}
                    onClick={() => {
                      if (!isDetailReady) return;
                      setApproveConfirmOpen(true);
                    }}
                    className="h-[36px] px-4 rounded-[8px] btn-blue-glow text-[13px] font-semibold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
                  >
                    <CheckCircle2 className="w-4 h-4" />
                    <span>Phê duyệt điều chỉnh</span>
                  </button>
                </>
              )}
              <button
                type="button"
                disabled={isSubmittingDecision}
                onClick={closeDetailModal}
                className="h-[36px] px-4 rounded-[8px] btn-glass text-[13px] font-medium cursor-pointer"
              >
                Đóng
              </button>
            </div>
          )
        }
      >
        {detailAdj && (
          <div className="space-y-4">
            {isLoadingDetail && (
              <div className="flex items-center gap-2 text-[12.5px] text-[#71717A]">
                <Loader2 className="w-4 h-4 animate-spin" />
                <span>Đang tải chi tiết phiếu...</span>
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
                  Chưa tải được chi tiết mới nhất của phiếu kiểm kê. Các thao tác phê duyệt đang tạm khóa cho đến khi tải lại thành công.
                </span>
                <button
                  type="button"
                  disabled={isSubmittingDecision}
                  onClick={() => void refreshDetailAndList(detailAdj.adjustmentId, false)}
                  className="h-[30px] px-3 rounded-[7px] border border-[#F59E0B] bg-white hover:bg-[#FEF3C7] text-[#92400E] text-[12px] font-semibold inline-flex items-center gap-1.5 cursor-pointer shrink-0"
                >
                  <RefreshCw className="w-3.5 h-3.5" />
                  <span>Tải lại chi tiết</span>
                </button>
              </div>
            )}

            {detailActionError && (
              <ToastBanner
                tone="error"
                message={detailActionError}
                onDismiss={() => setDetailActionError(null)}
              />
            )}

            {conflictHint && (
              <div
                role="alert"
                className="p-3 rounded-[8px] bg-[#FFFBEB] border border-[#F59E0B] text-[12.5px] text-[#92400E] flex flex-col gap-2"
              >
                <p>{conflictHint}</p>
                <div className="flex items-center gap-2">
                  <Link
                    href="/inventory"
                    className="text-[12px] font-semibold underline text-[#92400E]"
                  >
                    Mở tra cứu tồn kho
                  </Link>
                  <button
                    type="button"
                    onClick={() => void refreshDetailAndList(detailAdj.adjustmentId)}
                    className="text-[12px] font-semibold underline text-[#92400E] cursor-pointer"
                  >
                    Tải lại phiếu
                  </button>
                </div>
              </div>
            )}

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 p-3.5 rounded-[10px] bg-[#FAFAFA] border border-[#E4E4E7] text-[12.5px]">
              <div>
                <p className="text-[#71717A]">Chi nhánh</p>
                <p className="font-semibold text-[#09090B]">
                  {formatBranchLabel(detailAdj.branchId)}
                </p>
              </div>
              <div>
                <p className="text-[#71717A]">Trạng thái</p>
                <div className="mt-0.5">
                  <StatusPill
                    label={
                      (
                        ADJUSTMENT_STATUS_META[detailAdj.status] ??
                        ADJUSTMENT_STATUS_META.PENDING_APPROVAL
                      ).label
                    }
                    bg={
                      (
                        ADJUSTMENT_STATUS_META[detailAdj.status] ??
                        ADJUSTMENT_STATUS_META.PENDING_APPROVAL
                      ).bg
                    }
                    border={
                      (
                        ADJUSTMENT_STATUS_META[detailAdj.status] ??
                        ADJUSTMENT_STATUS_META.PENDING_APPROVAL
                      ).border
                    }
                    text={
                      (
                        ADJUSTMENT_STATUS_META[detailAdj.status] ??
                        ADJUSTMENT_STATUS_META.PENDING_APPROVAL
                      ).text
                    }
                  />
                </div>
              </div>
              <div>
                <p className="text-[#71717A]">Người lập</p>
                <p className="text-[#18181B]">
                  NV #{detailAdj.createdBy} · {formatDateTimeVN(detailAdj.createdAt)}
                </p>
              </div>
              <div>
                <p className="text-[#71717A]">Quyết định</p>
                <p className="text-[#18181B]">
                  {detailAdj.approvedBy
                    ? `NV #${detailAdj.approvedBy} · ${formatDateTimeVN(detailAdj.approvedAt)}`
                    : 'Chưa xử lý'}
                </p>
              </div>
              <div className="sm:col-span-2 pt-2 border-t border-[#E4E4E7]">
                <p className="text-[#71717A]">Lý do &amp; Ghi chú quyết định</p>
                <p className="text-[#09090B] whitespace-pre-line mt-0.5">{detailAdj.reason}</p>
              </div>
            </div>

            {rejectOpen && (
              <form
                onSubmit={handleReject}
                className="p-3.5 rounded-[10px] border border-[#FECACA] bg-[#FEF2F2]/60 space-y-2.5"
              >
                <label className="block text-[12.5px] font-semibold text-[#991B1B]">
                  Lý do từ chối phiếu kiểm kê <span className="text-[#DC2626]">*</span>
                </label>
                <textarea
                  rows={2}
                  maxLength={2000}
                  value={rejectReason}
                  onChange={(e) => setRejectReason(e.target.value)}
                  placeholder="VD: Số liệu chưa khớp chứng từ xuất nhập, cần kiểm đếm lại..."
                  className="w-full p-2.5 rounded-[8px] border border-[#FECACA] bg-white text-[13px] outline-none focus:border-[#DC2626]"
                />
                {rejectError && <p className="text-[12px] text-[#DC2626]">{rejectError}</p>}
                <div className="flex items-center justify-end gap-2">
                  <button
                    type="button"
                    disabled={isSubmittingDecision}
                    onClick={() => setRejectOpen(false)}
                    className="h-[32px] px-3 rounded-[7px] btn-glass text-[12.5px] font-medium cursor-pointer"
                  >
                    Hủy
                  </button>
                  <button
                    type="submit"
                    disabled={isSubmittingDecision || !isDetailReady}
                    className="h-[32px] px-3.5 rounded-[7px] bg-[#DC2626] hover:bg-[#B91C1C] text-white text-[12.5px] font-semibold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
                  >
                    {isSubmittingDecision && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                    <span>Xác nhận từ chối</span>
                  </button>
                </div>
              </form>
            )}

            <div className="rounded-[8px] border border-[#E4E4E7] overflow-hidden">
              <table className="w-full text-left border-collapse text-[12.5px]">
                <thead>
                  <tr className="bg-[#FAFAFA] border-b border-[#E4E4E7] text-[#71717A]">
                    <th className="px-3 py-2">Biến thể</th>
                    <th className="px-3 py-2 text-right">Tồn hệ thống</th>
                    <th className="px-3 py-2 text-right">Số thực tế</th>
                    <th className="px-3 py-2 text-right">Chênh lệch</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#E4E4E7]">
                  {detailAdj.items.map((item) => (
                    <tr key={item.variantId}>
                      <td className="px-3 py-2 text-[#09090B]">
                        <p className="font-mono font-semibold">
                          {variantMetaMap[item.variantId]?.sku ?? `Biến thể #${item.variantId}`}
                        </p>
                        {variantMetaMap[item.variantId]?.productName && (
                          <p className="text-[11.5px] text-[#71717A]">
                            {variantMetaMap[item.variantId].productName}
                          </p>
                        )}
                      </td>
                      <td className="px-3 py-2 text-right font-mono tabular-nums">
                        {formatNumber(item.systemQty)}
                      </td>
                      <td className="px-3 py-2 text-right font-mono tabular-nums">
                        {formatNumber(item.actualQty)}
                      </td>
                      <td
                        className={`px-3 py-2 text-right font-mono tabular-nums font-semibold ${
                          item.diffQty > 0
                            ? 'text-[#15803D]'
                            : item.diffQty < 0
                              ? 'text-[#DC2626]'
                              : 'text-[#71717A]'
                        }`}
                      >
                        {item.diffQty > 0 ? `+${item.diffQty}` : item.diffQty}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )}
      </ModalDialog>

      <ConfirmDialog
        open={approveConfirmOpen && detailAdj !== null}
        title="Phê duyệt phiếu kiểm kê & cập nhật tồn kho"
        description={`Xác nhận phê duyệt phiếu ${detailAdj?.adjustmentNumber ?? ''}? Tồn kho hệ thống sẽ được đồng bộ theo số thực tế và ghi lịch sử biến động cho các dòng có chênh lệch.`}
        confirmLabel="Phê duyệt"
        isSubmitting={isSubmittingDecision}
        onClose={() => setApproveConfirmOpen(false)}
        onConfirm={() => void handleApprove()}
      />
    </div>
  );
}
