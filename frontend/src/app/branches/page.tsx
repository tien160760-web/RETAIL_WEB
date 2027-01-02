'use client';

import { AdminGuardShell } from '../../components/layout/AdminShell';
import { BranchesManagementPage } from '../../views/BranchesManagementPage';

export default function BranchesRoutePage() {
  return (
    <AdminGuardShell
      pageTitle="Quản lý Chi nhánh"
      allowedRoles={['ADMIN']}
      featureName="Quản lý Chi nhánh"
      actorRequiredLabel="Quản trị viên (ADMIN)"
    >
      <BranchesManagementPage />
    </AdminGuardShell>
  );
}
