import { apiRequest, ApiErrorResult } from '../config/api';
import type { ServiceResult } from './adminV2Api';
import type { PaginatedResult } from '../types/adminV2';
import type {
  CancelledOrderRefundItem,
  CreateAdjustmentInput,
  CreateTransferInput,
  ReceiveTransferInput,
  RefundRecord,
  ReportInventoryRow,
  ReportOrdersRow,
  ReportProductRow,
  ReportRevenueRow,
  StaffReturnItem,
  StaffReturnLineItem,
  StaffReturnsListing,
  StockAdjustmentItem,
  StockAdjustmentLineItem,
  StockAdjustmentStatus,
  StockTransferItem,
  StockTransferLineItem,
  StockTransferStatus,
} from '../types/adminV3';

type RawRecord = Record<string, unknown>;

function toNumber(value: unknown, fallback = 0): number {
  if (typeof value === 'number' && Number.isFinite(value)) return value;
  if (typeof value === 'string' && value.trim() !== '') {
    const parsed = Number(value);
    if (Number.isFinite(parsed)) return parsed;
  }
  return fallback;
}

function toStringVal(value: unknown, fallback = ''): string {
  if (typeof value === 'string') return value;
  if (typeof value === 'number' || typeof value === 'boolean') return String(value);
  return fallback;
}

function buildQuery(
  params: Record<string, string | number | boolean | undefined | null>
): string {
  const sp = new URLSearchParams();
  Object.entries(params).forEach(([key, val]) => {
    if (val !== undefined && val !== null && val !== '') {
      sp.set(key, String(val));
    }
  });
  const qs = sp.toString();
  return qs ? `?${qs}` : '';
}

function networkError(): ApiErrorResult {
  return {
    status: 0,
    code: 'NETWORK_ERROR',
    message: 'Không thể kết nối tới máy chủ Backend. Vui lòng kiểm tra server và thử lại.',
  };
}

async function safeRequest<T>(
  endpoint: string,
  options: RequestInit = {},
  silentAuth = false
): Promise<ServiceResult<T>> {
  try {
    const res = await apiRequest<T>(
      endpoint,
      {
        cache: 'no-store',
        ...options,
      },
      silentAuth
    );
    if (res.ok) {
      return { ok: true, data: res.data };
    }
    return { ok: false, error: res.error };
  } catch {
    return { ok: false, error: networkError() };
  }
}

function unwrapPaginated<T>(
  raw: unknown,
  mapper: (item: RawRecord) => T,
  fallbackPage: number,
  fallbackPageSize: number
): PaginatedResult<T> {
  if (Array.isArray(raw)) {
    const mapped = raw.map((item) => mapper((item ?? {}) as RawRecord));
    return {
      items: mapped,
      total: mapped.length,
      page: fallbackPage,
      pageSize: fallbackPageSize,
    };
  }
  const obj = (raw ?? {}) as RawRecord;
  const list = Array.isArray(obj.items) ? obj.items : [];
  const mapped = list.map((item) => mapper((item ?? {}) as RawRecord));
  return {
    items: mapped,
    total: toNumber(obj.total, mapped.length),
    page: Math.max(1, toNumber(obj.page, fallbackPage)),
    pageSize: Math.max(1, toNumber(obj.page_size, fallbackPageSize)),
  };
}

function mapTransferLine(raw: RawRecord): StockTransferLineItem {
  return {
    variantId: toNumber(raw.variant_id),
    shippedQty: toNumber(raw.shipped_qty),
    receivedQty: raw.received_qty != null ? toNumber(raw.received_qty) : null,
  };
}

