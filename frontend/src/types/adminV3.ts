export type StockTransferStatus =
  | 'PENDING'
  | 'IN_TRANSIT'
  | 'COMPLETED'
  | 'CANCELLED';

export const TRANSFER_STATUS_META: Record<
  StockTransferStatus,
  { label: string; bg: string; border: string; text: string }
> = {
  PENDING: {
    label: 'Chờ duyệt xuất',
    bg: '#FFFBEB',
    border: '#FDE68A',
    text: '#B45309',
  },
  IN_TRANSIT: {
    label: 'Đang vận chuyển',
    bg: '#EFF6FF',
    border: '#BFDBFE',
    text: '#1D4ED8',
  },
  COMPLETED: {
    label: 'Hoàn tất',
    bg: '#F0FDF4',
    border: '#BBF7D0',
    text: '#15803D',
  },
  CANCELLED: {
    label: 'Đã hủy',
    bg: '#FEF2F2',
    border: '#FECACA',
    text: '#B91C1C',
  },
};

export interface StockTransferLineItem {
  variantId: number;
  shippedQty: number;
  receivedQty: number | null;
}

export interface StockTransferItem {
  transferId: number;
  transferNumber: string;
  fromBranchId: number;
  toBranchId: number;
  status: StockTransferStatus;
  requestedBy: number;
  createdAt: string;
  approvedBy: number | null;
  shippedAt: string | null;
  receivedBy: number | null;
  receivedAt: string | null;
  note: string | null;
  items: StockTransferLineItem[];
}

export interface CreateTransferInput {
  from_branch_id: number;
  to_branch_id: number;
  items: Array<{
    variant_id: number;
    shipped_qty: number;
  }>;
}

export interface ReceiveTransferInput {
  action?: 'receive' | 'return';
  items: Array<{
    variant_id: number;
    received_qty: number;
  }>;
  reason?: string;
}

export type StockAdjustmentStatus =
  | 'PENDING_APPROVAL'
  | 'APPROVED'
  | 'REJECTED';

export const ADJUSTMENT_STATUS_META: Record<
  StockAdjustmentStatus,
  { label: string; bg: string; border: string; text: string }
> = {
  PENDING_APPROVAL: {
    label: 'Chờ phê duyệt',
    bg: '#FFFBEB',
    border: '#FDE68A',
    text: '#B45309',
  },
  APPROVED: {
    label: 'Đã phê duyệt',
    bg: '#F0FDF4',
    border: '#BBF7D0',
    text: '#15803D',
  },
  REJECTED: {
    label: 'Đã từ chối',
    bg: '#FEF2F2',
    border: '#FECACA',
    text: '#B91C1C',
  },
};

export interface StockAdjustmentLineItem {
  variantId: number;
  systemQty: number;
  actualQty: number;
  diffQty: number;
}

export interface StockAdjustmentItem {
  adjustmentId: number;
  adjustmentNumber: string;
  branchId: number;
  status: StockAdjustmentStatus;
  reason: string;
  createdBy: number;
  createdAt: string;
  approvedBy: number | null;
  approvedAt: string | null;
  items: StockAdjustmentLineItem[];
}

export interface CreateAdjustmentInput {
  branch_id: number;
  reason: string;
  items: Array<{
    variant_id: number;
    actual_qty: number;
  }>;
}

export type ReturnStatus = 'REQUESTED' | 'APPROVED' | 'COMPLETED' | 'REJECTED';

export const RETURN_STATUS_META: Record<
  ReturnStatus,
  { label: string; bg: string; border: string; text: string }
> = {
  REQUESTED: {
    label: 'Chờ duyệt',
    bg: '#FFFBEB',
    border: '#FDE68A',
    text: '#B45309',
  },
  APPROVED: {
    label: 'Đã duyệt - Chờ nhận hàng',
    bg: '#EFF6FF',
    border: '#BFDBFE',
    text: '#1D4ED8',
  },
  COMPLETED: {
    label: 'Đã nhận hàng',
    bg: '#F0FDF4',
    border: '#BBF7D0',
    text: '#15803D',
  },
  REJECTED: {
    label: 'Đã từ chối',
    bg: '#FEF2F2',
    border: '#FECACA',
    text: '#B91C1C',
  },
};

export type RefundStatus = 'PENDING' | 'COMPLETED' | 'FAILED';

