import { apiRequest } from '../config/api';
import { CustomerApiError } from './customerCatalog';
import {
  type CustomerAddress,
  fetchCustomerAddresses,
} from './customerAccount';

export type PaymentMethod = 'COD' | 'ONLINE_PAYMENT';
export type PaymentCallbackStatus = 'SUCCESS' | 'FAILED';

export interface CartLine {
  cart_item_id: number;
  variant_id: number;
  product_id: number;
  product_name: string;
  sku: string;
  quantity: number;
  unit_price: string;
  line_total: string;
  available: boolean;
}

export interface CartResponse {
  items: CartLine[];
  subtotal_amount: string;
}

export interface ServingBranch {
  branch_id: number;
  branch_name: string;
  address: string;
}

export interface AvailableCoupon {
  code: string;
  discount_type: 'PERCENTAGE' | 'FIXED_AMOUNT';
  discount_value: string;
  min_order_amount: string;
  max_discount_amount: string | null;
  start_date: string;
  end_date: string;
}

export interface AvailableCouponPage {
  items: AvailableCoupon[];
  page: number;
  page_size: number;
  total: number;
}

export interface CouponQuote {
  coupon_code: string;
  subtotal_amount: string;
  discount_amount: string;
  shipping_fee: string;
  total_amount: string;
}

export interface CheckoutPayload {
  branch_id: number;
  address_id: number;
  payment_method: PaymentMethod;
  coupon_code: string | null;
}

export interface PreviewLine {
  variant_id: number;
  quantity: number;
  unit_price: string;
  line_total: string;
  available_qty: number;
}

export interface CheckoutPreview {
  branch_id: number;
  items: PreviewLine[];
  subtotal_amount: string;
  discount_amount: string;
  shipping_fee: string;
  total_amount: string;
  in_stock: boolean;
}

export interface OrderLine {
  order_item_id: number;
  product_id: number;
  variant_id: number;
  sku: string;
  product_name: string;
  quantity: number;
  unit_price: string;
  line_total: string;
}

export interface ShipmentInfo {
  shipment_id: number;
  order_id: number;
  carrier_name: string | null;
  tracking_number: string | null;
  shipping_status: string;
  shipped_at: string | null;
  delivered_at: string | null;
}

export interface OrderSummary {
  order_id: number;
  order_number: string;
  branch_id: number;
  payment_method: string;
  payment_status: string;
  order_status: string;
  subtotal_amount: string;
  discount_amount: string;
  shipping_fee: string;
  total_amount: string;
  created_at: string;
}

export interface OrderDetail extends OrderSummary {
  recipient_name: string;
  recipient_phone: string;
  shipping_address: string;
  cancel_reason: string | null;
  coupon_id: number | null;
  items: OrderLine[];
  shipment: ShipmentInfo | null;
}

export interface OrderPage {
  items: OrderSummary[];
  page: number;
  page_size: number;
  total: number;
  totalPages: number;
}

export interface PaymentRecord {
  payment_id: number;
  order_id: number;
  payment_method: string;
  transaction_ref: string | null;
  amount: string;
  status: string;
  created_at: string;
  paid_at: string | null;
}

export interface StatusHistoryEntry {
  status: string;
  note: string | null;
  changed_at: string;
}

export interface OrderTracking extends OrderSummary {
  history: StatusHistoryEntry[];
  shipment: ShipmentInfo | null;
  payment_deadline: string | null;
}

export interface StatusMeta {
  label: string;
  tone: 'neutral' | 'info' | 'warning' | 'success' | 'danger';
}

export const ORDER_STATUS_META: Record<string, StatusMeta> = {
  PENDING_PAYMENT: { label: 'Chờ thanh toán', tone: 'warning' },
  PENDING_CONFIRMATION: { label: 'Chờ xác nhận', tone: 'info' },
  CONFIRMED: { label: 'Đã xác nhận', tone: 'info' },
  PREPARING: { label: 'Đang chuẩn bị hàng', tone: 'info' },
  SHIPPING: { label: 'Đang giao hàng', tone: 'info' },
  COMPLETED: { label: 'Hoàn thành', tone: 'success' },
  CANCELLED: { label: 'Đã hủy', tone: 'danger' },
};

