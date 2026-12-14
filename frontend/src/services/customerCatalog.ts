
import { apiRequest } from '../config/api';
import type {
  CatalogProduct,
  ProductVariantItem,
} from '../types/dashboard';

type RecordData = Record<string, unknown>;

export const CUSTOMER_DEFAULT_PAGE_SIZE = 20;
export const CUSTOMER_SEARCH_MAX_LENGTH = 255;

export type CustomerProductSort = 'newest' | 'price_asc' | 'price_desc';

export function normalizeCustomerProductSort(
  value: string | null | undefined
): CustomerProductSort {
  if (value === 'price_asc' || value === 'price_desc') {
    return value;
  }
  return 'newest';
}

const CATALOG_SYNC_CHANNEL = 'retail_customer_catalog_sync';
const CATALOG_SYNC_STORAGE_KEY = 'retail_customer_catalog_sync_event';

export interface CustomerCategory {
  id: string;
  name: string;
  parentId: string | null;
  isActive: boolean;
}

export interface CustomerProductPage {
  items: CatalogProduct[];
  total: number;
  page: number;
  pageSize: number;
  totalPages: number;
}

export interface FetchCustomerProductsParams {
  page?: number;
  pageSize?: number;
  categoryId?: string | null;
  q?: string | null;
  sort?: CustomerProductSort;
}

export interface CatalogSyncPayload {
  type: 'product_updated' | 'product_visibility_changed' | 'product_created';
  productId?: string;
  isActive?: boolean;
  timestamp: number;
}

export type CustomerErrorKind = 'not_found' | 'network' | 'server' | 'api';

export interface CustomerErrorInfo {
  kind: CustomerErrorKind;
  status: number | null;
  code: string;
  message: string;
}

export class CustomerApiError extends Error {
  status: number;
  code: string;

  constructor(status: number, code: string, message: string) {
    super(message);
    this.name = 'CustomerApiError';
    this.status = status;
    this.code = code;
  }
}

export function isNotFoundError(error: unknown): boolean {
  return (
    error instanceof CustomerApiError &&
    (error.status === 404 || error.code === 'PRODUCT_NOT_FOUND')
  );
}

export function classifyCustomerError(error: unknown): CustomerErrorInfo {
  if (error instanceof CustomerApiError) {
    if (error.status === 404 || error.code === 'PRODUCT_NOT_FOUND') {
      return {
        kind: 'not_found',
        status: 404,
        code: error.code,
        message: error.message || 'Không tìm thấy sản phẩm.',
      };
    }

    if (error.status === 503) {
      return {
        kind: 'server',
        status: 503,
        code: error.code,
        message:
          'Dịch vụ Backend hiện tạm thời không khả dụng (503). Vui lòng thử lại sau.',
      };
    }

    if (error.status >= 500) {
      return {
        kind: 'server',
        status: error.status,
        code: error.code,
        message: `Máy chủ Backend đang gặp lỗi (${error.status}) hoặc không phản hồi. Vui lòng thử lại sau.`,
      };
    }

    return {
      kind: 'api',
      status: error.status,
      code: error.code,
      message: error.message || `Yêu cầu API thất bại (Mã lỗi ${error.status}).`,
    };
  }

  return {
    kind: 'network',
    status: null,
    code: 'NETWORK_ERROR',
    message:
      'Không thể kết nối tới máy chủ Backend API. Vui lòng kiểm tra kết nối mạng hoặc trạng thái máy chủ rồi thử lại.',
  };
}

export function notifyCatalogChanged(
  payload: Omit<CatalogSyncPayload, 'timestamp'>
): void {
  if (typeof window === 'undefined') return;

  const event: CatalogSyncPayload = {
    ...payload,
    timestamp: Date.now(),
  };

  try {
    if (typeof BroadcastChannel !== 'undefined') {
      const channel = new BroadcastChannel(CATALOG_SYNC_CHANNEL);
      channel.postMessage(event);
      channel.close();
    }
  } catch {
    // ignore BroadcastChannel failures
  }

  try {
    window.localStorage.setItem(CATALOG_SYNC_STORAGE_KEY, JSON.stringify(event));
  } catch {
    // ignore storage failures
  }
}

