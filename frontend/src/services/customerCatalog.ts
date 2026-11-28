import { apiRequest } from '../config/api';
import type { CatalogProduct, ProductVariantItem } from '../types/dashboard';

type UnknownRecord = Record<string, unknown>;

function asRecord(value: unknown): UnknownRecord {
  return value && typeof value === 'object' ? (value as UnknownRecord) : {};
}

function asText(value: unknown, fallback = ''): string {
  return typeof value === 'string' && value.trim() ? value.trim() : fallback;
}

function asNumber(value: unknown, fallback = 0): number {
  const parsed = typeof value === 'number' ? value : Number(value);
  return Number.isFinite(parsed) ? parsed : fallback;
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
        if (Array.isArray(nested[nestedKey])) return nested[nestedKey] as unknown[];
      }
    }
  }
  return [];
}

function normalizeVariant(value: unknown, index: number, fallbackPrice: number): ProductVariantItem {
  const row = asRecord(value);
  return {
    id: String(row.id ?? row.variant_id ?? `variant-${index + 1}`),
    sku: asText(row.sku ?? row.sku_code, `SKU-${index + 1}`),
    color: asText(row.color ?? row.color_name, 'Mặc định'),
    size: asText(row.size ?? row.size_name, 'Free size'),
    price: asNumber(row.price ?? row.sale_price ?? row.unit_price, fallbackPrice),
    stock: asNumber(row.stock ?? row.available_stock ?? row.quantity_available, 0),
    imageUrl: asText(row.imageUrl ?? row.image_url) || undefined,
  };
}

export function normalizeCustomerProduct(value: unknown): CatalogProduct | null {
  const row = asRecord(value);
  const id = row.id ?? row.product_id ?? row.productId;
  const name = row.name ?? row.product_name ?? row.productName;
  if (id === undefined || id === null || !asText(name)) return null;

  const variantsRaw = Array.isArray(row.variants) ? row.variants : [];
  const basePrice = asNumber(
    row.basePrice ?? row.base_price ?? row.price ?? row.sale_price,
    variantsRaw.length > 0
      ? asNumber(asRecord(variantsRaw[0]).price ?? asRecord(variantsRaw[0]).sale_price, 0)
      : 0
  );
  const imagesRaw = Array.isArray(row.images) ? row.images : [];
  const images = imagesRaw
    .map((item) => (typeof item === 'string' ? item : asText(asRecord(item).url ?? asRecord(item).image_url)))
    .filter(Boolean);
  const variants = variantsRaw.map((variant, index) =>
    normalizeVariant(variant, index, basePrice)
  );
  const activeValue = row.isActive ?? row.is_active ?? row.active;

  return {
    id: String(id),
    name: asText(name),
    categoryId: asText(row.categoryId ?? row.category_id ?? asRecord(row.category).id),
    basePrice,
    description: asText(row.description ?? row.short_description ?? row.product_description),
    imageUrl: asText(row.imageUrl ?? row.image_url ?? row.thumbnail_url) || images[0] || undefined,
    images,
    colorHex: asText(row.colorHex ?? row.color_hex, '#64748b'),
    isActive: activeValue === undefined ? true : !(activeValue === false || activeValue === 0),
    variants,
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

export async function fetchCustomerProducts(): Promise<CatalogProduct[]> {
  const response = await apiRequest<unknown>('/products', {}, true);
  if (!response.ok) throw new Error(response.error.message);
  return readArray(response.data)
    .map(normalizeCustomerProduct)
    .filter((item): item is CatalogProduct => item !== null && item.isActive);
}

export async function fetchCustomerProductById(id: string): Promise<CatalogProduct | null> {
  const response = await apiRequest<unknown>(`/products/${encodeURIComponent(id)}`, {}, true);
  if (!response.ok) throw new Error(response.error.message);
  const product = normalizeCustomerProduct(unwrapProduct(response.data));
  return product?.isActive ? product : null;
}