export const REFUND_STATUS_META: Record<
  string,
  { label: string; bg: string; border: string; text: string }
> = {
  PENDING: {
    label: 'Đang chờ hoàn',
    bg: '#FFFBEB',
    border: '#FDE68A',
    text: '#B45309',
  },
  COMPLETED: {
    label: 'Đã hoàn tiền',
    bg: '#F0FDF4',
    border: '#BBF7D0',
    text: '#15803D',
  },
  FAILED: {
    label: 'Hoàn tiền thất bại',
    bg: '#FEF2F2',
    border: '#FECACA',
    text: '#B91C1C',
  },
};

export const ITEM_CONDITION_LABELS: Record<string, string> = {
  GOOD: 'Đủ điều kiện nhập kho',
  RESTOCK: 'Đủ điều kiện nhập kho',
  DAMAGED: 'Hư hỏng (không nhập kho)',
  MIXED: 'Nhập một phần / Hỏng một phần',
  NONE: 'Không nhận sản phẩm',
};

export interface RefundRecord {
  refundId: number;
  orderId: number;
  returnId: number | null;
  status: string;
  amount: number;
  refundedAt: string | null;
  transactionRef: string | null;
}

export interface StaffReturnLineItem {
  orderItemId: number;
  variantId: number;
  requestedQty: number;
  receivedQty: number | null;
  restockQty: number | null;
  damagedQty: number;
  itemCondition: string | null;
  refundAmount: number;
}

export interface StaffReturnItem {
  returnId: number;
  orderId: number;
  returnNumber: string;
  returnBranchId: number;
  status: string;
  reason: string;
  rejectionReason: string | null;
  createdAt: string;
  evidenceImages: string[] | null;
  items: StaffReturnLineItem[];
  refund: RefundRecord | null;
}

export interface CancelledOrderRefundItem {
  orderId: number;
  refund: RefundRecord | null;
}

export interface StaffReturnsListing {
  items: StaffReturnItem[];
  cancellations: CancelledOrderRefundItem[];
  windowDays: number | null;
}

export interface ReportRevenueRow {
  branchId: number;
  branchName: string;
  reportDate: string;
  netRevenue: number;
  refundsPaid: number;
}

export interface ReportOrdersRow {
  branchId: number;
  branchName: string;
  reportDate: string;
  totalOrders: number;
  averageOrderValue: number;
}

export interface ReportProductRow {
  branchId: number;
  branchName: string;
  productId: number;
  productName: string;
  unitsSold: number;
}

export interface ReportInventoryRow {
  branchId: number;
  branchName: string;
  variantId: number;
  sku: string;
  productName: string;
  onHandQty: number;
  reservedQty: number;
  availableQty: number;
  stockStatus: string;
}

export type SalesOrderStatus =
  | 'PENDING_PAYMENT'
  | 'PENDING_CONFIRMATION'
  | 'CONFIRMED'
  | 'PREPARING'
  | 'SHIPPING'
  | 'COMPLETED'
  | 'CANCELLED';

export type OrderPaymentStatus =
  | 'UNPAID'
  | 'PAID'
  | 'REFUND_PENDING'
  | 'REFUNDED';

export type ShippingStatus =
  | 'WAITING_PICKUP'
  | 'HANDED_TO_CARRIER'
  | 'IN_TRANSIT'
  | 'DELIVERED'
  | 'DELIVERY_FAILED';

export const ORDER_STATUS_META: Record<
  string,
  { label: string; bg: string; border: string; text: string }
> = {
  PENDING_PAYMENT: {
    label: 'Chờ thanh toán',
    bg: '#FFFBEB',
    border: '#FDE68A',
    text: '#B45309',
  },
  PENDING_CONFIRMATION: {
    label: 'Chờ xác nhận',
    bg: '#FEF3C7',
    border: '#FCD34D',
    text: '#92400E',
  },
  CONFIRMED: {
    label: 'Đã xác nhận',
    bg: '#EFF6FF',
    border: '#BFDBFE',
    text: '#1D4ED8',
  },
  PREPARING: {
    label: 'Đang chuẩn bị hàng',
    bg: '#EEF2FF',
    border: '#C7D2FE',
    text: '#4338CA',
  },
  SHIPPING: {
    label: 'Đang giao hàng',
    bg: '#ECFEFF',
    border: '#A5F3FC',
    text: '#0E7490',
  },
  COMPLETED: {
    label: 'Hoàn thành',
    bg: '#F0FDF4',
    border: '#BBF7D0',
    text: '#15803D',
  },
  CANCELLED: {
    label: 'Đã hủy',
    bg: '#FEF2F2',
    border: '#FECACA',
    text: '#B91C1C',
  },
};

