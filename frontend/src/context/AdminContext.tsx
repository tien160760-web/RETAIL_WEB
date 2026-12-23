'use client';

import React, { createContext, useContext, useEffect, useRef, useState } from 'react';
import {
  apiRequest,
  getStoredToken,
  onApiAuthError,
  setStoredToken,
} from '../config/api';
import {
  AuthUser,
  CatalogCategory,
  CatalogProduct,
  UserRole,
} from '../types/dashboard';
import { notifyCatalogChanged } from '../services/customerCatalog';

export interface LoginResult {
  ok: boolean;
  error?: string;
  role?: UserRole;
}

interface AdminContextValue {
  // Authentication (Backend /api/v1/auth/*)
  currentUser: AuthUser | null;
  loginWithBackend: (email: string, password: string) => Promise<LoginResult>;
  registerCustomerWithBackend: (payload: {
    fullName: string;
    email: string;
    phone: string;
    password: string;
  }) => Promise<LoginResult>;
  logout: () => void;
  syncCurrentUserProfile: (
    patch: Partial<Pick<AuthUser, 'fullName' | 'phone' | 'email' | 'isActive'>>
  ) => void;
  apiConnected: boolean;
  isAuthChecking: boolean;
  authAlert: { status: 401 | 403; message: string } | null;
  clearAuthAlert: () => void;
  verifyCurrentSession: () => Promise<void>;

  // Catalog & Products (Backend Issue #12 /api/v1/admin/* & /api/v1/*)
  categories: CatalogCategory[];
  products: CatalogProduct[];
  productPage: number;
  productPageSize: number;
  productTotal: number;
  productAllTotal: number;
  productActiveTotal: number;
  productHiddenTotal: number;
  productCategoryFilter: string;
  productStatusFilter: 'all' | 'active' | 'hidden';
  productSearchQuery: string;
  setProductPage: (page: number) => void;
  setProductPageSize: (size: number) => void;
  setProductCategoryFilter: (catId: string) => void;
  setProductStatusFilter: (status: 'all' | 'active' | 'hidden') => void;
  setProductSearchQuery: (q: string) => void;
  isLoadingProducts: boolean;
  productsError: string | null;
  categoriesError: string | null;
  createProductAsync: (
    input: Omit<CatalogProduct, 'id'>
  ) => Promise<{ ok: true; data: CatalogProduct } | { ok: false; error: string }>;
  updateProductAsync: (
    id: string,
    input: Omit<CatalogProduct, 'id'>
  ) => Promise<{ ok: true; data: CatalogProduct } | { ok: false; error: string }>;
  toggleProductActiveAsync: (
    id: string,
    nextActive: boolean
  ) => Promise<{ ok: true; data: CatalogProduct } | { ok: false; error: string }>;
  fetchAdminProductById: (
    id: string
  ) => Promise<{ ok: true; data: CatalogProduct } | { ok: false; error: string }>;
  refreshProducts: () => Promise<void>;
}

const AdminContext = createContext<AdminContextValue | null>(null);

// --- Backend Issue #12 Catalog DTOs & Mappers ---
interface BackendCategoryOut {
  category_id: number;
  parent_id: number | null;
  category_name: string;
  slug: string;
  is_active: boolean;
}

interface BackendImageOut {
  image_id: number;
  image_url: string;
  is_primary: boolean;
  display_order: number;
}

interface BackendVariantOut {
  variant_id: number;
  sku: string;
  color: string | null;
  size: string | null;
  price: string | number;
  is_active: boolean;
  images: BackendImageOut[];
}

interface BackendVariantSummary {
  variant_id: number;
  sku: string;
  color: string | null;
  size: string | null;
  price: string | number;
  is_active: boolean;
}

interface BackendProductSummary {
  product_id: number;
  category_id: number;
  product_name: string;
  slug: string;
  description: string | null;
  base_price: string | number;
  display_price?: string | number | null;
  is_active: boolean;
  thumbnail_url: string | null;
  variant_count?: number;
  variants?: BackendVariantSummary[];
}

