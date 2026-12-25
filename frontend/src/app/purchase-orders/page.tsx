'use client';

import { AdminGuardShell } from '../../components/layout/AdminShell';
import { PurchaseOrdersPage } from '../../views/PurchaseOrdersPage';

export default function PurchaseOrdersRoutePage() {
  return (
    <AdminGuardShell
      pageTitle="Đơn nhập hàng"
      allowedRoles={['ADMIN', 'BRANCH_MANAGER', 'WAREHOUSE_STAFF']}
      featureName="Quản lý Đơn nhập hàng"
      actorRequiredLabel="Quản trị viên, Quản lý chi nhánh hoặc Nhân viên kho"
    >
      <PurchaseOrdersPage />
    </AdminGuardShell>
  );
}