export const PAYMENT_STATUS_META: Record<string, StatusMeta> = {
  UNPAID: { label: 'Chưa thanh toán', tone: 'warning' },
  PAID: { label: 'Đã thanh toán', tone: 'success' },
  REFUND_PENDING: { label: 'Chờ hoàn tiền', tone: 'warning' },
  REFUNDED: { label: 'Đã hoàn tiền', tone: 'neutral' },
};

export const SHIPMENT_STATUS_META: Record<string, StatusMeta> = {
  WAITING_PICKUP: { label: 'Chờ bàn giao vận chuyển', tone: 'neutral' },
  HANDED_TO_CARRIER: { label: 'Đã bàn giao vận chuyển', tone: 'info' },
  IN_TRANSIT: { label: 'Đang vận chuyển', tone: 'info' },
  DELIVERY_FAILED: { label: 'Giao hàng thất bại', tone: 'danger' },
  DELIVERED: { label: 'Đã giao hàng', tone: 'success' },
};

export const PAYMENT_ATTEMPT_STATUS_META: Record<string, StatusMeta> = {
  PENDING: { label: 'Đang chờ xử lý', tone: 'warning' },
  SUCCESS: { label: 'Thành công', tone: 'success' },
  FAILED: { label: 'Thất bại', tone: 'danger' },
  CANCELLED: { label: 'Đã đóng', tone: 'neutral' },
};

export const PAYMENT_METHOD_LABELS: Record<string, string> = {
  COD: 'Thanh toán khi nhận hàng (COD)',
  ONLINE_PAYMENT: 'Thanh toán trực tuyến (mô phỏng)',
};

export function getStatusMeta(
  map: Record<string, StatusMeta>,
  status: string | null | undefined
): StatusMeta {
  if (!status) return { label: '—', tone: 'neutral' };
  return map[status] ?? { label: status, tone: 'neutral' };
}

export function getPaymentDisplayLabel(
  paymentMethod: string,
  paymentStatus: string
): string {
  if (paymentMethod === 'COD' && paymentStatus === 'UNPAID') {
    return 'Chưa thanh toán (COD – chưa thu tiền)';
  }
  return getStatusMeta(PAYMENT_STATUS_META, paymentStatus).label;
}

export function formatVnd(raw: string | number | null | undefined): string {
  const num = typeof raw === 'number' ? raw : Number(raw ?? 0);
  if (!Number.isFinite(num)) return '0 ₫';
  return new Intl.NumberFormat('vi-VN', {
    maximumFractionDigits: 2,
  }).format(num) + ' ₫';
}

export function formatDateTimeVi(raw: string | null | undefined): string {
  if (!raw) return '—';
  const date = new Date(raw);
  if (Number.isNaN(date.getTime())) return '—';
  return new Intl.DateTimeFormat('vi-VN', {
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  }).format(date);
}

export function generateUuidV4(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (c) => {
    const r = (Math.random() * 16) | 0;
    const v = c === 'x' ? r : (r & 0x3) | 0x8;
    return v.toString(16);
  });
}

const CART_UPDATED_EVENT = 'retail_customer_cart_updated';

export function countCartItems(cart: Pick<CartResponse, 'items'> | null): number {
  if (!cart) return 0;
  return cart.items.reduce((sum, item) => sum + item.quantity, 0);
}

export function notifyCartUpdated(itemCount: number): void {
  if (typeof window === 'undefined') return;
  window.dispatchEvent(
    new CustomEvent<number>(CART_UPDATED_EVENT, { detail: itemCount })
  );
}

