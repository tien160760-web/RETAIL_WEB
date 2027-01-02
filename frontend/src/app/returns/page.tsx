'use client';

import { AdminGuardShell } from '../../components/layout/AdminShell';
import { ReturnsManagementPage } from '../../views/ReturnsManagementPage';

export default function ReturnsRoutePage() {
  return (
    <AdminGuardShell
      pageTitle="Xử lý trả hàng & Hoàn tiền"
      allowedRoles={['SALES_STAFF']}
      featureName="Xử lý trả hàng & Hoàn tiền"
      actorRequiredLabel="Nhân viên bán hàng"
    >
      <ReturnsManagementPage />
    </AdminGuardShell>
  );
}
