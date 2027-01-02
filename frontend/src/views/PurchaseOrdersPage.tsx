'use client';

import React, { useCallback, useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import {
  Ban,
  CheckCircle2,
  ClipboardList,
  Edit3,
  Eye,
  Loader2,
  PackageCheck,
  Plus,
  RefreshCw,
  Search,
  Trash2,
} from 'lucide-react';
import { useAdminContext } from '../context/AdminContext';
import {
  cancelPurchaseOrder,
  confirmPurchaseOrder,
  createPurchaseOrder,
  getPurchaseOrderById,
  listAllProcurementBranches,
  listAllSuppliers,
  listPurchaseOrders,
  searchVariantsForProcurement,
  updatePurchaseOrder,
} from '../services/adminV2Api';
import {
  BranchItem,
  PO_STATUS_META,
  PurchaseOrderItem,
  PurchaseOrderStatus,
  SupplierItem,
  VariantSearchOption,
} from '../types/adminV2';
import { formatDateVN, formatVND } from '../utils/format';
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

interface DraftOrderLine {
  variantId: number;
  sku: string;
  productName: string;
  color: string;
  size: string;
  orderedQty: number;
  unitCost: string;
}

function draftLineTotal(line: DraftOrderLine) {
  const qty = Number.isFinite(line.orderedQty) && line.orderedQty > 0 ? line.orderedQty : 0;
  const cost = Number(line.unitCost);
  return qty * (Number.isFinite(cost) && cost > 0 ? cost : 0);
}

export function PurchaseOrdersPage() {
  const { currentUser } = useAdminContext();
  const isAdmin = currentUser?.role === 'ADMIN';
  const canManageOrders =
    currentUser?.role === 'ADMIN' || currentUser?.role === 'BRANCH_MANAGER';

  const [orders, setOrders] = useState<PurchaseOrderItem[]>([]);
  const [branches, setBranches] = useState<BranchItem[]>([]);
  const [suppliers, setSuppliers] = useState<SupplierItem[]>([]);
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(10);

  // Filters
  const [searchInput, setSearchInput] = useState('');
  const [debouncedQuery, setDebouncedQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState<string>('all');
  const [branchFilter, setBranchFilter] = useState<string>('all');
  const [supplierFilter, setSupplierFilter] = useState<string>('all');

  const [isLoading, setIsLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [toast, setToast] = useState<{
    tone: 'success' | 'error' | 'warning';
    message: string;
  } | null>(null);

  // Detail modal
  const [detailOrder, setDetailOrder] = useState<PurchaseOrderItem | null>(null);
  const [isLoadingDetail, setIsLoadingDetail] = useState(false);

  // Create / Edit modal
  const [formMode, setFormMode] = useState<'create' | 'edit' | null>(null);
  const [editingOrder, setEditingOrder] = useState<PurchaseOrderItem | null>(null);
  const [supplierId, setSupplierId] = useState<string>('');
  const [branchId, setBranchId] = useState<string>('');
  const [expectedDate, setExpectedDate] = useState<string>('');
  const [note, setNote] = useState<string>('');
  const [draftLines, setDraftLines] = useState<DraftOrderLine[]>([]);
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const [formServerError, setFormServerError] = useState<string | null>(null);
  const [isSubmittingForm, setIsSubmittingForm] = useState(false);

  // SKU / Variant lookup inside PO modal
  const [skuSearch, setSkuSearch] = useState('');
  const [variantResults, setVariantResults] = useState<VariantSearchOption[]>([]);
  const [isSearchingVariants, setIsSearchingVariants] = useState(false);
  const [variantSearchError, setVariantSearchError] = useState<string | null>(null);
  const [supplierSearch, setSupplierSearch] = useState('');
  const [searchedSuppliers, setSearchedSuppliers] = useState<SupplierItem[] | null>(null);
  const [isSearchingSuppliers, setIsSearchingSuppliers] = useState(false);

  // Confirm / Cancel actions
  const [confirmTarget, setConfirmTarget] = useState<PurchaseOrderItem | null>(null);
  const [cancelTarget, setCancelTarget] = useState<PurchaseOrderItem | null>(null);
  const [cancelReason, setCancelReason] = useState('');
  const [isActionSubmitting, setIsActionSubmitting] = useState(false);

  const activeSuppliers = useMemo(
    () => suppliers.filter((s) => s.isActive),
    [suppliers]
  );

  useEffect(() => {
    const timer = setTimeout(() => {
      setDebouncedQuery(searchInput.trim());
      setPage(1);
    }, 300);
    return () => clearTimeout(timer);
  }, [searchInput]);

  useEffect(() => {
    const loadRefs = async () => {
      const [brRes, supRes] = await Promise.all([
        listAllProcurementBranches({ silentAuth: true }),
        listAllSuppliers({ silentAuth: true }),
      ]);
      if (brRes.ok) setBranches(brRes.data);
      else setToast({ tone: 'error', message: brRes.error.message });
      if (supRes.ok) setSuppliers(supRes.data);
      else setToast({ tone: 'error', message: supRes.error.message });
    };
    void loadRefs();
  }, []);

  useEffect(() => {
    if (!formMode) return;
    const query = supplierSearch.trim();
    if (!query) {
      setSearchedSuppliers(null);
      setIsSearchingSuppliers(false);
      return;
    }
    let active = true;
    const timer = setTimeout(async () => {
      setIsSearchingSuppliers(true);
      const res = await listAllSuppliers({
        q: query,
        isActive: 'active',
        silentAuth: true,
      });
      if (!active) return;
      if (res.ok) setSearchedSuppliers(res.data);
      setIsSearchingSuppliers(false);
    }, 250);
    return () => {
      active = false;
      clearTimeout(timer);
    };
  }, [formMode, supplierSearch]);

  const modalSuppliers = searchedSuppliers ?? activeSuppliers;

  const fetchOrders = useCallback(async () => {
    setIsLoading(true);
    setLoadError(null);
    const resolvedBranchId =
      branchFilter !== 'all'
        ? Number(branchFilter)
        : !isAdmin && currentUser?.branchIds.length === 1
          ? currentUser.branchIds[0]
          : null;

    const res = await listPurchaseOrders({
      q: debouncedQuery,
      status: statusFilter,
      branchId: resolvedBranchId,
      supplierId: supplierFilter !== 'all' ? Number(supplierFilter) : null,
      page,
      pageSize,
    });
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
  }, [
    debouncedQuery,
    statusFilter,
    branchFilter,
    supplierFilter,
    page,
    pageSize,
    isAdmin,
    currentUser?.branchIds,
  ]);

  useEffect(() => {
    void fetchOrders();
  }, [fetchOrders]);

  // Live variant search while modal is open
  useEffect(() => {
    if (formMode === null) return;
    let active = true;
    const timer = setTimeout(async () => {
      setIsSearchingVariants(true);
      setVariantSearchError(null);
      const res = await searchVariantsForProcurement(skuSearch, isAdmin);
      if (!active) return;
      setIsSearchingVariants(false);
      if (res.ok) {
        setVariantResults(res.data);
      } else {
        setVariantResults([]);
        setVariantSearchError(res.error.message);
      }
    }, 250);
    return () => {
      active = false;
      clearTimeout(timer);
    };
  }, [skuSearch, formMode, isAdmin]);

  const openDetailModal = async (order: PurchaseOrderItem) => {
    setDetailOrder(order);
    setIsLoadingDetail(true);
    const res = await getPurchaseOrderById(order.poId);
    setIsLoadingDetail(false);
    if (res.ok) {
      setDetailOrder(res.data);
    }
  };

  const openCreateModal = () => {
    setFormMode('create');
    setEditingOrder(null);
    setSupplierId(activeSuppliers[0] ? String(activeSuppliers[0].supplierId) : '');
    const defaultBranch = branches.find((b) => b.isActive);
    setBranchId(defaultBranch ? String(defaultBranch.branchId) : '');
    setExpectedDate('');
    setNote('');
    setDraftLines([]);
    setSupplierSearch('');
    setSearchedSuppliers(null);
    setSkuSearch('');
    setFieldErrors({});
    setFormServerError(null);
  };

  const openEditModal = async (order: PurchaseOrderItem) => {
    const detailRes = await getPurchaseOrderById(order.poId);
    if (!detailRes.ok && order.items.length === 0) {
      setToast({
        tone: 'error',
        message: `Không tải được chi tiết đơn ${order.poNumber}: ${detailRes.error.message}`,
      });
      return;
    }
    const fullOrder = detailRes.ok ? detailRes.data : order;
    if (fullOrder.status !== 'DRAFT') {
      setToast({
        tone: 'error',
        message: 'Chỉ có thể chỉnh sửa đơn nhập ở trạng thái Nháp.',
      });
      void fetchOrders();
      return;
    }
    setFormMode('edit');
    setEditingOrder(fullOrder);
    setSupplierId(String(fullOrder.supplierId));
    setBranchId(String(fullOrder.branchId));
    setExpectedDate(fullOrder.expectedDeliveryDate ? fullOrder.expectedDeliveryDate.slice(0, 10) : '');
    setNote(fullOrder.note || '');
    setDraftLines(
      fullOrder.items.map((it) => ({
        variantId: it.variantId,
        sku: it.sku,
        productName: it.productName,
        color: it.color,
        size: it.size,
        orderedQty: it.orderedQty,
        unitCost: String(it.unitCost),
      }))
    );
    setSupplierSearch('');
    setSearchedSuppliers(null);
    setSkuSearch('');
    setFieldErrors({});
    setFormServerError(null);
  };

  const handleAddVariantLine = (opt: VariantSearchOption) => {
    if (draftLines.some((l) => l.variantId === opt.variantId)) {
      setFormServerError(`Biến thể SKU "${opt.sku}" đã có trong danh sách đơn nhập.`);
      return;
    }
    setFormServerError(null);
    setFieldErrors((f) => ({ ...f, items: '' }));
    setDraftLines((prev) => [
      ...prev,
      {
        variantId: opt.variantId,
        sku: opt.sku,
        productName: opt.productName,
        color: opt.color,
        size: opt.size,
        orderedQty: 1,
        unitCost: opt.costPrice?.toString() ?? '',
      },
    ]);
  };

  const updateDraftLine = (
    variantId: number,
    field: 'orderedQty' | 'unitCost',
    rawValue: string
  ) => {
    setDraftLines((prev) =>
      prev.map((line) =>
        line.variantId === variantId
          ? { ...line, [field]: field === 'unitCost' ? rawValue : Number(rawValue) }
          : line
      )
    );
    setFieldErrors((f) => ({ ...f, items: '' }));
  };

  const removeDraftLine = (variantId: number) => {
    setDraftLines((prev) => prev.filter((l) => l.variantId !== variantId));
  };

  const draftTotalAmount = useMemo(
    () => draftLines.reduce((sum, line) => sum + draftLineTotal(line), 0),
    [draftLines]
  );

  const validateOrderForm = (): boolean => {
    const errors: Record<string, string> = {};
    if (!supplierId || !/^\d+$/.test(supplierId)) {
      errors.supplierId = 'Vui lòng chọn nhà cung cấp.';
    }
    if (!branchId || !branches.some((b) => b.isActive && String(b.branchId) === branchId)) {
      errors.branchId = 'Vui lòng chọn chi nhánh đang hoạt động và được phép truy cập.';
    }
    if (draftLines.length === 0) {
      errors.items = 'Đơn nhập hàng phải có ít nhất 1 biến thể sản phẩm.';
    } else {
      for (const line of draftLines) {
        if (!Number.isInteger(line.orderedQty) || line.orderedQty <= 0) {
          errors.items = `Số lượng đặt của SKU ${line.sku} phải là số nguyên lớn hơn 0.`;
          break;
        }
        const cost = Number(line.unitCost);
        if (!Number.isFinite(cost) || cost <= 0 || cost !== Number(cost.toFixed(2))) {
          errors.items = `Đơn giá nhập của SKU ${line.sku} phải lớn hơn 0 và có tối đa 2 chữ số thập phân.`;
          break;
        }
      }
    }
    setFieldErrors(errors);
    return Object.keys(errors).length === 0;
  };

  const handleSaveOrder = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isSubmittingForm) return;
    setFormServerError(null);
    if (!validateOrderForm()) return;

    const payload = {
      supplier_id: Number(supplierId),
      branch_id: Number(branchId),
      expected_delivery_date: expectedDate || null,
      note: note.trim() || null,
      items: draftLines.map((l) => ({
        variant_id: l.variantId,
        ordered_qty: Math.trunc(l.orderedQty),
        unit_cost: Number(l.unitCost),
      })),
    };

    setIsSubmittingForm(true);
    const res =
      formMode === 'create'
        ? await createPurchaseOrder(payload)
        : editingOrder
          ? await updatePurchaseOrder(editingOrder.poId, payload)
          : null;
    setIsSubmittingForm(false);

    if (!res) return;
    if (!res.ok) {
      setFormServerError(res.error.message);
      return;
    }

    setFormMode(null);
    setToast({
      tone: 'success',
      message:
        formMode === 'create'
          ? `Đã tạo đơn nhập hàng ${res.data.poNumber} thành công.`
          : `Đã cập nhật đơn nhập hàng ${res.data.poNumber}.`,
    });
    void fetchOrders();
  };

  const handleConfirmOrderAction = async () => {
    if (!confirmTarget || isActionSubmitting) return;
    setIsActionSubmitting(true);
    const res = await confirmPurchaseOrder(confirmTarget.poId);
    setIsActionSubmitting(false);

    if (!res.ok) {
      setToast({ tone: 'error', message: res.error.message });
      setConfirmTarget(null);
      return;
    }

    setToast({
      tone: 'success',
      message: `Đã xác nhận đơn nhập ${confirmTarget.poNumber} sang trạng thái Chờ nhận hàng.`,
    });
    setConfirmTarget(null);
    void fetchOrders();
  };

  const handleCancelOrderAction = async () => {
    if (!cancelTarget || isActionSubmitting) return;
    setIsActionSubmitting(true);
    const res = await cancelPurchaseOrder(cancelTarget.poId, cancelReason.trim() || undefined);
    setIsActionSubmitting(false);

    if (!res.ok) {
      setToast({ tone: 'error', message: res.error.message });
      setCancelTarget(null);
      return;
    }

    setToast({
      tone: 'success',
      message: `Đã hủy đơn nhập hàng ${cancelTarget.poNumber}.`,
    });
    setCancelTarget(null);
    setCancelReason('');
    void fetchOrders();
  };

  const canEditOrder = (order: PurchaseOrderItem) => {
    return canManageOrders && order.status === 'DRAFT';
  };

  const canCancelOrder = (order: PurchaseOrderItem) => {
    if (!canManageOrders) return false;
    return order.status === 'DRAFT' || order.status === 'PENDING_RECEIPT';
  };

  const pendingCount = orders.filter(
    (o) => o.status === 'PENDING_RECEIPT' || o.status === 'PARTIALLY_RECEIVED'
  ).length;
  const pageTotalValue = orders.reduce((s, o) => s + o.totalAmount, 0);
  const hasFilters =
    Boolean(debouncedQuery) ||
    statusFilter !== 'all' ||
    branchFilter !== 'all' ||
    supplierFilter !== 'all';

  return (
    <div className="space-y-5">
      <PageHeader
        title="Quản lý Đơn nhập hàng"
        description="Tạo và theo dõi đơn đặt nhập hàng từ nhà cung cấp về từng chi nhánh."
        actions={
          <>
            <button
              type="button"
              onClick={() => void fetchOrders()}
              className="h-[36px] px-3.5 rounded-[8px] btn-glass text-[13px] font-medium inline-flex items-center gap-1.5 cursor-pointer"
            >
              <RefreshCw className="w-3.5 h-3.5" />
              <span>Làm mới</span>
            </button>
            {canManageOrders && (
              <button
                type="button"
                onClick={openCreateModal}
                className="h-[36px] px-4 rounded-[8px] btn-blue-glow text-[13px] font-semibold inline-flex items-center gap-1.5 cursor-pointer"
              >
                <Plus className="w-4 h-4" />
                <span>Tạo đơn nhập hàng</span>
              </button>
            )}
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

      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3.5">
        <StatCard
          label="Tổng đơn nhập hàng"
          value={total}
          hint="Theo bộ lọc hiện tại"
          icon={<ClipboardList className="w-4 h-4" />}
          tone="blue"
        />
        <StatCard
          label="Đang chờ / nhận một phần"
          value={pendingCount}
          hint="Sẵn sàng lập phiếu nhập kho"
          icon={<PackageCheck className="w-4 h-4" />}
          tone="amber"
        />
        <StatCard
          label="Tổng giá trị đơn"
          value={formatVND(pageTotalValue)}
          hint="Tổng tiền đặt nhập dự kiến"
          icon={<CheckCircle2 className="w-4 h-4" />}
          tone="green"
        />
      </div>

      {/* Filter Bar */}
      <div className="polaris-card p-3.5 flex flex-col lg:flex-row lg:items-center gap-2.5">
        <div className="relative flex-1 min-w-0">
          <Search className="w-4 h-4 text-[#71717A] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input
            type="text"
            value={searchInput}
            maxLength={120}
            onChange={(e) => setSearchInput(e.target.value)}
            placeholder="Tìm theo mã đơn nhập (PO), ghi chú hoặc tên nhà cung cấp..."
            className="w-full h-[36px] pl-9 pr-3 rounded-[8px] border border-[#E4E4E7] bg-white text-[13px] text-[#09090B] placeholder:text-[#A1A1AA] outline-none focus:border-[#18181B]"
          />
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <select
            value={statusFilter}
            onChange={(e) => {
              setStatusFilter(e.target.value);
              setPage(1);
            }}
            aria-label="Lọc theo trạng thái đơn nhập"
            className="h-[36px] px-3 rounded-[8px] border border-[#E4E4E7] bg-white text-[13px] text-[#18181B] outline-none focus:border-[#18181B]"
          >
            <option value="all">Mọi trạng thái</option>
            {(Object.keys(PO_STATUS_META) as PurchaseOrderStatus[]).map((st) => (
              <option key={st} value={st}>
                {PO_STATUS_META[st].label}
              </option>
            ))}
          </select>

          <select
            value={branchFilter}
            onChange={(e) => {
              setBranchFilter(e.target.value);
              setPage(1);
            }}
            aria-label="Lọc theo chi nhánh nhận"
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
            value={supplierFilter}
            onChange={(e) => {
              setSupplierFilter(e.target.value);
              setPage(1);
            }}
            aria-label="Lọc theo nhà cung cấp"
            className="h-[36px] px-3 rounded-[8px] border border-[#E4E4E7] bg-white text-[13px] text-[#18181B] outline-none focus:border-[#18181B]"
          >
            <option value="all">Tất cả nhà cung cấp</option>
            {suppliers.map((s) => (
              <option key={s.supplierId} value={String(s.supplierId)}>
                {s.supplierCode ? `${s.supplierCode} - ` : ''}
                {s.supplierName}
              </option>
            ))}
          </select>

          {hasFilters && (
            <button
              type="button"
              onClick={() => {
                setSearchInput('');
                setDebouncedQuery('');
                setStatusFilter('all');
                setBranchFilter('all');
                setSupplierFilter('all');
                setPage(1);
              }}
              className="h-[36px] px-3 rounded-[8px] text-[12.5px] font-medium text-[#2563EB] hover:bg-[#EFF6FF] cursor-pointer"
            >
              Xóa bộ lọc
            </button>
          )}
        </div>
      </div>

      {/* Orders Table */}
      <div className="polaris-card overflow-hidden">
        {isLoading ? (
          <StatePanel
            kind="loading"
            title="Đang tải danh sách đơn nhập hàng..."
            description="Vui lòng chờ trong giây lát."
          />
        ) : loadError ? (
          <StatePanel
            kind="error"
            title="Không thể tải danh sách đơn nhập hàng"
            description={loadError}
            onRetry={() => void fetchOrders()}
          />
        ) : orders.length === 0 ? (
          <StatePanel
            kind="empty"
            title={
              hasFilters
                ? 'Không tìm thấy đơn nhập hàng phù hợp'
                : 'Chưa có đơn nhập hàng nào'
            }
            description={
              hasFilters
                ? 'Thử điều chỉnh trạng thái, chi nhánh hoặc nhà cung cấp.'
                : 'Tạo đơn nhập hàng mới để đặt hàng từ nhà cung cấp về chi nhánh.'
            }
            action={
              !hasFilters && canManageOrders ? (
                <button
                  type="button"
                  onClick={openCreateModal}
                  className="h-[34px] px-3.5 rounded-[8px] btn-blue-glow text-[12.5px] font-semibold inline-flex items-center gap-1.5 cursor-pointer"
                >
                  <Plus className="w-3.5 h-3.5" />
                  <span>Tạo đơn nhập hàng</span>
                </button>
              ) : undefined
            }
          />
        ) : (
          <>
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="border-b border-[#E4E4E7] bg-[#FAFAFA] text-[11.5px] font-semibold uppercase tracking-[0.04em] text-[#71717A]">
                    <th className="px-4 py-3">Mã đơn nhập</th>
                    <th className="px-4 py-3">Nhà cung cấp &amp; Chi nhánh</th>
                    <th className="px-4 py-3">Dự kiến giao</th>
                    <th className="px-4 py-3 text-right">Tổng giá trị</th>
                    <th className="px-4 py-3">Trạng thái</th>
                    <th className="px-4 py-3 text-right">Thao tác</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#E4E4E7] text-[13px]">
                  {orders.map((order) => {
                    const meta = PO_STATUS_META[order.status] ?? PO_STATUS_META.PENDING_RECEIPT;
                    const receivable =
                      order.status === 'PENDING_RECEIPT' ||
                      order.status === 'PARTIALLY_RECEIVED';
                    return (
                      <tr
                        key={order.poId}
                        className="hover:bg-[#FAFAFA]/80 transition-colors"
                      >
                        <td className="px-4 py-3.5">
                          <span className="font-mono font-bold text-[#09090B]">
                            {order.poNumber}
                          </span>
                          <p className="text-[11.5px] text-[#71717A] mt-0.5">
                            Tạo: {formatDateTimeVN(order.createdAt)}
                          </p>
                        </td>
                        <td className="px-4 py-3.5">
                          <p className="font-semibold text-[#09090B]">
                            {order.supplierName}
                          </p>
                          <p className="text-[12px] text-[#52525B] mt-0.5">
                            Kho nhận: {order.branchName}
                          </p>
                        </td>
                        <td className="px-4 py-3.5 text-[#52525B] tabular-nums">
                          {order.expectedDeliveryDate
                            ? formatDateVN(order.expectedDeliveryDate.slice(0, 10))
                            : 'Chưa xác định'}
                        </td>
                        <td className="px-4 py-3.5 text-right font-semibold font-mono tabular-nums text-[#09090B]">
                          {formatVND(order.totalAmount)}
                        </td>
                        <td className="px-4 py-3.5">
                          <StatusPill
                            label={meta.label}
                            bg={meta.bg}
                            border={meta.border}
                            text={meta.text}
                          />
                        </td>
                        <td className="px-4 py-3.5">
                          <div className="flex flex-wrap items-center justify-end gap-1.5">
                            <button
                              type="button"
                              onClick={() => void openDetailModal(order)}
                              className="h-[30px] px-2.5 rounded-[7px] btn-glass text-[12px] font-medium inline-flex items-center gap-1 cursor-pointer"
                            >
                              <Eye className="w-3.5 h-3.5" />
                              <span>Chi tiết</span>
                            </button>

                            {receivable && (
                              <Link
                                href={`/purchase-receipts?po_id=${order.poId}`}
                                className="h-[30px] px-2.5 rounded-[7px] border border-[#BBF7D0] bg-[#F0FDF4] hover:bg-[#DCFCE7] text-[#15803D] text-[12px] font-semibold inline-flex items-center gap-1"
                              >
                                <PackageCheck className="w-3.5 h-3.5" />
                                <span>Nhận hàng</span>
                              </Link>
                            )}

                            {canEditOrder(order) && (
                              <button
                                type="button"
                                onClick={() => void openEditModal(order)}
                                className="h-[30px] px-2.5 rounded-[7px] btn-glass text-[12px] font-medium inline-flex items-center gap-1 cursor-pointer"
                              >
                                <Edit3 className="w-3.5 h-3.5" />
                                <span>Sửa</span>
                              </button>
                            )}

                            {canManageOrders && order.status === 'DRAFT' && (
                              <button
                                type="button"
                                onClick={() => setConfirmTarget(order)}
                                className="h-[30px] px-2.5 rounded-[7px] border border-[#BFDBFE] bg-[#EFF6FF] hover:bg-[#DBEAFE] text-[#1D4ED8] text-[12px] font-semibold inline-flex items-center gap-1 cursor-pointer"
                              >
                                <CheckCircle2 className="w-3.5 h-3.5" />
                                <span>Xác nhận</span>
                              </button>
                            )}

                            {canCancelOrder(order) && (
                              <button
                                type="button"
                                onClick={() => {
                                  setCancelTarget(order);
                                  setCancelReason('');
                                }}
                                className="h-[30px] px-2.5 rounded-[7px] border border-[#FECACA] bg-white hover:bg-[#FEF2F2] text-[#DC2626] text-[12px] font-medium inline-flex items-center gap-1 cursor-pointer"
                              >
                                <Ban className="w-3.5 h-3.5" />
                                <span>Hủy</span>
                              </button>
                            )}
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

      {/* Order Detail Modal */}
      <ModalDialog
        open={detailOrder !== null}
        title={detailOrder ? `Chi tiết đơn nhập: ${detailOrder.poNumber}` : 'Chi tiết đơn nhập'}
        subtitle={
          detailOrder
            ? `${detailOrder.supplierName} → ${detailOrder.branchName}`
            : undefined
        }
        onClose={() => setDetailOrder(null)}
        maxWidthClass="max-w-[780px]"
        footer={
          detailOrder && (
            <>
              <button
                type="button"
                onClick={() => setDetailOrder(null)}
                className="h-[36px] px-4 rounded-[8px] btn-glass text-[13px] font-medium cursor-pointer"
              >
                Đóng
              </button>
              {(detailOrder.status === 'PENDING_RECEIPT' ||
                detailOrder.status === 'PARTIALLY_RECEIVED') && (
                <Link
                  href={`/purchase-receipts?po_id=${detailOrder.poId}`}
                  className="h-[36px] px-4 rounded-[8px] btn-blue-glow text-[13px] font-semibold inline-flex items-center gap-1.5"
                >
                  <PackageCheck className="w-4 h-4" />
                  <span>Tạo phiếu nhận hàng</span>
                </Link>
              )}
            </>
          )
        }
      >
        {detailOrder && (
          <div className="space-y-4 text-[13px]">
            {isLoadingDetail && (
              <p className="text-[12px] text-[#2563EB] flex items-center gap-1.5">
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
                Đang tải chi tiết các dòng sản phẩm...
              </p>
            )}

            <div className="grid grid-cols-2 sm:grid-cols-3 gap-3 p-3.5 rounded-[10px] bg-[#FAFAFA] border border-[#E4E4E7]">
              <div>
                <p className="text-[11.5px] text-[#71717A]">Trạng thái</p>
                <div className="mt-1">
                  <StatusPill
                    label={(PO_STATUS_META[detailOrder.status] ?? PO_STATUS_META.PENDING_RECEIPT).label}
                    bg={(PO_STATUS_META[detailOrder.status] ?? PO_STATUS_META.PENDING_RECEIPT).bg}
                    border={(PO_STATUS_META[detailOrder.status] ?? PO_STATUS_META.PENDING_RECEIPT).border}
                    text={(PO_STATUS_META[detailOrder.status] ?? PO_STATUS_META.PENDING_RECEIPT).text}
                  />
                </div>
              </div>
              <div>
                <p className="text-[11.5px] text-[#71717A]">Ngày dự kiến giao</p>
                <p className="font-medium text-[#09090B] mt-1">
                  {detailOrder.expectedDeliveryDate
                    ? formatDateVN(detailOrder.expectedDeliveryDate.slice(0, 10))
                    : '—'}
                </p>
              </div>
              <div>
                <p className="text-[11.5px] text-[#71717A]">Tổng giá trị đơn</p>
                <p className="font-mono font-bold text-[#09090B] mt-1">
                  {formatVND(detailOrder.totalAmount)}
                </p>
              </div>
              <div>
                <p className="text-[11.5px] text-[#71717A]">Nhà cung cấp</p>
                <p className="font-medium text-[#09090B] mt-0.5">
                  {detailOrder.supplierName}
                </p>
              </div>
              <div>
                <p className="text-[11.5px] text-[#71717A]">Chi nhánh nhận</p>
                <p className="font-medium text-[#09090B] mt-0.5">
                  {detailOrder.branchName}
                </p>
              </div>
              <div>
                <p className="text-[11.5px] text-[#71717A]">Người lập đơn</p>
                <p className="text-[#18181B] mt-0.5">
                  {detailOrder.createdByName ||
                    (detailOrder.createdBy ? `User #${detailOrder.createdBy}` : '—')}
                </p>
              </div>
              {detailOrder.note && (
                <div className="col-span-2 sm:col-span-3">
                  <p className="text-[11.5px] text-[#71717A]">Ghi chú</p>
                  <p className="text-[#18181B] mt-0.5">{detailOrder.note}</p>
                </div>
              )}
            </div>

            <div className="border border-[#E4E4E7] rounded-[10px] overflow-hidden">
              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse">
                  <thead>
                    <tr className="border-b border-[#E4E4E7] bg-[#FAFAFA] text-[11.5px] font-semibold text-[#71717A]">
                      <th className="px-3 py-2.5">SKU / Biến thể</th>
                      <th className="px-3 py-2.5 text-right">Đặt</th>
                      <th className="px-3 py-2.5 text-right">Đã nhận</th>
                      <th className="px-3 py-2.5 text-right">Còn lại</th>
                      <th className="px-3 py-2.5 text-right">Đơn giá nhập</th>
                      <th className="px-3 py-2.5 text-right">Thành tiền</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#E4E4E7] text-[12.5px]">
                    {detailOrder.items.length === 0 ? (
                      <tr>
                        <td
                          colSpan={6}
                          className="px-3 py-6 text-center text-[#71717A]"
                        >
                          Chưa có dữ liệu dòng sản phẩm cho đơn nhập này.
                        </td>
                      </tr>
                    ) : (
                      detailOrder.items.map((item) => (
                        <tr key={item.poItemId || item.variantId}>
                          <td className="px-3 py-2.5">
                            <p className="font-semibold text-[#09090B]">
                              {item.productName}
                            </p>
                            <p className="text-[11.5px] text-[#71717A] font-mono">
                              {item.sku}
                              {item.color || item.size
                                ? ` · ${[item.color, item.size].filter(Boolean).join(' / ')}`
                                : ''}
                            </p>
                          </td>
                          <td className="px-3 py-2.5 text-right font-mono tabular-nums">
                            {item.orderedQty}
                          </td>
                          <td className="px-3 py-2.5 text-right font-mono tabular-nums text-[#15803D]">
                            {item.receivedQty}
                          </td>
                          <td className="px-3 py-2.5 text-right font-mono tabular-nums font-semibold">
                            {Math.max(0, item.orderedQty - item.receivedQty)}
                          </td>
                          <td className="px-3 py-2.5 text-right font-mono tabular-nums">
                            {formatVND(item.unitCost)}
                          </td>
                          <td className="px-3 py-2.5 text-right font-mono tabular-nums font-semibold text-[#09090B]">
                            {formatVND(item.lineTotal)}
                          </td>
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
              </div>
            </div>
          </div>
        )}
      </ModalDialog>

      {/* Create / Edit Purchase Order Modal */}
      <ModalDialog
        open={formMode !== null}
        title={
          formMode === 'create'
            ? 'Tạo đơn nhập hàng mới'
            : `Chỉnh sửa đơn nhập: ${editingOrder?.poNumber ?? ''}`
        }
        subtitle="Chọn nhà cung cấp, chi nhánh nhận hàng và thêm các biến thể sản phẩm theo mã SKU."
        onClose={() => !isSubmittingForm && setFormMode(null)}
        maxWidthClass="max-w-[860px]"
        footer={
          <>
            <div className="mr-auto text-[13px] text-[#52525B]">
              Tổng cộng:{' '}
              <strong className="text-[15px] font-mono text-[#09090B]">
                {formatVND(draftTotalAmount)}
              </strong>
            </div>
            <button
              type="button"
              disabled={isSubmittingForm}
              onClick={() => setFormMode(null)}
              className="h-[36px] px-4 rounded-[8px] btn-glass text-[13px] font-medium cursor-pointer"
            >
              Hủy bỏ
            </button>
            <button
              type="submit"
              form="po-form"
              disabled={isSubmittingForm}
              className="h-[36px] px-4 rounded-[8px] btn-blue-glow text-[13px] font-semibold inline-flex items-center gap-1.5 disabled:opacity-60 cursor-pointer"
            >
              {isSubmittingForm && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
              <span>{formMode === 'create' ? 'Lưu đơn nhập hàng' : 'Cập nhật đơn'}</span>
            </button>
          </>
        }
      >
        <form id="po-form" onSubmit={handleSaveOrder} className="space-y-4">
          {formServerError && (
            <ToastBanner
              tone="error"
              message={formServerError}
              onDismiss={() => setFormServerError(null)}
            />
          )}

          <div className="space-y-3">
            <div className="space-y-1.5">
              <label className="block text-[12.5px] font-semibold text-[#18181B]">
                Nhà cung cấp <span className="text-[#DC2626]">*</span>
              </label>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                <div className="relative">
                  <Search className="w-3.5 h-3.5 text-[#71717A] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                  <input
                    type="text"
                    value={supplierSearch}
                    onChange={(e) => setSupplierSearch(e.target.value)}
                    placeholder="Tìm mã hoặc tên nhà cung cấp..."
                    className="w-full h-[38px] pl-8 pr-8 rounded-[8px] border border-[#E4E4E7] bg-white text-[13px] outline-none focus:border-[#18181B]"
                  />
                  {isSearchingSuppliers && (
                    <Loader2 className="w-3.5 h-3.5 text-[#71717A] animate-spin absolute right-2.5 top-1/2 -translate-y-1/2" />
                  )}
                </div>
                <select
                  value={supplierId}
                  onChange={(e) => {
                    setSupplierId(e.target.value);
                    setFieldErrors((f) => ({ ...f, supplierId: '' }));
                  }}
                  className="w-full h-[38px] px-3 rounded-[8px] border border-[#E4E4E7] bg-white text-[13px] outline-none focus:border-[#18181B]"
                >
                  <option value="">-- Chọn nhà cung cấp --</option>
                  {supplierId &&
                    !modalSuppliers.some((s) => String(s.supplierId) === supplierId) && (
                      <option value={supplierId}>
                        {(() => {
                          const existing = suppliers.find(
                            (s) => String(s.supplierId) === supplierId
                          );
                          if (existing) {
                            return `${existing.supplierCode} - ${existing.supplierName}`;
                          }
                          return editingOrder?.supplierName
                            ? `${editingOrder.supplierName} (hiện tại)`
                            : `NCC #${supplierId} (hiện tại)`;
                        })()}
                      </option>
                    )}
                  {modalSuppliers.map((sup) => (
                    <option key={sup.supplierId} value={String(sup.supplierId)}>
                      {sup.supplierCode} - {sup.supplierName}
                    </option>
                  ))}
                </select>
              </div>
              {supplierSearch.trim() && !isSearchingSuppliers && modalSuppliers.length === 0 && (
                <p className="text-[12px] text-[#71717A]">Không tìm thấy nhà cung cấp phù hợp.</p>
              )}
              <FieldError message={fieldErrors.supplierId} />
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-[12.5px] font-semibold text-[#18181B] mb-1">
                  Chi nhánh nhận hàng <span className="text-[#DC2626]">*</span>
                </label>
                <select
                  value={branchId}
                  onChange={(e) => {
                    setBranchId(e.target.value);
                    setFieldErrors((f) => ({ ...f, branchId: '' }));
                  }}
                  className="w-full h-[38px] px-3 rounded-[8px] border border-[#E4E4E7] bg-white text-[13px] outline-none focus:border-[#18181B]"
                >
                  <option value="">-- Chọn chi nhánh nhận --</option>
                  {formMode === 'edit' && branchId &&
                    !branches
                      .filter((b) => b.isActive)
                      .some((b) => String(b.branchId) === branchId) && (
                      <option value={branchId}>
                        {editingOrder?.branchName
                          ? `${editingOrder.branchName} (hiện tại)`
                          : `Chi nhánh #${branchId} (hiện tại)`}
                      </option>
                    )}
                  {branches
                    .filter((b) => b.isActive)
                    .map((b) => (
                      <option key={b.branchId} value={String(b.branchId)}>
                        {b.branchCode} - {b.branchName}
                      </option>
                    ))}
                </select>
                <FieldError message={fieldErrors.branchId} />
              </div>

              <div>
                <label className="block text-[12.5px] font-semibold text-[#18181B] mb-1">
                  Ngày dự kiến giao
                </label>
                <input
                  type="date"
                  value={expectedDate}
                  onChange={(e) => setExpectedDate(e.target.value)}
                  className="w-full h-[38px] px-3 rounded-[8px] border border-[#E4E4E7] bg-white text-[13px] outline-none focus:border-[#18181B]"
                />
              </div>
            </div>
          </div>

          <div>
            <label className="block text-[12.5px] font-semibold text-[#18181B] mb-1">
              Ghi chú đơn nhập
            </label>
            <input
              type="text"
              value={note}
              onChange={(e) => setNote(e.target.value)}
              placeholder="Ghi chú giao nhận, điều khoản thanh toán với NCC..."
              className="w-full h-[38px] px-3 rounded-[8px] border border-[#E4E4E7] bg-white text-[13px] outline-none focus:border-[#18181B]"
            />
          </div>

          {/* Search & pick SKU variants */}
          <div className="p-3.5 rounded-[10px] bg-[#FAFAFA] border border-[#E4E4E7] space-y-2.5">
            <div className="flex items-center justify-between gap-2">
              <p className="text-[12.5px] font-semibold text-[#09090B]">
                Tìm và chọn sản phẩm / biến thể theo mã SKU
              </p>
              {isSearchingVariants && (
                <span className="text-[11.5px] text-[#2563EB] inline-flex items-center gap-1">
                  <Loader2 className="w-3 h-3 animate-spin" />
                  Đang tìm...
                </span>
              )}
            </div>
            <div className="relative">
              <Search className="w-4 h-4 text-[#71717A] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="text"
                value={skuSearch}
                onChange={(e) => setSkuSearch(e.target.value)}
                placeholder="Nhập mã SKU hoặc tên sản phẩm để thêm vào đơn nhập..."
                className="w-full h-[36px] pl-9 pr-3 rounded-[8px] border border-[#E4E4E7] bg-white text-[13px] outline-none focus:border-[#18181B]"
              />
            </div>

            {variantSearchError ? (
              <p className="text-[12px] text-[#DC2626]">{variantSearchError}</p>
            ) : variantResults.length === 0 ? (
              <p className="text-[12px] text-[#71717A]">
                Không tìm thấy biến thể nào khớp từ khóa.
              </p>
            ) : (
              <div className="max-h-[160px] overflow-y-auto admin-scroll divide-y divide-[#E4E4E7] bg-white border border-[#E4E4E7] rounded-[8px]">
                {variantResults.slice(0, 20).map((opt) => {
                  const alreadyAdded = draftLines.some(
                    (l) => l.variantId === opt.variantId
                  );
                  return (
                    <div
                      key={opt.variantId}
                      className="px-3 py-2 flex items-center justify-between gap-3 text-[12.5px] hover:bg-[#FAFAFA]"
                    >
                      <div className="min-w-0">
                        <p className="font-medium text-[#09090B] truncate">
                          {opt.productName}
                        </p>
                        <p className="text-[11.5px] text-[#71717A] font-mono">
                          {opt.sku}
                          {opt.color || opt.size
                            ? ` · ${[opt.color, opt.size].filter(Boolean).join(' / ')}`
                            : ''}{' '}
                          · Giá bán: {formatVND(opt.price)}
                        </p>
                      </div>
                      <button
                        type="button"
                        disabled={alreadyAdded}
                        onClick={() => handleAddVariantLine(opt)}
                        className="h-[28px] px-2.5 rounded-[7px] border border-[#E4E4E7] bg-white hover:bg-[#18181B] hover:text-white disabled:opacity-45 text-[12px] font-semibold shrink-0 transition-colors cursor-pointer"
                      >
                        {alreadyAdded ? 'Đã thêm' : '+ Chọn'}
                      </button>
                    </div>
                  );
                })}
              </div>
            )}
          </div>

          {/* Line items table */}
          <div>
            <div className="flex items-center justify-between mb-1.5">
              <p className="text-[12.5px] font-semibold text-[#18181B]">
                Danh sách mặt hàng nhập ({draftLines.length} dòng)
              </p>
            </div>
            <FieldError message={fieldErrors.items} />

            <div className="mt-1.5 border border-[#E4E4E7] rounded-[10px] overflow-hidden">
              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse">
                  <thead>
                    <tr className="border-b border-[#E4E4E7] bg-[#FAFAFA] text-[11.5px] font-semibold text-[#71717A]">
                      <th className="px-3 py-2.5">Biến thể (SKU)</th>
                      <th className="px-3 py-2.5 w-[110px]">Số lượng</th>
                      <th className="px-3 py-2.5 w-[150px]">Đơn giá nhập (₫)</th>
                      <th className="px-3 py-2.5 text-right w-[140px]">Thành tiền</th>
                      <th className="px-3 py-2.5 w-[44px]" />
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#E4E4E7] text-[12.5px]">
                    {draftLines.length === 0 ? (
                      <tr>
                        <td
                          colSpan={5}
                          className="px-3 py-6 text-center text-[#71717A]"
                        >
                          Chưa chọn biến thể nào. Tìm theo SKU ở khung phía trên để thêm dòng hàng.
                        </td>
                      </tr>
                    ) : (
                      draftLines.map((line) => (
                        <tr key={line.variantId}>
                          <td className="px-3 py-2.5">
                            <p className="font-semibold text-[#09090B]">
                              {line.productName}
                            </p>
                            <p className="text-[11.5px] text-[#71717A] font-mono">
                              {line.sku}
                              {line.color || line.size
                                ? ` · ${[line.color, line.size].filter(Boolean).join(' / ')}`
                                : ''}
                            </p>
                          </td>
                          <td className="px-3 py-2.5">
                            <input
                              type="number"
                              min={1}
                              step={1}
                              value={line.orderedQty}
                              onChange={(e) =>
                                updateDraftLine(
                                  line.variantId,
                                  'orderedQty',
                                  e.target.value
                                )
                              }
                              className="w-full h-[32px] px-2 rounded-[7px] border border-[#E4E4E7] bg-white text-right font-mono tabular-nums outline-none focus:border-[#18181B]"
                            />
                          </td>
                          <td className="px-3 py-2.5">
                            <input
                              type="number"
                              required
                              min={0.01}
                              step={0.01}
                              aria-label={`Đơn giá nhập của SKU ${line.sku}`}
                              placeholder="Nhập đơn giá"
                              value={line.unitCost}
                              onChange={(e) =>
                                updateDraftLine(
                                  line.variantId,
                                  'unitCost',
                                  e.target.value
                                )
                              }
                              className="w-full h-[32px] px-2 rounded-[7px] border border-[#E4E4E7] bg-white text-right font-mono tabular-nums outline-none focus:border-[#18181B]"
                            />
                          </td>
                          <td className="px-3 py-2.5 text-right font-mono font-semibold tabular-nums text-[#09090B]">
                            {line.unitCost.trim() === '' || !Number.isFinite(Number(line.unitCost))
                              ? '—'
                              : formatVND(draftLineTotal(line))}
                          </td>
                          <td className="px-3 py-2.5 text-center">
                            <button
                              type="button"
                              onClick={() => removeDraftLine(line.variantId)}
                              title="Xóa dòng này"
                              className="w-7 h-7 rounded-[6px] hover:bg-[#FEF2F2] text-[#71717A] hover:text-[#DC2626] inline-flex items-center justify-center cursor-pointer"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          </td>
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
              </div>
            </div>
          </div>
        </form>
      </ModalDialog>

      {/* Confirm PO Dialog */}
      <ConfirmDialog
        open={confirmTarget !== null}
        title="Xác nhận đơn nhập hàng"
        confirmLabel="Xác nhận đơn"
        isSubmitting={isActionSubmitting}
        onClose={() => setConfirmTarget(null)}
        onConfirm={() => void handleConfirmOrderAction()}
        description={
          confirmTarget && (
            <p>
              Xác nhận đơn nhập hàng <strong>{confirmTarget.poNumber}</strong> (tổng giá trị{' '}
              <strong>{formatVND(confirmTarget.totalAmount)}</strong>) để chuyển sang trạng thái{' '}
              <strong>Chờ nhận hàng</strong> cho kho tiếp nhận?
            </p>
          )
        }
      />

      {/* Cancel PO Dialog */}
      <ConfirmDialog
        open={cancelTarget !== null}
        title="Xác nhận hủy đơn nhập hàng"
        confirmLabel="Hủy đơn nhập"
        tone="danger"
        isSubmitting={isActionSubmitting}
        onClose={() => setCancelTarget(null)}
        onConfirm={() => void handleCancelOrderAction()}
        description={
          cancelTarget && (
            <div className="space-y-3">
              <p>
                Bạn có chắc muốn hủy đơn nhập <strong>{cancelTarget.poNumber}</strong>? Sau khi hủy, kho sẽ không thể lập phiếu nhận hàng cho đơn này.
              </p>
              <div>
                <label className="block text-[12px] font-semibold text-[#18181B] mb-1">
                  Lý do hủy (tùy chọn)
                </label>
                <input
                  type="text"
                  value={cancelReason}
                  onChange={(e) => setCancelReason(e.target.value)}
                  placeholder="VD: Nhà cung cấp báo hết hàng / thay đổi kế hoạch nhập"
                  className="w-full h-[36px] px-3 rounded-[8px] border border-[#E4E4E7] bg-white text-[13px] outline-none focus:border-[#18181B]"
                />
              </div>
            </div>
          )
        }
      />
    </div>
  );
}
