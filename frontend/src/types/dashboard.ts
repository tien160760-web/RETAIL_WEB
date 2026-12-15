export type UserRole =
  | 'ADMIN'
  | 'BRANCH_MANAGER'
  | 'WAREHOUSE_STAFF'
  | 'SALES_STAFF'
  | 'CUSTOMER';

export const ROLE_LABELS: Record<UserRole, string> = {
  ADMIN: 'Quản trị viên (Admin)',
  BRANCH_MANAGER: 'Quản lý chi nhánh',
  WAREHOUSE_STAFF: 'Nhân viên kho',
  SALES_STAFF: 'Nhân viên bán hàng',
  CUSTOMER: 'Khách hàng (CUSTOMER)',
};

export interface AuthUser {
  id: string;
  fullName: string;
  email: string;
  phone: string;
  role: UserRole;
  branchId: string | null;
  branchIds: number[];
  isActive: boolean;
}

export interface CatalogCategory {
  id: string;
  name: string;
  description: string;
  slug?: string;
  parentId?: string | null;
  isActive?: boolean;
}

export interface ProductVariantItem {
  id: string;
  variantId?: number;
  sku: string;
  color: string;
  size: string;
  price: number;
  stock?: number;
  isActive?: boolean;
  imageUrl?: string;
  images?: string[];
}

export interface CatalogProduct {
  id: string;
  name: string;
  slug?: string;
  categoryId: string;
  basePrice: number;
  displayPrice?: number | null;
  variantCount?: number;
  description: string;
  imageUrl?: string;
  images?: string[];
  colorHex: string;
  isActive: boolean;
  variants: ProductVariantItem[];
}
