'use client';

import { AdminGuardShell } from '../../components/layout/AdminShell';
import { CouponsManagementPage } from '../../views/CouponsManagementPage';

export default function CouponsRoutePage() {
  return (
    <AdminGuardShell
      pageTitle="Quản lý Mã giảm giá"
      allowedRoles={['ADMIN']}
      featureName="Quản lý Mã giảm giá"
      actorRequiredLabel="Quản trị viên (ADMIN)"
    >
      <CouponsManagementPage />
    </AdminGuardShell>
  );
}
