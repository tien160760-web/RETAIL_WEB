'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import type { CatalogProduct } from '../types/dashboard';
import {
  CUSTOMER_DEFAULT_PAGE_SIZE,
  CUSTOMER_SEARCH_MAX_LENGTH,
  type CustomerCategory,
  type CustomerErrorInfo,
  type CustomerProductSort,
  classifyCustomerError,
  fetchCustomerCategories,
  fetchCustomerProductsPage,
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
  const [errorInfo, setErrorInfo] = useState<CustomerErrorInfo | null>(null);

  const loadCategories = useCallback(async () => {
    setIsLoading(true);
    setErrorInfo(null);

    try {
      const result = await fetchCustomerCategories();
      setCategories(result);
    } catch (err: unknown) {
      setCategories([]);
      setErrorInfo(classifyCustomerError(err));
    } finally {
      setIsLoading(false);
    }
  }, []);

  useEffect(() => {
    let active = true;

    async function run() {
      setIsLoading(true);
      setErrorInfo(null);

      try {
        const result = await fetchCustomerCategories();
        if (!active) return;
        setCategories(result);
      } catch (err: unknown) {
        if (!active) return;
        setCategories([]);
        setErrorInfo(classifyCustomerError(err));
      } finally {
        if (active) setIsLoading(false);
      }
    }

    void run();

    return () => {
      active = false;
    };
  }, []);

  return {
    categories,
    isLoading,
    error: errorInfo?.message ?? '',
    errorInfo,
    reload: () => void loadCategories(),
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

  const {
    categories,
    errorInfo: categoriesErrorInfo,
    reload: reloadCategories,
  } = useCustomerCategories();

  const [products, setProducts] = useState<CatalogProduct[]>([]);
  const [page, setPage] = useState(requestedPage);
  const [pageSize, setPageSize] = useState(requestedPageSize);
  const [total, setTotal] = useState(0);
  const [totalPages, setTotalPages] = useState(1);
  const [isLoading, setIsLoading] = useState(true);
  const [productsErrorInfo, setProductsErrorInfo] = useState<CustomerErrorInfo | null>(null);
  const [isNotFound, setIsNotFound] = useState(false);

  const requestIdRef = useRef(0);
  const lastRevalidateAtRef = useRef(0);

  const loadProducts = useCallback(
    async (background = false) => {
      const requestId = ++requestIdRef.current;

      if (!background) {
        setIsLoading(true);
        setProductsErrorInfo(null);
        setIsNotFound(false);
      }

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
        setProductsErrorInfo(null);
        setIsNotFound(false);
      } catch (err: unknown) {
        if (requestId !== requestIdRef.current) return;

        const classified = classifyCustomerError(err);

        if (classified.kind === 'not_found') {
          setProducts([]);
          setTotal(0);
          setTotalPages(1);
          setProductsErrorInfo(null);
          setIsNotFound(true);
        } else {
          if (!background) {
            setProducts([]);
            setTotal(0);
            setTotalPages(1);
          }
          setIsNotFound(false);
          setProductsErrorInfo(classified);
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

  const error = [productsErrorInfo?.message, categoriesErrorInfo?.message]
    .filter(Boolean)
    .join(' ');

  const reload = useCallback(() => {
    if (categoriesErrorInfo) {
      reloadCategories();
    }
    void loadProducts(false);
  }, [categoriesErrorInfo, loadProducts, reloadCategories]);

  return {
    products,
    categories,
    page,
    pageSize,
    total,
    totalPages,
    isLoading,
    isNotFound,
    productsError: productsErrorInfo,
    categoriesError: categoriesErrorInfo,
    isFallback: Boolean(error),
    error,
    reload,
  };
}
