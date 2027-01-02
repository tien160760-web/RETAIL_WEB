// API client cho các màn hình quản trị v2 (nhân viên, chi nhánh, danh mục, NCC, nhập hàng, tồn kho)

import { apiRequest, ApiErrorResult } from '../config/api';
import { UserRole } from '../types/dashboard';
import {
  AdminCategoryItem,
  BranchItem,
  CreateBranchInput,
  CreateCategoryInput,
  CreatePurchaseOrderInput,
  CreatePurchaseReceiptInput,
  CreateStaffInput,
  CreateSupplierInput,
  InventoryLevelItem,
  PaginatedResult,
  PurchaseOrderItem,
  PurchaseOrderLineItem,
  PurchaseOrderStatus,
  PurchaseReceiptItem,
  PurchaseReceiptLineItem,
  StaffMember,
  StockMovementItem,
  SupplierItem,
  UpdateBranchInput,
  UpdateCategoryInput,
  UpdatePurchaseOrderInput,
  UpdateStaffAccessInput,
  UpdateStaffInput,
  UpdateSupplierInput,
  VariantInventoryLookup,
  VariantSearchOption,
} from '../types/adminV2';

export type ServiceResult<T> =
  | { ok: true; data: T }
  | { ok: false; error: ApiErrorResult };

type RawRecord = Record<string, unknown>;

function toNumber(value: unknown, fallback = 0): number {
  const n = Number(value);
  return Number.isFinite(n) ? n : fallback;
}

function toStringVal(value: unknown, fallback = ''): string {
  if (value === null || value === undefined) return fallback;
  return String(value);
}

function toBool(value: unknown, fallback = true): boolean {
  if (typeof value === 'boolean') return value;
  if (value === 'true' || value === 1) return true;
  if (value === 'false' || value === 0) return false;
  return fallback;
}

function buildQuery(params: Record<string, string | number | boolean | undefined | null>): string {
  const qs = new URLSearchParams();
  Object.entries(params).forEach(([key, value]) => {
    if (value !== undefined && value !== null && value !== '') {
      qs.set(key, String(value));
    }
  });
  const str = qs.toString();
  return str ? `?${str}` : '';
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
  const list = Array.isArray(obj.items)
    ? obj.items
    : Array.isArray(obj.data)
      ? obj.data
      : Array.isArray(obj.results)
        ? obj.results
        : [];
  const mapped = list.map((item) => mapper((item ?? {}) as RawRecord));
  return {
    items: mapped,
    total: toNumber(obj.total ?? obj.total_count ?? mapped.length, mapped.length),
    page: Math.max(1, toNumber(obj.page, fallbackPage)),
    pageSize: Math.max(1, toNumber(obj.page_size ?? obj.pageSize, fallbackPageSize)),
  };
}

async function fetchAllPages<T, K>(
  fetchPage: (
    page: number,
    pageSize: number
  ) => Promise<ServiceResult<PaginatedResult<T>>>,
  getKey: (item: T) => K,
  pageSize = 100
): Promise<ServiceResult<T[]>> {
  const first = await fetchPage(1, pageSize);
  if (!first.ok) return first;

  const seen = new Set<K>();
  const merged: T[] = [];
  const appendUnique = (items: T[]) => {
    for (const item of items) {
      const key = getKey(item);
      if (!seen.has(key)) {
        seen.add(key);
        merged.push(item);
      }
    }
  };

  appendUnique(first.data.items);
  const effectiveSize = Math.max(1, first.data.pageSize || pageSize);
  const totalPages = Math.max(1, Math.ceil(first.data.total / effectiveSize));

  for (let page = 2; page <= totalPages; page += 1) {
    const next = await fetchPage(page, effectiveSize);
    if (!next.ok) return next;
    appendUnique(next.data.items);
    if (next.data.items.length === 0) break;
  }

  return { ok: true, data: merged };
}

function networkError(fallbackMessage: string): ApiErrorResult {
  return {
    status: 0,
    code: 'NETWORK_ERROR',
    message: fallbackMessage,
  };
}

async function safeRequest<T>(
  endpoint: string,
  options: RequestInit = {},
  networkFallback = 'Không thể kết nối tới máy chủ Backend. Vui lòng kiểm tra server và thử lại.',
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
    if (!res.ok) {
      return { ok: false, error: res.error };
    }
    return { ok: true, data: res.data };
  } catch {
    return { ok: false, error: networkError(networkFallback) };
  }
}

// Staff & RBAC

