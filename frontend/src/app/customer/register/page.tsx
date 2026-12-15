'use client';

import { useEffect } from 'react';
import { useRouter } from 'next/navigation';
import { useAdminContext } from '../../../context/AdminContext';
import { CustomerLayout } from '../../../components/customer/CustomerLayout';
import { CustomerRegisterPage } from '../../../views/customer/CustomerRegisterPage';

export default function CustomerRegisterRoutePage() {
  const router = useRouter();
  const { currentUser, isAuthChecking } = useAdminContext();

  useEffect(() => {
    if (!isAuthChecking && currentUser) {
      router.replace(currentUser.role === 'CUSTOMER' ? '/shop' : '/products');
    }
  }, [currentUser, isAuthChecking, router]);

  return (
    <CustomerLayout>
      <CustomerRegisterPage />
    </CustomerLayout>
  );
}
