'use client';

import { AdminGuardShell } from '../../../../components/layout/AdminShell';
import { CatalogPage } from '../../../../views/CatalogPage';

export default function EditProductRoutePage() {
  return (
    <AdminGuardShell
      pageTitle="Chỉnh sửa Sản phẩm"
      allowedRoles={['ADMIN']}
      featureName="Chỉnh sửa sản phẩm"
      actorRequiredLabel="Quản trị viên (ADMIN)"
    >
      <CatalogPage routeAction="edit" />
    </AdminGuardShell>
  );
}
