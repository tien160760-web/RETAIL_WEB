'use client';

import { Suspense } from 'react';
import { CustomerLayout } from '../../../components/customer/CustomerLayout';
import { CustomerOrdersPage } from '../../../views/customer/CustomerOrdersPage';

export default function CustomerOrdersRoutePage() {
  return (
    <CustomerLayout>
      <Suspense
        fallback={
          <div className="customer-page">
            <div className="customer-loading">Đang tải đơn hàng...</div>
          </div>
        }
      >
        <CustomerOrdersPage />
      </Suspense>
    </CustomerLayout>
  );
}
