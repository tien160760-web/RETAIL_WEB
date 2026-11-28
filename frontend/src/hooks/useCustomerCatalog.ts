import { useEffect, useState } from 'react';
import type { CatalogProduct } from '../types/dashboard';
import { useAdminContext } from '../context/AdminContext';
import { fetchCustomerProducts } from '../services/customerCatalog';

export function useCustomerCatalog() {
  const { products: adminProducts, categories } = useAdminContext();
  const [apiProducts, setApiProducts] = useState<CatalogProduct[] | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [isFallback, setIsFallback] = useState(false);

  useEffect(() => {
    let active = true;
    setIsLoading(true);
    fetchCustomerProducts()
      .then((items) => {
        if (!active) return;
        setApiProducts(items);
        setIsFallback(false);
      })
      .catch(() => {
        if (!active) return;
        setApiProducts(null);
        setIsFallback(true);
      })
      .finally(() => {
        if (active) setIsLoading(false);
      });

    return () => {
      active = false;
    };
  }, []);

  const products = (apiProducts ?? adminProducts).filter((product) => product.isActive);

  return {
    products,
    categories,
    isLoading,
    isFallback,
  };
}
