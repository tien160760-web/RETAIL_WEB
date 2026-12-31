import { apiRequest } from '../config/api';
import { CustomerApiError } from './customerCatalog';
import type { StatusMeta } from './customerSales';

// ---------- Reviews (UC22) ----------

export interface PublicReview {
  product_id: number;
  rating: number;
  comment: string | null;
  created_at: string;
}

export interface MyReview extends PublicReview {
  review_id: number;
  order_item_id: number;
}

export interface ProductReviewsPage {
  items: PublicReview[];
  page: number;
  page_size: number;
  total: number;
  totalPages: number;
}

export interface MyReviewsPage {
  items: MyReview[];
  page: number;
  page_size: number;
  total: number;
  totalPages: number;
}

// ---------- Returns & Refunds (UC23–UC24) ----------

export interface RefundView {
  refund_id: number;
  order_id: number;
  return_id: number | null;
  status: string;
  amount: string;
  refunded_at: string | null;
  transaction_ref: string | null;
}

export interface ReturnLine {
  order_item_id: number;
  variant_id: number;
  requested_qty: number;
  received_qty: number | null;
  restock_qty: number | null;
  damaged_qty: number;
  item_condition: string | null;
  refund_amount: string;
}

export interface ReturnDetail {
  return_id: number;
  order_id: number;
  return_number: string;
  return_branch_id: number;
  status: string;
  reason: string;
  rejection_reason: string | null;
  created_at: string;
  evidence_images: string[] | null;
  items: ReturnLine[];
  refund: RefundView | null;
}

export interface CancellationRefund {
  order_id: number;
  refund: RefundView | null;
}

export interface ReturnListing {
  items: ReturnDetail[];
  cancellations: CancellationRefund[];
  window_days: number | null;
}

export const RETURN_STATUS_META: Record<string, StatusMeta> = {
  REQUESTED: { label: 'Chờ duyệt yêu cầu', tone: 'warning' },
  APPROVED: { label: 'Đã chấp thuận – chờ nhận hàng', tone: 'info' },
  REJECTED: { label: 'Đã từ chối', tone: 'danger' },
  COMPLETED: { label: 'Đã nhận lại hàng', tone: 'success' },
};

export const REFUND_STATUS_META: Record<string, StatusMeta> = {
  PENDING: { label: 'Đang chờ hoàn tiền', tone: 'warning' },
  FAILED: { label: 'Hoàn tiền thất bại', tone: 'danger' },
  COMPLETED: { label: 'Đã hoàn tiền', tone: 'success' },
};

export const ITEM_CONDITION_LABELS: Record<string, string> = {
  RESTOCKABLE: 'Đủ điều kiện nhập lại kho',
  DAMAGED: 'Hư hỏng (không nhập lại)',
  MIXED: 'Hỗn hợp (tốt & hư hỏng)',
  NOT_RECEIVED: 'Chưa nhận được hàng',
};

export const MAX_RETURN_IMAGES = 3;
export const MAX_RETURN_IMAGE_BYTES = 2 * 1024 * 1024;
export const MAX_RETURN_IMAGE_PIXELS = 8_000_000;

export function generateReturnRequestId(): string {
  const bytes = new Uint8Array(16);
  if (typeof crypto !== 'undefined' && typeof crypto.getRandomValues === 'function') {
    crypto.getRandomValues(bytes);
  } else {
    for (let i = 0; i < 16; i += 1) {
      bytes[i] = Math.floor(Math.random() * 256);
    }
  }
  return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
}

export async function readAndValidateReturnImageFile(file: File): Promise<{
  name: string;
  base64: string;
  previewUrl: string;
}> {
  const allowedTypes = new Set(['image/png', 'image/jpeg']);
  if (!allowedTypes.has(file.type)) {
    throw new Error(`Ảnh "${file.name}" phải ở định dạng PNG hoặc JPEG.`);
  }
  if (file.size === 0 || file.size > MAX_RETURN_IMAGE_BYTES) {
    throw new Error(`Ảnh "${file.name}" vượt quá dung lượng tối đa 2 MiB.`);
  }

  const dataUrl = await new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        resolve(reader.result);
      } else {
        reject(new Error(`Không thể đọc tệp ảnh "${file.name}".`));
      }
    };
    reader.onerror = () => reject(new Error(`Không thể đọc tệp ảnh "${file.name}".`));
    reader.readAsDataURL(file);
  });

  await new Promise<void>((resolve, reject) => {
    const img = new Image();
    img.onload = () => {
      if (img.naturalWidth * img.naturalHeight > MAX_RETURN_IMAGE_PIXELS) {
        reject(
          new Error(
            `Ảnh "${file.name}" vượt quá giới hạn 8 triệu điểm ảnh (${img.naturalWidth}×${img.naturalHeight}).`
          )
        );
      } else {
        resolve();
      }
    };
    img.onerror = () => reject(new Error(`Tệp "${file.name}" không phải ảnh hợp lệ.`));
    img.src = dataUrl;
  });

  const commaIndex = dataUrl.indexOf(',');
  const base64 = commaIndex >= 0 ? dataUrl.slice(commaIndex + 1) : dataUrl;
  return {
    name: file.name,
    base64,
    previewUrl: dataUrl,
  };
}

function throwApiError(response: {
  status: number;
  error: { code: string; message: string };
}): never {
  throw new CustomerApiError(
    response.status,
    response.error.code,
    response.error.message
  );
}

// ---------- Review APIs ----------

