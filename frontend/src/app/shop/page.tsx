'use client';

import { CustomerLayout } from '../../components/customer/CustomerLayout';
import { CustomerHomePage } from '../../views/customer/CustomerHomePage';

export default function ShopHomeRoutePage() {
  return (
    <CustomerLayout>
      <CustomerHomePage />
    </CustomerLayout>
  );
}
