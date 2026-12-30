'use client';

import { AdminGuardShell } from '../../components/layout/AdminShell';
import { StaffManagementPage } from '../../views/StaffManagementPage';

export default function StaffRoutePage() {
  return (
    <AdminGuardShell
      pageTitle="Nhân viên & Phân quyền"
      allowedRoles={['ADMIN']}
      featureName="Quản lý Nhân viên & Phân quyền"
      actorRequiredLabel="Quản trị viên (ADMIN)"
    >
      <StaffManagementPage />
    </AdminGuardShell>
  );
}
