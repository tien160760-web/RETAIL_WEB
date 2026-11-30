'use client';

import { CustomerLayout } from '../../../../components/customer/CustomerLayout';
import { CustomerProductDetailPage } from '../../../../views/customer/CustomerProductDetailPage';

export default function ShopProductDetailRoutePage() {
  return (
    <CustomerLayout>
      <CustomerProductDetailPage />
    </CustomerLayout>
  );
}