interface BackendProductDetail extends BackendProductSummary {
  variants: BackendVariantOut[];
  images: BackendImageOut[];
}

interface BackendProductPage {
  items: BackendProductSummary[];
  total: number;
  page: number;
  page_size: number;
}

interface BackendVariantWrite {
  variant_id?: number | null;
  sku: string;
  color: string | null;
  size: string | null;
  price: number;
  is_active: boolean;
  images: string[] | null;
}

interface BackendProductWrite {
  category_id: number;
  product_name: string;
  slug: string;
  description: string | null;
  base_price: number;
  is_active: boolean;
  variants: BackendVariantWrite[];
  images: string[] | null;
}

export function slugifyVietnamese(raw: string): string {
  const cleaned = raw
    .trim()
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/đ/g, 'd')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .replace(/-{2,}/g, '-');
  return cleaned || `san-pham-${Date.now()}`;
}

function filterValidHttpUrls(
  urls?: (string | undefined | null)[]
): string[] {
  if (!urls || urls.length === 0) return [];
  return urls
    .map((u) => (typeof u === 'string' ? u.trim() : ''))
    .filter((u) => /^https?:\/\/\S+$/i.test(u));
}

function mapCategoryOut(cat: BackendCategoryOut): CatalogCategory {
  return {
    id: String(cat.category_id),
    name: cat.category_name,
    description: cat.slug,
    slug: cat.slug,
    parentId: cat.parent_id != null ? String(cat.parent_id) : null,
    isActive: cat.is_active,
  };
}

function mapProductSummary(p: BackendProductSummary): CatalogProduct {
  const mappedVariants = (p.variants ?? []).map((v) => ({
    id: String(v.variant_id),
    variantId: v.variant_id,
    sku: v.sku,
    color: v.color ?? '',
    size: v.size ?? '',
    price: Number(v.price) || 0,
    stock: 0,
    isActive: Boolean(v.is_active),
    imageUrl: p.thumbnail_url ?? '',
    images: [],
  }));

  return {
    id: String(p.product_id),
    name: p.product_name,
    slug: p.slug,
    categoryId: String(p.category_id),
    basePrice: Number(p.display_price ?? p.base_price) || 0,
    description: p.description ?? '',
    imageUrl: p.thumbnail_url ?? '',
    images: p.thumbnail_url ? [p.thumbnail_url] : [],
    colorHex: '#2563EB',
    isActive: Boolean(p.is_active),
    variantCount: p.variant_count ?? mappedVariants.length,
    variants: mappedVariants,
  };
}

function mapProductDetail(p: BackendProductDetail): CatalogProduct {
  const sortedProductImages = [...(p.images ?? [])]
    .sort((a, b) => a.display_order - b.display_order)
    .map((img) => img.image_url);
  const cover =
    p.thumbnail_url ||
    sortedProductImages[0] ||
    p.variants?.[0]?.images?.[0]?.image_url ||
    '';

  return {
    id: String(p.product_id),
    name: p.product_name,
    slug: p.slug,
    categoryId: String(p.category_id),
    basePrice: Number(p.base_price) || 0,
    description: p.description ?? '',
    imageUrl: cover,
    // Chỉ lưu danh sách ảnh cấp sản phẩm (variant_id IS NULL), không trộn ảnh riêng của biến thể
    images: sortedProductImages,
    colorHex: '#2563EB',
    isActive: Boolean(p.is_active),
    variants: (p.variants ?? []).map((v) => {
      const vImgs = [...(v.images ?? [])]
        .sort((a, b) => a.display_order - b.display_order)
        .map((img) => img.image_url);
      return {
        id: String(v.variant_id),
        variantId: v.variant_id,
        sku: v.sku,
        color: v.color ?? '',
        size: v.size ?? '',
        price: Number(v.price) || 0,
        stock: 0,
        isActive: Boolean(v.is_active),
        imageUrl: vImgs[0] ?? cover,
        images: vImgs,
      };
    }),
  };
}

