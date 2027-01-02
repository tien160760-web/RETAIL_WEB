'use client';

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  BarChart3,
  ChevronLeft,
  ChevronRight,
  DollarSign,
  Package,
  RefreshCw,
  ShoppingBag,
  TrendingDown,
  TrendingUp,
  Warehouse,
} from 'lucide-react';
import { useAdminContext } from '../context/AdminContext';
import { listAllBranches } from '../services/adminV2Api';
import {
  getInventoryReport,
  getOrdersReport,
  getProductsReport,
  getRevenueReport,
} from '../services/adminV3Api';
import { BranchItem } from '../types/adminV2';
import {
  ReportInventoryRow,
  ReportOrdersRow,
  ReportProductRow,
  ReportRevenueRow,
} from '../types/adminV3';
import { formatDateVN, formatNumber, formatVND } from '../utils/format';
import {
  PageHeader,
  StatCard,
  StatePanel,
  StatusPill,
} from '../components/admin/AdminUiPrimitives';

function formatVnDateIso(date: Date): string {
  const vnOffsetMs = 7 * 60 * 60 * 1000;
  const shifted = new Date(date.getTime() + vnOffsetMs);
  return shifted.toISOString().slice(0, 10);
}

function getDefaultPeriod(): { from: string; to: string } {
  const now = new Date();
  const to = formatVnDateIso(now);
  const fromDate = new Date(now.getTime() - 29 * 24 * 60 * 60 * 1000);
  return { from: formatVnDateIso(fromDate), to };
}

function stockStatusPill(status: string) {
  const upper = status.toUpperCase();
  if (upper.includes('OUT')) {
    return { label: 'Hết hàng', bg: '#FEF2F2', border: '#FECACA', text: '#B91C1C' };
  }
  if (upper.includes('LOW')) {
    return { label: 'Sắp hết', bg: '#FFFBEB', border: '#FDE68A', text: '#B45309' };
  }
  return { label: 'Còn hàng', bg: '#F0FDF4', border: '#BBF7D0', text: '#15803D' };
}

const STOCK_PAGE_SIZE = 20;

