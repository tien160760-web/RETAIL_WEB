'use client';

import { Suspense } from 'react';
import { CustomerLayout } from '../../../components/customer/CustomerLayout';
import { CustomerReviewsPage } from '../../../views/customer/CustomerReviewsPage';

export default function CustomerReviewsRoutePage() {
  return (
    <CustomerLayout>
      <Suspense
        fallback={
          <div className="customer-page">
            <div className="customer-loading">Đang tải đánh giá...</div>
          </div>
        }
      >
        <CustomerReviewsPage />
      </Suspense>
    </CustomerLayout>
  );
}