export function subscribeCartUpdated(listener: (count: number) => void): () => void {
  if (typeof window === 'undefined') return () => {};
  const handler = (event: Event) => {
    const custom = event as CustomEvent<number>;
    if (typeof custom.detail === 'number') {
      listener(custom.detail);
    }
  };
  window.addEventListener(CART_UPDATED_EVENT, handler);
  return () => window.removeEventListener(CART_UPDATED_EVENT, handler);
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

// ---------- Cart (UC13) ----------

export async function fetchCart(): Promise<CartResponse> {
  const response = await apiRequest<CartResponse>(
    '/cart',
    { cache: 'no-store' },
    true
  );
  if (!response.ok) throwApiError(response);
  return response.data;
}

export async function addCartItem(
  variantId: number,
  quantity: number
): Promise<CartResponse> {
  const response = await apiRequest<CartResponse>(
    '/cart/items',
    {
      method: 'POST',
      cache: 'no-store',
      body: JSON.stringify({
        variant_id: variantId,
        quantity,
      }),
    },
    true
  );
  if (!response.ok) throwApiError(response);
  notifyCartUpdated(countCartItems(response.data));
  return response.data;
}

export async function updateCartItemQuantity(
  cartItemId: number,
  quantity: number
): Promise<CartResponse> {
  const response = await apiRequest<CartResponse>(
    `/cart/items/${encodeURIComponent(String(cartItemId))}`,
    {
      method: 'PATCH',
      cache: 'no-store',
      body: JSON.stringify({ quantity }),
    },
    true
  );
  if (!response.ok) throwApiError(response);
  notifyCartUpdated(countCartItems(response.data));
  return response.data;
}

export async function deleteCartItem(cartItemId: number): Promise<CartResponse> {
  const response = await apiRequest<CartResponse>(
    `/cart/items/${encodeURIComponent(String(cartItemId))}`,
    {
      method: 'DELETE',
      cache: 'no-store',
    },
    true
  );
  if (!response.ok) throwApiError(response);
  notifyCartUpdated(countCartItems(response.data));
  return response.data;
}

export async function clearCart(): Promise<CartResponse> {
  const response = await apiRequest<CartResponse>(
    '/cart',
    {
      method: 'DELETE',
      cache: 'no-store',
    },
    true
  );
  if (!response.ok) throwApiError(response);
  notifyCartUpdated(0);
  return response.data;
}

// ---------- Branches & Addresses helper (UC14) ----------

export async function fetchServingBranches(): Promise<ServingBranch[]> {
  const response = await apiRequest<ServingBranch[]>(
    '/customer/branches',
    { cache: 'no-store' },
    true
  );
  if (!response.ok) throwApiError(response);
  return Array.isArray(response.data) ? response.data : [];
}

export async function fetchAllCustomerAddresses(): Promise<CustomerAddress[]> {
  const collected: CustomerAddress[] = [];
  let page = 1;
  let totalPages = 1;
  const maxPages = 20;

  while (page <= totalPages && page <= maxPages) {
    const result = await fetchCustomerAddresses({ page, pageSize: 100 });
    collected.push(...result.items);
    totalPages = result.totalPages;
    if (result.items.length === 0) break;
    page += 1;
  }

  return collected;
}

// ---------- Coupons (UC21) ----------

export async function fetchAvailableCoupons(
  params: { page?: number; pageSize?: number } = {}
): Promise<AvailableCouponPage> {
  const page = Math.max(1, Math.floor(params.page ?? 1));
  const pageSize = Math.min(100, Math.max(1, Math.floor(params.pageSize ?? 20)));
  const qs = new URLSearchParams({
    page: String(page),
    page_size: String(pageSize),
  });
  const response = await apiRequest<AvailableCouponPage>(
    `/coupons/available?${qs.toString()}`,
    { cache: 'no-store' },
    true
  );
  if (!response.ok) throwApiError(response);
  return response.data;
}

export async function validateCoupon(couponCode: string): Promise<CouponQuote> {
  const response = await apiRequest<CouponQuote>(
    '/coupons/validate',
    {
      method: 'POST',
      cache: 'no-store',
      body: JSON.stringify({ coupon_code: couponCode.trim() }),
    },
    true
  );
  if (!response.ok) throwApiError(response);
  return response.data;
}

// ---------- Checkout, Orders, Payments, Tracking & Cancel (UC14–UC16, UC19) ----------

export async function previewCheckout(
  payload: CheckoutPayload
): Promise<CheckoutPreview> {
  const response = await apiRequest<CheckoutPreview>(
    '/orders/checkout-preview',
    {
      method: 'POST',
      cache: 'no-store',
      body: JSON.stringify(payload),
    },
    true
  );
  if (!response.ok) throwApiError(response);
  return response.data;
}

export async function createOrder(
  payload: CheckoutPayload,
  idempotencyKey: string
): Promise<OrderDetail> {
  const response = await apiRequest<OrderDetail>(
    '/orders',
    {
      method: 'POST',
      cache: 'no-store',
      headers: {
        'Idempotency-Key': idempotencyKey,
      },
      body: JSON.stringify(payload),
    },
    true
  );
  if (!response.ok) throwApiError(response);
  notifyCartUpdated(0);
  return response.data;
}

export async function fetchMyOrders(
  params: { page?: number; pageSize?: number } = {}
): Promise<OrderPage> {
  const page = Math.max(1, Math.floor(params.page ?? 1));
  const pageSize = Math.min(100, Math.max(1, Math.floor(params.pageSize ?? 20)));
  const qs = new URLSearchParams({
    page: String(page),
    page_size: String(pageSize),
  });
  const response = await apiRequest<{
    items: OrderSummary[];
    page: number;
    page_size: number;
    total: number;
  }>(`/orders?${qs.toString()}`, { cache: 'no-store' }, true);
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

export async function fetchOrderDetail(
  orderId: number | string
): Promise<OrderDetail> {
  const response = await apiRequest<OrderDetail>(
    `/orders/${encodeURIComponent(String(orderId))}`,
    { cache: 'no-store' },
    true
  );
  if (!response.ok) throwApiError(response);
  return response.data;
}

export async function fetchOrderTracking(
  orderId: number | string
): Promise<OrderTracking> {
  const response = await apiRequest<OrderTracking>(
    `/orders/${encodeURIComponent(String(orderId))}/tracking`,
    { cache: 'no-store' },
    true
  );
  if (!response.ok) throwApiError(response);
  return response.data;
}

export async function fetchOrderPayments(
  orderId: number | string
): Promise<PaymentRecord[]> {
  const response = await apiRequest<PaymentRecord[]>(
    `/orders/${encodeURIComponent(String(orderId))}/payments`,
    { cache: 'no-store' },
    true
  );
  if (!response.ok) throwApiError(response);
  return Array.isArray(response.data) ? response.data : [];
}

export async function startOnlinePayment(
  orderId: number | string
): Promise<PaymentRecord> {
  const response = await apiRequest<PaymentRecord>(
    `/orders/${encodeURIComponent(String(orderId))}/payments`,
    {
      method: 'POST',
      cache: 'no-store',
    },
    true
  );
  if (!response.ok) throwApiError(response);
  return response.data;
}

export async function submitPaymentCallback(payload: {
  orderId: number;
  transactionRef: string;
  amount: string;
  status: PaymentCallbackStatus;
}): Promise<PaymentRecord> {
  const response = await apiRequest<PaymentRecord>(
    '/payments/callback',
    {
      method: 'POST',
      cache: 'no-store',
      body: JSON.stringify({
        order_id: payload.orderId,
        transaction_ref: payload.transactionRef,
        amount: payload.amount,
        status: payload.status,
      }),
    },
    true
  );
  if (!response.ok) throwApiError(response);
  return response.data;
}

export async function cancelMyOrder(
  orderId: number | string,
  reason: string
): Promise<OrderDetail> {
  const response = await apiRequest<OrderDetail>(
    `/orders/${encodeURIComponent(String(orderId))}/cancel`,
    {
      method: 'POST',
      cache: 'no-store',
      body: JSON.stringify({ reason: reason.trim() }),
    },
    true
  );
  if (!response.ok) throwApiError(response);
  return response.data;
}
