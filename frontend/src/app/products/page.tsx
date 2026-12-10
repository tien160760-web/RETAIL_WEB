'use client';

import { AdminGuardShell } from '../../components/layout/AdminShell';
import { CatalogPage } from '../../views/CatalogPage';

export default function ProductsRoutePage() {
  return (
    <AdminGuardShell pageTitle="Quản lý Danh mục & Sản phẩm">
      <CatalogPage />
    </AdminGuardShell>
  );
}