function mapTransfer(raw: RawRecord): StockTransferItem {
  const rawItems = Array.isArray(raw.items) ? raw.items : [];
  return {
    transferId: toNumber(raw.transfer_id),
    transferNumber: toStringVal(raw.transfer_number, `TR-${toNumber(raw.transfer_id)}`),
    fromBranchId: toNumber(raw.from_branch_id),
    toBranchId: toNumber(raw.to_branch_id),
    status: toStringVal(raw.status, 'PENDING') as StockTransferStatus,
    requestedBy: toNumber(raw.requested_by),
    createdAt: toStringVal(raw.created_at),
    approvedBy: raw.approved_by != null ? toNumber(raw.approved_by) : null,
    shippedAt: raw.shipped_at ? toStringVal(raw.shipped_at) : null,
    receivedBy: raw.received_by != null ? toNumber(raw.received_by) : null,
    receivedAt: raw.received_at ? toStringVal(raw.received_at) : null,
    note: raw.note ? toStringVal(raw.note) : null,
    items: rawItems.map((it) => mapTransferLine((it ?? {}) as RawRecord)),
  };
}

export async function listStockTransfers(params: {
  branchId?: number | null;
  status?: string;
  q?: string;
  page?: number;
  pageSize?: number;
} = {}): Promise<ServiceResult<PaginatedResult<StockTransferItem>>> {
  const page = params.page ?? 1;
  const pageSize = params.pageSize ?? 15;
  const qs = buildQuery({
    branch_id: params.branchId ?? undefined,
    status: params.status && params.status !== 'all' ? params.status : undefined,
    q: params.q?.trim(),
    page,
    page_size: pageSize,
  });
  const res = await safeRequest<unknown>(`/stock-transfers${qs}`);
  if (!res.ok) return res;
  return {
    ok: true,
    data: unwrapPaginated(res.data, mapTransfer, page, pageSize),
  };
}

export async function getStockTransferById(
  transferId: number
): Promise<ServiceResult<StockTransferItem>> {
  const res = await safeRequest<RawRecord>(`/stock-transfers/${transferId}`);
  if (!res.ok) return res;
  return { ok: true, data: mapTransfer(res.data) };
}

