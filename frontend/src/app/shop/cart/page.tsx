'use client';

import { CustomerLayout } from '../../../components/customer/CustomerLayout';
import { CustomerCartPage } from '../../../views/customer/CustomerCartPage';

export default function ShopCartRoutePage() {
  return (
    <CustomerLayout>
      <CustomerCartPage />
    </CustomerLayout>
  );
}
