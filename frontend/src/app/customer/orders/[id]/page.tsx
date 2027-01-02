'use client';

import { CustomerLayout } from '../../../../components/customer/CustomerLayout';
import { CustomerOrderDetailPage } from '../../../../views/customer/CustomerOrderDetailPage';

export default function CustomerOrderDetailRoutePage() {
  return (
    <CustomerLayout>
      <CustomerOrderDetailPage />
    </CustomerLayout>
  );
}
