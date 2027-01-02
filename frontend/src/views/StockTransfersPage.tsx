'use client';

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import Link from 'next/link';
import {
  ArrowLeftRight,
  ArrowRight,
  CheckCircle2,
  Eye,
  Loader2,
  PackageCheck,
  Plus,
  RefreshCw,
  RotateCcw,
  Search,
  Trash2,
  Truck,
  XCircle,
} from 'lucide-react';
import { useAdminContext } from '../context/AdminContext';
import {
  listAllInventory,
  listAllProcurementBranches,
  searchVariantsForProcurement,
} from '../services/adminV2Api';
import {
  approveStockTransfer,
  createStockTransfer,
  getStockTransferById,
  listAllStockTransfers,
  listStockTransfers,
  receiveStockTransfer,
} from '../services/adminV3Api';
import { BranchItem, InventoryLevelItem } from '../types/adminV2';
import {
  StockTransferItem,
  TRANSFER_STATUS_META,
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

interface DraftTransferLine {
  branchId: number;
  variantId: number;
  sku: string;
  productName: string;
  color: string;
  size: string;
  availableQty: number;
  shippedQty: string;
}

export function StockTransfersPage() {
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

  const [transfers, setTransfers] = useState<StockTransferItem[]>([]);
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(15);
  const [searchInput, setSearchInput] = useState('');
  const [debouncedQuery, setDebouncedQuery] = useState('');
  const [skuFilterInput, setSkuFilterInput] = useState('');
  const [debouncedSku, setDebouncedSku] = useState('');
  const [fromBranchFilter, setFromBranchFilter] = useState<string>('all');
  const [toBranchFilter, setToBranchFilter] = useState<string>('all');
  const [statusFilter, setStatusFilter] = useState<string>('all');
  const [variantMetaMap, setVariantMetaMap] = useState<
    Record<number, { sku: string; productName: string }>
  >({});
  const variantMetaRef = useRef<Record<number, { sku: string; productName: string }>>({});
  const [isLoading, setIsLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);

  const [toast, setToast] = useState<{
    tone: 'success' | 'error' | 'warning';
    message: string;
  } | null>(null);

  const [createOpen, setCreateOpen] = useState(false);
  const [fromBranchId, setFromBranchId] = useState('');
  const [toBranchMode, setToBranchMode] = useState<'select' | 'manual'>('select');
  const [toBranchId, setToBranchId] = useState('');
  const [skuSearch, setSkuSearch] = useState('');
  const [inventoryOptions, setInventoryOptions] = useState<InventoryLevelItem[]>([]);
  const [loadedStockBranchId, setLoadedStockBranchId] = useState<number | null>(null);
  const [stockLoadError, setStockLoadError] = useState<string | null>(null);
  const [isSearchingStock, setIsSearchingStock] = useState(false);
  const [draftLines, setDraftLines] = useState<DraftTransferLine[]>([]);
  const stockSearchRequestRef = useRef(0);
  const [formErrors, setFormErrors] = useState<Record<string, string>>({});
  const [formServerError, setFormServerError] = useState<string | null>(null);
  const [isSubmittingCreate, setIsSubmittingCreate] = useState(false);

  const [detailTransfer, setDetailTransfer] = useState<StockTransferItem | null>(null);
  const [loadedDetailId, setLoadedDetailId] = useState<number | null>(null);
  const [detailLoadError, setDetailLoadError] = useState<string | null>(null);
  const [isLoadingDetail, setIsLoadingDetail] = useState(false);
  const [actionMode, setActionMode] = useState<'receive' | 'return' | null>(null);
  const [receiveQtyMap, setReceiveQtyMap] = useState<Record<number, string>>({});
  const [receiveReason, setReceiveReason] = useState('');
  const [actionError, setActionError] = useState<string | null>(null);
  const [isSubmittingAction, setIsSubmittingAction] = useState(false);
  const [confirmApprove, setConfirmApprove] = useState<{
    transfer: StockTransferItem;
    action: 'ship' | 'cancel';
  } | null>(null);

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

  const branchOptions = useMemo(() => {
    const map = new Map<number, string>();
    branches.forEach((b) => {
      map.set(
        b.branchId,
        b.branchCode ? `${b.branchCode} - ${b.branchName}` : b.branchName
      );
    });
    transfers.forEach((tr) => {
      if (!map.has(tr.fromBranchId)) {
        map.set(tr.fromBranchId, `Chi nhánh #${tr.fromBranchId}`);
      }
      if (!map.has(tr.toBranchId)) {
        map.set(tr.toBranchId, `Chi nhánh #${tr.toBranchId}`);
      }
    });
    return Array.from(map.entries()).map(([branchId, label]) => ({
      branchId,
      label,
    }));
  }, [branches, transfers]);

  const activeBranches = useMemo(
    () => branches.filter((b) => b.isActive),
    [branches]
  );

  const activeBranchIds = useMemo(
    () => new Set(activeBranches.map((b) => b.branchId)),
    [activeBranches]
  );

  const safeServerBranchId = useMemo(() => {
    const canQueryActiveBranch = (id: number) =>
      activeBranchIds.has(id) && (isAdmin || userBranchIds.includes(id));
    if (fromBranchFilter !== 'all') {
      const id = Number(fromBranchFilter);
      if (canQueryActiveBranch(id)) return id;
    }
    if (toBranchFilter !== 'all') {
      const id = Number(toBranchFilter);
      if (canQueryActiveBranch(id)) return id;
    }
    return null;
  }, [fromBranchFilter, toBranchFilter, activeBranchIds, isAdmin, userBranchIds]);

  const needsClientFilter =
    Boolean(debouncedSku) ||
    fromBranchFilter !== 'all' ||
    toBranchFilter !== 'all';

  useEffect(() => {
    const timer = setTimeout(() => {
      setDebouncedQuery(searchInput.trim());
      setPage(1);
    }, 300);
    return () => clearTimeout(timer);
  }, [searchInput]);

  useEffect(() => {
    const timer = setTimeout(() => {
      setDebouncedSku(skuFilterInput.trim());
      setPage(1);
    }, 300);
    return () => clearTimeout(timer);
  }, [skuFilterInput]);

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

  const fetchTransfers = useCallback(async () => {
    const request = ++listRequestRef.current;
    setIsLoading(true);
    setLoadError(null);

    if (!needsClientFilter) {
      const res = await listStockTransfers({
        branchId: safeServerBranchId,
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
        setTransfers(res.data.items);
        setTotal(res.data.total);
      } else {
        setTransfers([]);
        setTotal(0);
        setLoadError(res.error.message);
      }
      setIsLoading(false);
      return;
    }

    let matchedVariantIds: Set<number> | null = null;
    if (debouncedSku) {
      const normSku = debouncedSku.toLowerCase();
      const [invRes, varRes] = await Promise.all([
        listAllInventory({ q: debouncedSku }),
        searchVariantsForProcurement(debouncedSku, isAdmin),
      ]);
      if (request !== listRequestRef.current) return;

      if (!invRes.ok && !varRes.ok) {
        setTransfers([]);
        setTotal(0);
        setLoadError(invRes.error.message);
        setIsLoading(false);
        return;
      }

      const discovered: Array<{ variantId: number; sku: string; productName: string }> = [];
      matchedVariantIds = new Set<number>();

      if (invRes.ok) {
        for (const inv of invRes.data) {
          discovered.push({
            variantId: inv.variantId,
            sku: inv.sku,
            productName: inv.productName,
          });
          if (inv.sku.toLowerCase().includes(normSku)) {
            matchedVariantIds.add(inv.variantId);
          }
        }
      }
      if (varRes.ok) {
        for (const v of varRes.data) {
          discovered.push({
            variantId: v.variantId,
            sku: v.sku,
            productName: v.productName,
          });
          if (v.sku.toLowerCase().includes(normSku)) {
            matchedVariantIds.add(v.variantId);
          }
        }
      }
      for (const [idStr, meta] of Object.entries(variantMetaRef.current)) {
        if (meta.sku.toLowerCase().includes(normSku)) {
          matchedVariantIds.add(Number(idStr));
        }
      }

      mergeVariantMeta(discovered);

      if (matchedVariantIds.size === 0) {
        setTransfers([]);
        setTotal(0);
        setIsLoading(false);
        return;
      }
    }

    const res = await listAllStockTransfers({
      branchId: safeServerBranchId,
      status: statusFilter,
      q: debouncedQuery,
    });
    if (request !== listRequestRef.current) return;
    if (!res.ok) {
      setTransfers([]);
      setTotal(0);
      setLoadError(res.error.message);
      setIsLoading(false);
      return;
    }

    const fromIdFilter = fromBranchFilter !== 'all' ? Number(fromBranchFilter) : null;
    const toIdFilter = toBranchFilter !== 'all' ? Number(toBranchFilter) : null;

    const filtered = res.data.filter((tr) => {
      if (fromIdFilter !== null && tr.fromBranchId !== fromIdFilter) return false;
      if (toIdFilter !== null && tr.toBranchId !== toIdFilter) return false;
      if (
        matchedVariantIds !== null &&
        !tr.items.some((line) => matchedVariantIds.has(line.variantId))
      ) {
        return false;
      }
      return true;
    });

    const maxPage = Math.max(1, Math.ceil(filtered.length / pageSize));
    const safePage = Math.min(page, maxPage);
    if (safePage !== page) {
      setPage(safePage);
    }
    const start = (safePage - 1) * pageSize;
    setTransfers(filtered.slice(start, start + pageSize));
    setTotal(filtered.length);
    setIsLoading(false);
  }, [
    needsClientFilter,
    safeServerBranchId,
    statusFilter,
    debouncedQuery,
    debouncedSku,
    fromBranchFilter,
    toBranchFilter,
    isAdmin,
    mergeVariantMeta,
    page,
    pageSize,
  ]);

  useEffect(() => {
    void fetchTransfers();
  }, [fetchTransfers]);

  const selectedFromBranchId = /^\d+$/.test(fromBranchId)
    ? Number(fromBranchId)
    : null;
  const isStockReadyForBranch =
    selectedFromBranchId !== null &&
    !isSearchingStock &&
    loadedStockBranchId === selectedFromBranchId;

  useEffect(() => {
    const request = ++stockSearchRequestRef.current;
    if (!createOpen || selectedFromBranchId === null) {
      setInventoryOptions([]);
      setLoadedStockBranchId(null);
      setStockLoadError(null);
      setIsSearchingStock(false);
      return;
    }
    let active = true;
    const targetBranchId = selectedFromBranchId;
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
        setInventoryOptions(scoped.filter((i) => i.availableQty > 0));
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
  }, [createOpen, selectedFromBranchId, skuSearch, mergeVariantMeta]);

  const openCreateModal = () => {
    const defaultFrom = activeBranches[0] ? String(activeBranches[0].branchId) : '';
    const otherBranches = activeBranches.filter((b) => String(b.branchId) !== defaultFrom);
    stockSearchRequestRef.current += 1;
    setFromBranchId(defaultFrom);
    if (otherBranches.length > 0) {
      setToBranchMode('select');
      setToBranchId(String(otherBranches[0].branchId));
    } else {
      setToBranchMode('manual');
      setToBranchId('');
    }
    setSkuSearch('');
    setInventoryOptions([]);
    setLoadedStockBranchId(null);
    setStockLoadError(null);
    setIsSearchingStock(Boolean(defaultFrom));
    setDraftLines([]);
    setFormErrors({});
    setFormServerError(null);
    setCreateOpen(true);
  };

  const handleAddLine = (inv: InventoryLevelItem) => {
    if (
      !isStockReadyForBranch ||
      selectedFromBranchId === null ||
      inv.branchId !== selectedFromBranchId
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
        color: inv.color,
        size: inv.size,
        availableQty: inv.availableQty,
        shippedQty: '1',
      },
    ]);
    setFormErrors((prev) => ({ ...prev, items: '' }));
  };

  const handleCreateSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isSubmittingCreate || !isStockReadyForBranch || selectedFromBranchId === null) {
      return;
    }
    setFormServerError(null);

    const errors: Record<string, string> = {};
    const fromId = selectedFromBranchId;
    const toId = Number(toBranchId.trim());

    if (!Number.isInteger(fromId) || fromId < 1) {
      errors.fromBranchId = 'Vui lòng chọn chi nhánh xuất hàng.';
    }
    if (!toBranchId.trim() || !Number.isInteger(toId) || toId < 1) {
      errors.toBranchId = 'Vui lòng chọn hoặc nhập mã ID chi nhánh nhận hợp lệ.';
    } else if (fromId === toId) {
      errors.toBranchId = 'Chi nhánh nhận không được trùng chi nhánh xuất.';
    }
    if (draftLines.length === 0) {
      errors.items = 'Cần chọn ít nhất 1 biến thể sản phẩm để điều chuyển.';
    } else if (draftLines.some((line) => line.branchId !== fromId)) {
      errors.items = 'Danh sách biến thể không khớp với kho nguồn đang chọn. Vui lòng chọn lại.';
    } else {
      for (const line of draftLines) {
        const qty = Number(line.shippedQty);
        if (!Number.isInteger(qty) || qty <= 0) {
          errors.items = `Số lượng chuyển của SKU ${line.sku} phải là số nguyên dương.`;
          break;
        }
        if (qty > line.availableQty) {
          errors.items = `SKU ${line.sku} vượt quá số lượng khả dụng (${line.availableQty}).`;
          break;
        }
      }
    }

    setFormErrors(errors);
    if (Object.keys(errors).length > 0) return;

    setIsSubmittingCreate(true);
    const res = await createStockTransfer({
      from_branch_id: fromId,
      to_branch_id: toId,
      items: draftLines.map((line) => ({
        variant_id: line.variantId,
        shipped_qty: Math.trunc(Number(line.shippedQty)),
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
      message: `Đã lập phiếu điều chuyển ${res.data.transferNumber}. Chờ quản lý kho nguồn duyệt xuất.`,
    });
    void fetchTransfers();
  };

  const isDetailReady =
    !isLoadingDetail &&
    detailTransfer !== null &&
    loadedDetailId === detailTransfer.transferId;

  const closeDetailModal = () => {
    if (isSubmittingAction) return;
    detailRequestRef.current += 1;
    setIsLoadingDetail(false);
    setLoadedDetailId(null);
    setDetailLoadError(null);
    setDetailTransfer(null);
    setActionMode(null);
    setActionError(null);
    setConfirmApprove(null);
  };

  const openDetailModal = async (transfer: StockTransferItem) => {
    const request = ++detailRequestRef.current;
    setLoadedDetailId(null);
    setDetailLoadError(null);
    setDetailTransfer(transfer);
    setActionMode(null);
    setActionError(null);
    setIsLoadingDetail(true);
    const res = await getStockTransferById(transfer.transferId);
    if (request !== detailRequestRef.current) return;
    setIsLoadingDetail(false);
    if (res.ok) {
      setDetailTransfer(res.data);
      setLoadedDetailId(res.data.transferId);
      setDetailLoadError(null);
    } else {
      setLoadedDetailId(null);
      setDetailLoadError(res.error.message);
    }
  };

  const refreshDetailAndList = async (transferId: number, refreshList = true) => {
    const request = ++detailRequestRef.current;
    setIsLoadingDetail(true);
    setLoadedDetailId(null);
    setDetailLoadError(null);
    const detailRes = refreshList
      ? (await Promise.all([getStockTransferById(transferId), fetchTransfers()]))[0]
      : await getStockTransferById(transferId);
    if (request !== detailRequestRef.current) return;
    setIsLoadingDetail(false);
    if (detailRes.ok) {
      setDetailTransfer(detailRes.data);
      setLoadedDetailId(detailRes.data.transferId);
      setDetailLoadError(null);
      if (detailRes.data.status !== 'IN_TRANSIT') {
        setActionMode(null);
      }
      if (detailRes.data.status !== 'PENDING') {
        setConfirmApprove(null);
      }
    } else {
      setLoadedDetailId(null);
      setDetailLoadError(detailRes.error.message);
    }
  };

  const handleConfirmApprove = async () => {
    if (!confirmApprove || isSubmittingAction || !isDetailReady) return;
    const targetTransfer = confirmApprove.transfer;
    const targetAction = confirmApprove.action;
    const actionRequest = ++detailRequestRef.current;
    setActionError(null);
    setIsSubmittingAction(true);
    const res = await approveStockTransfer(
      targetTransfer.transferId,
      targetAction
    );
    setIsSubmittingAction(false);

    if (!res.ok) {
      setConfirmApprove(null);
      if (actionRequest !== detailRequestRef.current) return;
      setActionError(res.error.message);
      if (res.error.code === 'TRANSFER_STATE' || res.error.status === 409) {
        await refreshDetailAndList(targetTransfer.transferId);
      }
      return;
    }

    if (actionRequest === detailRequestRef.current) {
      setDetailTransfer(res.data);
      setLoadedDetailId(res.data.transferId);
      setDetailLoadError(null);
      setActionError(null);
    }
    setConfirmApprove(null);
    setToast({
      tone: 'success',
      message:
        targetAction === 'ship'
          ? `Đã duyệt xuất kho phiếu ${res.data.transferNumber}. Phiếu chuyển sang Đang vận chuyển.`
          : `Đã hủy phiếu ${res.data.transferNumber} và giải phóng tồn giữ tại kho nguồn.`,
    });
    void fetchTransfers();
  };

  const startReceiveAction = (mode: 'receive' | 'return', transfer: StockTransferItem) => {
    if (!isDetailReady || isSubmittingAction) return;
    const init: Record<number, string> = {};
    transfer.items.forEach((it) => {
      init[it.variantId] = String(it.shippedQty);
    });
    setReceiveQtyMap(init);
    setReceiveReason('');
    setActionError(null);
    setActionMode(mode);
  };

  const handleSubmitReceive = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!detailTransfer || !actionMode || isSubmittingAction || !isDetailReady) return;
    setActionError(null);

    const payloadItems: Array<{ variant_id: number; received_qty: number }> = [];
    let hasShortage = false;

    for (const item of detailTransfer.items) {
      const raw = (receiveQtyMap[item.variantId] ?? '').trim();
      const qty = Number(raw);
      const skuLabel = variantMetaMap[item.variantId]?.sku ?? `Biến thể #${item.variantId}`;
      if (raw === '' || !Number.isInteger(qty) || qty < 0) {
        setActionError(`Số lượng nhận của ${skuLabel} phải là số nguyên >= 0.`);
        return;
      }
      if (qty > item.shippedQty) {
        setActionError(
          `${skuLabel} không được nhận vượt quá số lượng xuất (${item.shippedQty}).`
        );
        return;
      }
      if (qty < item.shippedQty) {
        hasShortage = true;
      }
      payloadItems.push({ variant_id: item.variantId, received_qty: qty });
    }

    if (actionMode === 'receive' && hasShortage && !receiveReason.trim()) {
      setActionError('Khi số lượng thực nhận thấp hơn số xuất, bắt buộc nhập lý do chênh lệch.');
      return;
    }

    const targetTransferId = detailTransfer.transferId;
    const currentActionMode = actionMode;
    const actionRequest = ++detailRequestRef.current;
    setIsSubmittingAction(true);
    const res = await receiveStockTransfer(targetTransferId, {
      action: currentActionMode,
      items: payloadItems,
      reason: currentActionMode === 'receive' && hasShortage ? receiveReason.trim() : undefined,
    });
    setIsSubmittingAction(false);

    if (!res.ok) {
      if (actionRequest !== detailRequestRef.current) return;
      setActionError(res.error.message);
      if (res.error.code === 'TRANSFER_STATE' || res.error.status === 409) {
        await refreshDetailAndList(targetTransferId);
      }
      return;
    }

    if (actionRequest === detailRequestRef.current) {
      setDetailTransfer(res.data);
      setLoadedDetailId(res.data.transferId);
      setDetailLoadError(null);
      setActionMode(null);
    }
    setToast({
      tone: 'success',
      message:
        currentActionMode === 'receive'
          ? `Đã xác nhận nhận hàng phiếu ${res.data.transferNumber}. Tồn kho đích đã được cập nhật.`
          : `Đã ghi nhận hoàn hàng về kho nguồn và hủy phiếu ${res.data.transferNumber}.`,
    });
    void fetchTransfers();
  };

  const canApproveSource = (t: StockTransferItem) =>
    canApprove &&
    t.status === 'PENDING' &&
    (isAdmin || userBranchIds.includes(t.fromBranchId));

  const canReceiveTarget = (t: StockTransferItem) =>
    t.status === 'IN_TRANSIT' &&
    (isAdmin || userBranchIds.includes(t.toBranchId));

  const canReturnToSource = (t: StockTransferItem) =>
    canApprove &&
    t.status === 'IN_TRANSIT' &&
    (isAdmin || userBranchIds.includes(t.fromBranchId));

  const pendingCount = transfers.filter((t) => t.status === 'PENDING').length;
  const inTransitCount = transfers.filter((t) => t.status === 'IN_TRANSIT').length;

  return (
    <div className="space-y-5">
      <PageHeader
        title="Điều chuyển kho liên chi nhánh"
        description="Lập phiếu chuyển hàng giữa các chi nhánh, duyệt xuất kho nguồn và xác nhận thực nhận tại kho đích."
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
              onClick={() => void fetchTransfers()}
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
              <span>Tạo phiếu điều chuyển</span>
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
          label="Tổng phiếu điều chuyển"
          value={total}
          hint="Theo bộ lọc hiện tại"
          icon={<ArrowLeftRight className="w-4 h-4" />}
        />
        <StatCard
          label="Chờ duyệt xuất (trang này)"
          value={pendingCount}
          hint="Đang giữ tồn tại kho nguồn"
          icon={<Truck className="w-4 h-4" />}
          tone="amber"
        />
        <StatCard
          label="Đang vận chuyển (trang này)"
          value={inTransitCount}
          hint="Chờ kho đích xác nhận nhận hàng"
          icon={<PackageCheck className="w-4 h-4" />}
          tone="blue"
        />
      </div>

      <div className="polaris-card p-3.5 flex flex-col gap-2.5">
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
          <div className="relative min-w-0">
            <Search className="w-4 h-4 text-[#71717A] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              value={searchInput}
              maxLength={120}
              onChange={(e) => setSearchInput(e.target.value)}
              placeholder="Tìm theo mã phiếu điều chuyển..."
              aria-label="Tìm theo mã phiếu điều chuyển"
              className="w-full h-[36px] pl-9 pr-3 rounded-[8px] border border-[#E4E4E7] bg-white text-[13px] outline-none focus:border-[#18181B]"
            />
          </div>

          <div className="relative min-w-0">
            <Search className="w-4 h-4 text-[#71717A] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              value={skuFilterInput}
              maxLength={120}
              onChange={(e) => setSkuFilterInput(e.target.value)}
              placeholder="Tra cứu theo mã SKU..."
              aria-label="Tra cứu theo mã SKU"
              className="w-full h-[36px] pl-9 pr-3 rounded-[8px] border border-[#E4E4E7] bg-white text-[13px] font-mono outline-none focus:border-[#18181B]"
            />
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <select
            value={fromBranchFilter}
            onChange={(e) => {
              setFromBranchFilter(e.target.value);
              setPage(1);
            }}
            aria-label="Lọc theo kho nguồn"
            className="h-[36px] px-3 rounded-[8px] border border-[#E4E4E7] bg-white text-[13px] text-[#18181B] outline-none focus:border-[#18181B]"
          >
            <option value="all">Tất cả kho nguồn</option>
            {branchOptions.map((b) => (
              <option key={b.branchId} value={String(b.branchId)}>
                Nguồn: {b.label}
              </option>
            ))}
          </select>

          <select
            value={toBranchFilter}
            onChange={(e) => {
              setToBranchFilter(e.target.value);
              setPage(1);
            }}
            aria-label="Lọc theo kho đích"
            className="h-[36px] px-3 rounded-[8px] border border-[#E4E4E7] bg-white text-[13px] text-[#18181B] outline-none focus:border-[#18181B]"
          >
            <option value="all">Tất cả kho đích</option>
            {branchOptions.map((b) => (
              <option key={b.branchId} value={String(b.branchId)}>
                Đích: {b.label}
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
            <option value="PENDING">Chờ duyệt xuất</option>
            <option value="IN_TRANSIT">Đang vận chuyển</option>
            <option value="COMPLETED">Hoàn tất</option>
            <option value="CANCELLED">Đã hủy</option>
          </select>
        </div>
      </div>

      <div className="polaris-card overflow-hidden">
        {isLoading ? (
          <StatePanel
            kind="loading"
            title="Đang tải danh sách phiếu điều chuyển..."
            description="Vui lòng chờ trong giây lát."
          />
        ) : loadError ? (
          <StatePanel
            kind="error"
            title="Không tải được danh sách điều chuyển"
            description={loadError}
            onRetry={() => void fetchTransfers()}
          />
        ) : transfers.length === 0 ? (
          <StatePanel
            kind="empty"
            title={
              debouncedQuery || debouncedSku || fromBranchFilter !== 'all' || toBranchFilter !== 'all' || statusFilter !== 'all'
                ? 'Không tìm thấy phiếu điều chuyển phù hợp'
                : 'Chưa có phiếu điều chuyển nào'
            }
            description={
              debouncedSku
                ? `Không có phiếu điều chuyển nào chứa SKU "${debouncedSku}" với bộ lọc hiện tại.`
                : 'Tạo phiếu mới để chuyển hàng giữa hai chi nhánh đang hoạt động.'
            }
            action={
              <button
                type="button"
                onClick={openCreateModal}
                className="h-[34px] px-3.5 rounded-[8px] btn-blue-glow text-[12.5px] font-semibold inline-flex items-center gap-1.5 cursor-pointer"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>Tạo phiếu điều chuyển</span>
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
                    <th className="px-4 py-3">Kho nguồn → Kho đích</th>
                    <th className="px-4 py-3 text-right">Số dòng / Tổng SL</th>
                    <th className="px-4 py-3">Trạng thái</th>
                    <th className="px-4 py-3">Ngày tạo</th>
                    <th className="px-4 py-3 text-right">Thao tác</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#E4E4E7] text-[13px]">
                  {transfers.map((tr) => {
                    const meta = TRANSFER_STATUS_META[tr.status] ?? TRANSFER_STATUS_META.PENDING;
                    const totalShipped = tr.items.reduce((s, i) => s + i.shippedQty, 0);
                    return (
                      <tr key={tr.transferId} className="hover:bg-[#FAFAFA]/80">
                        <td className="px-4 py-3">
                          <p className="font-mono font-bold text-[#09090B]">
                            {tr.transferNumber}
                          </p>
                          <div className="flex flex-wrap items-center gap-1 mt-1">
                            {tr.items.slice(0, 2).map((line) => (
                              <span
                                key={line.variantId}
                                className="px-1.5 py-0.5 rounded bg-[#F4F4F5] text-[11px] font-mono text-[#3F3F46]"
                              >
                                {variantMetaMap[line.variantId]?.sku ?? `#${line.variantId}`}
                              </span>
                            ))}
                            {tr.items.length > 2 && (
                              <span className="text-[11px] text-[#71717A]">
                                +{tr.items.length - 2} SKU
                              </span>
                            )}
                          </div>
                          {tr.note && (
                            <p className="text-[11.5px] text-[#B45309] mt-0.5 line-clamp-1">
                              {tr.note}
                            </p>
                          )}
                        </td>
                        <td className="px-4 py-3">
                          <div className="flex flex-wrap items-center gap-1.5 text-[12.5px] text-[#18181B]">
                            <span className="font-medium">
                              {formatBranchLabel(tr.fromBranchId)}
                            </span>
                            <ArrowRight className="w-3.5 h-3.5 text-[#71717A]" />
                            <span className="font-medium">
                              {formatBranchLabel(tr.toBranchId)}
                            </span>
                          </div>
                        </td>
                        <td className="px-4 py-3 text-right tabular-nums">
                          <span className="font-semibold text-[#09090B]">
                            {tr.items.length} dòng
                          </span>
                          <span className="text-[#71717A] ml-1.5">
                            ({formatNumber(totalShipped)} SP)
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
                          {formatDateTimeVN(tr.createdAt)}
                        </td>
                        <td className="px-4 py-3 text-right">
                          <button
                            type="button"
                            onClick={() => void openDetailModal(tr)}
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
        title="Tạo phiếu điều chuyển liên chi nhánh"
        subtitle="Số lượng chuyển phải nằm trong tồn khả dụng của kho nguồn. Khi lập phiếu, hệ thống sẽ giữ tồn ngay tại kho nguồn."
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
              form="create-transfer-form"
              disabled={isSubmittingCreate || !isStockReadyForBranch}
              className="h-[36px] px-4 rounded-[8px] btn-blue-glow text-[13px] font-semibold inline-flex items-center gap-1.5 disabled:opacity-60 disabled:cursor-not-allowed cursor-pointer"
            >
              {isSubmittingCreate && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
              <span>Lập phiếu điều chuyển</span>
            </button>
          </>
        }
      >
        <form id="create-transfer-form" onSubmit={handleCreateSubmit} className="space-y-4">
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
                Chi nhánh xuất (nguồn) <span className="text-[#DC2626]">*</span>
              </label>
              <select
                value={fromBranchId}
                disabled={isSubmittingCreate}
                onChange={(e) => {
                  const nextFrom = e.target.value;
                  stockSearchRequestRef.current += 1;
                  setFromBranchId(nextFrom);
                  if (toBranchId && toBranchId === nextFrom) {
                    setToBranchId('');
                  }
                  setInventoryOptions([]);
                  setLoadedStockBranchId(null);
                  setStockLoadError(null);
                  setIsSearchingStock(Boolean(nextFrom));
                  setDraftLines([]);
                  setFormErrors((f) => ({ ...f, fromBranchId: '', toBranchId: '', items: '' }));
                }}
                className="w-full h-[38px] px-3 rounded-[8px] border border-[#E4E4E7] bg-white text-[13px] outline-none focus:border-[#18181B]"
              >
                <option value="">-- Chọn kho nguồn --</option>
                {activeBranches.map((b) => (
                  <option key={b.branchId} value={String(b.branchId)}>
                    {b.branchCode} - {b.branchName}
                  </option>
                ))}
              </select>
              <FieldError message={formErrors.fromBranchId} />
            </div>

            <div>
              <div className="flex items-center justify-between mb-1">
                <label className="block text-[12.5px] font-semibold text-[#18181B]">
                  Chi nhánh nhận (đích) <span className="text-[#DC2626]">*</span>
                </label>
                {activeBranches.length > 1 && (
                  <button
                    type="button"
                    onClick={() => {
                      const nextMode = toBranchMode === 'select' ? 'manual' : 'select';
                      setToBranchMode(nextMode);
                      setToBranchId('');
                    }}
                    className="text-[11.5px] text-[#2563EB] hover:underline cursor-pointer"
                  >
                    {toBranchMode === 'select' ? 'Nhập ID kho đích' : 'Chọn từ danh sách'}
                  </button>
                )}
              </div>
              {toBranchMode === 'select' && activeBranches.length > 1 ? (
                <select
                  value={toBranchId}
                  onChange={(e) => {
                    setToBranchId(e.target.value);
                    setFormErrors((f) => ({ ...f, toBranchId: '' }));
                  }}
                  className="w-full h-[38px] px-3 rounded-[8px] border border-[#E4E4E7] bg-white text-[13px] outline-none focus:border-[#18181B]"
                >
                  <option value="">-- Chọn kho đích --</option>
                  {activeBranches
                    .filter((b) => String(b.branchId) !== fromBranchId)
                    .map((b) => (
                      <option key={b.branchId} value={String(b.branchId)}>
                        {b.branchCode} - {b.branchName}
                      </option>
                    ))}
                </select>
              ) : (
                <input
                  type="number"
                  min={1}
                  step={1}
                  value={toBranchId}
                  onChange={(e) => {
                    setToBranchId(e.target.value);
                    setFormErrors((f) => ({ ...f, toBranchId: '' }));
                  }}
                  placeholder="Nhập mã ID chi nhánh nhận..."
                  className="w-full h-[38px] px-3 rounded-[8px] border border-[#E4E4E7] bg-white text-[13px] outline-none focus:border-[#18181B]"
                />
              )}
              <FieldError message={formErrors.toBranchId} />
            </div>
          </div>

          <div className="space-y-2">
            <label className="block text-[12.5px] font-semibold text-[#18181B]">
              Chọn biến thể từ tồn kho nguồn
            </label>
            <div className="relative">
              <Search className="w-3.5 h-3.5 text-[#71717A] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="text"
                value={skuSearch}
                onChange={(e) => setSkuSearch(e.target.value)}
                disabled={!fromBranchId}
                placeholder="Tìm theo mã SKU hoặc tên sản phẩm tại kho nguồn..."
                className="w-full h-[36px] pl-8 pr-8 rounded-[8px] border border-[#E4E4E7] bg-white text-[13px] outline-none focus:border-[#18181B]"
              />
              {isSearchingStock && (
                <Loader2 className="w-3.5 h-3.5 text-[#71717A] animate-spin absolute right-3 top-1/2 -translate-y-1/2" />
              )}
            </div>

            {fromBranchId && (
              <div className="max-h-[160px] overflow-y-auto rounded-[8px] border border-[#E4E4E7] divide-y divide-[#E4E4E7]">
                {isSearchingStock ? (
                  <p className="p-3 text-[12.5px] text-[#71717A] text-center">
                    Đang tải tồn kho của kho nguồn đã chọn...
                  </p>
                ) : stockLoadError ? (
                  <p className="p-3 text-[12.5px] text-[#DC2626] text-center">
                    {stockLoadError}
                  </p>
                ) : inventoryOptions.length === 0 ? (
                  <p className="p-3 text-[12.5px] text-[#71717A] text-center">
                    Không có biến thể khả dụng nào phù hợp tại kho nguồn.
                  </p>
                ) : (
                  inventoryOptions.map((inv) => {
                    const added = draftLines.some((l) => l.variantId === inv.variantId);
                    const canAdd =
                      !added &&
                      isStockReadyForBranch &&
                      inv.branchId === selectedFromBranchId;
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
                            (Khả dụng: <strong>{inv.availableQty}</strong> / Thực tế: {inv.onHandQty})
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
              Danh sách hàng điều chuyển ({draftLines.length} dòng)
            </p>
            <div className="rounded-[8px] border border-[#E4E4E7] overflow-hidden">
              <table className="w-full text-left border-collapse text-[12.5px]">
                <thead>
                  <tr className="bg-[#FAFAFA] border-b border-[#E4E4E7] text-[#71717A]">
                    <th className="px-3 py-2">SKU / Sản phẩm</th>
                    <th className="px-3 py-2 text-right">Khả dụng</th>
                    <th className="px-3 py-2 w-[120px]">SL chuyển</th>
                    <th className="px-3 py-2 w-[50px]" />
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#E4E4E7]">
                  {draftLines.length === 0 ? (
                    <tr>
                      <td colSpan={4} className="px-3 py-5 text-center text-[#71717A]">
                        Chưa chọn biến thể nào.
                      </td>
                    </tr>
                  ) : (
                    draftLines.map((line) => (
                      <tr key={line.variantId}>
                        <td className="px-3 py-2">
                          <p className="font-mono font-semibold text-[#09090B]">{line.sku}</p>
                          <p className="text-[11.5px] text-[#71717A]">{line.productName}</p>
                        </td>
                        <td className="px-3 py-2 text-right font-mono tabular-nums">
                          {line.availableQty}
                        </td>
                        <td className="px-3 py-2">
                          <input
                            type="number"
                            min={1}
                            max={line.availableQty}
                            step={1}
                            value={line.shippedQty}
                            onChange={(e) => {
                              const val = e.target.value;
                              setDraftLines((prev) =>
                                prev.map((it) =>
                                  it.variantId === line.variantId
                                    ? { ...it, shippedQty: val }
                                    : it
                                )
                              );
                            }}
                            className="w-full h-[32px] px-2 rounded-[6px] border border-[#E4E4E7] text-right font-mono outline-none focus:border-[#18181B]"
                          />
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
                    ))
                  )}
                </tbody>
              </table>
            </div>
            <FieldError message={formErrors.items} />
          </div>
        </form>
      </ModalDialog>

      <ModalDialog
        open={detailTransfer !== null}
        title={
          detailTransfer
            ? `Chi tiết phiếu ${detailTransfer.transferNumber}`
            : 'Chi tiết phiếu điều chuyển'
        }
        maxWidthClass="max-w-[740px]"
        onClose={closeDetailModal}
        footer={
          detailTransfer && (
            <div className="flex flex-wrap items-center justify-end gap-2 w-full">
              {canApproveSource(detailTransfer) && (
                <>
                  <button
                    type="button"
                    disabled={isSubmittingAction || !isDetailReady}
                    onClick={() => {
                      if (!isDetailReady) return;
                      setConfirmApprove({ transfer: detailTransfer, action: 'cancel' });
                    }}
                    className="h-[36px] px-3.5 rounded-[8px] border border-[#FECACA] bg-[#FEF2F2] hover:bg-[#FEE2E2] text-[#B91C1C] text-[13px] font-medium inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
                  >
                    <XCircle className="w-4 h-4" />
                    <span>Hủy (kho đích ngừng)</span>
                  </button>
                  <button
                    type="button"
                    disabled={isSubmittingAction || !isDetailReady}
                    onClick={() => {
                      if (!isDetailReady) return;
                      setConfirmApprove({ transfer: detailTransfer, action: 'ship' });
                    }}
                    className="h-[36px] px-4 rounded-[8px] btn-blue-glow text-[13px] font-semibold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
                  >
                    <CheckCircle2 className="w-4 h-4" />
                    <span>Duyệt xuất kho</span>
                  </button>
                </>
              )}

              {!actionMode && canReturnToSource(detailTransfer) && (
                <button
                  type="button"
                  disabled={isSubmittingAction || !isDetailReady}
                  onClick={() => startReceiveAction('return', detailTransfer)}
                  className="h-[36px] px-3.5 rounded-[8px] border border-[#FDE68A] bg-[#FFFBEB] hover:bg-[#FEF3C7] text-[#B45309] text-[13px] font-medium inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
                >
                  <RotateCcw className="w-4 h-4" />
                  <span>Hoàn về kho nguồn</span>
                </button>
              )}

              {!actionMode && canReceiveTarget(detailTransfer) && (
                <button
                  type="button"
                  disabled={isSubmittingAction || !isDetailReady}
                  onClick={() => startReceiveAction('receive', detailTransfer)}
                  className="h-[36px] px-4 rounded-[8px] btn-blue-glow text-[13px] font-semibold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
                >
                  <PackageCheck className="w-4 h-4" />
                  <span>Xác nhận nhận hàng</span>
                </button>
              )}

              <button
                type="button"
                disabled={isSubmittingAction}
                onClick={closeDetailModal}
                className="h-[36px] px-4 rounded-[8px] btn-glass text-[13px] font-medium cursor-pointer"
              >
                Đóng
              </button>
            </div>
          )
        }
      >
        {detailTransfer && (
          <div className="space-y-4">
            {isLoadingDetail && (
              <div className="flex items-center gap-2 text-[12.5px] text-[#71717A]">
                <Loader2 className="w-4 h-4 animate-spin" />
                <span>Đang đồng bộ chi tiết phiếu...</span>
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
                  Chưa tải được chi tiết mới nhất của phiếu điều chuyển. Các thao tác duyệt/nhận hàng đang tạm khóa cho đến khi tải lại thành công.
                </span>
                <button
                  type="button"
                  disabled={isSubmittingAction}
                  onClick={() => void refreshDetailAndList(detailTransfer.transferId, false)}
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
                <p className="text-[#71717A]">Kho nguồn</p>
                <p className="font-semibold text-[#09090B]">
                  {formatBranchLabel(detailTransfer.fromBranchId)}
                </p>
              </div>
              <div>
                <p className="text-[#71717A]">Kho đích</p>
                <p className="font-semibold text-[#09090B]">
                  {formatBranchLabel(detailTransfer.toBranchId)}
                </p>
              </div>
              <div>
                <p className="text-[#71717A]">Trạng thái</p>
                <div className="mt-0.5">
                  <StatusPill
                    label={
                      (TRANSFER_STATUS_META[detailTransfer.status] ?? TRANSFER_STATUS_META.PENDING)
                        .label
                    }
                    bg={
                      (TRANSFER_STATUS_META[detailTransfer.status] ?? TRANSFER_STATUS_META.PENDING)
                        .bg
                    }
                    border={
                      (TRANSFER_STATUS_META[detailTransfer.status] ?? TRANSFER_STATUS_META.PENDING)
                        .border
                    }
                    text={
                      (TRANSFER_STATUS_META[detailTransfer.status] ?? TRANSFER_STATUS_META.PENDING)
                        .text
                    }
                  />
                </div>
              </div>
              <div>
                <p className="text-[#71717A]">Mốc thời gian</p>
                <p className="text-[#18181B]">
                  Tạo: {formatDateTimeVN(detailTransfer.createdAt)} (NV #{detailTransfer.requestedBy})
                </p>
                {detailTransfer.shippedAt && (
                  <p className="text-[#18181B]">
                    Xuất: {formatDateTimeVN(detailTransfer.shippedAt)} (NV #{detailTransfer.approvedBy})
                  </p>
                )}
                {detailTransfer.receivedAt && (
                  <p className="text-[#18181B]">
                    Nhận: {formatDateTimeVN(detailTransfer.receivedAt)} (NV #{detailTransfer.receivedBy})
                  </p>
                )}
              </div>
              {detailTransfer.note && (
                <div className="sm:col-span-2 pt-2 border-t border-[#E4E4E7]">
                  <p className="text-[#71717A]">Ghi chú / Chênh lệch</p>
                  <p className="font-medium text-[#B45309]">{detailTransfer.note}</p>
                </div>
              )}
            </div>

            {actionMode ? (
              <form onSubmit={handleSubmitReceive} className="space-y-3">
                <div className="p-3 rounded-[8px] bg-[#EFF6FF] border border-[#BFDBFE] text-[12.5px] text-[#1E40AF]">
                  {actionMode === 'receive'
                    ? 'Nhập số lượng thực nhận cho từng dòng (có thể nhập 0 nếu không nhận được). Nếu nhận thiếu so với số xuất, bắt buộc ghi lý do.'
                    : 'Chỉ xác nhận hoàn hàng khi kho đích đã ngừng hoạt động và kho nguồn đã kiểm đếm nhận lại đủ hàng.'}
                </div>

                <div className="rounded-[8px] border border-[#E4E4E7] overflow-hidden">
                  <table className="w-full text-left border-collapse text-[12.5px]">
                    <thead>
                      <tr className="bg-[#FAFAFA] border-b border-[#E4E4E7] text-[#71717A]">
                        <th className="px-3 py-2">Biến thể</th>
                        <th className="px-3 py-2 text-right">SL xuất</th>
                        <th className="px-3 py-2 w-[130px]">SL thực nhận</th>
                        <th className="px-3 py-2 text-right">Lệch</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[#E4E4E7]">
                      {detailTransfer.items.map((item) => {
                        const raw = receiveQtyMap[item.variantId] ?? '0';
                        const qty = Number(raw);
                        const diff = Number.isFinite(qty) ? qty - item.shippedQty : 0;
                        return (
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
                              {item.shippedQty}
                            </td>
                            <td className="px-3 py-2">
                              <input
                                type="number"
                                min={0}
                                max={item.shippedQty}
                                step={1}
                                value={raw}
                                onChange={(e) =>
                                  setReceiveQtyMap((prev) => ({
                                    ...prev,
                                    [item.variantId]: e.target.value,
                                  }))
                                }
                                className="w-full h-[32px] px-2 rounded-[6px] border border-[#E4E4E7] text-right font-mono outline-none focus:border-[#18181B]"
                              />
                            </td>
                            <td
                              className={`px-3 py-2 text-right font-mono tabular-nums font-semibold ${
                                diff < 0 ? 'text-[#B45309]' : 'text-[#15803D]'
                              }`}
                            >
                              {diff === 0 ? 'Đủ' : diff}
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>

                {actionMode === 'receive' && (
                  <div>
                    <label className="block text-[12.5px] font-semibold text-[#18181B] mb-1">
                      Lý do chênh lệch (bắt buộc nếu nhận thiếu)
                    </label>
                    <input
                      type="text"
                      value={receiveReason}
                      maxLength={2000}
                      onChange={(e) => setReceiveReason(e.target.value)}
                      placeholder="VD: Thiếu 1 kiện trong quá trình vận chuyển..."
                      className="w-full h-[36px] px-3 rounded-[8px] border border-[#E4E4E7] bg-white text-[13px] outline-none focus:border-[#18181B]"
                    />
                  </div>
                )}

                <div className="flex items-center justify-end gap-2">
                  <button
                    type="button"
                    disabled={isSubmittingAction}
                    onClick={() => setActionMode(null)}
                    className="h-[34px] px-3.5 rounded-[8px] btn-glass text-[12.5px] font-medium cursor-pointer"
                  >
                    Quay lại
                  </button>
                  <button
                    type="submit"
                    disabled={isSubmittingAction || !isDetailReady}
                    className="h-[34px] px-4 rounded-[8px] btn-blue-glow text-[12.5px] font-semibold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
                  >
                    {isSubmittingAction && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                    <span>
                      {actionMode === 'receive' ? 'Lưu kết quả nhận hàng' : 'Xác nhận hoàn hàng'}
                    </span>
                  </button>
                </div>
              </form>
            ) : (
              <div className="rounded-[8px] border border-[#E4E4E7] overflow-hidden">
                <table className="w-full text-left border-collapse text-[12.5px]">
                  <thead>
                    <tr className="bg-[#FAFAFA] border-b border-[#E4E4E7] text-[#71717A]">
                      <th className="px-3 py-2">Biến thể</th>
                      <th className="px-3 py-2 text-right">SL xuất</th>
                      <th className="px-3 py-2 text-right">SL thực nhận</th>
                      <th className="px-3 py-2 text-right">Chênh lệch</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#E4E4E7]">
                    {detailTransfer.items.map((item) => {
                      const diff =
                        item.receivedQty != null ? item.receivedQty - item.shippedQty : null;
                      return (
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
                            {formatNumber(item.shippedQty)}
                          </td>
                          <td className="px-3 py-2 text-right font-mono tabular-nums">
                            {item.receivedQty != null ? formatNumber(item.receivedQty) : '—'}
                          </td>
                          <td
                            className={`px-3 py-2 text-right font-mono tabular-nums font-semibold ${
                              diff != null && diff < 0 ? 'text-[#B45309]' : 'text-[#52525B]'
                            }`}
                          >
                            {diff == null ? '—' : diff === 0 ? '0' : diff}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        )}
      </ModalDialog>

      <ConfirmDialog
        open={confirmApprove !== null}
        title={
          confirmApprove?.action === 'ship'
            ? 'Xác nhận duyệt xuất hàng'
            : 'Hủy phiếu điều chuyển do kho đích ngừng hoạt động'
        }
        description={
          confirmApprove?.action === 'ship'
            ? `Duyệt xuất phiếu ${confirmApprove.transfer.transferNumber}? Tồn thực tế và tồn giữ tại kho nguồn sẽ giảm ngay và phiếu chuyển sang trạng thái Đang vận chuyển.`
            : `Hủy phiếu ${confirmApprove?.transfer.transferNumber}? Chỉ áp dụng khi kho đích đã ngừng hoạt động để giải phóng tồn giữ tại kho nguồn.`
        }
        confirmLabel={confirmApprove?.action === 'ship' ? 'Duyệt xuất' : 'Hủy phiếu'}
        tone={confirmApprove?.action === 'cancel' ? 'danger' : 'primary'}
        isSubmitting={isSubmittingAction}
        onClose={() => setConfirmApprove(null)}
        onConfirm={() => void handleConfirmApprove()}
      />
    </div>
  );
}