export function subscribeCatalogChanged(
  listener: (payload: CatalogSyncPayload) => void
): () => void {
  if (typeof window === 'undefined') return () => {};

  let lastTimestamp = 0;
  const emit = (raw: unknown) => {
    const data = asRecord(raw);
    const ts = asNumber(data.timestamp, 0);
    if (!ts || ts <= lastTimestamp) return;
    lastTimestamp = ts;

    const type = data.type;
    if (
      type !== 'product_updated' &&
      type !== 'product_visibility_changed' &&
      type !== 'product_created'
    ) {
      return;
    }

    listener({
      type,
      productId:
        data.productId !== undefined && data.productId !== null
          ? String(data.productId)
          : undefined,
      isActive:
        typeof data.isActive === 'boolean' ? data.isActive : undefined,
      timestamp: ts,
    });
  };

  let channel: BroadcastChannel | null = null;
  try {
    if (typeof BroadcastChannel !== 'undefined') {
      channel = new BroadcastChannel(CATALOG_SYNC_CHANNEL);
      channel.onmessage = (event) => emit(event.data);
    }
  } catch {
    channel = null;
  }

  const handleStorage = (event: StorageEvent) => {
    if (event.key !== CATALOG_SYNC_STORAGE_KEY || !event.newValue) return;
    try {
      emit(JSON.parse(event.newValue));
    } catch {
      // ignore invalid JSON
    }
  };

  window.addEventListener('storage', handleStorage);

  return () => {
    window.removeEventListener('storage', handleStorage);
    if (channel) {
      channel.close();
    }
  };
}

function asRecord(value: unknown): RecordData {
  return value && typeof value === 'object'
    ? (value as RecordData)
    : {};
}

function asText(value: unknown, fallback = ''): string {
  return typeof value === 'string' && value.trim()
    ? value.trim()
    : fallback;
}

function asNumber(value: unknown, fallback = 0): number {
  const result = typeof value === 'number' ? value : Number(value);
  return Number.isFinite(result) ? result : fallback;
}

function readArray(payload: unknown): unknown[] {
  if (Array.isArray(payload)) return payload;

  const record = asRecord(payload);

  for (const key of ['items', 'products', 'results', 'data']) {
    const candidate = record[key];

    if (Array.isArray(candidate)) return candidate;

    if (candidate && typeof candidate === 'object') {
      const nested = asRecord(candidate);

      for (const nestedKey of ['items', 'products', 'results']) {
        if (Array.isArray(nested[nestedKey])) {
          return nested[nestedKey] as unknown[];
        }
      }
    }
  }

  return [];
}

function imageUrl(value: unknown): string {
  if (typeof value === 'string') return value;

  const image = asRecord(value);
  return asText(image.image_url ?? image.url);
}

function normalizeVariant(
  value: unknown,
  index: number,
  fallbackPrice: number
): ProductVariantItem {
  const row = asRecord(value);
  const rawImages = Array.isArray(row.images) ? row.images : [];

  const primaryImage =
    rawImages.find((item) => asRecord(item).is_primary === true) ??
    rawImages[0];

  const stockValue =
    row.stock ??
    row.available_stock ??
    row.available_qty ??
    row.quantity_available;

  const variantIdRaw = row.variant_id ?? row.id;
  const variantIdNum = Number(variantIdRaw);

  return {
    id: String(variantIdRaw ?? `variant-${index + 1}`),
    ...(Number.isInteger(variantIdNum) && variantIdNum >= 1
      ? { variantId: variantIdNum }
      : {}),
    sku: asText(row.sku, `SKU-${index + 1}`),
    color: asText(row.color, 'Mặc định'),
    size: asText(row.size, 'Free size'),
    price: asNumber(row.price, fallbackPrice),
    isActive: (row.is_active ?? row.isActive) !== false,
    imageUrl: imageUrl(primaryImage) || undefined,
    ...(stockValue !== undefined && stockValue !== null
      ? { stock: asNumber(stockValue) }
      : {}),
  };
}

export function normalizeCustomerProduct(
  value: unknown
): CatalogProduct | null {
  const row = asRecord(value);

  const id = row.product_id ?? row.id;
  const name = row.product_name ?? row.name;

  if (id === undefined || id === null || !asText(name)) {
    return null;
  }

  const imagesRaw = Array.isArray(row.images) ? row.images : [];

  const images = imagesRaw
    .map(imageUrl)
    .filter(Boolean);

  const primaryImage =
    imagesRaw.find(
      (item) => asRecord(item).is_primary === true
    );

  const variantsRaw = Array.isArray(row.variants)
    ? row.variants
    : [];

  const provisionalPrice = asNumber(
    row.base_price ?? row.basePrice,
    0
  );

  const variants = variantsRaw.map((variant, index) =>
    normalizeVariant(variant, index, provisionalPrice)
  );

  const basePrice = asNumber(
    row.base_price ?? row.basePrice,
    variants[0]?.price ?? 0
  );

  const hasDisplayPriceField =
    Object.prototype.hasOwnProperty.call(row, 'display_price') ||
    Object.prototype.hasOwnProperty.call(row, 'displayPrice');
  const rawDisplayPrice = row.display_price ?? row.displayPrice;

  let displayPrice: number | null;
  if (hasDisplayPriceField) {
    if (
      rawDisplayPrice === null ||
      rawDisplayPrice === undefined ||
      rawDisplayPrice === ''
    ) {
      displayPrice = null;
    } else {
      const parsed = Number(rawDisplayPrice);
      displayPrice = Number.isFinite(parsed) ? parsed : null;
    }
  } else {
    const activeVariantPrices = variants
      .filter((variant) => variant.isActive !== false && variant.price > 0)
      .map((variant) => variant.price);
    displayPrice =
      activeVariantPrices.length > 0 ? Math.min(...activeVariantPrices) : null;
  }

  const variantCount = asNumber(
    row.variant_count ?? row.variantCount,
    variants.length
  );

  const activeValue = row.is_active ?? row.isActive;

  return {
    id: String(id),
    name: asText(name),
    slug: asText(row.slug) || undefined,
    categoryId: String(row.category_id ?? row.categoryId ?? ''),
    basePrice,
    displayPrice,
    variantCount,
    description: asText(row.description),
    imageUrl:
      asText(row.thumbnail_url ?? row.image_url) ||
      imageUrl(primaryImage) ||
      images[0] ||
      undefined,
    images,
    colorHex: '#64748b',
    isActive: activeValue !== false,
    variants,
  };
}

