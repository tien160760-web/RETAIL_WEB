'use client';

import { AdminGuardShell } from '../../components/layout/AdminShell';
import { SuppliersManagementPage } from '../../views/SuppliersManagementPage';

export default function SuppliersRoutePage() {
  return (
    <AdminGuardShell
      pageTitle="Quản lý Nhà cung cấp"
      allowedRoles={['ADMIN', 'BRANCH_MANAGER']}
      featureName="Quản lý Nhà cung cấp"
      actorRequiredLabel="Quản trị viên (ADMIN) hoặc Quản lý chi nhánh"
    >
      <SuppliersManagementPage />
    </AdminGuardShell>
  );
}
