'use client';

import { AdminGuardShell } from '../../components/layout/AdminShell';
import { StockTransfersPage } from '../../views/StockTransfersPage';

export default function StockTransfersRoutePage() {
  return (
    <AdminGuardShell
      pageTitle="Điều chuyển kho liên chi nhánh"
      allowedRoles={['ADMIN', 'BRANCH_MANAGER', 'WAREHOUSE_STAFF']}
      featureName="Điều chuyển kho liên chi nhánh"
      actorRequiredLabel="Quản trị viên, Quản lý chi nhánh hoặc Nhân viên kho"
    >
      <StockTransfersPage />
    </AdminGuardShell>
  );
}
