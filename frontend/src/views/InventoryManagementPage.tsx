'use client';

import React, { useCallback, useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import {
  AlertTriangle,
  ArrowDownUp,
  Box,
  Building2,
  Eye,
  History,
  Layers,
  Loader2,
  RefreshCw,
  Search,
  Warehouse,
} from 'lucide-react';
import { useAdminContext } from '../context/AdminContext';
import {
  getVariantInventory,
  listAllProcurementBranches,
  listInventory,
  listStockMovements,
  searchVariantsForProcurement,
} from '../services/adminV2Api';
import {
  BranchItem,
  InventoryLevelItem,
  MOVEMENT_TYPE_META,
  StockMovementItem,
  StockMovementType,
  VariantInventoryLookup,
  VariantSearchOption,
} from '../types/adminV2';
import { formatNumber } from '../utils/format';
import {
  formatDateTimeVN,
  ModalDialog,
  PageHeader,
  PaginationBar,
  StatCard,
  StatePanel,
  StatusPill,
  ToastBanner,
} from '../components/admin/AdminUiPrimitives';

function getStockBadge(item: InventoryLevelItem) {
  if (item.availableQty <= 0) {
    return {
      label: 'Hết hàng',
      bg: '#FEF2F2',
      border: '#FECACA',
      text: '#B91C1C',
    };
  }
  if (item.availableQty <= item.reorderLevel) {
    return {
      label: 'Sắp hết hàng',
      bg: '#FFFBEB',
      border: '#FDE68A',
      text: '#B45309',
    };
  }
  return {
    label: 'Còn hàng',
    bg: '#F0FDF4',
    border: '#BBF7D0',
    text: '#15803D',
  };
}

export function InventoryManagementPage() {
  const { currentUser } = useAdminContext();
  const isAdmin = currentUser?.role === 'ADMIN';
  const canOperateStock = currentUser?.role !== 'SALES_STAFF';

  const [activeTab, setActiveTab] = useState<'levels' | 'movements'>('levels');
  const [branches, setBranches] = useState<BranchItem[]>([]);
  const [branchLookupError, setBranchLookupError] = useState<string | null>(null);

  const [branchFilter, setBranchFilter] = useState<string>('all');

  const [levels, setLevels] = useState<InventoryLevelItem[]>([]);
  const [levelsTotal, setLevelsTotal] = useState(0);
  const [levelsPage, setLevelsPage] = useState(1);
  const [levelsPageSize, setLevelsPageSize] = useState(15);
  const [searchInput, setSearchInput] = useState('');
  const [debouncedQuery, setDebouncedQuery] = useState('');
  const [stockStatusFilter, setStockStatusFilter] = useState<
    'all' | 'in_stock' | 'low_stock' | 'out_of_stock'
  >('all');
  const [isLoadingLevels, setIsLoadingLevels] = useState(true);
  const [levelsError, setLevelsError] = useState<string | null>(null);

  const [variantLookup, setVariantLookup] = useState<VariantInventoryLookup | null>(null);
  const [variantLookupOpen, setVariantLookupOpen] = useState(false);
  const [isLoadingVariantLookup, setIsLoadingVariantLookup] = useState(false);
  const [variantLookupError, setVariantLookupError] = useState<string | null>(null);

  const [quickSkuModalOpen, setQuickSkuModalOpen] = useState(false);
  const [quickSkuQuery, setQuickSkuQuery] = useState('');
  const [quickSkuOptions, setQuickSkuOptions] = useState<VariantSearchOption[]>([]);
  const [isSearchingQuickSku, setIsSearchingQuickSku] = useState(false);
  const [quickSkuSearchError, setQuickSkuSearchError] = useState<string | null>(null);

  const [movements, setMovements] = useState<StockMovementItem[]>([]);
  const [movementsTotal, setMovementsTotal] = useState(0);
  const [movementsPage, setMovementsPage] = useState(1);
  const [movementsPageSize, setMovementsPageSize] = useState(15);
  const [movementTypeFilter, setMovementTypeFilter] = useState<string>('all');
  const [movementSearch, setMovementSearch] = useState('');
  const [debouncedMovementQuery, setDebouncedMovementQuery] = useState('');
  const [movementVariantFilter, setMovementVariantFilter] = useState<number | null>(null);
  const [dateFrom, setDateFrom] = useState('');
  const [dateTo, setDateTo] = useState('');
  const [dateFilterError, setDateFilterError] = useState<string | null>(null);
  const [isLoadingMovements, setIsLoadingMovements] = useState(false);
  const [movementsError, setMovementsError] = useState<string | null>(null);

  const resolvedBranchId = useMemo(() => {
    if (branchFilter !== 'all') return Number(branchFilter);
    if (!isAdmin && currentUser?.branchIds.length === 1) {
      return currentUser.branchIds[0];
    }
    return null;
  }, [branchFilter, isAdmin, currentUser?.branchIds]);

  useEffect(() => {
    const timer = setTimeout(() => {
      setDebouncedQuery(searchInput.trim());
      setLevelsPage(1);
    }, 300);
    return () => clearTimeout(timer);
  }, [searchInput]);

  useEffect(() => {
    const timer = setTimeout(() => {
      setDebouncedMovementQuery(movementSearch.trim());
      setMovementsPage(1);
    }, 300);
    return () => clearTimeout(timer);
  }, [movementSearch]);

  useEffect(() => {
    const loadBranches = async () => {
      const res = await listAllProcurementBranches({ silentAuth: true });
      if (res.ok) setBranches(res.data);
      else setBranchLookupError(res.error.message);
    };
    void loadBranches();
  }, []);

  const fetchInventoryLevels = useCallback(async () => {
    setIsLoadingLevels(true);
    setLevelsError(null);
    const res = await listInventory({
      branchId: resolvedBranchId,
      q: debouncedQuery,
      stockStatus: stockStatusFilter,
      page: levelsPage,
      pageSize: levelsPageSize,
    });
    if (res.ok) {
      if (levelsPage > 1 && res.data.items.length === 0 && res.data.total > 0) {
        setLevelsPage(Math.max(1, Math.ceil(res.data.total / levelsPageSize)));
        setIsLoadingLevels(false);
        return;
      }
      setLevels(res.data.items);
      setLevelsTotal(res.data.total);
    } else {
      setLevels([]);
      setLevelsTotal(0);
      setLevelsError(res.error.message);
    }
    setIsLoadingLevels(false);
  }, [resolvedBranchId, debouncedQuery, stockStatusFilter, levelsPage, levelsPageSize]);

  const fetchMovements = useCallback(async () => {
    if (dateFrom && dateTo && dateFrom > dateTo) {
      setDateFilterError('Ngày bắt đầu không được lớn hơn ngày kết thúc.');
      return;
    }
    setDateFilterError(null);
    setIsLoadingMovements(true);
    setMovementsError(null);
    const res = await listStockMovements({
      branchId: resolvedBranchId,
      variantId: movementVariantFilter,
      movementType: movementTypeFilter,
      q: debouncedMovementQuery,
      dateFrom,
      dateTo,
      page: movementsPage,
      pageSize: movementsPageSize,
    });
    if (res.ok) {
      if (movementsPage > 1 && res.data.items.length === 0 && res.data.total > 0) {
        setMovementsPage(Math.max(1, Math.ceil(res.data.total / movementsPageSize)));
        setIsLoadingMovements(false);
        return;
      }
      setMovements(res.data.items);
      setMovementsTotal(res.data.total);
    } else {
      setMovements([]);
      setMovementsTotal(0);
      setMovementsError(res.error.message);
    }
    setIsLoadingMovements(false);
  }, [
    resolvedBranchId,
    movementVariantFilter,
    movementTypeFilter,
    debouncedMovementQuery,
    dateFrom,
    dateTo,
    movementsPage,
    movementsPageSize,
  ]);

  useEffect(() => {
    void fetchInventoryLevels();
  }, [fetchInventoryLevels]);

  useEffect(() => {
    if (activeTab === 'movements') {
      void fetchMovements();
    }
  }, [activeTab, fetchMovements]);

  useEffect(() => {
    if (!quickSkuModalOpen) return;
    let active = true;
    const timer = setTimeout(async () => {
      setIsSearchingQuickSku(true);
      setQuickSkuSearchError(null);
      const res = await searchVariantsForProcurement(quickSkuQuery, isAdmin);
      if (!active) return;
      setIsSearchingQuickSku(false);
      if (res.ok) {
        setQuickSkuOptions(res.data);
      } else {
        setQuickSkuOptions([]);
        setQuickSkuSearchError(res.error.message);
      }
    }, 250);
    return () => {
      active = false;
      clearTimeout(timer);
    };
  }, [quickSkuModalOpen, quickSkuQuery, isAdmin]);

  const openVariantLookupByOption = async (opt: VariantSearchOption) => {
    setQuickSkuModalOpen(false);
    setVariantLookupOpen(true);
    setIsLoadingVariantLookup(true);
    setVariantLookupError(null);
    setVariantLookup({
      variantId: opt.variantId,
      sku: opt.sku,
      productName: opt.productName,
      color: opt.color,
      size: opt.size,
      totalOnHand: 0,
      totalReserved: 0,
      totalAvailable: 0,
      branches: [],
    });

    const res = await getVariantInventory(opt.variantId);
    setIsLoadingVariantLookup(false);
    if (res.ok) {
      setVariantLookup(res.data);
    } else {
      setVariantLookupError(res.error.message);
    }
  };

  const openVariantLookupModal = async (item: InventoryLevelItem) => {
    setVariantLookupOpen(true);
    setIsLoadingVariantLookup(true);
    setVariantLookupError(null);
    setVariantLookup({
      variantId: item.variantId,
      sku: item.sku,
      productName: item.productName,
      color: item.color,
      size: item.size,
      totalOnHand: item.onHandQty,
      totalReserved: item.reservedQty,
      totalAvailable: item.availableQty,
      branches: [item],
    });

    const res = await getVariantInventory(item.variantId);
    setIsLoadingVariantLookup(false);
    if (res.ok) {
      setVariantLookup(res.data);
    } else {
      setVariantLookupError(res.error.message);
    }
  };

  const jumpToVariantMovements = (variantId: number, sku: string) => {
    setVariantLookupOpen(false);
    setMovementVariantFilter(variantId);
    setMovementSearch(sku);
    setDebouncedMovementQuery(sku);
    setMovementsPage(1);
    setActiveTab('movements');
  };

  const pageOnHand = levels.reduce((s, i) => s + i.onHandQty, 0);
  const pageReserved = levels.reduce((s, i) => s + i.reservedQty, 0);
  const pageAvailable = levels.reduce((s, i) => s + i.availableQty, 0);
  const lowOrOutCount = levels.filter((i) => i.availableQty <= i.reorderLevel).length;

  return (
    <div className="space-y-5">
      <PageHeader
        title="Tồn kho & Lịch sử biến động"
        description="Theo dõi tồn kho theo từng chi nhánh và lịch sử nhập xuất kho."
        actions={
          <>
            {canOperateStock && (
              <>
                <Link
                  href="/stock-transfers"
                  className="h-[36px] px-3.5 rounded-[8px] btn-glass text-[13px] font-medium inline-flex items-center gap-1.5"
                >
                  <span>Điều chuyển kho</span>
                </Link>
                <Link
                  href="/inventory-adjustments"
                  className="h-[36px] px-3.5 rounded-[8px] btn-glass text-[13px] font-medium inline-flex items-center gap-1.5"
                >
                  <span>Kiểm kê kho</span>
                </Link>
              </>
            )}
            <button
              type="button"
              onClick={() => {
                setQuickSkuQuery('');
                setQuickSkuModalOpen(true);
              }}
              className="h-[36px] px-3.5 rounded-[8px] btn-glass text-[13px] font-medium inline-flex items-center gap-1.5 cursor-pointer"
            >
              <Search className="w-3.5 h-3.5" />
              <span>Tra cứu theo SKU</span>
            </button>
            <button
              type="button"
              onClick={() => {
                if (activeTab === 'levels') {
                  void fetchInventoryLevels();
                } else {
                  void fetchMovements();
                }
              }}
              className="h-[36px] px-3.5 rounded-[8px] btn-glass text-[13px] font-medium inline-flex items-center gap-1.5 cursor-pointer"
            >
              <RefreshCw className="w-3.5 h-3.5" />
              <span>Làm mới</span>
            </button>
          </>
        }
      />

      {/* Branch Scope Notice for Non-Admin */}
      {!isAdmin && (
        <div className="px-3.5 py-2.5 rounded-[10px] bg-[#EFF6FF] border border-[#BFDBFE] text-[12.5px] text-[#1D4ED8] flex items-center gap-2">
          <Building2 className="w-4 h-4 shrink-0" />
          <span>
            Phạm vi dữ liệu được giới hạn theo chi nhánh phân công của bạn:{' '}
            <strong>
              {currentUser?.branchIds.length
                ? currentUser.branchIds.map((id) => `Chi nhánh #${id}`).join(', ')
                : 'Chưa được gán chi nhánh'}
            </strong>
            .
          </span>
        </div>
      )}

      {/* KPIs */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3.5">
        <StatCard
          label="Tồn thực tế"
          value={formatNumber(pageOnHand)}
          hint={`${levelsTotal} dòng SKU khớp bộ lọc`}
          icon={<Warehouse className="w-4 h-4" />}
          tone="blue"
        />
        <StatCard
          label="Đang giữ cho đơn"
          value={formatNumber(pageReserved)}
          hint="Số lượng đã khóa chờ giao"
          icon={<Box className="w-4 h-4" />}
          tone="neutral"
        />
        <StatCard
          label="Khả dụng bán"
          value={formatNumber(pageAvailable)}
          hint="Khả dụng = Tồn thực tế − Đang giữ"
          icon={<Layers className="w-4 h-4" />}
          tone="green"
        />
        <StatCard
          label="Cảnh báo sắp hết / hết"
          value={lowOrOutCount}
          hint="Khả dụng ≤ ngưỡng cảnh báo"
          icon={<AlertTriangle className="w-4 h-4" />}
          tone={lowOrOutCount > 0 ? 'amber' : 'neutral'}
        />
      </div>

      {/* Tabs + Branch Selector */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
        <div className="inline-flex p-1 rounded-[10px] bg-[#F4F4F5] border border-[#E4E4E7] self-start">
          <button
            type="button"
            onClick={() => setActiveTab('levels')}
            className={`h-[34px] px-3.5 rounded-[7px] text-[13px] font-semibold inline-flex items-center gap-1.5 transition-colors cursor-pointer ${
              activeTab === 'levels'
                ? 'bg-white text-[#09090B] shadow-2xs'
                : 'text-[#52525B] hover:text-[#09090B]'
            }`}
          >
            <Warehouse className="w-4 h-4" />
            <span>Tồn kho chi nhánh</span>
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('movements')}
            className={`h-[34px] px-3.5 rounded-[7px] text-[13px] font-semibold inline-flex items-center gap-1.5 transition-colors cursor-pointer ${
              activeTab === 'movements'
                ? 'bg-white text-[#09090B] shadow-2xs'
                : 'text-[#52525B] hover:text-[#09090B]'
            }`}
          >
            <History className="w-4 h-4" />
            <span>Lịch sử biến động kho</span>
          </button>
        </div>

        <select
          value={branchFilter}
          onChange={(e) => {
            setBranchFilter(e.target.value);
            setLevelsPage(1);
            setMovementsPage(1);
          }}
          aria-label="Lọc theo chi nhánh"
          className="h-[36px] px-3 rounded-[8px] border border-[#E4E4E7] bg-white text-[13px] text-[#18181B] outline-none focus:border-[#18181B]"
        >
          <option value="all">
            {isAdmin ? 'Tất cả chi nhánh' : 'Tất cả chi nhánh được phân công'}
          </option>
          {branches.map((b) => (
            <option key={b.branchId} value={String(b.branchId)}>
              {b.branchCode ? `${b.branchCode} - ` : ''}
              {b.branchName}
            </option>
          ))}
        </select>
      </div>

      {branchLookupError && (
        <p role="alert" className="text-[13px] text-[#B91C1C]">{branchLookupError}</p>
      )}

      {/* TAB 1: INVENTORY LEVELS */}
      {activeTab === 'levels' ? (
        <div className="space-y-3.5">
          <div className="polaris-card p-3.5 flex flex-col sm:flex-row sm:items-center gap-2.5">
            <div className="relative flex-1 min-w-0">
              <Search className="w-4 h-4 text-[#71717A] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="text"
                value={searchInput}
                maxLength={120}
                onChange={(e) => setSearchInput(e.target.value)}
                placeholder="Tìm theo tên sản phẩm hoặc mã SKU biến thể..."
                className="w-full h-[36px] pl-9 pr-3 rounded-[8px] border border-[#E4E4E7] bg-white text-[13px] outline-none focus:border-[#18181B]"
              />
            </div>

            <div className="flex items-center gap-2">
              <select
                value={stockStatusFilter}
                onChange={(e) => {
                  setStockStatusFilter(
                    e.target.value as 'all' | 'in_stock' | 'low_stock' | 'out_of_stock'
                  );
                  setLevelsPage(1);
                }}
                aria-label="Lọc trạng thái tồn kho"
                className="h-[36px] px-3 rounded-[8px] border border-[#E4E4E7] bg-white text-[13px] text-[#18181B] outline-none focus:border-[#18181B]"
              >
                <option value="all">Mọi mức tồn kho</option>
                <option value="in_stock">Còn hàng</option>
                <option value="low_stock">Sắp hết hàng</option>
                <option value="out_of_stock">Hết hàng</option>
              </select>

              {(debouncedQuery || stockStatusFilter !== 'all' || branchFilter !== 'all') && (
                <button
                  type="button"
                  onClick={() => {
                    setSearchInput('');
                    setDebouncedQuery('');
                    setStockStatusFilter('all');
                    setBranchFilter('all');
                    setLevelsPage(1);
                  }}
                  className="h-[36px] px-3 rounded-[8px] text-[12.5px] font-medium text-[#2563EB] hover:bg-[#EFF6FF] cursor-pointer"
                >
                  Xóa lọc
                </button>
              )}
            </div>
          </div>

          <div className="polaris-card overflow-hidden">
            {isLoadingLevels ? (
              <StatePanel
                kind="loading"
                title="Đang tải dữ liệu tồn kho..."
                description="Vui lòng chờ trong giây lát."
              />
            ) : levelsError ? (
              <StatePanel
                kind="error"
                title="Không thể tải danh sách tồn kho"
                description={levelsError}
                onRetry={() => void fetchInventoryLevels()}
              />
            ) : levels.length === 0 ? (
              <StatePanel
                kind="empty"
                title="Không có bản ghi tồn kho phù hợp"
                description="Chưa có dữ liệu tồn kho theo điều kiện lọc hiện tại hoặc chưa phát sinh phiếu nhập kho."
              />
            ) : (
              <>
                <div className="overflow-x-auto">
                  <table className="w-full text-left border-collapse">
                    <thead>
                      <tr className="border-b border-[#E4E4E7] bg-[#FAFAFA] text-[11.5px] font-semibold uppercase tracking-[0.04em] text-[#71717A]">
                        <th className="px-4 py-3">Sản phẩm &amp; Biến thể (SKU)</th>
                        <th className="px-4 py-3">Chi nhánh</th>
                        <th className="px-4 py-3 text-right">Tồn thực tế</th>
                        <th className="px-4 py-3 text-right">Đang giữ</th>
                        <th className="px-4 py-3 text-right">Khả dụng</th>
                        <th className="px-4 py-3">Trạng thái</th>
                        <th className="px-4 py-3 text-right">Tra cứu</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[#E4E4E7] text-[13px]">
                      {levels.map((item) => {
                        const badge = getStockBadge(item);
                        return (
                          <tr
                            key={`${item.branchId}-${item.variantId}`}
                            className="hover:bg-[#FAFAFA]/80 transition-colors"
                          >
                            <td className="px-4 py-3.5">
                              <p className="font-semibold text-[#09090B]">
                                {item.productName}
                              </p>
                              <p className="text-[12px] text-[#71717A] font-mono mt-0.5">
                                {item.sku}
                                {item.color || item.size
                                  ? ` · ${[item.color, item.size].filter(Boolean).join(' / ')}`
                                  : ''}
                              </p>
                            </td>
                            <td className="px-4 py-3.5 text-[#18181B]">
                              <p className="font-medium">{item.branchName}</p>
                              {item.updatedAt && (
                                <p className="text-[11px] text-[#71717A] mt-0.5">
                                  Cập nhật: {formatDateTimeVN(item.updatedAt)}
                                </p>
                              )}
                            </td>
                            <td className="px-4 py-3.5 text-right font-mono font-semibold tabular-nums text-[#09090B]">
                              {formatNumber(item.onHandQty)}
                            </td>
                            <td className="px-4 py-3.5 text-right font-mono tabular-nums text-[#52525B]">
                              {formatNumber(item.reservedQty)}
                            </td>
                            <td className="px-4 py-3.5 text-right font-mono font-bold tabular-nums text-[#1D4ED8]">
                              {formatNumber(item.availableQty)}
                            </td>
                            <td className="px-4 py-3.5">
                              <StatusPill
                                label={badge.label}
                                bg={badge.bg}
                                border={badge.border}
                                text={badge.text}
                              />
                            </td>
                            <td className="px-4 py-3.5">
                              <div className="flex items-center justify-end gap-1.5">
                                <button
                                  type="button"
                                  onClick={() => void openVariantLookupModal(item)}
                                  title="Tra cứu tồn kho của biến thể này trên toàn chi nhánh"
                                  className="h-[30px] px-2.5 rounded-[7px] btn-glass text-[12px] font-medium inline-flex items-center gap-1 cursor-pointer"
                                >
                                  <Eye className="w-3.5 h-3.5" />
                                  <span>Theo biến thể</span>
                                </button>
                                <button
                                  type="button"
                                  onClick={() =>
                                    jumpToVariantMovements(item.variantId, item.sku)
                                  }
                                  title="Xem lịch sử biến động của biến thể này"
                                  className="h-[30px] px-2.5 rounded-[7px] btn-glass text-[12px] font-medium inline-flex items-center gap-1 cursor-pointer"
                                >
                                  <ArrowDownUp className="w-3.5 h-3.5" />
                                  <span>Biến động</span>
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
                  page={levelsPage}
                  pageSize={levelsPageSize}
                  total={levelsTotal}
                  onPageChange={setLevelsPage}
                  onPageSizeChange={(size) => {
                    setLevelsPageSize(size);
                    setLevelsPage(1);
                  }}
                />
              </>
            )}
          </div>
        </div>
      ) : (
        /* TAB 2: STOCK MOVEMENTS HISTORY */
        <div className="space-y-3.5">
          {dateFilterError && (
            <ToastBanner
              tone="error"
              message={dateFilterError}
              onDismiss={() => setDateFilterError(null)}
            />
          )}

          <div className="polaris-card p-3.5 flex flex-col lg:flex-row lg:items-center gap-2.5">
            <div className="relative flex-1 min-w-0">
              <Search className="w-4 h-4 text-[#71717A] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="text"
                value={movementSearch}
                maxLength={120}
                onChange={(e) => {
                  setMovementSearch(e.target.value);
                  setMovementVariantFilter(null);
                }}
                placeholder="Tìm theo SKU, tên sản phẩm hoặc mã chứng từ..."
                className="w-full h-[36px] pl-9 pr-3 rounded-[8px] border border-[#E4E4E7] bg-white text-[13px] outline-none focus:border-[#18181B]"
              />
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <select
                value={movementTypeFilter}
                onChange={(e) => {
                  setMovementTypeFilter(e.target.value);
                  setMovementsPage(1);
                }}
                aria-label="Lọc loại biến động kho"
                className="h-[36px] px-3 rounded-[8px] border border-[#E4E4E7] bg-white text-[13px] text-[#18181B] outline-none focus:border-[#18181B]"
              >
                <option value="all">Mọi loại biến động</option>
                {(Object.keys(MOVEMENT_TYPE_META) as StockMovementType[]).map((type) => (
                  <option key={type} value={type}>
                    {MOVEMENT_TYPE_META[type].label}
                  </option>
                ))}
              </select>

              <input
                type="date"
                value={dateFrom}
                onChange={(e) => {
                  setDateFrom(e.target.value);
                  setMovementsPage(1);
                }}
                aria-label="Từ ngày"
                className="h-[36px] px-2.5 rounded-[8px] border border-[#E4E4E7] bg-white text-[12.5px] outline-none focus:border-[#18181B]"
              />
              <span className="text-[12px] text-[#71717A]">đến</span>
              <input
                type="date"
                value={dateTo}
                onChange={(e) => {
                  setDateTo(e.target.value);
                  setMovementsPage(1);
                }}
                aria-label="Đến ngày"
                className="h-[36px] px-2.5 rounded-[8px] border border-[#E4E4E7] bg-white text-[12.5px] outline-none focus:border-[#18181B]"
              />

              {(debouncedMovementQuery ||
                movementTypeFilter !== 'all' ||
                movementVariantFilter !== null ||
                dateFrom ||
                dateTo) && (
                <button
                  type="button"
                  onClick={() => {
                    setMovementSearch('');
                    setDebouncedMovementQuery('');
                    setMovementTypeFilter('all');
                    setMovementVariantFilter(null);
                    setDateFrom('');
                    setDateTo('');
                    setDateFilterError(null);
                    setMovementsPage(1);
                  }}
                  className="h-[36px] px-3 rounded-[8px] text-[12.5px] font-medium text-[#2563EB] hover:bg-[#EFF6FF] cursor-pointer"
                >
                  Xóa lọc
                </button>
              )}
            </div>
          </div>

          <div className="polaris-card overflow-hidden">
            {isLoadingMovements ? (
              <StatePanel
                kind="loading"
                title="Đang tải lịch sử biến động kho..."
                description="Vui lòng chờ trong giây lát."
              />
            ) : movementsError ? (
              <StatePanel
                kind="error"
                title="Không thể tải lịch sử biến động kho"
                description={movementsError}
                onRetry={() => void fetchMovements()}
              />
            ) : movements.length === 0 ? (
              <StatePanel
                kind="empty"
                title="Chưa có lịch sử biến động kho"
                description="Mọi giao dịch nhập hàng, bán hàng, điều chuyển hoặc điều chỉnh tồn kho sẽ được ghi nhận tại đây."
              />
            ) : (
              <>
                <div className="overflow-x-auto">
                  <table className="w-full text-left border-collapse">
                    <thead>
                      <tr className="border-b border-[#E4E4E7] bg-[#FAFAFA] text-[11.5px] font-semibold uppercase tracking-[0.04em] text-[#71717A]">
                        <th className="px-4 py-3">Thời gian</th>
                        <th className="px-4 py-3">Chi nhánh</th>
                        <th className="px-4 py-3">Biến thể (SKU)</th>
                        <th className="px-4 py-3">Loại giao dịch</th>
                        <th className="px-4 py-3">Chứng từ</th>
                        <th className="px-4 py-3 text-right">Biến động</th>
                        <th className="px-4 py-3 text-right">Tồn sau GD</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[#E4E4E7] text-[13px]">
                      {movements.map((mv) => {
                        const typeMeta =
                          MOVEMENT_TYPE_META[mv.movementType as StockMovementType] ?? {
                            label: mv.movementType,
                            bg: '#F4F4F5',
                            border: '#E4E4E7',
                            text: '#52525B',
                          };
                        const isIncrease = mv.qtyChange > 0;
                        return (
                          <tr
                            key={mv.movementId}
                            className="hover:bg-[#FAFAFA]/80 transition-colors"
                          >
                            <td className="px-4 py-3.5 text-[12.5px] text-[#52525B] whitespace-nowrap">
                              <p>{formatDateTimeVN(mv.createdAt)}</p>
                              {mv.createdByName && (
                                <p className="text-[11px] text-[#71717A] mt-0.5">
                                  Bởi: {mv.createdByName}
                                </p>
                              )}
                            </td>
                            <td className="px-4 py-3.5 font-medium text-[#18181B]">
                              {mv.branchName}
                            </td>
                            <td className="px-4 py-3.5">
                              <p className="font-semibold text-[#09090B]">
                                {mv.productName}
                              </p>
                              <p className="text-[11.5px] text-[#71717A] font-mono">
                                {mv.sku}
                                {mv.color || mv.size
                                  ? ` · ${[mv.color, mv.size].filter(Boolean).join(' / ')}`
                                  : ''}
                              </p>
                            </td>
                            <td className="px-4 py-3.5">
                              <StatusPill
                                label={typeMeta.label}
                                bg={typeMeta.bg}
                                border={typeMeta.border}
                                text={typeMeta.text}
                              />
                            </td>
                            <td className="px-4 py-3.5 font-mono text-[12px] text-[#52525B]">
                              {mv.referenceCode ||
                                `${mv.referenceType} #${mv.referenceId}`}
                            </td>
                            <td
                              className={`px-4 py-3.5 text-right font-mono font-bold tabular-nums ${
                                isIncrease ? 'text-[#15803D]' : 'text-[#DC2626]'
                              }`}
                            >
                              {isIncrease ? `+${formatNumber(mv.qtyChange)}` : formatNumber(mv.qtyChange)}
                            </td>
                            <td className="px-4 py-3.5 text-right font-mono font-semibold tabular-nums text-[#09090B]">
                              {formatNumber(mv.balanceAfter)}
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>

                <PaginationBar
                  page={movementsPage}
                  pageSize={movementsPageSize}
                  total={movementsTotal}
                  onPageChange={setMovementsPage}
                  onPageSizeChange={(size) => {
                    setMovementsPageSize(size);
                    setMovementsPage(1);
                  }}
                />
              </>
            )}
          </div>
        </div>
      )}

      {/* Quick SKU Variant Picker Modal */}
      <ModalDialog
        open={quickSkuModalOpen}
        title="Tra cứu tồn kho nhanh theo biến thể (SKU)"
        subtitle="Tìm biến thể sản phẩm từ danh mục để kiểm tra tồn kho theo từng chi nhánh."
        onClose={() => setQuickSkuModalOpen(false)}
        maxWidthClass="max-w-[600px]"
        footer={
          <button
            type="button"
            onClick={() => setQuickSkuModalOpen(false)}
            className="h-[36px] px-4 rounded-[8px] btn-glass text-[13px] font-medium cursor-pointer"
          >
            Đóng
          </button>
        }
      >
        <div className="space-y-3">
          <div className="relative">
            <Search className="w-4 h-4 text-[#71717A] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              autoFocus
              value={quickSkuQuery}
              onChange={(e) => setQuickSkuQuery(e.target.value)}
              placeholder="Nhập mã SKU hoặc tên sản phẩm (vd: SP64-DEN-M)..."
              className="w-full h-[38px] pl-9 pr-3 rounded-[8px] border border-[#E4E4E7] bg-white text-[13px] outline-none focus:border-[#18181B]"
            />
          </div>

          {isSearchingQuickSku ? (
            <p className="text-[12.5px] text-[#2563EB] flex items-center gap-1.5 py-4 justify-center">
              <Loader2 className="w-4 h-4 animate-spin" />
              Đang tìm kiếm biến thể...
            </p>
          ) : quickSkuSearchError ? (
            <ToastBanner
              tone="error"
              message={quickSkuSearchError}
              onDismiss={() => setQuickSkuSearchError(null)}
            />
          ) : quickSkuOptions.length === 0 ? (
            <p className="text-[12.5px] text-[#71717A] text-center py-6">
              Không tìm thấy biến thể nào khớp từ khóa.
            </p>
          ) : (
            <div className="max-h-[320px] overflow-y-auto admin-scroll divide-y divide-[#E4E4E7] border border-[#E4E4E7] rounded-[10px]">
              {quickSkuOptions.slice(0, 25).map((opt) => (
                <button
                  key={opt.variantId}
                  type="button"
                  onClick={() => void openVariantLookupByOption(opt)}
                  className="w-full px-3.5 py-2.5 text-left hover:bg-[#FAFAFA] flex items-center justify-between gap-3 cursor-pointer"
                >
                  <div className="min-w-0">
                    <p className="text-[13px] font-semibold text-[#09090B] truncate">
                      {opt.productName}
                    </p>
                    <p className="text-[12px] font-mono text-[#71717A]">
                      {opt.sku}
                      {opt.color || opt.size
                        ? ` · ${[opt.color, opt.size].filter(Boolean).join(' / ')}`
                        : ''}
                    </p>
                  </div>
                  <span className="text-[12px] font-semibold text-[#2563EB] shrink-0">
                    Xem tồn kho →
                  </span>
                </button>
              ))}
            </div>
          )}
        </div>
      </ModalDialog>

      {/* Variant Inventory Cross-Branch Modal */}
      <ModalDialog
        open={variantLookupOpen}
        title={
          variantLookup
            ? `Tra cứu tồn kho biến thể: ${variantLookup.sku}`
            : 'Tra cứu tồn kho theo biến thể'
        }
        subtitle={
          variantLookup
            ? `${variantLookup.productName}${
                variantLookup.color || variantLookup.size
                  ? ` · ${[variantLookup.color, variantLookup.size].filter(Boolean).join(' / ')}`
                  : ''
              }`
            : undefined
        }
        onClose={() => setVariantLookupOpen(false)}
        maxWidthClass="max-w-[680px]"
        footer={
          variantLookup && (
            <>
              <button
                type="button"
                onClick={() => setVariantLookupOpen(false)}
                className="h-[36px] px-4 rounded-[8px] btn-glass text-[13px] font-medium cursor-pointer"
              >
                Đóng
              </button>
              <button
                type="button"
                onClick={() =>
                  jumpToVariantMovements(variantLookup.variantId, variantLookup.sku)
                }
                className="h-[36px] px-4 rounded-[8px] btn-blue-glow text-[13px] font-semibold inline-flex items-center gap-1.5 cursor-pointer"
              >
                <History className="w-3.5 h-3.5" />
                <span>Xem lịch sử biến động SKU này</span>
              </button>
            </>
          )
        }
      >
        {variantLookup && (
          <div className="space-y-4">
            {isLoadingVariantLookup && (
              <p className="text-[12px] text-[#2563EB] flex items-center gap-1.5">
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
                Đang tải tồn kho biến thể theo từng chi nhánh...
              </p>
            )}
            {variantLookupError && (
              <ToastBanner
                tone="warning"
                message={`Không thể tải thêm tồn kho liên chi nhánh (${variantLookupError}). Đang hiển thị dữ liệu hiện có.`}
                onDismiss={() => setVariantLookupError(null)}
              />
            )}

            <div className="grid grid-cols-3 gap-3">
              <div className="p-3 rounded-[9px] bg-[#FAFAFA] border border-[#E4E4E7]">
                <p className="text-[11.5px] text-[#71717A]">Tổng tồn thực tế</p>
                <p className="text-[18px] font-bold font-mono tabular-nums text-[#09090B] mt-0.5">
                  {formatNumber(variantLookup.totalOnHand)}
                </p>
              </div>
              <div className="p-3 rounded-[9px] bg-[#FAFAFA] border border-[#E4E4E7]">
                <p className="text-[11.5px] text-[#71717A]">Tổng đang giữ</p>
                <p className="text-[18px] font-bold font-mono tabular-nums text-[#52525B] mt-0.5">
                  {formatNumber(variantLookup.totalReserved)}
                </p>
              </div>
              <div className="p-3 rounded-[9px] bg-[#EFF6FF] border border-[#BFDBFE]">
                <p className="text-[11.5px] text-[#1D4ED8]">Tổng khả dụng</p>
                <p className="text-[18px] font-bold font-mono tabular-nums text-[#1D4ED8] mt-0.5">
                  {formatNumber(variantLookup.totalAvailable)}
                </p>
              </div>
            </div>

            <div className="border border-[#E4E4E7] rounded-[10px] overflow-hidden">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="border-b border-[#E4E4E7] bg-[#FAFAFA] text-[11.5px] font-semibold text-[#71717A]">
                    <th className="px-3 py-2.5">Chi nhánh</th>
                    <th className="px-3 py-2.5 text-right">Thực tế</th>
                    <th className="px-3 py-2.5 text-right">Đang giữ</th>
                    <th className="px-3 py-2.5 text-right">Khả dụng</th>
                    <th className="px-3 py-2.5">Trạng thái</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#E4E4E7] text-[12.5px]">
                  {variantLookup.branches.map((br) => {
                    const badge = getStockBadge(br);
                    return (
                      <tr key={br.branchId}>
                        <td className="px-3 py-2.5 font-medium text-[#09090B]">
                          {br.branchName}
                        </td>
                        <td className="px-3 py-2.5 text-right font-mono tabular-nums">
                          {formatNumber(br.onHandQty)}
                        </td>
                        <td className="px-3 py-2.5 text-right font-mono tabular-nums text-[#52525B]">
                          {formatNumber(br.reservedQty)}
                        </td>
                        <td className="px-3 py-2.5 text-right font-mono font-bold tabular-nums text-[#1D4ED8]">
                          {formatNumber(br.availableQty)}
                        </td>
                        <td className="px-3 py-2.5">
                          <StatusPill
                            label={badge.label}
                            bg={badge.bg}
                            border={badge.border}
                            text={badge.text}
                          />
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>
        )}
      </ModalDialog>
    </div>
  );
}
