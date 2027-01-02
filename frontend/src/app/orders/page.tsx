'use client';

import { AdminGuardShell } from '../../components/layout/AdminShell';
import { OrdersManagementPage } from '../../views/OrdersManagementPage';

export default function OrdersRoutePage() {
  return (
    <AdminGuardShell
      pageTitle="Quản lý Đơn bán & Giao hàng"
      allowedRoles={['SALES_STAFF']}
      featureName="Quản lý Đơn bán & Giao hàng"
      actorRequiredLabel="Nhân viên bán hàng"
    >
      <OrdersManagementPage />
    </AdminGuardShell>
  );
}
