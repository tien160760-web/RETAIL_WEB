
'use client';

import { useEffect, useState } from 'react';
import type { CatalogProduct } from '../types/dashboard';
import {
  CustomerCategory,
  fetchCustomerCategories,
  fetchCustomerProducts,
} from '../services/customerCatalog';

export function useCustomerCatalog() {
  const [products, setProducts] = useState<CatalogProduct[]>([]);
  const [categories, setCategories] = useState<CustomerCategory[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState('');

  useEffect(() => {
    let active = true;

    async function loadCatalog() {
      setIsLoading(true);
      setError('');

      const [productResult, categoryResult] = await Promise.allSettled([
        fetchCustomerProducts(),
        fetchCustomerCategories(),
      ]);

      if (!active) return;

      if (productResult.status === 'fulfilled') {
        setProducts(productResult.value);
      } else {
        setProducts([]);
        setError(
          productResult.reason instanceof Error
            ? productResult.reason.message
            : 'Không thể tải danh sách sản phẩm.'
        );
      }

      if (categoryResult.status === 'fulfilled') {
        setCategories(categoryResult.value);
      } else {
        setCategories([]);
        setError((previous) =>
          previous
            ? `${previous} Không thể tải danh mục.`
            : 'Không thể tải danh mục sản phẩm.'
        );
      }

      setIsLoading(false);
    }

    void loadCatalog();

    return () => {
      active = false;
    };
  }, []);

  return {
    products,
    categories,
    isLoading,
    isFallback: Boolean(error),
    error,
  };
}