export async function fetchProductReviews(
  productId: number | string,
  params: { page?: number; pageSize?: number } = {}
): Promise<ProductReviewsPage> {
  const page = Math.max(1, Math.floor(params.page ?? 1));
  const pageSize = Math.min(100, Math.max(1, Math.floor(params.pageSize ?? 10)));
  const qs = new URLSearchParams({
    page: String(page),
    page_size: String(pageSize),
  });
  const response = await apiRequest<{
    items: PublicReview[];
    page: number;
    page_size: number;
    total: number;
  }>(
    `/products/${encodeURIComponent(String(productId))}/reviews?${qs.toString()}`,
    { cache: 'no-store' },
    true
  );
  if (!response.ok) throwApiError(response);

  const data = response.data;
  const total = Math.max(0, Number(data.total ?? 0));
  const resolvedPageSize = Math.max(1, Number(data.page_size ?? pageSize));
  return {
    items: Array.isArray(data.items) ? data.items : [],
    page: Math.max(1, Number(data.page ?? page)),
    page_size: resolvedPageSize,
    total,
    totalPages: total > 0 ? Math.ceil(total / resolvedPageSize) : 1,
  };
}

export async function submitProductReview(
  productId: number | string,
  payload: {
    orderItemId: number;
    rating: number;
    comment: string;
  }
): Promise<MyReview> {
  const response = await apiRequest<MyReview>(
    `/products/${encodeURIComponent(String(productId))}/reviews`,
    {
      method: 'POST',
      cache: 'no-store',
      body: JSON.stringify({
        order_item_id: payload.orderItemId,
        rating: payload.rating,
        comment: payload.comment.trim(),
      }),
    },
    true
  );
  if (!response.ok) throwApiError(response);
  return response.data;
}

export async function fetchMyReviews(
  params: { page?: number; pageSize?: number } = {}
): Promise<MyReviewsPage> {
  const page = Math.max(1, Math.floor(params.page ?? 1));
  const pageSize = Math.min(100, Math.max(1, Math.floor(params.pageSize ?? 20)));
  const qs = new URLSearchParams({
    page: String(page),
    page_size: String(pageSize),
  });
  const response = await apiRequest<{
    items: MyReview[];
    page: number;
    page_size: number;
    total: number;
  }>(`/users/me/reviews?${qs.toString()}`, { cache: 'no-store' }, true);
  if (!response.ok) throwApiError(response);

  const data = response.data;
  const total = Math.max(0, Number(data.total ?? 0));
  const resolvedPageSize = Math.max(1, Number(data.page_size ?? pageSize));
  return {
    items: Array.isArray(data.items) ? data.items : [],
    page: Math.max(1, Number(data.page ?? page)),
    page_size: resolvedPageSize,
    total,
    totalPages: total > 0 ? Math.ceil(total / resolvedPageSize) : 1,
  };
}

export async function fetchAllMyReviews(): Promise<MyReview[]> {
  const collected: MyReview[] = [];
  let page = 1;
  let totalPages = 1;
  const maxPages = 20;

  while (page <= totalPages && page <= maxPages) {
    const result = await fetchMyReviews({ page, pageSize: 100 });
    collected.push(...result.items);
    totalPages = result.totalPages;
    if (result.items.length === 0) break;
    page += 1;
  }

  return collected;
}

// ---------- Return APIs ----------

export async function fetchMyReturns(offset = 0): Promise<ReturnListing> {
  const safeOffset = Math.max(0, Math.floor(offset));
  const response = await apiRequest<ReturnListing>(
    `/returns?offset=${safeOffset}`,
    { cache: 'no-store' },
    true
  );
  if (!response.ok) throwApiError(response);
  return {
    items: Array.isArray(response.data?.items) ? response.data.items : [],
    cancellations: Array.isArray(response.data?.cancellations)
      ? response.data.cancellations
      : [],
    window_days:
      typeof response.data?.window_days === 'number'
        ? response.data.window_days
        : null,
  };
}

export async function fetchAllMyReturns(): Promise<ReturnListing> {
  const items: ReturnDetail[] = [];
  const cancellations: CancellationRefund[] = [];
  let windowDays: number | null = null;
  let offset = 0;
  const maxPages = 15;

  for (let i = 0; i < maxPages; i += 1) {
    const chunk = await fetchMyReturns(offset);
    windowDays = chunk.window_days;
    items.push(...chunk.items);
    cancellations.push(...chunk.cancellations);
    if (chunk.items.length < 20 && chunk.cancellations.length < 20) {
      break;
    }
    offset += 20;
  }

  return { items, cancellations, window_days: windowDays };
}

export async function fetchReturnDetail(
  returnId: number | string
): Promise<ReturnDetail> {
  const response = await apiRequest<ReturnDetail>(
    `/returns/${encodeURIComponent(String(returnId))}`,
    { cache: 'no-store' },
    true
  );
  if (!response.ok) throwApiError(response);
  return response.data;
}

export async function createReturnRequest(payload: {
  requestId?: string;
  orderId: number;
  reason: string;
  items: Array<{ orderItemId: number; requestedQty: number }>;
  evidenceImages: string[];
}): Promise<ReturnDetail> {
  const response = await apiRequest<ReturnDetail>(
    '/returns',
    {
      method: 'POST',
      cache: 'no-store',
      body: JSON.stringify({
        ...(payload.requestId ? { request_id: payload.requestId } : {}),
        order_id: payload.orderId,
        reason: payload.reason.trim(),
        items: payload.items.map((item) => ({
          order_item_id: item.orderItemId,
          requested_qty: item.requestedQty,
        })),
        evidence_images: payload.evidenceImages,
      }),
    },
    true
  );
  if (!response.ok) throwApiError(response);
  return response.data;
}
