'use client';

import { Suspense } from 'react';
import { AdminGuardShell } from '../../components/layout/AdminShell';
import { PurchaseReceiptsPage } from '../../views/PurchaseReceiptsPage';

export default function PurchaseReceiptsRoutePage() {
  return (
    <AdminGuardShell
      pageTitle="Nhận hàng & Nhập kho"
      allowedRoles={['ADMIN', 'BRANCH_MANAGER', 'WAREHOUSE_STAFF']}
      featureName="Nhận hàng & Nhập kho"
      actorRequiredLabel="Quản trị viên, Quản lý chi nhánh hoặc Nhân viên kho"
    >
      <Suspense fallback={null}>
        <PurchaseReceiptsPage />
      </Suspense>
    </AdminGuardShell>
  );
}
