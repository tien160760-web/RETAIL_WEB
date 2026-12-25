import { UserRole } from './dashboard';

export interface PaginatedResult<T> {
  items: T[];
  total: number;
  page: number;
  pageSize: number;
}

// Staff & RBAC
export type StaffRole =
  | 'BRANCH_MANAGER'
  | 'WAREHOUSE_STAFF'
  | 'SALES_STAFF';

export const STAFF_ROLES: StaffRole[] = [
  'BRANCH_MANAGER',
  'WAREHOUSE_STAFF',
  'SALES_STAFF',
];

export const INTERNAL_ROLES: UserRole[] = [
  'ADMIN',
  'BRANCH_MANAGER',
  'WAREHOUSE_STAFF',
  'SALES_STAFF',
];

export const ROLE_BADGE_STYLES: Record<
  UserRole,
  { bg: string; border: string; text: string }
> = {
  ADMIN: { bg: '#EFF6FF', border: '#BFDBFE', text: '#1D4ED8' },
  BRANCH_MANAGER: { bg: '#F5F3FF', border: '#DDD6FE', text: '#6D28D9' },
  WAREHOUSE_STAFF: { bg: '#FFFBEB', border: '#FDE68A', text: '#B45309' },
  SALES_STAFF: { bg: '#ECFDF5', border: '#A7F3D0', text: '#047857' },
  CUSTOMER: { bg: '#F4F4F5', border: '#E4E4E7', text: '#52525B' },
};

export interface StaffMember {
  userId: number;
  username: string;
  email: string;
  fullName: string;
  phone: string;
  isActive: boolean;
  roles: UserRole[];
  branchIds: number[];
  branchNames?: string[];
  createdAt?: string;
  updatedAt?: string;
}

export interface CreateStaffInput {
  username: string;
  email: string;
  password: string;
  full_name: string;
  phone: string | null;
  roles: [StaffRole];
  branch_ids: [number];
}

export interface UpdateStaffInput {
  full_name?: string;
  email?: string;
  phone?: string | null;
  is_active?: boolean;
}

export interface UpdateStaffAccessInput {
  roles: [StaffRole];
  branch_ids: [number];
}

// Branches
export interface BranchItem {
  branchId: number;
  branchCode: string;
  branchName: string;
  address: string;
  phone: string;
  managerUserId: number | null;
  managerName?: string | null;
  isActive: boolean;
  createdAt?: string;
  updatedAt?: string;
}

export interface CreateBranchInput {
  branch_code: string;
  branch_name: string;
  address: string;
  phone: string | null;
  manager_user_id: number | null;
  is_active?: boolean;
}

export interface UpdateBranchInput {
  branch_code?: string;
  branch_name?: string;
  address?: string;
  phone?: string | null;
  manager_user_id?: number | null;
  is_active?: boolean;
}

// Suppliers
export interface SupplierItem {
  supplierId: number;
  supplierCode: string;
  supplierName: string;
  contactName: string;
  email: string;
  phone: string;
  address: string;
  isActive: boolean;
  createdAt?: string;
  updatedAt?: string;
}

export interface CreateSupplierInput {
  supplier_code: string;
  supplier_name: string;
  contact_name: string | null;
  email: string | null;
  phone: string;
  address: string | null;
  is_active?: boolean;
}

export interface UpdateSupplierInput {
  supplier_code?: string;
  supplier_name?: string;
  contact_name?: string | null;
  email?: string | null;
  phone?: string;
  address?: string | null;
  is_active?: boolean;
}

// Purchase Orders
export type PurchaseOrderStatus =
  | 'DRAFT'
  | 'PENDING_RECEIPT'
  | 'PARTIALLY_RECEIVED'
  | 'COMPLETED'
  | 'CANCELLED';

export const PO_STATUS_META: Record<
  PurchaseOrderStatus,
  { label: string; bg: string; border: string; text: string }
