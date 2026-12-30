'use client';

import { AdminGuardShell } from '../../components/layout/AdminShell';
import { InventoryAdjustmentsPage } from '../../views/InventoryAdjustmentsPage';

export default function InventoryAdjustmentsRoutePage() {
  return (
    <AdminGuardShell
      pageTitle="Kiểm kê & Điều chỉnh tồn kho"
      allowedRoles={['ADMIN', 'BRANCH_MANAGER', 'WAREHOUSE_STAFF']}
      featureName="Kiểm kê & Điều chỉnh tồn kho"
      actorRequiredLabel="Quản trị viên, Quản lý chi nhánh hoặc Nhân viên kho"
    >
      <InventoryAdjustmentsPage />
    </AdminGuardShell>
  );
}
