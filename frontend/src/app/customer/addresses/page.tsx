'use client';

import { Suspense } from 'react';
import { CustomerLayout } from '../../../components/customer/CustomerLayout';
import { CustomerAddressesPage } from '../../../views/customer/CustomerAddressesPage';

export default function CustomerAddressesRoutePage() {
  return (
    <CustomerLayout>
      <Suspense
        fallback={
          <div className="customer-page">
            <div className="customer-loading">Đang tải danh sách địa chỉ...</div>
          </div>
        }
      >
        <CustomerAddressesPage />
      </Suspense>
    </CustomerLayout>
  );
}