function buildBackendProductWrite(
  input: Omit<CatalogProduct, 'id'>
): { ok: true; payload: BackendProductWrite } | { ok: false; error: string } {
  const categoryIdNum = Number(input.categoryId);
  if (!Number.isInteger(categoryIdNum) || categoryIdNum < 1) {
    return {
      ok: false,
      error:
        'Danh mục ngành hàng không hợp lệ (category_id phải là số nguyên dương từ Backend).',
    };
  }

  const slug = (input.slug?.trim() || slugifyVietnamese(input.name)).toLowerCase();
  if (!/^[a-z0-9]+(-[a-z0-9]+)*$/.test(slug)) {
    return {
      ok: false,
      error:
        'Slug sản phẩm không hợp lệ. Chỉ dùng chữ thường không dấu, số và dấu gạch ngang (vd: dien-thoai-demo).',
    };
  }

  const variants: BackendVariantWrite[] = input.variants.map((v) => {
    const parsedVariantId =
      v.variantId != null && Number.isInteger(v.variantId) && v.variantId >= 1
        ? v.variantId
        : /^\d+$/.test(v.id)
          ? Number(v.id)
          : null;

    const variantPayload: BackendVariantWrite = {
      sku: v.sku.trim(),
      color: v.color?.trim() || null,
      size: v.size?.trim() || null,
      price: Number(Number(v.price).toFixed(2)),
      is_active: v.isActive ?? true,
      // Gửi null khi form không chỉnh sửa riêng ảnh của từng biến thể
      // để Backend giữ nguyên ảnh riêng của biến thể (không ghi đè bằng ảnh bìa sản phẩm)
      images: null,
    };
    if (parsedVariantId != null) {
      variantPayload.variant_id = parsedVariantId;
    }
    return variantPayload;
  });

  const payload: BackendProductWrite = {
    category_id: categoryIdNum,
    product_name: input.name.trim(),
    slug,
    description: input.description.trim() || null,
    base_price: Number(Number(input.basePrice).toFixed(2)),
    is_active: Boolean(input.isActive),
    variants,
    // Gửi mảng [] (không phải null) khi danh sách ảnh rỗng để xóa sạch ảnh cũ trong DB
    images:
      input.images !== undefined
        ? filterValidHttpUrls(input.images)
        : input.imageUrl
          ? filterValidHttpUrls([input.imageUrl])
          : [],
  };

  return { ok: true, payload };
}