export function ReportsPage() {
  const { currentUser } = useAdminContext();
  const isAdmin = currentUser?.role === 'ADMIN';
  const assignedBranchId = currentUser?.branchIds?.[0] ?? null;

  const initialPeriod = useMemo(() => getDefaultPeriod(), []);
  const [dateFrom, setDateFrom] = useState(initialPeriod.from);
  const [dateTo, setDateTo] = useState(initialPeriod.to);
  const [dateError, setDateError] = useState<string | null>(null);

  const [branches, setBranches] = useState<BranchItem[]>([]);
  const [branchFilter, setBranchFilter] = useState<string>('all');

  const [ranking, setRanking] = useState<'best' | 'slow'>('best');
  const [productLimit, setProductLimit] = useState<number>(10);

  const [stockVariantInput, setStockVariantInput] = useState('');
  const [stockOffset, setStockOffset] = useState(0);

  const [revenueRows, setRevenueRows] = useState<ReportRevenueRow[]>([]);
  const [revenueLoading, setRevenueLoading] = useState(true);
  const [revenueError, setRevenueError] = useState<string | null>(null);

  const [orderRows, setOrderRows] = useState<ReportOrdersRow[]>([]);
  const [ordersLoading, setOrdersLoading] = useState(true);
  const [ordersError, setOrdersError] = useState<string | null>(null);

  const [productRows, setProductRows] = useState<ReportProductRow[]>([]);
  const [productsLoading, setProductsLoading] = useState(true);
  const [productsError, setProductsError] = useState<string | null>(null);

  const [inventoryRows, setInventoryRows] = useState<ReportInventoryRow[]>([]);
  const [inventoryHasMore, setInventoryHasMore] = useState(false);
  const [inventoryLoading, setInventoryLoading] = useState(true);
  const [inventoryError, setInventoryError] = useState<string | null>(null);

  const resolvedBranchId = useMemo(() => {
    if (!isAdmin) return assignedBranchId;
    return branchFilter !== 'all' ? Number(branchFilter) : null;
  }, [isAdmin, assignedBranchId, branchFilter]);

  useEffect(() => {
    if (!isAdmin) return;
    const loadBranches = async () => {
      const res = await listAllBranches({ isActive: 'active', silentAuth: true });
      if (res.ok) setBranches(res.data);
    };
    void loadBranches();
  }, [isAdmin]);

  const periodRequest = useRef(0);
  const inventoryRequest = useRef(0);

  const fetchPeriodReports = useCallback(async () => {
    const request = ++periodRequest.current;
    if (!dateFrom || !dateTo || dateFrom > dateTo) {
      setRevenueLoading(false);
      setOrdersLoading(false);
      setProductsLoading(false);
      setRevenueRows([]);
      setOrderRows([]);
      setProductRows([]);
      setRevenueError(null);
      setOrdersError(null);
      setProductsError(null);
    }
    if (!dateFrom || !dateTo) {
      setDateError('Vui lòng chọn đầy đủ ngày bắt đầu và ngày kết thúc.');
      return;
    }
    if (dateFrom > dateTo) {
      setDateError('Ngày bắt đầu không được lớn hơn ngày kết thúc.');
      return;
    }
    setDateError(null);
    setRevenueLoading(true);
    setOrdersLoading(true);
    setProductsLoading(true);
    setRevenueError(null);
    setOrdersError(null);
    setProductsError(null);

    const [revRes, ordRes, prodRes] = await Promise.all([
      getRevenueReport({ dateFrom, dateTo, branchId: resolvedBranchId }),
      getOrdersReport({ dateFrom, dateTo, branchId: resolvedBranchId }),
      getProductsReport({
        dateFrom,
        dateTo,
        branchId: resolvedBranchId,
        ranking,
        limit: productLimit,
      }),
    ]);

    if (request !== periodRequest.current) return;
    if (revRes.ok) setRevenueRows(revRes.data);
    else {
      setRevenueRows([]);
      setRevenueError(revRes.error.message);
    }
    setRevenueLoading(false);

    if (ordRes.ok) setOrderRows(ordRes.data);
    else {
      setOrderRows([]);
      setOrdersError(ordRes.error.message);
    }
    setOrdersLoading(false);

    if (prodRes.ok) setProductRows(prodRes.data);
    else {
      setProductRows([]);
      setProductsError(prodRes.error.message);
    }
    setProductsLoading(false);
  }, [dateFrom, dateTo, resolvedBranchId, ranking, productLimit]);

  const fetchInventorySnap = useCallback(async () => {
    const request = ++inventoryRequest.current;
    const trimmed = stockVariantInput.trim();
    const variantId =
      trimmed && /^\d+$/.test(trimmed) && Number(trimmed) >= 1
        ? Number(trimmed)
        : null;
    if (trimmed && variantId === null) {
      setInventoryLoading(false);
      setInventoryRows([]);
      setInventoryHasMore(false);
      setInventoryError('ID biến thể phải là số nguyên dương.');
      return;
    }

    setInventoryLoading(true);
    setInventoryError(null);
    const res = await getInventoryReport({
      branchId: resolvedBranchId,
      variantId,
      limit: STOCK_PAGE_SIZE + 1,
      offset: stockOffset,
    });
    if (request !== inventoryRequest.current) return;
    if (res.ok) {
      const hasMore = res.data.length > STOCK_PAGE_SIZE;
      setInventoryRows(hasMore ? res.data.slice(0, STOCK_PAGE_SIZE) : res.data);
      setInventoryHasMore(hasMore);
    } else {
      setInventoryRows([]);
      setInventoryHasMore(false);
      setInventoryError(res.error.message);
    }
    setInventoryLoading(false);
  }, [resolvedBranchId, stockVariantInput, stockOffset]);

  useEffect(() => {
    void fetchPeriodReports();
  }, [fetchPeriodReports]);

  useEffect(() => {
    void fetchInventorySnap();
  }, [fetchInventorySnap]);

  const applyPreset = (days: number | 'month') => {
    const now = new Date();
    const to = formatVnDateIso(now);
    if (days === 'month') {
      setDateFrom(`${to.slice(0, 7)}-01`);
      setDateTo(to);
      return;
    }
    const fromDate = new Date(now.getTime() - (days - 1) * 24 * 60 * 60 * 1000);
    setDateFrom(formatVnDateIso(fromDate));
    setDateTo(to);
  };

  const totalNetRevenue = useMemo(
    () => revenueRows.reduce((s, r) => s + r.netRevenue, 0),
    [revenueRows]
  );
  const totalRefundsPaid = useMemo(
    () => revenueRows.reduce((s, r) => s + r.refundsPaid, 0),
    [revenueRows]
  );
  const totalOrders = useMemo(
    () => orderRows.reduce((s, r) => s + r.totalOrders, 0),
    [orderRows]
  );
  const overallAov = useMemo(() => {
    if (revenueError || ordersError || totalOrders <= 0) return null;
    return totalNetRevenue / totalOrders;
  }, [revenueError, ordersError, totalNetRevenue, totalOrders]);

  const totalOnHandPage = useMemo(
    () => inventoryRows.reduce((s, r) => s + r.onHandQty, 0),
    [inventoryRows]
  );
  const totalAvailablePage = useMemo(
    () => inventoryRows.reduce((s, r) => s + r.availableQty, 0),
    [inventoryRows]
  );

  const dailyChartData = useMemo(() => {
    const byDate = new Map<string, { netRevenue: number; refundsPaid: number }>();
    revenueRows.forEach((row) => {
      const prev = byDate.get(row.reportDate) ?? { netRevenue: 0, refundsPaid: 0 };
      byDate.set(row.reportDate, {
        netRevenue: prev.netRevenue + row.netRevenue,
        refundsPaid: prev.refundsPaid + row.refundsPaid,
      });
    });
    return Array.from(byDate.entries())
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([date, vals]) => ({ date, ...vals }));
  }, [revenueRows]);

  const maxChartRevenue = useMemo(
    () =>
      dailyChartData.reduce(
        (m, d) => Math.max(m, d.netRevenue, d.refundsPaid),
        0
      ),
    [dailyChartData]
  );

  return (
    <div className="space-y-5">
      <PageHeader
        title="Báo cáo & Thống kê kinh doanh"
        description="Tổng hợp doanh thu thuần, số đơn hàng, mặt hàng bán chạy/bán chậm và tình trạng tồn kho theo thời gian và chi nhánh."
        actions={
          <button
            type="button"
            onClick={() => {
              void fetchPeriodReports();
              void fetchInventorySnap();
            }}
            className="h-[36px] px-3.5 rounded-[8px] btn-glass text-[13px] font-medium inline-flex items-center gap-1.5 cursor-pointer"
          >
            <RefreshCw className="w-3.5 h-3.5" />
            <span>Tải lại số liệu</span>
          </button>
        }
      />

      <div className="polaris-card p-3.5 space-y-2.5">
        <div className="flex flex-wrap items-end gap-2.5">
          <div>
            <label className="block text-[11.5px] font-semibold text-[#52525B] mb-1">
              Từ ngày
            </label>
            <input
              type="date"
              value={dateFrom}
              onChange={(e) => setDateFrom(e.target.value)}
              className="h-[36px] px-3 rounded-[8px] border border-[#E4E4E7] bg-white text-[13px] outline-none focus:border-[#18181B]"
            />
          </div>
          <div>
            <label className="block text-[11.5px] font-semibold text-[#52525B] mb-1">
              Đến ngày
            </label>
            <input
              type="date"
              value={dateTo}
              onChange={(e) => setDateTo(e.target.value)}
              className="h-[36px] px-3 rounded-[8px] border border-[#E4E4E7] bg-white text-[13px] outline-none focus:border-[#18181B]"
            />
          </div>

          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={() => applyPreset(7)}
              className="h-[36px] px-3 rounded-[8px] btn-glass text-[12px] font-medium cursor-pointer"
            >
              7 ngày
            </button>
            <button
              type="button"
              onClick={() => applyPreset(30)}
              className="h-[36px] px-3 rounded-[8px] btn-glass text-[12px] font-medium cursor-pointer"
            >
              30 ngày
            </button>
            <button
              type="button"
              onClick={() => applyPreset('month')}
              className="h-[36px] px-3 rounded-[8px] btn-glass text-[12px] font-medium cursor-pointer"
            >
              Tháng này
            </button>
          </div>

          <div className="ml-auto">
            <label className="block text-[11.5px] font-semibold text-[#52525B] mb-1">
              Phạm vi chi nhánh
            </label>
            {isAdmin ? (
              <select
                value={branchFilter}
                onChange={(e) => {
                  setBranchFilter(e.target.value);
                  setStockOffset(0);
                }}
                aria-label="Lọc chi nhánh báo cáo"
                className="h-[36px] px-3 rounded-[8px] border border-[#E4E4E7] bg-white text-[13px] text-[#18181B] outline-none focus:border-[#18181B]"
              >
                <option value="all">Toàn hệ thống (tất cả chi nhánh)</option>
                {branches.map((b) => (
                  <option key={b.branchId} value={String(b.branchId)}>
                    {b.branchCode ? `${b.branchCode} - ` : ''}
                    {b.branchName}
                  </option>
                ))}
              </select>
            ) : (
              <div className="h-[36px] px-3 rounded-[8px] border border-[#E4E4E7] bg-[#FAFAFA] text-[13px] text-[#18181B] flex items-center">
                {assignedBranchId != null
                  ? `Chi nhánh #${assignedBranchId} (được phân công)`
                  : 'Chưa gán chi nhánh'}
              </div>
            )}
          </div>
        </div>
        {dateError && (
          <p role="alert" className="text-[12.5px] text-[#DC2626] font-medium">
            {dateError}
          </p>
        )}
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-3.5">
        <StatCard
          label="Doanh thu thuần"
          value={
            dateError
              ? '—'
              : revenueLoading
                ? 'Đang tải...'
                : revenueError
                  ? 'Lỗi'
                  : formatVND(totalNetRevenue)
          }
          hint={
            dateError
              ? 'Khoảng thời gian lọc chưa hợp lệ'
              : revenueLoading
                ? 'Đang đồng bộ báo cáo doanh thu...'
                : revenueError
                  ? 'Không tải được dữ liệu'
                  : `Chi hoàn tiền trong kỳ: ${formatVND(totalRefundsPaid)}`
          }
          icon={<DollarSign className="w-4 h-4" />}
          tone="green"
        />
        <StatCard
          label="Số đơn hoàn tất"
          value={
            dateError
              ? '—'
              : ordersLoading
                ? 'Đang tải...'
                : ordersError
                  ? 'Lỗi'
                  : formatNumber(totalOrders)
          }
          hint={
            dateError
              ? 'Khoảng thời gian lọc chưa hợp lệ'
              : ordersLoading
                ? 'Đang đồng bộ báo cáo đơn hàng...'
                : ordersError
                  ? 'Không tải được dữ liệu'
                  : orderRows.length === 0
                    ? 'Chưa có đơn phát sinh trong kỳ'
                    : `${orderRows.length} ngày-chi nhánh có đơn`
          }
          icon={<ShoppingBag className="w-4 h-4" />}
          tone="blue"
        />
        <StatCard
          label="Giá trị đơn trung bình"
          value={
            dateError
              ? '—'
              : revenueLoading || ordersLoading
                ? 'Đang tải...'
                : revenueError || ordersError
                  ? 'Lỗi'
                  : overallAov === null
                    ? '—'
                    : formatVND(Math.round(overallAov))
          }
          hint={
            dateError
              ? 'Khoảng thời gian lọc chưa hợp lệ'
              : revenueLoading || ordersLoading
                ? 'Đang tính theo kỳ lọc mới...'
                : revenueError || ordersError
                  ? 'Không tải được dữ liệu'
                  : totalOrders === 0
                    ? 'Chưa có đơn để tính trung bình'
                    : 'Tổng doanh thu thuần / tổng số đơn'
          }
          icon={<BarChart3 className="w-4 h-4" />}
        />
        <StatCard
          label="Tồn kho (trang đang xem)"
          value={
            inventoryLoading
              ? 'Đang tải...'
              : inventoryError
                ? 'Lỗi'
                : `${formatNumber(totalOnHandPage)} / ${formatNumber(totalAvailablePage)}`
          }
          hint={
            inventoryLoading
              ? 'Đang tải tồn kho theo bộ lọc...'
              : inventoryError
                ? 'Không tải được dữ liệu'
                : 'Tồn thực tế / Tồn khả dụng'
          }
          icon={<Warehouse className="w-4 h-4" />}
          tone="amber"
        />
      </div>

      <div className="grid grid-cols-1 xl:grid-cols-2 gap-5">
        <div className="polaris-card overflow-hidden">
          <div className="px-4 py-3 border-b border-[#E4E4E7] bg-[#FAFAFA]">
            <h2 className="text-[13.5px] font-bold text-[#09090B]">
              Doanh thu &amp; Chi hoàn tiền theo ngày
            </h2>
            <p className="text-[12px] text-[#71717A] mt-0.5">
              Doanh thu thuần đã khấu trừ hoàn hàng; cột chi hoàn phản ánh dòng tiền chi ra theo ngày hoàn.
            </p>
          </div>

          {dateError ? (
            <StatePanel
              kind="error"
              title="Khoảng thời gian không hợp lệ"
              description={dateError}
            />
          ) : revenueLoading ? (
            <StatePanel kind="loading" title="Đang tải báo cáo doanh thu..." />
          ) : revenueError ? (
            <StatePanel
              kind="error"
              title="Lỗi truy vấn báo cáo doanh thu"
              description={revenueError}
              onRetry={() => void fetchPeriodReports()}
            />
          ) : revenueRows.length === 0 ? (
            <StatePanel
              kind="empty"
              title="Chưa có dữ liệu doanh thu trong khoảng thời gian này"
              description="Thử mở rộng khoảng ngày hoặc chọn chi nhánh khác."
            />
          ) : (
            <div className="p-4 space-y-4">
              <div className="space-y-2">
                {dailyChartData.slice(-10).map((d) => {
                  const pct =
                    maxChartRevenue > 0
                      ? Math.max(2, Math.round((d.netRevenue / maxChartRevenue) * 100))
                      : 0;
                  return (
                    <div key={d.date} className="grid grid-cols-12 items-center gap-2 text-[12px]">
                      <span className="col-span-3 font-mono text-[#52525B]">
                        {formatDateVN(d.date)}
                      </span>
                      <div className="col-span-6 h-3 rounded-full bg-[#F4F4F5] overflow-hidden">
                        <div
                          className="h-full rounded-full bg-[#2563EB]"
                          style={{ width: `${d.netRevenue > 0 ? pct : 0}%` }}
                        />
                      </div>
                      <span className="col-span-3 text-right font-mono font-semibold text-[#09090B] tabular-nums">
                        {formatVND(d.netRevenue)}
                      </span>
                    </div>
                  );
                })}
              </div>

              <div className="overflow-x-auto border-t border-[#E4E4E7] pt-3">
                <table className="w-full text-left border-collapse text-[12.5px]">
                  <thead>
                    <tr className="text-[#71717A] border-b border-[#E4E4E7]">
                      <th className="py-2 pr-2">Ngày</th>
                      <th className="py-2 pr-2">Chi nhánh</th>
                      <th className="py-2 text-right">Doanh thu thuần</th>
                      <th className="py-2 pl-2 text-right">Chi hoàn tiền</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#E4E4E7]">
                    {revenueRows.map((row, idx) => (
                      <tr key={`${row.reportDate}-${row.branchId}-${idx}`}>
                        <td className="py-2 pr-2 font-mono">{formatDateVN(row.reportDate)}</td>
                        <td className="py-2 pr-2 text-[#18181B]">{row.branchName}</td>
                        <td className="py-2 text-right font-mono font-semibold tabular-nums text-[#09090B]">
                          {formatVND(row.netRevenue)}
                        </td>
                        <td className="py-2 pl-2 text-right font-mono tabular-nums text-[#B45309]">
                          {formatVND(row.refundsPaid)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}
        </div>

        <div className="polaris-card overflow-hidden">
          <div className="px-4 py-3 border-b border-[#E4E4E7] bg-[#FAFAFA]">
            <h2 className="text-[13.5px] font-bold text-[#09090B]">
              Số đơn hàng &amp; Giá trị đơn trung bình
            </h2>
            <p className="text-[12px] text-[#71717A] mt-0.5">
              Chỉ tính các đơn đã hoàn tất, đã thanh toán và không bị hoàn toàn bộ.
            </p>
          </div>

          {dateError ? (
            <StatePanel
              kind="error"
              title="Khoảng thời gian không hợp lệ"
              description={dateError}
            />
          ) : ordersLoading ? (
            <StatePanel kind="loading" title="Đang tải báo cáo đơn hàng..." />
          ) : ordersError ? (
            <StatePanel
              kind="error"
              title="Lỗi truy vấn báo cáo đơn hàng"
              description={ordersError}
              onRetry={() => void fetchPeriodReports()}
            />
          ) : orderRows.length === 0 ? (
            <StatePanel
              kind="empty"
              title="Chưa có đơn hàng hoàn tất trong khoảng thời gian này"
              description="Các chỉ số đơn hàng và giá trị trung bình đang ở mức 0."
            />
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse text-[12.5px]">
                <thead>
                  <tr className="bg-[#FAFAFA] border-b border-[#E4E4E7] text-[#71717A]">
                    <th className="px-4 py-2.5">Ngày</th>
                    <th className="px-4 py-2.5">Chi nhánh</th>
                    <th className="px-4 py-2.5 text-right">Số đơn</th>
                    <th className="px-4 py-2.5 text-right">Giá trị TB / đơn</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#E4E4E7]">
                  {orderRows.map((row, idx) => (
                    <tr key={`${row.reportDate}-${row.branchId}-${idx}`}>
                      <td className="px-4 py-2.5 font-mono">{formatDateVN(row.reportDate)}</td>
                      <td className="px-4 py-2.5 text-[#18181B]">{row.branchName}</td>
                      <td className="px-4 py-2.5 text-right font-mono font-semibold tabular-nums text-[#09090B]">
                        {formatNumber(row.totalOrders)}
                      </td>
                      <td className="px-4 py-2.5 text-right font-mono tabular-nums text-[#18181B]">
                        {formatVND(row.averageOrderValue)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      </div>

      <div className="polaris-card overflow-hidden">
        <div className="px-4 py-3 border-b border-[#E4E4E7] bg-[#FAFAFA] flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2.5">
          <div>
            <h2 className="text-[13.5px] font-bold text-[#09090B]">
              Sản phẩm bán chạy &amp; bán chậm
            </h2>
            <p className="text-[12px] text-[#71717A] mt-0.5">
              Xếp hạng theo tổng số lượng bán trong kỳ lọc của từng chi nhánh.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <div className="inline-flex p-0.5 rounded-[8px] bg-[#F4F4F5] border border-[#E4E4E7]">
              <button
                type="button"
                onClick={() => setRanking('best')}
                className={`h-[30px] px-2.5 rounded-[6px] text-[12px] font-semibold inline-flex items-center gap-1 cursor-pointer ${
                  ranking === 'best'
                    ? 'bg-white text-[#09090B] shadow-2xs'
                    : 'text-[#52525B]'
                }`}
              >
                <TrendingUp className="w-3.5 h-3.5" />
                <span>Bán chạy</span>
              </button>
              <button
                type="button"
                onClick={() => setRanking('slow')}
                className={`h-[30px] px-2.5 rounded-[6px] text-[12px] font-semibold inline-flex items-center gap-1 cursor-pointer ${
                  ranking === 'slow'
                    ? 'bg-white text-[#09090B] shadow-2xs'
                    : 'text-[#52525B]'
                }`}
              >
                <TrendingDown className="w-3.5 h-3.5" />
                <span>Bán chậm</span>
              </button>
            </div>
            <select
              value={productLimit}
              onChange={(e) => setProductLimit(Number(e.target.value))}
              aria-label="Số sản phẩm mỗi chi nhánh"
              className="h-[32px] px-2.5 rounded-[7px] border border-[#E4E4E7] bg-white text-[12px] text-[#18181B]"
            >
              {[5, 10, 20, 50].map((n) => (
                <option key={n} value={n}>
                  Top {n} / chi nhánh
                </option>
              ))}
            </select>
          </div>
        </div>

        {dateError ? (
          <StatePanel
            kind="error"
            title="Khoảng thời gian không hợp lệ"
            description={dateError}
          />
        ) : productsLoading ? (
          <StatePanel kind="loading" title="Đang tải thống kê sản phẩm..." />
        ) : productsError ? (
          <StatePanel
            kind="error"
            title="Lỗi truy vấn thống kê sản phẩm"
            description={productsError}
            onRetry={() => void fetchPeriodReports()}
          />
        ) : productRows.length === 0 ? (
          <StatePanel
            kind="empty"
            title="Chưa có dữ liệu xếp hạng sản phẩm"
            description={
              ranking === 'best'
                ? 'Không có sản phẩm nào bán ra trong khoảng thời gian đã chọn.'
                : 'Không có sản phẩm đang tồn kho trong phạm vi lọc.'
            }
          />
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-[13px]">
              <thead>
                <tr className="bg-[#FAFAFA] border-b border-[#E4E4E7] text-[11.5px] font-semibold uppercase tracking-wider text-[#71717A]">
                  <th className="px-4 py-2.5">Chi nhánh</th>
                  <th className="px-4 py-2.5">Sản phẩm</th>
                  <th className="px-4 py-2.5 text-right">Số lượng bán</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#E4E4E7]">
                {productRows.map((row, idx) => (
                  <tr key={`${row.branchId}-${row.productId}-${idx}`}>
                    <td className="px-4 py-2.5 text-[12.5px] text-[#52525B]">
                      {row.branchName}
                    </td>
                    <td className="px-4 py-2.5 font-medium text-[#09090B]">
                      <span className="inline-flex items-center gap-1.5">
                        <Package className="w-3.5 h-3.5 text-[#71717A]" />
                        <span>{row.productName}</span>
                      </span>
                    </td>
                    <td className="px-4 py-2.5 text-right font-mono font-semibold tabular-nums text-[#09090B]">
                      {formatNumber(row.unitsSold)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      <div className="polaris-card overflow-hidden">
        <div className="px-4 py-3 border-b border-[#E4E4E7] bg-[#FAFAFA] flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2.5">
          <div>
            <h2 className="text-[13.5px] font-bold text-[#09090B]">
              Tồn kho thực tế &amp; khả dụng
            </h2>
            <p className="text-[12px] text-[#71717A] mt-0.5">
              Số liệu tồn kho thời điểm hiện tại theo từng chi nhánh và biến thể SKU.
            </p>
          </div>
          <div className="flex items-center gap-2">
            <input
              type="text"
              value={stockVariantInput}
              onChange={(e) => {
                setStockVariantInput(e.target.value);
                setStockOffset(0);
              }}
              placeholder="Lọc theo mã biến thể..."
              className="h-[32px] w-[170px] px-2.5 rounded-[7px] border border-[#E4E4E7] bg-white text-[12.5px] outline-none focus:border-[#18181B]"
            />
          </div>
        </div>

        {inventoryLoading ? (
          <StatePanel kind="loading" title="Đang tải báo cáo tồn kho..." />
        ) : inventoryError ? (
          <StatePanel
            kind="error"
            title="Lỗi truy vấn báo cáo tồn kho"
            description={inventoryError}
            onRetry={() => void fetchInventorySnap()}
          />
        ) : inventoryRows.length === 0 ? (
          <StatePanel
            kind="empty"
            title={
              stockOffset > 0
                ? 'Trang này không còn dòng tồn kho nào'
                : 'Không có dòng tồn kho nào phù hợp'
            }
            description={
              stockOffset > 0
                ? 'Bấm Trước để quay lại trang dữ liệu liền trước.'
                : 'Thử xóa bộ lọc biến thể hoặc kiểm tra lại chi nhánh đã chọn.'
            }
          />
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-[13px]">
              <thead>
                <tr className="bg-[#FAFAFA] border-b border-[#E4E4E7] text-[11.5px] font-semibold uppercase tracking-wider text-[#71717A]">
                  <th className="px-4 py-2.5">Chi nhánh</th>
                  <th className="px-4 py-2.5">SKU / Sản phẩm</th>
                  <th className="px-4 py-2.5 text-right">Thực tế</th>
                  <th className="px-4 py-2.5 text-right">Đang giữ</th>
                  <th className="px-4 py-2.5 text-right">Khả dụng</th>
                  <th className="px-4 py-2.5">Trạng thái</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#E4E4E7]">
                {inventoryRows.map((row) => {
                  const pill = stockStatusPill(row.stockStatus);
                  return (
                    <tr key={`${row.branchId}-${row.variantId}`}>
                      <td className="px-4 py-2.5 text-[12.5px] text-[#52525B]">
                        {row.branchName}
                      </td>
                      <td className="px-4 py-2.5">
                        <p className="font-mono font-semibold text-[#09090B]">{row.sku}</p>
                        <p className="text-[12px] text-[#71717A]">{row.productName}</p>
                      </td>
                      <td className="px-4 py-2.5 text-right font-mono tabular-nums">
                        {formatNumber(row.onHandQty)}
                      </td>
                      <td className="px-4 py-2.5 text-right font-mono tabular-nums text-[#71717A]">
                        {formatNumber(row.reservedQty)}
                      </td>
                      <td className="px-4 py-2.5 text-right font-mono font-semibold tabular-nums text-[#09090B]">
                        {formatNumber(row.availableQty)}
                      </td>
                      <td className="px-4 py-2.5">
                        <StatusPill
                          label={pill.label}
                          bg={pill.bg}
                          border={pill.border}
                          text={pill.text}
                        />
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}

        {!inventoryLoading && !inventoryError && (stockOffset > 0 || inventoryHasMore) && (
          <div className="px-4 py-3 border-t border-[#E4E4E7] flex items-center justify-between text-[12.5px] text-[#52525B]">
            <span>
              Trang {Math.floor(stockOffset / STOCK_PAGE_SIZE) + 1} ({inventoryRows.length} dòng)
            </span>
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                disabled={stockOffset === 0}
                onClick={() => setStockOffset((o) => Math.max(0, o - STOCK_PAGE_SIZE))}
                className="h-[30px] px-2.5 rounded-[7px] border border-[#E4E4E7] bg-white hover:bg-[#F4F4F5] disabled:opacity-45 disabled:cursor-not-allowed text-[#18181B] inline-flex items-center gap-1 cursor-pointer"
              >
                <ChevronLeft className="w-3.5 h-3.5" />
                <span>Trước</span>
              </button>
              <button
                type="button"
                disabled={!inventoryHasMore}
                onClick={() => setStockOffset((o) => o + STOCK_PAGE_SIZE)}
                className="h-[30px] px-2.5 rounded-[7px] border border-[#E4E4E7] bg-white hover:bg-[#F4F4F5] disabled:opacity-45 disabled:cursor-not-allowed text-[#18181B] inline-flex items-center gap-1 cursor-pointer"
              >
                <span>Sau</span>
                <ChevronRight className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
