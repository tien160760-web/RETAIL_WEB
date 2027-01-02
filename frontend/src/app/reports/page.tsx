'use client';

import { AdminGuardShell } from '../../components/layout/AdminShell';
import { ReportsPage } from '../../views/ReportsPage';

export default function ReportsRoutePage() {
  return (
    <AdminGuardShell
      pageTitle="Báo cáo & Thống kê kinh doanh"
      allowedRoles={['ADMIN', 'BRANCH_MANAGER']}
      featureName="Báo cáo & Thống kê kinh doanh"
      actorRequiredLabel="Quản trị viên hoặc Quản lý chi nhánh"
    >
      <ReportsPage />
    </AdminGuardShell>
  );
}