export function AdminProvider({ children }: { children: React.ReactNode }) {
  const [currentUser, setCurrentUser] = useState<AuthUser | null>(null);
  const [categories, setCategories] = useState<CatalogCategory[]>([]);
  const [products, setProducts] = useState<CatalogProduct[]>([]);
  const [productPage, setProductPageState] = useState<number>(1);
  const [productPageSize, setProductPageSizeState] = useState<number>(20);
  const [productTotal, setProductTotal] = useState<number>(0);
  const [productAllTotal, setProductAllTotal] = useState<number>(0);
  const [productActiveTotal, setProductActiveTotal] = useState<number>(0);
  const [productHiddenTotal, setProductHiddenTotal] = useState<number>(0);
  const [productCategoryFilter, setProductCategoryFilterState] =
    useState<string>('all');
  const [productStatusFilter, setProductStatusFilterState] = useState<
    'all' | 'active' | 'hidden'
  >('all');
  const [productSearchQuery, setProductSearchQueryState] = useState<string>('');
  const [productsError, setProductsError] = useState<string | null>(null);
  const [categoriesError, setCategoriesError] = useState<string | null>(null);
  const [apiConnected, setApiConnected] = useState<boolean>(false);
  const [isLoadingProducts, setIsLoadingProducts] = useState<boolean>(false);
  const [isAuthChecking, setIsAuthChecking] = useState<boolean>(true);
  const syncRequestIdRef = useRef<number>(0);
  const [authAlert, setAuthAlert] = useState<{
    status: 401 | 403;
    message: string;
  } | null>(null);

  const clearAuthAlert = () => setAuthAlert(null);

  // Lắng nghe phản hồi 401 / 403 tập trung từ apiRequest
  useEffect(() => {
    onApiAuthError((info) => {
      setAuthAlert(info);
      if (info.status === 401) {
        setCurrentUser(null);
        setStoredToken(null, null);
      }
    });
    return () => onApiAuthError(null);
  }, []);

  const verifyCurrentSession = async () => {
    const token = getStoredToken();
    if (!token) {
      setIsAuthChecking(false);
      return;
    }

    setIsAuthChecking(true);
    try {
      const meRes = await apiRequest<{
        user_id: number;
        username: string;
        email: string;
        full_name: string;
        phone: string | null;
        is_active: boolean;
        roles: UserRole[];
        branch_ids: number[];
      }>('/auth/me');

      if (!meRes.ok) {
        if (meRes.status === 401) {
          setCurrentUser(null);
          setStoredToken(null, null);
        }
        return;
      }

      setApiConnected(true);
      const profile = meRes.data;
      const primaryRole: UserRole = profile.roles?.[0] ?? 'CUSTOMER';
      const branchIds = Array.isArray(profile.branch_ids) ? profile.branch_ids : [];
      const primaryBranchId =
        primaryRole === 'ADMIN'
          ? null
          : branchIds[0] != null
            ? String(branchIds[0])
            : null;

      setCurrentUser({
        id: String(profile.user_id),
        fullName: profile.full_name || profile.username,
        email: profile.email,
        phone: profile.phone || '',
        role: primaryRole,
        branchId: primaryBranchId,
        branchIds,
        isActive: profile.is_active,
      });
    } catch {
      setCurrentUser(null);
      setApiConnected(false);
    } finally {
      setIsAuthChecking(false);
    }
  };

  useEffect(() => {
    void verifyCurrentSession();
  }, []);

  const syncFromBackend = async (opts?: {
    page?: number;
    pageSize?: number;
    categoryFilter?: string;
    statusFilter?: 'all' | 'active' | 'hidden';
    searchQuery?: string;
  }) => {
    const requestId = ++syncRequestIdRef.current;
    const targetPage = Math.max(1, opts?.page ?? productPage);
    const targetPageSize = Math.min(100, Math.max(1, opts?.pageSize ?? productPageSize));
    const targetCat = opts?.categoryFilter ?? productCategoryFilter;
    const targetStatus = opts?.statusFilter ?? productStatusFilter;
    const targetQ = (opts?.searchQuery ?? productSearchQuery).trim().slice(0, 255);

    setIsLoadingProducts(true);
    setProductsError(null);
    setCategoriesError(null);
    try {
      const healthRes = await apiRequest('/health', {}, true);
      if (requestId !== syncRequestIdRef.current) return;
      if (!healthRes.ok) {
        setApiConnected(false);
        setCategories([]);
        setProducts([]);
        setProductTotal(0);
        setProductAllTotal(0);
        setProductActiveTotal(0);
        setProductHiddenTotal(0);
        setCategoriesError('Không thể kết nối tới Backend API để tải danh mục.');
        setProductsError('Không thể kết nối tới Backend API để tải danh sách sản phẩm.');
        return;
      }
      setApiConnected(true);

      const isAdmin = Boolean(getStoredToken()) && currentUser?.role === 'ADMIN';
      const categoriesEndpoint = isAdmin ? '/admin/categories' : '/categories';
      const baseFilterQs = new URLSearchParams();
      if (targetCat && targetCat !== 'all' && /^\d+$/.test(targetCat)) {
        baseFilterQs.set('category_id', targetCat);
      }
      if (targetQ) {
        baseFilterQs.set('q', targetQ);
      }

      const listQs = new URLSearchParams(baseFilterQs);
      listQs.set('page', String(targetPage));
      listQs.set('page_size', String(targetPageSize));
      if (isAdmin && targetStatus === 'active') {
        listQs.set('is_active', 'true');
      } else if (isAdmin && targetStatus === 'hidden') {
        listQs.set('is_active', 'false');
      }
      const productsEndpoint = `${isAdmin ? '/admin/products' : '/products'}?${listQs.toString()}`;

      // Đếm chính xác Tổng / Đang bán / Tạm ẩn trên toàn bộ danh mục qua API Admin (PR #31)
      const hasCategoryOrSearch = Boolean(
        (targetCat && targetCat !== 'all' && /^\d+$/.test(targetCat)) || targetQ
      );
      const allCountQs = new URLSearchParams({ page: '1', page_size: '1' });
      const activeCountQs = new URLSearchParams({
        page: '1',
        page_size: '1',
        is_active: 'true',
      });

      const canReuseAllCount = !hasCategoryOrSearch && targetStatus === 'all';
      const canReuseActiveCount = !hasCategoryOrSearch && targetStatus === 'active';

      const [catRes, prodRes, allCountRes, activeCountRes] = await Promise.all([
        apiRequest<BackendCategoryOut[]>(
          categoriesEndpoint,
          { cache: 'no-store' },
          true
        ),
        apiRequest<BackendProductPage>(
          productsEndpoint,
          { cache: 'no-store' },
          true
        ),
        isAdmin && !canReuseAllCount
          ? apiRequest<BackendProductPage>(
              `/admin/products?${allCountQs.toString()}`,
              { cache: 'no-store' },
              true
            )
          : Promise.resolve(null),
        isAdmin && !canReuseActiveCount
          ? apiRequest<BackendProductPage>(
              `/admin/products?${activeCountQs.toString()}`,
              { cache: 'no-store' },
              true
            )
          : Promise.resolve(null),
      ]);
      if (requestId !== syncRequestIdRef.current) return;

      if (catRes.ok && Array.isArray(catRes.data)) {
        setCategories(catRes.data.map(mapCategoryOut));
      } else {
        setCategories([]);
        setCategoriesError(
          !catRes.ok
            ? catRes.error.message
            : 'Dữ liệu danh mục trả về từ API không hợp lệ.'
        );
      }

      if (prodRes.ok && Array.isArray(prodRes.data?.items)) {
        const mappedList = prodRes.data.items.map(mapProductSummary);
        const filteredTotal = Number(prodRes.data.total) || 0;
        if (targetPage > 1 && mappedList.length === 0 && filteredTotal > 0) {
          const lastValidPage = Math.max(1, Math.ceil(filteredTotal / targetPageSize));
          setProductPageState(lastValidPage);
          return;
        }
        const allTotal = isAdmin
          ? canReuseAllCount
            ? filteredTotal
            : allCountRes && allCountRes.ok
              ? Number(allCountRes.data?.total) || 0
              : filteredTotal
          : filteredTotal;
        const activeTotal = isAdmin
          ? canReuseActiveCount
            ? filteredTotal
            : activeCountRes && activeCountRes.ok
              ? Number(activeCountRes.data?.total) || 0
              : mappedList.filter((p) => p.isActive).length
          : filteredTotal;

        setProducts(mappedList);
        setProductTotal(filteredTotal);
        setProductAllTotal(allTotal);
        setProductActiveTotal(activeTotal);
        setProductHiddenTotal(Math.max(0, allTotal - activeTotal));
      } else {
        setProducts([]);
        setProductTotal(0);
        setProductAllTotal(0);
        setProductActiveTotal(0);
        setProductHiddenTotal(0);
        setProductsError(
          !prodRes.ok
            ? prodRes.error.message
            : 'Dữ liệu sản phẩm trả về từ API không hợp lệ.'
        );
      }
    } catch {
      if (requestId !== syncRequestIdRef.current) return;
      setApiConnected(false);
      setCategories([]);
      setProducts([]);
      setProductTotal(0);
      setProductAllTotal(0);
      setProductActiveTotal(0);
      setProductHiddenTotal(0);
      setCategoriesError(
        'Lỗi kết nối tới máy chủ Backend. Không thể tải danh mục sản phẩm.'
      );
      setProductsError(
        'Lỗi kết nối tới máy chủ Backend. Vui lòng kiểm tra server và bấm Thử lại.'
      );
    } finally {
      if (requestId === syncRequestIdRef.current) {
        setIsLoadingProducts(false);
      }
    }
  };

  const setProductPage = (nextPage: number) => {
    setProductPageState(Math.max(1, nextPage));
  };

  const setProductPageSize = (nextSize: number) => {
    const clamped = Math.min(100, Math.max(1, nextSize));
    setProductPageSizeState(clamped);
    setProductPageState(1);
  };

  const setProductCategoryFilter = (catId: string) => {
    setProductCategoryFilterState(catId);
    setProductPageState(1);
  };

  const setProductStatusFilter = (status: 'all' | 'active' | 'hidden') => {
    setProductStatusFilterState(status);
    setProductPageState(1);
  };

  const setProductSearchQuery = (q: string) => {
    setProductSearchQueryState(q);
    setProductPageState(1);
  };

  const refreshProducts = async () => {
    await syncFromBackend();
  };

  useEffect(() => {
    if (!currentUser || currentUser.role === 'CUSTOMER') {
      setCategories([]);
      setProducts([]);
      setProductTotal(0);
      setProductAllTotal(0);
      setProductActiveTotal(0);
      setProductHiddenTotal(0);
      setCategoriesError(null);
      setProductsError(null);
      setIsLoadingProducts(false);
      return;
    }
    void syncFromBackend();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [
    currentUser,
    productPage,
    productPageSize,
    productCategoryFilter,
    productStatusFilter,
    productSearchQuery,
  ]);

  const loginWithBackend = async (
    email: string,
    password: string
  ): Promise<LoginResult> => {
    clearAuthAlert();
    try {
      const res = await apiRequest<{
        access_token: string;
        token_type: string;
        user_id: number;
        username: string;
        roles: UserRole[];
        branch_ids: number[];
      }>(
        '/auth/login',
        {
          method: 'POST',
          body: JSON.stringify({ username: email.trim(), password }),
        },
        true
      );

      if (!res.ok) {
        return { ok: false, error: res.error.message };
      }

      const data = res.data;
      setApiConnected(true);
      setStoredToken(data.access_token, data.username || email.trim());

      const meRes = await apiRequest<{
        user_id: number;
        username: string;
        email: string;
        full_name: string;
        phone: string | null;
        is_active: boolean;
        roles: UserRole[];
        branch_ids: number[];
      }>('/auth/me', {}, true);

      const roles = meRes.ok ? meRes.data.roles : data.roles;
      const branchIds = meRes.ok
        ? Array.isArray(meRes.data.branch_ids)
          ? meRes.data.branch_ids
          : []
        : Array.isArray(data.branch_ids)
          ? data.branch_ids
          : [];
      const primaryRole: UserRole = roles?.[0] ?? 'CUSTOMER';
      const primaryBranchId =
        primaryRole === 'ADMIN'
          ? null
          : branchIds[0] != null
            ? String(branchIds[0])
            : null;

      const resolvedEmail = meRes.ok
        ? meRes.data.email
        : email.trim().toLowerCase();
      setStoredToken(data.access_token, resolvedEmail);

      setCurrentUser({
        id: String(meRes.ok ? meRes.data.user_id : data.user_id),
        fullName: meRes.ok
          ? meRes.data.full_name || meRes.data.username
          : data.username,
        email: resolvedEmail,
        phone: meRes.ok ? meRes.data.phone || '' : '',
        role: primaryRole,
        branchId: primaryBranchId,
        branchIds,
        isActive: meRes.ok ? meRes.data.is_active : true,
      });

      return { ok: true, role: primaryRole };
    } catch {
      setApiConnected(false);
      return {
        ok: false,
        error:
          'Không thể kết nối tới máy chủ Backend để xác thực đăng nhập. Vui lòng kiểm tra server và thử lại.',
      };
    }
  };

  const registerCustomerWithBackend = async (payload: {
    fullName: string;
    email: string;
    phone: string;
    password: string;
  }): Promise<LoginResult> => {
    clearAuthAlert();
    try {
      const cleanEmail = payload.email.trim().toLowerCase();
      const baseUsername =
        (cleanEmail.split('@')[0].replace(/[^a-zA-Z0-9_]/g, '') || 'user').slice(0, 45);
      const username = `${baseUsername}_${Math.floor(100 + Math.random() * 900)}`;

      const res = await apiRequest(
        '/auth/register',
        {
          method: 'POST',
          body: JSON.stringify({
            username,
            email: cleanEmail,
            password: payload.password,
            full_name: payload.fullName.trim(),
            phone: payload.phone.trim() || null,
          }),
        },
        true
      );

      if (!res.ok) {
        return { ok: false, error: res.error.message };
      }

      setApiConnected(true);
      return { ok: true };
    } catch {
      setApiConnected(false);
      return {
        ok: false,
        error:
          'Không thể kết nối tới máy chủ Backend để đăng ký tài khoản. Vui lòng kiểm tra server và thử lại.',
      };
    }
  };

  const logout = () => {
    setCurrentUser(null);
    clearAuthAlert();
    setStoredToken(null, null);
  };

  const syncCurrentUserProfile = (
    patch: Partial<Pick<AuthUser, 'fullName' | 'phone' | 'email' | 'isActive'>>
  ) => {
    setCurrentUser((prev) => (prev ? { ...prev, ...patch } : prev));
    if (patch.email) {
      setStoredToken(getStoredToken(), patch.email);
    }
  };

  const createProductAsync = async (
    input: Omit<CatalogProduct, 'id'>
  ): Promise<{ ok: true; data: CatalogProduct } | { ok: false; error: string }> => {
    const built = buildBackendProductWrite(input);
    if (!built.ok) {
      return { ok: false, error: built.error };
    }

    try {
      const res = await apiRequest<BackendProductDetail>('/admin/products', {
        method: 'POST',
        body: JSON.stringify(built.payload),
      });

      if (!res.ok) {
        return { ok: false, error: res.error.message };
      }

      setApiConnected(true);
      const mapped = mapProductDetail(res.data);
      setProductTotal((prev) => prev + 1);
      await syncFromBackend();
      notifyCatalogChanged({
        type: 'product_created',
        productId: mapped.id,
        isActive: mapped.isActive,
      });
      return { ok: true, data: mapped };
    } catch {
      return {
        ok: false,
        error: 'Không thể kết nối tới máy chủ Backend. Vui lòng kiểm tra server và thử lại.',
      };
    }
  };

  const updateProductAsync = async (
    id: string,
    input: Omit<CatalogProduct, 'id'>
  ): Promise<{ ok: true; data: CatalogProduct } | { ok: false; error: string }> => {
    const built = buildBackendProductWrite(input);
    if (!built.ok) {
      return { ok: false, error: built.error };
    }

    try {
      const res = await apiRequest<BackendProductDetail>(`/admin/products/${id}`, {
        method: 'PUT',
        body: JSON.stringify(built.payload),
      });

      if (!res.ok) {
        return { ok: false, error: res.error.message };
      }

      setApiConnected(true);
      const mapped = mapProductDetail(res.data);
      // Gọi lại API danh sách theo đúng bộ lọc / từ khóa tìm kiếm hiện tại
      await syncFromBackend();
      notifyCatalogChanged({
        type: 'product_updated',
        productId: mapped.id,
        isActive: mapped.isActive,
      });
      return { ok: true, data: mapped };
    } catch {
      return {
        ok: false,
        error: 'Không thể kết nối tới máy chủ Backend. Dữ liệu bạn nhập vẫn được giữ nguyên.',
      };
    }
  };

  const toggleProductActiveAsync = async (
    id: string,
    nextActive: boolean
  ): Promise<{ ok: true; data: CatalogProduct } | { ok: false; error: string }> => {
    try {
      const detailRes = await apiRequest<BackendProductDetail>(`/admin/products/${id}`);
      if (!detailRes.ok) {
        return { ok: false, error: detailRes.error.message };
      }

      const d = detailRes.data;
      const payload: BackendProductWrite = {
        category_id: d.category_id,
        product_name: d.product_name,
        slug: d.slug,
        description: d.description ?? null,
        base_price: Number(d.base_price),
        is_active: nextActive,
        variants: (d.variants ?? []).map((v) => ({
          variant_id: v.variant_id,
          sku: v.sku,
          color: v.color ?? null,
          size: v.size ?? null,
          price: Number(v.price),
          is_active: v.is_active,
          // Khi chỉ Ẩn/Hiện sản phẩm, gửi images: null để Backend giữ nguyên toàn bộ ảnh hiện có
          images: null,
        })),
        images: null,
      };

      const putRes = await apiRequest<BackendProductDetail>(`/admin/products/${id}`, {
        method: 'PUT',
        body: JSON.stringify(payload),
      });

      if (!putRes.ok) {
        return { ok: false, error: putRes.error.message };
      }

      const mapped = mapProductDetail(putRes.data);
      // Đồng bộ lại danh sách và thống kê Đang bán / Tạm ẩn theo bộ lọc hiện tại
      await syncFromBackend();
      notifyCatalogChanged({
        type: 'product_visibility_changed',
        productId: mapped.id,
        isActive: mapped.isActive,
      });
      return { ok: true, data: mapped };
    } catch {
      return {
        ok: false,
        error:
          'Không thể kết nối tới máy chủ Backend để cập nhật trạng thái hiển thị sản phẩm.',
      };
    }
  };

  const fetchAdminProductById = async (
    id: string
  ): Promise<{ ok: true; data: CatalogProduct } | { ok: false; error: string }> => {
    try {
      const endpoint =
        currentUser?.role === 'ADMIN' ? `/admin/products/${id}` : `/products/${id}`;
      const res = await apiRequest<BackendProductDetail>(endpoint);
      if (!res.ok) {
        return { ok: false, error: res.error.message };
      }
      return { ok: true, data: mapProductDetail(res.data) };
    } catch {
      return {
        ok: false,
        error:
          'Không thể kết nối tới máy chủ Backend để nạp chi tiết sản phẩm theo ID.',
      };
    }
  };

  const value: AdminContextValue = {
    currentUser,
    loginWithBackend,
    registerCustomerWithBackend,
    logout,
    syncCurrentUserProfile,
    apiConnected,
    isAuthChecking,
    authAlert,
    clearAuthAlert,
    verifyCurrentSession,
    categories,
    products,
    productPage,
    productPageSize,
    productTotal,
    productAllTotal,
    productActiveTotal,
    productHiddenTotal,
    productCategoryFilter,
    productStatusFilter,
    productSearchQuery,
    setProductPage,
    setProductPageSize,
    setProductCategoryFilter,
    setProductStatusFilter,
    setProductSearchQuery,
    isLoadingProducts,
    productsError,
    categoriesError,
    createProductAsync,
    updateProductAsync,
    toggleProductActiveAsync,
    fetchAdminProductById,
    refreshProducts,
  };

  return <AdminContext.Provider value={value}>{children}</AdminContext.Provider>;
}

export function useAdminContext(): AdminContextValue {
  const ctx = useContext(AdminContext);
  if (!ctx) {
    throw new Error('useAdminContext must be used inside AdminProvider');
  }
  return ctx;
}
