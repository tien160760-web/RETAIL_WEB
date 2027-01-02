'use client';

import { AdminGuardShell } from '../../components/layout/AdminShell';
import { CategoriesManagementPage } from '../../views/CategoriesManagementPage';

export default function CategoriesRoutePage() {
  return (
    <AdminGuardShell
      pageTitle="Quản lý Danh mục"
      allowedRoles={['ADMIN']}
      featureName="Quản lý Danh mục sản phẩm"
      actorRequiredLabel="Quản trị viên (ADMIN)"
    >
      <CategoriesManagementPage />
    </AdminGuardShell>
  );
}
