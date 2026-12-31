'use client';

import { CustomerLayout } from '../../../components/customer/CustomerLayout';
import { CustomerCheckoutPage } from '../../../views/customer/CustomerCheckoutPage';

export default function ShopCheckoutRoutePage() {
  return (
    <CustomerLayout>
      <CustomerCheckoutPage />
    </CustomerLayout>
  );
}
