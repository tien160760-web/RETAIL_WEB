'use client';

import { Suspense, useEffect } from 'react';
import { useRouter } from 'next/navigation';
import { useAdminContext } from '../../context/AdminContext';
import { LoginPage } from '../../views/LoginPage';

function LoginRouteInner() {
  const router = useRouter();
  const { currentUser, isAuthChecking } = useAdminContext();

  useEffect(() => {
    if (!isAuthChecking && currentUser && currentUser.role !== 'CUSTOMER') {
      router.replace('/products');
    }
  }, [currentUser, isAuthChecking, router]);

  return <LoginPage />;
}

export default function LoginRoutePage() {
  return (
    <Suspense fallback={null}>
      <LoginRouteInner />
    </Suspense>
  );
}
