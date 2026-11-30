
import { apiRequest } from '../config/api';
import type {
  CatalogProduct,
  ProductVariantItem,
} from '../types/dashboard';

type RecordData = Record<string, unknown>;

export interface CustomerCategory {
  id: string;
  name: string;
  parentId: string | null;
  isActive: boolean;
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

  return {
    id: String(row.variant_id ?? row.id ?? `variant-${index + 1}`),
    sku: asText(row.sku, `SKU-${index + 1}`),
    color: asText(row.color, 'Mặc định'),
    size: asText(row.size, 'Free size'),
    price: asNumber(row.price, fallbackPrice),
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

  const activeValue = row.is_active ?? row.isActive;

  return {
    id: String(id),
    name: asText(name),
    categoryId: String(row.category_id ?? row.categoryId ?? ''),
    basePrice,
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
    {},
    true
  );

  if (!response.ok) {
    throw new Error(response.error.message);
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

export async function fetchCustomerProducts():
Promise<CatalogProduct[]> {
  const pageSize = 100;

  const fetchPage = async (page: number) => {
    const response = await apiRequest<unknown>(
      `/products?page=${page}&page_size=${pageSize}`,
      {},
      true
    );

    if (!response.ok) {
      throw new Error(response.error.message);
    }

    return response.data;
  };

  const firstPage = await fetchPage(1);
  const firstRecord = asRecord(firstPage);

  const allRows = [...readArray(firstPage)];
  const total = asNumber(firstRecord.total, allRows.length);

  const totalPages = Math.ceil(total / pageSize);

  for (let page = 2; page <= totalPages; page += 1) {
    const nextPage = await fetchPage(page);
    allRows.push(...readArray(nextPage));
  }

  return allRows
    .map(normalizeCustomerProduct)
    .filter(
      (product): product is CatalogProduct =>
        product !== null && product.isActive
    );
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
    {},
    true
  );

  if (!response.ok) {
    throw new Error(response.error.message);
  }

  const product = normalizeCustomerProduct(
    unwrapProduct(response.data)
  );

  return product?.isActive ? product : null;
}