'use client';

import { CustomerLayout } from '../../../components/customer/CustomerLayout';
import { CustomerAddressesPage } from '../../../views/customer/CustomerAddressesPage';

export default function CustomerAddressesRoutePage() {
  return (
    <CustomerLayout>
      <CustomerAddressesPage />
    </CustomerLayout>
  );
}