export async function fetchCustomerCategories():
Promise<CustomerCategory[]> {
  const response = await apiRequest<unknown>(
    '/categories',
    { cache: 'no-store' },
    true
  );

  if (!response.ok) {
    throw new CustomerApiError(
      response.status,
      response.error.code,
      response.error.message
    );
  }

  return readArray(response.data)
    .map((item) => {
      const row = asRecord(item);

      return {
        id: String(row.category_id ?? row.id ?? ''),
        name: asText(row.category_name ?? row.name),
        parentId:
          row.parent_id === null || row.parent_id === undefined
            ? null
            : String(row.parent_id),
        isActive: (row.is_active ?? row.isActive) !== false,
      };
    })
    .filter((category) => category.id && category.name && category.isActive);
}

export async function fetchCustomerProductsPage(
  params: FetchCustomerProductsParams = {}
): Promise<CustomerProductPage> {
  const safePage =
    typeof params.page === 'number' && Number.isFinite(params.page) && params.page >= 1
      ? Math.floor(params.page)
      : 1;
  const safePageSize =
    typeof params.pageSize === 'number' && Number.isFinite(params.pageSize)
      ? Math.min(100, Math.max(1, Math.floor(params.pageSize)))
      : CUSTOMER_DEFAULT_PAGE_SIZE;

  const queryParams = new URLSearchParams({
    page: String(safePage),
    page_size: String(safePageSize),
  });

  if (params.categoryId && params.categoryId !== 'all') {
    queryParams.set('category_id', params.categoryId);
  }

  const cleanQuery = (params.q ?? '').trim().slice(0, CUSTOMER_SEARCH_MAX_LENGTH);
  if (cleanQuery) {
    queryParams.set('q', cleanQuery);
  }

  if (params.sort) {
    const safeSort = normalizeCustomerProductSort(params.sort);
    if (safeSort !== 'newest') {
      queryParams.set('sort', safeSort);
    }
  }

  const response = await apiRequest<unknown>(
    `/products?${queryParams.toString()}`,
    { cache: 'no-store' },
    true
  );

  if (!response.ok) {
    throw new CustomerApiError(
      response.status,
      response.error.code,
      response.error.message
    );
  }

  const record = asRecord(response.data);
  const rawItems = readArray(response.data);
  const items = rawItems
    .map(normalizeCustomerProduct)
    .filter(
      (product): product is CatalogProduct =>
        product !== null && product.isActive
    );

  const total = Math.max(0, asNumber(record.total, items.length));
  const page = Math.max(1, asNumber(record.page, safePage));
  const pageSize = Math.max(1, asNumber(record.page_size, safePageSize));
  const totalPages = total > 0 ? Math.ceil(total / pageSize) : 1;

  return {
    items,
    total,
    page,
    pageSize,
    totalPages,
  };
}

function unwrapProduct(payload: unknown): unknown {
  const row = asRecord(payload);

  if (row.product) return row.product;

  if (row.data && !Array.isArray(row.data)) {
    const nested = asRecord(row.data);
    return nested.product ?? row.data;
  }

  return payload;
}

export async function fetchCustomerProductById(
  id: string
): Promise<CatalogProduct | null> {
  const response = await apiRequest<unknown>(
    `/products/${encodeURIComponent(id)}`,
    { cache: 'no-store' },
    true
  );

  if (!response.ok) {
    throw new CustomerApiError(
      response.status,
      response.error.code,
      response.error.message
    );
  }

  const product = normalizeCustomerProduct(
    unwrapProduct(response.data)
  );

  return product?.isActive ? product : null;
}