export const PAYMENT_STATUS_META: Record<
  string,
  { label: string; bg: string; border: string; text: string }
> = {
  UNPAID: {
    label: 'Chưa thanh toán',
    bg: '#F4F4F5',
    border: '#E4E4E7',
    text: '#52525B',
  },
  PAID: {
    label: 'Đã thanh toán',
    bg: '#F0FDF4',
    border: '#BBF7D0',
    text: '#15803D',
  },
  REFUND_PENDING: {
    label: 'Cần hoàn tiền',
    bg: '#FFFBEB',
    border: '#F59E0B',
    text: '#B45309',
  },
  REFUNDED: {
    label: 'Đã hoàn tiền',
    bg: '#EFF6FF',
    border: '#BFDBFE',
    text: '#1D4ED8',
  },
};

export const SHIPPING_STATUS_META: Record<
  string,
  { label: string; bg: string; border: string; text: string }
> = {
  WAITING_PICKUP: {
    label: 'Chờ bàn giao ĐVVC',
    bg: '#F4F4F5',
    border: '#D4D4D8',
    text: '#3F3F46',
  },
  HANDED_TO_CARRIER: {
    label: 'Đã bàn giao ĐVVC',
    bg: '#EFF6FF',
    border: '#BFDBFE',
    text: '#1D4ED8',
  },
  IN_TRANSIT: {
    label: 'Đang vận chuyển',
    bg: '#ECFEFF',
    border: '#A5F3FC',
    text: '#0E7490',
  },
  DELIVERED: {
    label: 'Giao thành công',
    bg: '#F0FDF4',
    border: '#BBF7D0',
    text: '#15803D',
  },
  DELIVERY_FAILED: {
    label: 'Giao thất bại',
    bg: '#FEF2F2',
    border: '#FECACA',
    text: '#B91C1C',
  },
};

export const PAYMENT_METHOD_LABELS: Record<string, string> = {
  COD: 'COD (Thu hộ)',
  ONLINE_PAYMENT: 'Thanh toán trực tuyến',
};

export interface ShipmentInfo {
  shipmentId: number;
  orderId: number;
  carrierName: string | null;
  trackingNumber: string | null;
  shippingStatus: string;
  shippedAt: string | null;
  deliveredAt: string | null;
}

export interface StaffOrderLineItem {
  orderItemId: number;
  productId: number;
  variantId: number;
  sku: string;
  productName: string;
  quantity: number;
  unitPrice: number;
  lineTotal: number;
}

export interface StaffOrderSummary {
  orderId: number;
  orderNumber: string;
  branchId: number;
  paymentMethod: string;
  paymentStatus: string;
  orderStatus: string;
  subtotalAmount: number;
  discountAmount: number;
  shippingFee: number;
  totalAmount: number;
  createdAt: string;
}

export interface StaffOrderDetail extends StaffOrderSummary {
  recipientName: string;
  recipientPhone: string;
  shippingAddress: string;
  cancelReason: string | null;
  couponId: number | null;
  items: StaffOrderLineItem[];
  shipment: ShipmentInfo | null;
}

export type CouponDiscountType = 'PERCENTAGE' | 'FIXED_AMOUNT';

export interface AdminCouponItem {
  couponId: number;
  code: string;
  discountType: CouponDiscountType;
  discountValue: number;
  minOrderAmount: number;
  maxDiscountAmount: number | null;
  usageLimit: number | null;
  usedCount: number;
  startDate: string;
  endDate: string;
  isActive: boolean;
  createdAt: string;
}

export interface CreateCouponInput {
  code: string;
  discount_type: CouponDiscountType;
  discount_value: string;
  min_order_amount: string;
  max_discount_amount: string | null;
  usage_limit: number | null;
  start_date: string;
  end_date: string;
  is_active: boolean;
}

export interface UpdateCouponInput {
  code?: string;
  discount_type?: CouponDiscountType;
  discount_value?: string;
  min_order_amount?: string;
  max_discount_amount?: string | null;
  usage_limit?: number | null;
  start_date?: string;
  end_date?: string;
  is_active?: boolean;
}
