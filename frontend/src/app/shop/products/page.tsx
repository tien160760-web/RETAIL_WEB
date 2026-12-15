'use client';

import { Suspense } from 'react';
import { CustomerLayout } from '../../../components/customer/CustomerLayout';
import { CustomerProductListPage } from '../../../views/customer/CustomerProductListPage';

export default function ShopProductsRoutePage() {
  return (
    <CustomerLayout>
      <Suspense
        fallback={
          <div className="customer-page">
            <div className="customer-loading">Đang tải sản phẩm...</div>
          </div>
        }
      >
        <CustomerProductListPage />
      </Suspense>
    </CustomerLayout>
  );
}
