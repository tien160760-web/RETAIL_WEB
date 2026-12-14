'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import type { CatalogProduct } from '../types/dashboard';
import {
  CUSTOMER_DEFAULT_PAGE_SIZE,
  CUSTOMER_SEARCH_MAX_LENGTH,
  type CustomerCategory,
  type CustomerProductSort,
  fetchCustomerCategories,
  fetchCustomerProductsPage,
  isNotFoundError,
  normalizeCustomerProductSort,
  subscribeCatalogChanged,
} from '../services/customerCatalog';

export interface UseCustomerCatalogOptions {
  page?: number;
  pageSize?: number;
  categoryId?: string | null;
  searchQuery?: string;
  sort?: CustomerProductSort;
}

export function useCustomerCategories() {
  const [categories, setCategories] = useState<CustomerCategory[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState('');

  useEffect(() => {
    let active = true;

    async function loadCategories() {
      setIsLoading(true);
      setError('');

      try {
        const result = await fetchCustomerCategories();
        if (!active) return;
        setCategories(result);
      } catch (err: unknown) {
        if (!active) return;
        setCategories([]);
        setError(
          err instanceof Error
            ? err.message
            : 'Không thể tải danh mục sản phẩm.'
        );
      } finally {
        if (active) setIsLoading(false);
      }
    }

    void loadCategories();

    return () => {
      active = false;
    };
  }, []);

  return {
    categories,
    isLoading,
    error,
  };
}

export function useCustomerCatalog(options: UseCustomerCatalogOptions = {}) {
  const requestedPage =
    typeof options.page === 'number' && Number.isFinite(options.page) && options.page >= 1
      ? Math.floor(options.page)
      : 1;
  const requestedPageSize =
    typeof options.pageSize === 'number' && Number.isFinite(options.pageSize)
      ? Math.min(100, Math.max(1, Math.floor(options.pageSize)))
      : CUSTOMER_DEFAULT_PAGE_SIZE;
  const categoryId =
    options.categoryId && options.categoryId !== 'all'
      ? options.categoryId
      : null;
  const searchQuery = (options.searchQuery ?? '')
    .trim()
    .slice(0, CUSTOMER_SEARCH_MAX_LENGTH);
  const sort = normalizeCustomerProductSort(options.sort);

  const { categories, error: categoriesError } = useCustomerCategories();

  const [products, setProducts] = useState<CatalogProduct[]>([]);
  const [page, setPage] = useState(requestedPage);
  const [pageSize, setPageSize] = useState(requestedPageSize);
  const [total, setTotal] = useState(0);
  const [totalPages, setTotalPages] = useState(1);
  const [isLoading, setIsLoading] = useState(true);
  const [productsError, setProductsError] = useState('');

  const requestIdRef = useRef(0);
  const lastRevalidateAtRef = useRef(0);

  const loadProducts = useCallback(
    async (background = false) => {
      const requestId = ++requestIdRef.current;

      if (!background) {
        setIsLoading(true);
      }
      setProductsError('');

      try {
        const result = await fetchCustomerProductsPage({
          page: requestedPage,
          pageSize: requestedPageSize,
          categoryId,
          q: searchQuery || undefined,
          sort,
        });

        if (requestId !== requestIdRef.current) return;

        setProducts(result.items);
        setPage(result.page);
        setPageSize(result.pageSize);
        setTotal(result.total);
        setTotalPages(result.totalPages);
      } catch (err: unknown) {
        if (requestId !== requestIdRef.current) return;

        setProducts([]);
        setTotal(0);
        setTotalPages(1);

        if (isNotFoundError(err)) {
          setProductsError('');
        } else {
          setProductsError(
            err instanceof Error
              ? err.message
              : 'Không thể tải danh sách sản phẩm.'
          );
        }
      } finally {
        if (requestId === requestIdRef.current) {
          setIsLoading(false);
        }
      }
    },
    [requestedPage, requestedPageSize, categoryId, searchQuery, sort]
  );

  useEffect(() => {
    void loadProducts(false);

    return () => {
      requestIdRef.current += 1;
    };
  }, [loadProducts]);

  useEffect(() => {
    const revalidate = () => {
      const now = Date.now();
      if (now - lastRevalidateAtRef.current < 800) return;
      lastRevalidateAtRef.current = now;
      void loadProducts(true);
    };

    const unsubscribe = subscribeCatalogChanged(() => {
      lastRevalidateAtRef.current = Date.now();
      void loadProducts(true);
    });

    const handleVisibility = () => {
      if (document.visibilityState === 'visible') {
        revalidate();
      }
    };

    const handleFocus = () => {
      revalidate();
    };

    document.addEventListener('visibilitychange', handleVisibility);
    window.addEventListener('focus', handleFocus);

    return () => {
      unsubscribe();
      document.removeEventListener('visibilitychange', handleVisibility);
      window.removeEventListener('focus', handleFocus);
    };
  }, [loadProducts]);

  const error = [productsError, categoriesError].filter(Boolean).join(' ');

  return {
    products,
    categories,
    page,
    pageSize,
    total,
    totalPages,
    isLoading,
    isFallback: Boolean(error),
    error,
    reload: () => void loadProducts(false),
  };
}
