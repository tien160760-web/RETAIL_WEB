'use client';

import { Suspense, useEffect } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import { useAdminContext } from '../../../context/AdminContext';
import { CustomerLayout } from '../../../components/customer/CustomerLayout';
import { CustomerLoginPage } from '../../../views/customer/CustomerLoginPage';

function CustomerLoginInner() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const { currentUser, isAuthChecking } = useAdminContext();

  useEffect(() => {
    if (!isAuthChecking && currentUser) {
      const from = searchParams.get('from');
      const isSafe = Boolean(from && from.startsWith('/') && !from.startsWith('//') && !/[\\\x00-\x20\x7f]/.test(from));
      if (currentUser.role === 'CUSTOMER') {
        const isAllowedForCustomer =
          isSafe &&
          (from!.startsWith('/shop') ||
            (from!.startsWith('/customer/') &&
              !from!.startsWith('/customer/login') &&
              !from!.startsWith('/customer/register')));
        router.replace(isAllowedForCustomer ? from! : '/shop');
      } else {
        const isAllowedForStaff =
          isSafe &&
          !from!.startsWith('/customer/addresses') &&
          !from!.startsWith('/customer/login') &&
          !from!.startsWith('/customer/register');
        router.replace(isAllowedForStaff ? from! : '/products');
      }
    }
  }, [currentUser, isAuthChecking, router, searchParams]);

  return (
    <CustomerLayout>
      <CustomerLoginPage />
    </CustomerLayout>
  );
}

export default function CustomerLoginRoutePage() {
  return (
    <Suspense fallback={null}>
      <CustomerLoginInner />
    </Suspense>
  );
}
