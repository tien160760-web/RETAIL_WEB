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