function mapStaff(raw: RawRecord): StaffMember {
  const rawRoles = Array.isArray(raw.roles) ? raw.roles : [];
  const roles = rawRoles
    .map((r) => (typeof r === 'string' ? r : (r as RawRecord)?.role_name))
    .filter((r): r is UserRole => typeof r === 'string');

  const rawBranches = Array.isArray(raw.branch_ids)
    ? raw.branch_ids
    : Array.isArray(raw.branches)
      ? raw.branches
      : [];
  const branchIds = rawBranches
    .map((b) => (typeof b === 'number' || typeof b === 'string' ? Number(b) : Number((b as RawRecord)?.branch_id)))
    .filter((n) => Number.isInteger(n) && n > 0);

  const branchNames = Array.isArray(raw.branches)
    ? raw.branches
        .map((b) => toStringVal((b as RawRecord)?.branch_name))
        .filter(Boolean)
    : undefined;

  return {
    userId: toNumber(raw.user_id ?? raw.id),
    username: toStringVal(raw.username),
    email: toStringVal(raw.email),
    fullName: toStringVal(raw.full_name ?? raw.fullName ?? raw.username),
    phone: toStringVal(raw.phone),
    isActive: toBool(raw.is_active ?? raw.isActive, true),
    roles,
    branchIds,
    branchNames,
    createdAt: toStringVal(raw.created_at),
    updatedAt: toStringVal(raw.updated_at),
  };
}

export async function listStaff(params: {
  search?: string;
  isActive?: 'all' | 'active' | 'inactive';
  branchId?: number | null;
  page?: number;
  pageSize?: number;
  silentAuth?: boolean;
}): Promise<ServiceResult<PaginatedResult<StaffMember>>> {
  const page = params.page ?? 1;
  const pageSize = params.pageSize ?? 20;
  const qs = buildQuery({
    search: params.search?.trim(),
    is_active:
      params.isActive === 'active'
        ? true
        : params.isActive === 'inactive'
          ? false
          : undefined,
    branch_id: params.branchId ?? undefined,
    page,
    page_size: pageSize,
  });
  const res = await safeRequest<unknown>(`/staff${qs}`, {}, undefined, Boolean(params.silentAuth));
  if (!res.ok) return res;
  return {
    ok: true,
    data: unwrapPaginated(res.data, mapStaff, page, pageSize),
  };
}

export async function listAllStaff(params: {
  search?: string;
  isActive?: 'all' | 'active' | 'inactive';
  branchId?: number | null;
  silentAuth?: boolean;
} = {}): Promise<ServiceResult<StaffMember[]>> {
  return fetchAllPages(
    (page, pageSize) => listStaff({ ...params, page, pageSize }),
    (item) => item.userId
  );
}

