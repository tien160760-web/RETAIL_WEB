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
      const isSafe = Boolean(from && from.startsWith('/') && !from.startsWith('//'));
      if (currentUser.role === 'CUSTOMER') {
        router.replace(isSafe && !from!.startsWith('/products') ? from! : '/shop');
      } else {
        router.replace(isSafe ? from! : '/products');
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
