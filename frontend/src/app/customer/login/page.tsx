'use client';

import { Suspense, useEffect } from 'react';
import { useRouter } from 'next/navigation';
import { useAdminContext } from '../../../context/AdminContext';
import { CustomerLayout } from '../../../components/customer/CustomerLayout';
import { CustomerLoginPage } from '../../../views/customer/CustomerLoginPage';

function CustomerLoginInner() {
  const router = useRouter();
  const { currentUser, isAuthChecking } = useAdminContext();

  useEffect(() => {
    if (!isAuthChecking && currentUser) {
      router.replace(currentUser.role === 'CUSTOMER' ? '/shop' : '/products');
    }
  }, [currentUser, isAuthChecking, router]);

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