export async function createStaff(
  payload: CreateStaffInput
): Promise<ServiceResult<StaffMember>> {
  const res = await safeRequest<RawRecord>('/staff', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
  if (!res.ok) return res;
  return { ok: true, data: mapStaff(res.data) };
}

export async function updateStaff(
  userId: number,
  payload: UpdateStaffInput
): Promise<ServiceResult<StaffMember>> {
  const res = await safeRequest<RawRecord>(`/staff/${userId}`, {
    method: 'PATCH',
    body: JSON.stringify(payload),
  });
  if (!res.ok) return res;
  return { ok: true, data: mapStaff(res.data) };
}

export async function updateStaffAccess(
  userId: number,
  payload: UpdateStaffAccessInput
): Promise<ServiceResult<StaffMember>> {
  const res = await safeRequest<RawRecord>(`/staff/${userId}/access`, {
    method: 'PUT',
    body: JSON.stringify(payload),
  });
  if (!res.ok) return res;
  return { ok: true, data: mapStaff(res.data) };
}

// Branches

function mapBranch(raw: RawRecord): BranchItem {
  const managerObj = (raw.manager ?? null) as RawRecord | null;
  return {
    branchId: toNumber(raw.branch_id ?? raw.id),
    branchCode: toStringVal(raw.branch_code ?? raw.code),
    branchName: toStringVal(raw.branch_name ?? raw.name),
    address: toStringVal(raw.address),
    phone: toStringVal(raw.phone),
    managerUserId:
      raw.manager_user_id != null
        ? toNumber(raw.manager_user_id)
        : managerObj?.user_id != null
          ? toNumber(managerObj.user_id)
          : null,
    managerName:
      toStringVal(
        raw.manager_name ??
          raw.manager_full_name ??
          managerObj?.full_name ??
          managerObj?.username
      ) || null,
    isActive: toBool(raw.is_active ?? raw.isActive, true),
    createdAt: toStringVal(raw.created_at),
    updatedAt: toStringVal(raw.updated_at),
  };
}

export async function listBranches(params: {
  search?: string;
  isActive?: 'all' | 'active' | 'inactive';
  page?: number;
  pageSize?: number;
  silentAuth?: boolean;
} = {}): Promise<ServiceResult<PaginatedResult<BranchItem>>> {
  const page = params.page ?? 1;
  const pageSize = params.pageSize ?? 20;
  const qs = buildQuery({
    search: params.search?.trim(),
    is_active:
      params.isActive === 'active'
        ? true
        : params.isActive === 'inactive'
          ? false
          : undefined,
    page,
    page_size: pageSize,
  });
  const res = await safeRequest<unknown>(`/branches${qs}`, {}, undefined, Boolean(params.silentAuth));
  if (!res.ok) return res;
  return {
    ok: true,
    data: unwrapPaginated(res.data, mapBranch, page, pageSize),
  };
}

export async function listAllBranches(params: {
  search?: string;
  isActive?: 'all' | 'active' | 'inactive';
  silentAuth?: boolean;
} = {}): Promise<ServiceResult<BranchItem[]>> {
  return fetchAllPages(
    (page, pageSize) => listBranches({ ...params, page, pageSize }),
    (item) => item.branchId
  );
}

export async function listProcurementBranches(params: {
  q?: string;
  page?: number;
  pageSize?: number;
  silentAuth?: boolean;
} = {}): Promise<ServiceResult<PaginatedResult<BranchItem>>> {
  const page = params.page ?? 1;
  const pageSize = params.pageSize ?? 100;
  const qs = buildQuery({
    q: params.q?.trim(),
    page,
    page_size: pageSize,
  });
  const res = await safeRequest<unknown>(
    `/procurement/branches${qs}`,
    {},
    undefined,
    Boolean(params.silentAuth)
  );
  if (!res.ok) return res;
  return {
    ok: true,
    data: unwrapPaginated(res.data, mapBranch, page, pageSize),
  };
}

export async function listAllProcurementBranches(params: {
  q?: string;
  silentAuth?: boolean;
} = {}): Promise<ServiceResult<BranchItem[]>> {
  return fetchAllPages(
    (page, pageSize) => listProcurementBranches({ ...params, page, pageSize }),
    (item) => item.branchId
  );
}

export async function getBranchById(
  branchId: number
): Promise<ServiceResult<BranchItem>> {
  const res = await safeRequest<RawRecord>(`/branches/${branchId}`);
  if (!res.ok) return res;
  return { ok: true, data: mapBranch(res.data) };
}

export async function createBranch(
  payload: CreateBranchInput
): Promise<ServiceResult<BranchItem>> {
  const res = await safeRequest<RawRecord>('/branches', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
  if (!res.ok) return res;
  return { ok: true, data: mapBranch(res.data) };
}

export async function updateBranch(
  branchId: number,
  payload: UpdateBranchInput
): Promise<ServiceResult<BranchItem>> {
  const res = await safeRequest<RawRecord>(`/branches/${branchId}`, {
    method: 'PATCH',
    body: JSON.stringify(payload),
  });
  if (!res.ok) return res;
  return { ok: true, data: mapBranch(res.data) };
}

// Suppliers

function mapSupplier(raw: RawRecord): SupplierItem {
  return {
    supplierId: toNumber(raw.supplier_id ?? raw.id),
    supplierCode: toStringVal(raw.supplier_code ?? raw.code),
    supplierName: toStringVal(raw.supplier_name ?? raw.name),
    contactName: toStringVal(raw.contact_name),
    email: toStringVal(raw.email),
    phone: toStringVal(raw.phone),
    address: toStringVal(raw.address),
    isActive: toBool(raw.is_active ?? raw.isActive, true),
    createdAt: toStringVal(raw.created_at),
    updatedAt: toStringVal(raw.updated_at),
  };
}

export async function listSuppliers(params: {
  q?: string;
  isActive?: 'all' | 'active' | 'inactive';
  page?: number;
  pageSize?: number;
  silentAuth?: boolean;
} = {}): Promise<ServiceResult<PaginatedResult<SupplierItem>>> {
  const page = params.page ?? 1;
  const pageSize = params.pageSize ?? 20;
  const qs = buildQuery({
    q: params.q?.trim(),
    is_active:
      params.isActive === 'active'
        ? true
        : params.isActive === 'inactive'
          ? false
          : undefined,
    page,
    page_size: pageSize,
  });
  const res = await safeRequest<unknown>(`/suppliers${qs}`, {}, undefined, Boolean(params.silentAuth));
  if (!res.ok) return res;
  return {
    ok: true,
    data: unwrapPaginated(res.data, mapSupplier, page, pageSize),
  };
}

export async function listAllSuppliers(params: {
  q?: string;
  isActive?: 'all' | 'active' | 'inactive';
  silentAuth?: boolean;
} = {}): Promise<ServiceResult<SupplierItem[]>> {
  return fetchAllPages(
    (page, pageSize) => listSuppliers({ ...params, page, pageSize }),
    (item) => item.supplierId
  );
}

export async function getSupplierById(
  supplierId: number
): Promise<ServiceResult<SupplierItem>> {
  const res = await safeRequest<RawRecord>(`/suppliers/${supplierId}`);
  if (!res.ok) return res;
  return { ok: true, data: mapSupplier(res.data) };
}

export async function createSupplier(
  payload: CreateSupplierInput
): Promise<ServiceResult<SupplierItem>> {
  const res = await safeRequest<RawRecord>('/suppliers', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
  if (!res.ok) return res;
  return { ok: true, data: mapSupplier(res.data) };
}

export async function updateSupplier(
  supplierId: number,
  payload: UpdateSupplierInput
): Promise<ServiceResult<SupplierItem>> {
  const res = await safeRequest<RawRecord>(`/suppliers/${supplierId}`, {
    method: 'PATCH',
    body: JSON.stringify(payload),
  });
  if (!res.ok) return res;
  return { ok: true, data: mapSupplier(res.data) };
}

// Purchase Orders

function mapPoLine(raw: RawRecord): PurchaseOrderLineItem {
  const variant = (raw.variant ?? null) as RawRecord | null;
  const orderedQty = toNumber(raw.ordered_qty ?? raw.quantity);
  const unitCost = toNumber(raw.unit_cost);
  return {
    poItemId: toNumber(raw.po_item_id ?? raw.id),
    variantId: toNumber(raw.variant_id ?? variant?.variant_id),
    sku: toStringVal(raw.sku ?? variant?.sku),
    productName: toStringVal(
      raw.product_name ?? variant?.product_name ?? `Biến thể #${toNumber(raw.variant_id)}`
    ),
    color: toStringVal(raw.color ?? variant?.color),
    size: toStringVal(raw.size ?? variant?.size),
    orderedQty,
    receivedQty: toNumber(raw.received_qty),
    unitCost,
    lineTotal: toNumber(raw.line_total, orderedQty * unitCost),
  };
}

function mapPurchaseOrder(raw: RawRecord): PurchaseOrderItem {
  const supplier = (raw.supplier ?? null) as RawRecord | null;
  const branch = (raw.branch ?? null) as RawRecord | null;
  const creator = (raw.creator ?? raw.created_by_user ?? null) as RawRecord | null;
  const rawItems = Array.isArray(raw.items) ? raw.items : [];
  const items = rawItems.map((it) => mapPoLine((it ?? {}) as RawRecord));
  const computedTotal = items.reduce((sum, it) => sum + it.lineTotal, 0);

  return {
    poId: toNumber(raw.po_id ?? raw.id),
    poNumber: toStringVal(raw.po_number, `PO-${toNumber(raw.po_id ?? raw.id)}`),
    supplierId: toNumber(raw.supplier_id ?? supplier?.supplier_id),
    supplierName: toStringVal(
      raw.supplier_name ?? supplier?.supplier_name,
      `NCC #${toNumber(raw.supplier_id)}`
    ),
    supplierCode: toStringVal(raw.supplier_code ?? supplier?.supplier_code) || undefined,
    branchId: toNumber(raw.branch_id ?? branch?.branch_id),
    branchName: toStringVal(
      raw.branch_name ?? branch?.branch_name,
      `Chi nhánh #${toNumber(raw.branch_id)}`
    ),
    branchCode: toStringVal(raw.branch_code ?? branch?.branch_code) || undefined,
    createdBy: raw.created_by != null ? toNumber(raw.created_by) : null,
    createdByName:
      toStringVal(raw.created_by_name ?? creator?.full_name ?? creator?.username) ||
      undefined,
    expectedDeliveryDate: toStringVal(raw.expected_delivery_date),
    totalAmount: toNumber(raw.total_amount, computedTotal),
    status: (toStringVal(raw.status, 'PENDING_RECEIPT') as PurchaseOrderStatus),
    note: toStringVal(raw.note),
    items,
    createdAt: toStringVal(raw.created_at),
    updatedAt: toStringVal(raw.updated_at),
  };
}

export async function listPurchaseOrders(params: {
  q?: string;
  status?: string;
  branchId?: number | null;
  supplierId?: number | null;
  page?: number;
  pageSize?: number;
} = {}): Promise<ServiceResult<PaginatedResult<PurchaseOrderItem>>> {
  const page = params.page ?? 1;
  const pageSize = params.pageSize ?? 10;
  const qs = buildQuery({
    q: params.q?.trim(),
    status: params.status && params.status !== 'all' ? params.status : undefined,
    branch_id: params.branchId ?? undefined,
    supplier_id: params.supplierId ?? undefined,
    page,
    page_size: pageSize,
  });
  const res = await safeRequest<unknown>(`/purchase-orders${qs}`);
  if (!res.ok) return res;
  return {
    ok: true,
    data: unwrapPaginated(res.data, mapPurchaseOrder, page, pageSize),
  };
}

export async function getPurchaseOrderById(
  poId: number
): Promise<ServiceResult<PurchaseOrderItem>> {
  const res = await safeRequest<RawRecord>(`/purchase-orders/${poId}`);
  if (!res.ok) return res;
  return { ok: true, data: mapPurchaseOrder(res.data) };
}

export async function createPurchaseOrder(
  payload: CreatePurchaseOrderInput
): Promise<ServiceResult<PurchaseOrderItem>> {
  const res = await safeRequest<RawRecord>('/purchase-orders', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
  if (!res.ok) return res;
  return { ok: true, data: mapPurchaseOrder(res.data) };
}

export async function updatePurchaseOrder(
  poId: number,
  payload: UpdatePurchaseOrderInput
): Promise<ServiceResult<PurchaseOrderItem>> {
  const res = await safeRequest<RawRecord>(`/purchase-orders/${poId}`, {
    method: 'PATCH',
    body: JSON.stringify(payload),
  });
  if (!res.ok) return res;
  return { ok: true, data: mapPurchaseOrder(res.data) };
}

export async function confirmPurchaseOrder(
  poId: number
): Promise<ServiceResult<PurchaseOrderItem>> {
  const res = await safeRequest<RawRecord>(`/purchase-orders/${poId}/confirm`, {
    method: 'POST',
  });
  if (!res.ok) return res;
  return { ok: true, data: mapPurchaseOrder(res.data) };
}

export async function cancelPurchaseOrder(
  poId: number,
  reason?: string
): Promise<ServiceResult<PurchaseOrderItem>> {
  const res = await safeRequest<RawRecord>(`/purchase-orders/${poId}/cancel`, {
    method: 'POST',
    body: JSON.stringify(reason ? { reason } : {}),
  });
  if (!res.ok) return res;
  return { ok: true, data: mapPurchaseOrder(res.data) };
}

// Purchase Receipts

function mapReceiptLine(raw: RawRecord): PurchaseReceiptLineItem {
  const variant = (raw.variant ?? null) as RawRecord | null;
  const qty = toNumber(raw.received_qty);
  const cost = toNumber(raw.unit_cost);
  return {
    receiptItemId: toNumber(raw.receipt_item_id ?? raw.id),
    poItemId: toNumber(raw.po_item_id),
    variantId: toNumber(raw.variant_id ?? variant?.variant_id),
    sku: toStringVal(raw.sku ?? variant?.sku),
    productName: toStringVal(
      raw.product_name ?? variant?.product_name ?? `Biến thể #${toNumber(raw.variant_id)}`
    ),
    color: toStringVal(raw.color ?? variant?.color),
    size: toStringVal(raw.size ?? variant?.size),
    receivedQty: qty,
    unitCost: cost,
    lineTotal: toNumber(raw.line_total, qty * cost),
  };
}

function mapPurchaseReceipt(raw: RawRecord): PurchaseReceiptItem {
  const po = (raw.purchase_order ?? null) as RawRecord | null;
  const branch = (raw.branch ?? null) as RawRecord | null;
  const receiver = (raw.receiver ?? raw.received_by_user ?? null) as RawRecord | null;
  const rawItems = Array.isArray(raw.items) ? raw.items : [];
  const items = rawItems.map((it) => mapReceiptLine((it ?? {}) as RawRecord));
  const totalReceivedQty = items.reduce((sum, it) => sum + it.receivedQty, 0);
  const totalAmount = items.reduce((sum, it) => sum + it.lineTotal, 0);

  return {
    receiptId: toNumber(raw.receipt_id ?? raw.id),
    receiptNumber: toStringVal(
      raw.receipt_number,
      `GRN-${toNumber(raw.receipt_id ?? raw.id)}`
    ),
    poId: toNumber(raw.po_id ?? po?.po_id),
    poNumber: toStringVal(raw.po_number ?? po?.po_number, `PO-${toNumber(raw.po_id)}`),
    branchId: toNumber(raw.branch_id ?? branch?.branch_id),
    branchName: toStringVal(
      raw.branch_name ?? branch?.branch_name,
      `Chi nhánh #${toNumber(raw.branch_id)}`
    ),
    supplierName: toStringVal(raw.supplier_name ?? po?.supplier_name) || undefined,
    receivedBy: raw.received_by != null ? toNumber(raw.received_by) : null,
    receivedByName:
      toStringVal(raw.received_by_name ?? receiver?.full_name ?? receiver?.username) ||
      undefined,
    receivedAt: toStringVal(raw.received_at ?? raw.created_at),
    note: toStringVal(raw.note),
    items,
    totalReceivedQty: toNumber(raw.total_received_qty, totalReceivedQty),
    totalAmount: toNumber(raw.total_amount, totalAmount),
  };
}

export async function listPurchaseReceipts(params: {
  poId?: number | null;
  branchId?: number | null;
  q?: string;
  page?: number;
  pageSize?: number;
} = {}): Promise<ServiceResult<PaginatedResult<PurchaseReceiptItem>>> {
  const page = params.page ?? 1;
  const pageSize = params.pageSize ?? 10;
  const qs = buildQuery({
    po_id: params.poId ?? undefined,
    branch_id: params.branchId ?? undefined,
    q: params.q?.trim(),
    page,
    page_size: pageSize,
  });
  const res = await safeRequest<unknown>(`/purchase-receipts${qs}`);
  if (!res.ok) return res;
  return {
    ok: true,
    data: unwrapPaginated(res.data, mapPurchaseReceipt, page, pageSize),
  };
}

export async function getPurchaseReceiptById(
  receiptId: number
): Promise<ServiceResult<PurchaseReceiptItem>> {
  const res = await safeRequest<RawRecord>(`/purchase-receipts/${receiptId}`);
  if (!res.ok) return res;
  return { ok: true, data: mapPurchaseReceipt(res.data) };
}

export async function createPurchaseReceipt(
  payload: CreatePurchaseReceiptInput,
  idempotencyKey: string
): Promise<ServiceResult<PurchaseReceiptItem>> {
  const res = await safeRequest<RawRecord>(
    `/purchase-orders/${payload.po_id}/receipts`,
    {
      method: 'POST',
      headers: {
        'Idempotency-Key': idempotencyKey,
      },
      body: JSON.stringify({
        note: payload.note,
        items: payload.items.map((it) => ({
          po_item_id: it.po_item_id,
          variant_id: it.variant_id,
          received_qty: it.received_qty,
        })),
      }),
    }
  );
  if (!res.ok) return res;
  return { ok: true, data: mapPurchaseReceipt(res.data) };
}

// Inventory & Stock Movements

function mapInventoryLevel(raw: RawRecord): InventoryLevelItem {
  const variant = (raw.variant ?? null) as RawRecord | null;
  const branch = (raw.branch ?? null) as RawRecord | null;
  const onHandQty = toNumber(raw.on_hand_qty ?? raw.on_hand);
  const reservedQty = toNumber(raw.reserved_qty ?? raw.reserved);
  const availableQty =
    raw.available_qty !== undefined
      ? toNumber(raw.available_qty)
      : Math.max(0, onHandQty - reservedQty);

  return {
    inventoryId: toNumber(raw.inventory_id ?? raw.id),
    branchId: toNumber(raw.branch_id ?? branch?.branch_id),
    branchCode: toStringVal(raw.branch_code ?? branch?.branch_code) || undefined,
    branchName: toStringVal(
      raw.branch_name ?? branch?.branch_name,
      `Chi nhánh #${toNumber(raw.branch_id)}`
    ),
    variantId: toNumber(raw.variant_id ?? variant?.variant_id),
    productId:
      raw.product_id != null
        ? toNumber(raw.product_id)
        : variant?.product_id != null
          ? toNumber(variant.product_id)
          : undefined,
    productName: toStringVal(
      raw.product_name ?? variant?.product_name,
      `Biến thể #${toNumber(raw.variant_id)}`
    ),
    sku: toStringVal(raw.sku ?? variant?.sku),
    color: toStringVal(raw.color ?? variant?.color),
    size: toStringVal(raw.size ?? variant?.size),
    price: raw.price != null ? toNumber(raw.price) : undefined,
    onHandQty,
    reservedQty,
    availableQty,
    reorderLevel: toNumber(raw.reorder_level, 5),
    updatedAt: toStringVal(raw.updated_at),
  };
}

function mapStockMovement(raw: RawRecord): StockMovementItem {
  const variant = (raw.variant ?? null) as RawRecord | null;
  const branch = (raw.branch ?? null) as RawRecord | null;
  const actor = (raw.creator ?? raw.created_by_user ?? null) as RawRecord | null;
  return {
    movementId: toNumber(raw.movement_id ?? raw.id),
    branchId: toNumber(raw.branch_id ?? branch?.branch_id),
    branchName: toStringVal(
      raw.branch_name ?? branch?.branch_name,
      `Chi nhánh #${toNumber(raw.branch_id)}`
    ),
    variantId: toNumber(raw.variant_id ?? variant?.variant_id),
    sku: toStringVal(raw.sku ?? variant?.sku),
    productName: toStringVal(
      raw.product_name ?? variant?.product_name,
      `Biến thể #${toNumber(raw.variant_id)}`
    ),
    color: toStringVal(raw.color ?? variant?.color),
    size: toStringVal(raw.size ?? variant?.size),
    movementType: toStringVal(raw.movement_type),
    referenceType: toStringVal(raw.reference_type),
    referenceId: toNumber(raw.reference_id),
    referenceCode: toStringVal(raw.reference_code) || undefined,
    qtyChange: toNumber(raw.qty_change),
    balanceAfter: toNumber(raw.balance_after),
    createdBy: raw.created_by != null ? toNumber(raw.created_by) : null,
    createdByName:
      toStringVal(raw.created_by_name ?? actor?.full_name ?? actor?.username) ||
      undefined,
    createdAt: toStringVal(raw.created_at),
  };
}

export async function listInventory(params: {
  branchId?: number | null;
  q?: string;
  stockStatus?: 'all' | 'in_stock' | 'low_stock' | 'out_of_stock';
  page?: number;
  pageSize?: number;
} = {}): Promise<ServiceResult<PaginatedResult<InventoryLevelItem>>> {
  const page = params.page ?? 1;
  const pageSize = params.pageSize ?? 15;
  const qs = buildQuery({
    branch_id: params.branchId ?? undefined,
    q: params.q?.trim(),
    stock_status:
      params.stockStatus && params.stockStatus !== 'all'
        ? params.stockStatus
        : undefined,
    page,
    page_size: pageSize,
  });
  const res = await safeRequest<unknown>(`/inventory${qs}`);
  if (!res.ok) return res;
  return {
    ok: true,
    data: unwrapPaginated(res.data, mapInventoryLevel, page, pageSize),
  };
}

export async function listAllInventory(params: {
  branchId?: number | null;
  q?: string;
  stockStatus?: 'all' | 'in_stock' | 'low_stock' | 'out_of_stock';
} = {}): Promise<ServiceResult<InventoryLevelItem[]>> {
  return fetchAllPages(
    (page, pageSize) =>
      listInventory({
        branchId: params.branchId,
        q: params.q,
        stockStatus: params.stockStatus,
        page,
        pageSize,
      }),
    (item) => `${item.branchId}:${item.variantId}`,
    100
  );
}

export async function getVariantInventory(
  variantId: number
): Promise<ServiceResult<VariantInventoryLookup>> {
  const res = await safeRequest<unknown>(`/inventory/variants/${variantId}`);
  if (!res.ok) return res;

  if (Array.isArray(res.data)) {
    const branches = res.data.map((item) => mapInventoryLevel((item ?? {}) as RawRecord));
    const first = branches[0];
    return {
      ok: true,
      data: {
        variantId,
        sku: first?.sku ?? '',
        productName: first?.productName ?? `Biến thể #${variantId}`,
        color: first?.color ?? '',
        size: first?.size ?? '',
        totalOnHand: branches.reduce((s, b) => s + b.onHandQty, 0),
        totalReserved: branches.reduce((s, b) => s + b.reservedQty, 0),
        totalAvailable: branches.reduce((s, b) => s + b.availableQty, 0),
        branches,
      },
    };
  }

  const obj = (res.data ?? {}) as RawRecord;
  const rawBranches = Array.isArray(obj.branches)
    ? obj.branches
    : Array.isArray(obj.items)
      ? obj.items
      : [];
  const branches = rawBranches.map((item) => mapInventoryLevel((item ?? {}) as RawRecord));
  const first = branches[0];
  return {
    ok: true,
    data: {
      variantId: toNumber(obj.variant_id, variantId),
      sku: toStringVal(obj.sku ?? first?.sku),
      productName: toStringVal(
        obj.product_name ?? first?.productName,
        `Biến thể #${variantId}`
      ),
      color: toStringVal(obj.color ?? first?.color),
      size: toStringVal(obj.size ?? first?.size),
      totalOnHand: toNumber(
        obj.total_on_hand,
        branches.reduce((s, b) => s + b.onHandQty, 0)
      ),
      totalReserved: toNumber(
        obj.total_reserved,
        branches.reduce((s, b) => s + b.reservedQty, 0)
      ),
      totalAvailable: toNumber(
        obj.total_available,
        branches.reduce((s, b) => s + b.availableQty, 0)
      ),
      branches,
    },
  };
}

export async function listStockMovements(params: {
  branchId?: number | null;
  variantId?: number | null;
  movementType?: string;
  q?: string;
  dateFrom?: string;
  dateTo?: string;
  page?: number;
  pageSize?: number;
} = {}): Promise<ServiceResult<PaginatedResult<StockMovementItem>>> {
  const page = params.page ?? 1;
  const pageSize = params.pageSize ?? 15;
  const qs = buildQuery({
    branch_id: params.branchId ?? undefined,
    variant_id: params.variantId ?? undefined,
    movement_type:
      params.movementType && params.movementType !== 'all'
        ? params.movementType
        : undefined,
    q: params.q?.trim(),
    date_from: params.dateFrom || undefined,
    date_to: params.dateTo || undefined,
    page,
    page_size: pageSize,
  });
  const res = await safeRequest<unknown>(`/inventory/movements${qs}`);
  if (!res.ok) return res;
  return {
    ok: true,
    data: unwrapPaginated(res.data, mapStockMovement, page, pageSize),
  };
}

// Product variant search by SKU / name

export async function searchVariantsForProcurement(
  query: string,
  isAdmin = false
): Promise<ServiceResult<VariantSearchOption[]>> {
  const endpointBase = isAdmin ? '/admin/products' : '/products';
  const fetchProductPage = async (page: number, pageSize: number) => {
    const qs = buildQuery({
      q: query.trim() || undefined,
      page,
      page_size: pageSize,
    });
    return safeRequest<RawRecord>(`${endpointBase}${qs}`);
  };

  const first = await fetchProductPage(1, 100);
  if (!first.ok) return first;

  const products: RawRecord[] = Array.isArray(first.data?.items)
    ? (first.data.items as RawRecord[])
    : [];
  const total = toNumber(first.data?.total ?? first.data?.total_count, products.length);
  const effectiveSize = Math.max(
    1,
    toNumber(first.data?.page_size ?? first.data?.pageSize, 100)
  );
  const totalPages = Math.max(1, Math.ceil(total / effectiveSize));

  for (let p = 2; p <= totalPages; p += 1) {
    const next = await fetchProductPage(p, effectiveSize);
    if (!next.ok) return next;
    const nextItems = Array.isArray(next.data?.items)
      ? (next.data.items as RawRecord[])
      : [];
    if (nextItems.length === 0) break;
    products.push(...nextItems);
  }

  const seenVariants = new Set<number>();
  const options: VariantSearchOption[] = [];
  const normQ = query.trim().toLowerCase();
  for (const prod of products) {
    const productId = toNumber(prod.product_id);
    const productName = toStringVal(prod.product_name);
    const variants = Array.isArray(prod.variants) ? (prod.variants as RawRecord[]) : [];
    for (const v of variants) {
      const variantId = toNumber(v.variant_id);
      if (seenVariants.has(variantId)) continue;
      seenVariants.add(variantId);
      const costPrice =
        typeof v.cost_price === 'number' || typeof v.cost_price === 'string'
          ? toNumber(v.cost_price)
          : 0;
      options.push({
        variantId,
        productId,
        productName,
        sku: toStringVal(v.sku),
        color: toStringVal(v.color),
        size: toStringVal(v.size),
        price: toNumber(v.price),
        costPrice: costPrice > 0 ? costPrice : null,
        isActive: toBool(v.is_active, true),
      });
    }
  }

  if (normQ) {
    options.sort((a, b) => {
      const aExact = a.sku.toLowerCase() === normQ ? 0 : a.sku.toLowerCase().includes(normQ) ? 1 : 2;
      const bExact = b.sku.toLowerCase() === normQ ? 0 : b.sku.toLowerCase().includes(normQ) ? 1 : 2;
      return aExact - bExact;
    });
  }

  return { ok: true, data: options };
}

// Categories

function mapAdminCategory(raw: RawRecord): AdminCategoryItem {
  return {
    categoryId: toNumber(raw.category_id ?? raw.id),
    parentId: raw.parent_id != null ? toNumber(raw.parent_id) : null,
    categoryName: toStringVal(raw.category_name ?? raw.name),
    slug: toStringVal(raw.slug),
    description: toStringVal(raw.description),
    isActive: toBool(raw.is_active ?? raw.isActive, true),
    productCount: raw.product_count != null ? toNumber(raw.product_count) : undefined,
    createdAt: toStringVal(raw.created_at),
  };
}

export async function listAdminCategories(): Promise<ServiceResult<AdminCategoryItem[]>> {
  const res = await safeRequest<unknown>('/admin/categories');
  if (!res.ok) return res;
  const list = Array.isArray(res.data)
    ? res.data
    : Array.isArray((res.data as RawRecord)?.items)
      ? ((res.data as RawRecord).items as unknown[])
      : [];
  return {
    ok: true,
    data: list.map((item) => mapAdminCategory((item ?? {}) as RawRecord)),
  };
}

export async function createAdminCategory(
  payload: CreateCategoryInput
): Promise<ServiceResult<AdminCategoryItem>> {
  const res = await safeRequest<RawRecord>('/admin/categories', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
  if (!res.ok) return res;
  return { ok: true, data: mapAdminCategory(res.data) };
}

export async function updateAdminCategory(
  categoryId: number,
  payload: UpdateCategoryInput
): Promise<ServiceResult<AdminCategoryItem>> {
  const res = await safeRequest<RawRecord>(`/admin/categories/${categoryId}`, {
    method: 'PATCH',
    body: JSON.stringify(payload),
  });
  if (!res.ok) return res;
  return { ok: true, data: mapAdminCategory(res.data) };
}