> = {
  DRAFT: {
    label: 'Bản nháp',
    bg: '#F4F4F5',
    border: '#D4D4D8',
    text: '#52525B',
  },
  PENDING_RECEIPT: {
    label: 'Chờ nhận hàng',
    bg: '#EFF6FF',
    border: '#BFDBFE',
    text: '#1D4ED8',
  },
  PARTIALLY_RECEIVED: {
    label: 'Nhận một phần',
    bg: '#FFFBEB',
    border: '#FDE68A',
    text: '#B45309',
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

export interface PurchaseOrderLineItem {
  poItemId: number;
  variantId: number;
  sku: string;
  productName: string;
  color: string;
  size: string;
  orderedQty: number;
  receivedQty: number;
  unitCost: number;
  lineTotal: number;
}

export interface PurchaseOrderItem {
  poId: number;
  poNumber: string;
  supplierId: number;
  supplierName: string;
  supplierCode?: string;
  branchId: number;
  branchName: string;
  branchCode?: string;
  createdBy: number | null;
  createdByName?: string;
  expectedDeliveryDate: string;
  totalAmount: number;
  status: PurchaseOrderStatus;
  note: string;
  items: PurchaseOrderLineItem[];
  createdAt?: string;
  updatedAt?: string;
}

export interface PurchaseOrderWriteLine {
  variant_id: number;
  ordered_qty: number;
  unit_cost: number;
}

export interface CreatePurchaseOrderInput {
  supplier_id: number;
  branch_id: number;
  expected_delivery_date: string | null;
  note: string | null;
  items: PurchaseOrderWriteLine[];
}

export interface UpdatePurchaseOrderInput {
  supplier_id?: number;
  branch_id?: number;
  expected_delivery_date?: string | null;
  note?: string | null;
  items?: PurchaseOrderWriteLine[];
}

// Purchase Receipts
export interface PurchaseReceiptLineItem {
  receiptItemId: number;
  poItemId: number;
  variantId: number;
  sku: string;
  productName: string;
  color: string;
  size: string;
  receivedQty: number;
  unitCost: number;
  lineTotal: number;
}

export interface PurchaseReceiptItem {
  receiptId: number;
  receiptNumber: string;
  poId: number;
  poNumber: string;
  branchId: number;
  branchName: string;
  supplierName?: string;
  receivedBy: number | null;
  receivedByName?: string;
  receivedAt: string;
  note: string;
  items: PurchaseReceiptLineItem[];
  totalReceivedQty: number;
  totalAmount: number;
}

export interface CreatePurchaseReceiptInput {
  po_id: number;
  note: string | null;
  items: Array<{
    po_item_id: number;
    variant_id: number;
    received_qty: number;
  }>;
}

// Inventory & Stock Movements
export type StockMovementType =
  | 'PO_RECEIPT'
  | 'TRANSFER_OUT'
  | 'TRANSFER_IN'
  | 'ADJUSTMENT'
  | 'SALE_OUT'
  | 'RETURN_RESTOCK';

export const MOVEMENT_TYPE_META: Record<
  StockMovementType,
  { label: string; bg: string; border: string; text: string }
> = {
  PO_RECEIPT: {
    label: 'Nhập hàng NCC',
    bg: '#F0FDF4',
    border: '#BBF7D0',
    text: '#15803D',
  },
  TRANSFER_IN: {
    label: 'Nhận điều chuyển',
    bg: '#EFF6FF',
    border: '#BFDBFE',
    text: '#1D4ED8',
  },
  TRANSFER_OUT: {
    label: 'Xuất điều chuyển',
    bg: '#FFFBEB',
    border: '#FDE68A',
    text: '#B45309',
  },
  ADJUSTMENT: {
    label: 'Điều chỉnh kiểm kê',
    bg: '#F5F3FF',
    border: '#DDD6FE',
    text: '#6D28D9',
  },
  SALE_OUT: {
    label: 'Xuất bán hàng',
    bg: '#FEF2F2',
    border: '#FECACA',
    text: '#B91C1C',
  },
  RETURN_RESTOCK: {
    label: 'Hoàn trả nhập kho',
    bg: '#ECFDF5',
    border: '#A7F3D0',
    text: '#047857',
  },
};

export interface InventoryLevelItem {
  inventoryId: number;
  branchId: number;
  branchCode?: string;
  branchName: string;
  variantId: number;
  productId?: number;
  productName: string;
  sku: string;
  color: string;
  size: string;
  price?: number;
  onHandQty: number;
  reservedQty: number;
  availableQty: number;
  reorderLevel: number;
  updatedAt?: string;
}

export interface VariantInventoryLookup {
  variantId: number;
  sku: string;
  productName: string;
  color: string;
  size: string;
  totalOnHand: number;
  totalReserved: number;
  totalAvailable: number;
  branches: InventoryLevelItem[];
}

export interface StockMovementItem {
  movementId: number;
  branchId: number;
  branchName: string;
  variantId: number;
  sku: string;
  productName: string;
  color: string;
  size: string;
  movementType: StockMovementType | string;
  referenceType: string;
  referenceId: number;
  referenceCode?: string;
  qtyChange: number;
  balanceAfter: number;
  createdBy: number | null;
  createdByName?: string;
  createdAt: string;
}

// Categories
export interface AdminCategoryItem {
  categoryId: number;
  parentId: number | null;
  categoryName: string;
  slug: string;
  description: string;
  isActive: boolean;
  productCount?: number;
  createdAt?: string;
}

export interface CreateCategoryInput {
  category_name: string;
  slug: string;
  parent_id: number | null;
  description: string | null;
  is_active?: boolean;
}

export interface UpdateCategoryInput {
  category_name?: string;
  slug?: string;
  parent_id?: number | null;
  description?: string | null;
  is_active?: boolean;
}

// Variant option used in Purchase Orders & SKU lookup
export interface VariantSearchOption {
  variantId: number;
  productId: number;
  productName: string;
  sku: string;
  color: string;
  size: string;
  price: number;
  costPrice: number;
  isActive: boolean;
}
