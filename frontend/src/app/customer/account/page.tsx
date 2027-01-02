'use client';

import { CustomerLayout } from '../../../components/customer/CustomerLayout';
import { CustomerAccountPage } from '../../../views/customer/CustomerAccountPage';

export default function CustomerAccountRoutePage() {
  return (
    <CustomerLayout>
      <CustomerAccountPage />
    </CustomerLayout>
  );
}
