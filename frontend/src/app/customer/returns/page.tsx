'use client';

import { Suspense } from 'react';
import { CustomerLayout } from '../../../components/customer/CustomerLayout';
import { CustomerReturnsPage } from '../../../views/customer/CustomerReturnsPage';

export default function CustomerReturnsRoutePage() {
  return (
    <CustomerLayout>
      <Suspense
        fallback={
          <div className="customer-page">
            <div className="customer-loading">Đang tải trả hàng &amp; hoàn tiền...</div>
          </div>
        }
      >
        <CustomerReturnsPage />
      </Suspense>
    </CustomerLayout>
  );
}
