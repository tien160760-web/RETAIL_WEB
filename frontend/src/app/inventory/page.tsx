'use client';

import { AdminGuardShell } from '../../components/layout/AdminShell';
import { InventoryManagementPage } from '../../views/InventoryManagementPage';

export default function InventoryRoutePage() {
  return (
    <AdminGuardShell
      pageTitle="Tồn kho & Biến động kho"
      allowedRoles={['ADMIN', 'BRANCH_MANAGER', 'WAREHOUSE_STAFF']}
      featureName="Tra cứu Tồn kho & Lịch sử biến động"
      actorRequiredLabel="Quản trị viên, Quản lý chi nhánh hoặc Nhân viên kho"
    >
      <InventoryManagementPage />
    </AdminGuardShell>
  );
}
