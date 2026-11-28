'use client';

import { AdminGuardShell } from '../../../components/layout/AdminShell';
import { CatalogPage } from '../../../views/CatalogPage';

export default function NewProductRoutePage() {
  return (
    <AdminGuardShell
      pageTitle="Thêm Sản phẩm mới"
      allowedRoles={['ADMIN']}
      featureName="Thêm sản phẩm mới"
      actorRequiredLabel="Quản trị viên (ADMIN)"
    >
      <CatalogPage routeAction="create" />
    </AdminGuardShell>
  );
}