export async function createStockTransfer(
  payload: CreateTransferInput
): Promise<ServiceResult<StockTransferItem>> {
  const res = await safeRequest<RawRecord>('/stock-transfers', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
  if (!res.ok) return res;
  return { ok: true, data: mapTransfer(res.data) };
}

export async function approveStockTransfer(
  transferId: number,
  action: 'ship' | 'cancel' = 'ship'
): Promise<ServiceResult<StockTransferItem>> {
  const res = await safeRequest<RawRecord>(`/stock-transfers/${transferId}/approve`, {
    method: 'PATCH',
    body: JSON.stringify({ action }),
  });
  if (!res.ok) return res;
  return { ok: true, data: mapTransfer(res.data) };
}

export async function receiveStockTransfer(
  transferId: number,
  payload: ReceiveTransferInput
): Promise<ServiceResult<StockTransferItem>> {
  const body: Record<string, unknown> = {
    action: payload.action ?? 'receive',
    items: payload.items,
  };
  if (payload.reason && payload.reason.trim()) {
    body.reason = payload.reason.trim();
  }
  const res = await safeRequest<RawRecord>(`/stock-transfers/${transferId}/receive`, {
    method: 'PATCH',
    body: JSON.stringify(body),
  });
  if (!res.ok) return res;
  return { ok: true, data: mapTransfer(res.data) };
}

function mapAdjustmentLine(raw: RawRecord): StockAdjustmentLineItem {
  return {
    variantId: toNumber(raw.variant_id),
    systemQty: toNumber(raw.system_qty),
    actualQty: toNumber(raw.actual_qty),
    diffQty: toNumber(raw.diff_qty),
  };
}

function mapAdjustment(raw: RawRecord): StockAdjustmentItem {
  const rawItems = Array.isArray(raw.items) ? raw.items : [];
  return {
    adjustmentId: toNumber(raw.adjustment_id),
    adjustmentNumber: toStringVal(
      raw.adjustment_number,
      `ADJ-${toNumber(raw.adjustment_id)}`
    ),
    branchId: toNumber(raw.branch_id),
    status: toStringVal(raw.status, 'PENDING_APPROVAL') as StockAdjustmentStatus,
    reason: toStringVal(raw.reason),
    createdBy: toNumber(raw.created_by),
    createdAt: toStringVal(raw.created_at),
    approvedBy: raw.approved_by != null ? toNumber(raw.approved_by) : null,
    approvedAt: raw.approved_at ? toStringVal(raw.approved_at) : null,
    items: rawItems.map((it) => mapAdjustmentLine((it ?? {}) as RawRecord)),
  };
}

export async function listInventoryAdjustments(params: {
  branchId?: number | null;
  status?: string;
  q?: string;
  page?: number;
  pageSize?: number;
} = {}): Promise<ServiceResult<PaginatedResult<StockAdjustmentItem>>> {
  const page = params.page ?? 1;
  const pageSize = params.pageSize ?? 15;
  const qs = buildQuery({
    branch_id: params.branchId ?? undefined,
    status: params.status && params.status !== 'all' ? params.status : undefined,
    q: params.q?.trim(),
    page,
    page_size: pageSize,
  });
  const res = await safeRequest<unknown>(`/inventory-adjustments${qs}`);
  if (!res.ok) return res;
  return {
    ok: true,
    data: unwrapPaginated(res.data, mapAdjustment, page, pageSize),
  };
}

export async function getInventoryAdjustmentById(
  adjustmentId: number
): Promise<ServiceResult<StockAdjustmentItem>> {
  const res = await safeRequest<RawRecord>(`/inventory-adjustments/${adjustmentId}`);
  if (!res.ok) return res;
  return { ok: true, data: mapAdjustment(res.data) };
}

export async function createInventoryAdjustment(
  payload: CreateAdjustmentInput
): Promise<ServiceResult<StockAdjustmentItem>> {
  const res = await safeRequest<RawRecord>('/inventory-adjustments', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
  if (!res.ok) return res;
  return { ok: true, data: mapAdjustment(res.data) };
}

export async function decideInventoryAdjustment(
  adjustmentId: number,
  decision: 'APPROVED' | 'REJECTED',
  reason?: string
): Promise<ServiceResult<StockAdjustmentItem>> {
  const body: Record<string, unknown> = { decision };
  if (decision === 'REJECTED' && reason?.trim()) {
    body.reason = reason.trim();
  }
  const res = await safeRequest<RawRecord>(
    `/inventory-adjustments/${adjustmentId}/approve`,
    {
      method: 'PATCH',
      body: JSON.stringify(body),
    }
  );
  if (!res.ok) return res;
  return { ok: true, data: mapAdjustment(res.data) };
}

function mapRefund(raw: unknown): RefundRecord | null {
  if (!raw || typeof raw !== 'object') return null;
  const r = raw as RawRecord;
  return {
    refundId: toNumber(r.refund_id),
    orderId: toNumber(r.order_id),
    returnId: r.return_id != null ? toNumber(r.return_id) : null,
    status: toStringVal(r.status),
    amount: toNumber(r.amount),
    refundedAt: r.refunded_at ? toStringVal(r.refunded_at) : null,
    transactionRef: r.transaction_ref ? toStringVal(r.transaction_ref) : null,
  };
}

function mapReturnLine(raw: RawRecord): StaffReturnLineItem {
  return {
    orderItemId: toNumber(raw.order_item_id),
    variantId: toNumber(raw.variant_id),
    requestedQty: toNumber(raw.requested_qty),
    receivedQty: raw.received_qty != null ? toNumber(raw.received_qty) : null,
    restockQty: raw.restock_qty != null ? toNumber(raw.restock_qty) : null,
    damagedQty: toNumber(raw.damaged_qty),
    itemCondition: raw.item_condition ? toStringVal(raw.item_condition) : null,
    refundAmount: toNumber(raw.refund_amount),
  };
}

function mapReturn(raw: RawRecord): StaffReturnItem {
  const rawItems = Array.isArray(raw.items) ? raw.items : [];
  const rawImages = Array.isArray(raw.evidence_images)
    ? raw.evidence_images.map((img) => toStringVal(img)).filter(Boolean)
    : null;
  return {
    returnId: toNumber(raw.return_id),
    orderId: toNumber(raw.order_id),
    returnNumber: toStringVal(raw.return_number, `RET-${toNumber(raw.return_id)}`),
    returnBranchId: toNumber(raw.return_branch_id),
    status: toStringVal(raw.status, 'REQUESTED'),
    reason: toStringVal(raw.reason),
    rejectionReason: raw.rejection_reason ? toStringVal(raw.rejection_reason) : null,
    createdAt: toStringVal(raw.created_at),
    evidenceImages: rawImages,
    items: rawItems.map((it) => mapReturnLine((it ?? {}) as RawRecord)),
    refund: mapRefund(raw.refund),
  };
}

export async function listStaffReturns(params: {
  status?: string;
  offset?: number;
} = {}): Promise<ServiceResult<StaffReturnsListing>> {
  const qs = buildQuery({
    status: params.status && params.status !== 'all' ? params.status : undefined,
    offset: params.offset ?? 0,
  });
  const res = await safeRequest<RawRecord>(`/staff/returns${qs}`);
  if (!res.ok) return res;

  const rawItems = Array.isArray(res.data.items) ? res.data.items : [];
  const rawCancellations = Array.isArray(res.data.cancellations)
    ? res.data.cancellations
    : [];

  const cancellations: CancelledOrderRefundItem[] = rawCancellations.map((c: unknown) => {
    const row = (c ?? {}) as RawRecord;
    return {
      orderId: toNumber(row.order_id),
      refund: mapRefund(row.refund),
    };
  });

  return {
    ok: true,
    data: {
      items: rawItems.map((it: unknown) => mapReturn((it ?? {}) as RawRecord)),
      cancellations,
      windowDays:
        res.data.window_days != null ? toNumber(res.data.window_days) : null,
    },
  };
}

export async function getStaffReturnDetail(
  returnId: number
): Promise<ServiceResult<StaffReturnItem>> {
  const res = await safeRequest<RawRecord>(`/staff/returns?return_id=${returnId}`);
  if (!res.ok) return res;
  return { ok: true, data: mapReturn(res.data) };
}

export async function reviewStaffReturn(
  returnId: number,
  status: 'APPROVED' | 'REJECTED',
  rejectionReason?: string
): Promise<ServiceResult<StaffReturnItem>> {
  const body: Record<string, unknown> = { status };
  if (status === 'REJECTED' && rejectionReason?.trim()) {
    body.rejection_reason = rejectionReason.trim();
  }
  const res = await safeRequest<RawRecord>(`/staff/returns/${returnId}/review`, {
    method: 'PATCH',
    body: JSON.stringify(body),
  });
  if (!res.ok) return res;
  return { ok: true, data: mapReturn(res.data) };
}

export async function receiveStaffReturn(
  returnId: number,
  items: Array<{
    order_item_id: number;
    received_qty: number;
    restock_qty: number;
  }>
): Promise<ServiceResult<StaffReturnItem>> {
  const res = await safeRequest<RawRecord>(`/staff/returns/${returnId}/receive`, {
    method: 'PATCH',
    body: JSON.stringify({ items }),
  });
  if (!res.ok) return res;
  return { ok: true, data: mapReturn(res.data) };
}

export async function refundStaffReturn(
  targetId: number,
  options: { cancelled?: boolean; simulateFailure?: boolean } = {}
): Promise<ServiceResult<RefundRecord>> {
  const qs = options.cancelled ? '?cancelled=true' : '';
  const res = await safeRequest<RawRecord>(`/staff/returns/${targetId}/refund${qs}`, {
    method: 'POST',
    body: JSON.stringify({ simulate_failure: Boolean(options.simulateFailure) }),
  });
  if (!res.ok) return res;
  const mapped = mapRefund(res.data);
  if (!mapped) {
    return {
      ok: false,
      error: {
        status: 500,
        code: 'INVALID_RESPONSE',
        message: 'Phản hồi hoàn tiền không hợp lệ.',
      },
    };
  }
  return { ok: true, data: mapped };
}

export async function getRevenueReport(params: {
  dateFrom: string;
  dateTo: string;
  branchId?: number | null;
}): Promise<ServiceResult<ReportRevenueRow[]>> {
  const qs = buildQuery({
    date_from: params.dateFrom,
    date_to: params.dateTo,
    branch_id: params.branchId ?? undefined,
  });
  const res = await safeRequest<unknown>(`/reports/revenue${qs}`);
  if (!res.ok) return res;
  const rows = Array.isArray(res.data) ? res.data : [];
  return {
    ok: true,
    data: rows.map((r: unknown) => {
      const row = (r ?? {}) as RawRecord;
      return {
        branchId: toNumber(row.branch_id),
        branchName: toStringVal(row.branch_name, `Chi nhánh #${toNumber(row.branch_id)}`),
        reportDate: toStringVal(row.report_date),
        netRevenue: toNumber(row.net_revenue),
        refundsPaid: toNumber(row.refunds_paid),
      };
    }),
  };
}

export async function getOrdersReport(params: {
  dateFrom: string;
  dateTo: string;
  branchId?: number | null;
}): Promise<ServiceResult<ReportOrdersRow[]>> {
  const qs = buildQuery({
    date_from: params.dateFrom,
    date_to: params.dateTo,
    branch_id: params.branchId ?? undefined,
  });
  const res = await safeRequest<unknown>(`/reports/orders${qs}`);
  if (!res.ok) return res;
  const rows = Array.isArray(res.data) ? res.data : [];
  return {
    ok: true,
    data: rows.map((r: unknown) => {
      const row = (r ?? {}) as RawRecord;
      return {
        branchId: toNumber(row.branch_id),
        branchName: toStringVal(row.branch_name, `Chi nhánh #${toNumber(row.branch_id)}`),
        reportDate: toStringVal(row.report_date),
        totalOrders: toNumber(row.total_orders),
        averageOrderValue: toNumber(row.average_order_value),
      };
    }),
  };
}

export async function getProductsReport(params: {
  dateFrom: string;
  dateTo: string;
  branchId?: number | null;
  ranking?: 'best' | 'slow';
  limit?: number;
}): Promise<ServiceResult<ReportProductRow[]>> {
  const qs = buildQuery({
    date_from: params.dateFrom,
    date_to: params.dateTo,
    branch_id: params.branchId ?? undefined,
    ranking: params.ranking ?? 'best',
    limit: params.limit ?? 10,
  });
  const res = await safeRequest<unknown>(`/reports/products${qs}`);
  if (!res.ok) return res;
  const rows = Array.isArray(res.data) ? res.data : [];
  return {
    ok: true,
    data: rows.map((r: unknown) => {
      const row = (r ?? {}) as RawRecord;
      return {
        branchId: toNumber(row.branch_id),
        branchName: toStringVal(row.branch_name, `Chi nhánh #${toNumber(row.branch_id)}`),
        productId: toNumber(row.product_id),
        productName: toStringVal(row.product_name, `Sản phẩm #${toNumber(row.product_id)}`),
        unitsSold: toNumber(row.units_sold),
      };
    }),
  };
}

export async function getInventoryReport(params: {
  branchId?: number | null;
  variantId?: number | null;
  limit?: number;
  offset?: number;
}): Promise<ServiceResult<ReportInventoryRow[]>> {
  const qs = buildQuery({
    branch_id: params.branchId ?? undefined,
    variant_id: params.variantId ?? undefined,
    limit: params.limit ?? 20,
    offset: params.offset ?? 0,
  });
  const res = await safeRequest<unknown>(`/reports/inventory${qs}`);
  if (!res.ok) return res;
  const rows = Array.isArray(res.data) ? res.data : [];
  return {
    ok: true,
    data: rows.map((r: unknown) => {
      const row = (r ?? {}) as RawRecord;
      return {
        branchId: toNumber(row.branch_id),
        branchName: toStringVal(row.branch_name, `Chi nhánh #${toNumber(row.branch_id)}`),
        variantId: toNumber(row.variant_id),
        sku: toStringVal(row.sku, `SKU-${toNumber(row.variant_id)}`),
        productName: toStringVal(row.product_name, `Biến thể #${toNumber(row.variant_id)}`),
        onHandQty: toNumber(row.on_hand_qty),
        reservedQty: toNumber(row.reserved_qty),
        availableQty: toNumber(row.available_qty),
        stockStatus: toStringVal(row.stock_status),
      };
    }),
  };
}
