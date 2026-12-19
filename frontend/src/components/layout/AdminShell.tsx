'use client';

import React, { useEffect } from 'react';
import { usePathname, useRouter } from 'next/navigation';
import {
  AlertCircle,
  ArrowLeft,
  Loader2,
  LogOut,
  ShieldAlert,
  X,
} from 'lucide-react';
import { useAdminContext } from '../../context/AdminContext';
import { AdminLayout } from './AdminLayout';
import { ROLE_LABELS, UserRole } from '../../types/dashboard';

export function RoleGuard({
  allowedRoles,
  featureName,
  actorRequiredLabel,
  children,
}: {
  allowedRoles: UserRole[];
  featureName: string;
  actorRequiredLabel: string;
  children: React.ReactNode;
}) {
  const router = useRouter();
  const { currentUser, logout } = useAdminContext();
  const userRole = currentUser?.role ?? 'CUSTOMER';

  if (allowedRoles.includes(userRole)) {
    return <>{children}</>;
  }

  const currentRoleLabel = ROLE_LABELS[userRole] ?? userRole;
  const fallbackPath = '/products';

  return (
    <div className="my-8 max-w-[560px] mx-auto polaris-card p-6 text-center space-y-4">
      <div className="w-12 h-12 rounded-full bg-[#FEF2F2] border border-[#FECACA] text-[#DC2626] flex items-center justify-center mx-auto">
        <ShieldAlert className="w-6 h-6" />
      </div>
      <div className="space-y-1.5">
        <span className="inline-block px-2.5 py-0.5 rounded-full bg-[#FEF2F2] border border-[#FECACA] text-[#B91C1C] text-[11.5px] font-bold">
          403 Forbidden · Từ chối truy cập
        </span>
        <h2 className="text-[18px] font-bold text-[#09090B]">
          Bạn không có quyền sử dụng chức năng &ldquo;{featureName}&rdquo;
        </h2>
        <p className="text-[13px] text-[#52525B] leading-relaxed">
          Chức năng này chỉ dành cho vai trò:{' '}
          <strong className="text-[#09090B]">{actorRequiredLabel}</strong>. Tài khoản
          hiện tại của bạn (<strong className="font-mono">{currentUser?.email}</strong>) đang
          có vai trò <strong className="text-[#2563EB]">{currentRoleLabel}</strong>.
        </p>
      </div>
      <div className="pt-2 flex flex-wrap items-center justify-center gap-2">
        {userRole === 'CUSTOMER' ? (
          <button
            type="button"
            onClick={() => router.replace('/shop')}
            className="h-[36px] px-4 rounded-[8px] bg-[#18181B] hover:bg-[#27272A] text-white text-[12.5px] font-semibold inline-flex items-center gap-1.5 cursor-pointer"
          >
            <ArrowLeft className="w-3.5 h-3.5" />
            <span>Quay về Cửa hàng</span>
          </button>
        ) : (
          <button
            type="button"
            onClick={() => router.replace(fallbackPath)}
            className="h-[36px] px-4 rounded-[8px] bg-[#18181B] hover:bg-[#27272A] text-white text-[12.5px] font-semibold inline-flex items-center gap-1.5 cursor-pointer"
          >
            <ArrowLeft className="w-3.5 h-3.5" />
            <span>Quay về màn hình được phân quyền</span>
          </button>
        )}
        <button
          type="button"
          onClick={() => {
            logout();
            router.replace('/login');
          }}
          className="h-[36px] px-4 rounded-[8px] border border-[#E4E4E7] bg-white hover:bg-[#FEF2F2] hover:border-[#FCA5A5] text-[#18181B] hover:text-[#DC2626] text-[12.5px] font-semibold inline-flex items-center gap-1.5 cursor-pointer"
        >
          <LogOut className="w-3.5 h-3.5" />
          <span>Đăng xuất &amp; Đổi tài khoản Admin</span>
        </button>
      </div>
    </div>
  );
}

export function GlobalAuthBanner() {
  const { authAlert, clearAuthAlert } = useAdminContext();
  if (!authAlert) return null;

  return (
    <div className="mb-4 p-3.5 rounded-[10px] bg-[#FEF2F2] border border-[#FECACA] flex items-center justify-between gap-3 text-[13px] text-[#991B1B]">
      <div className="flex items-center gap-2.5">
        <AlertCircle className="w-4 h-4 text-[#DC2626] shrink-0" />
        <span>
          <strong>HTTP {authAlert.status}:</strong> {authAlert.message}
        </span>
      </div>
      <button
        type="button"
        onClick={clearAuthAlert}
        className="w-6 h-6 rounded hover:bg-[#FEE2E2] flex items-center justify-center cursor-pointer"
      >
        <X className="w-3.5 h-3.5" />
      </button>
    </div>
  );
}

export function AdminGuardShell({
  pageTitle,
  allowedRoles,
  featureName,
  actorRequiredLabel,
  children,
}: {
  pageTitle: string;
  allowedRoles?: UserRole[];
  featureName?: string;
  actorRequiredLabel?: string;
  children: React.ReactNode;
}) {
  const router = useRouter();
  const pathname = usePathname();
  const { currentUser, isAuthChecking, authAlert } = useAdminContext();

  useEffect(() => {
    if (!isAuthChecking && !currentUser) {
      const qs = new URLSearchParams();
      if (pathname && pathname !== '/login') {
        qs.set('from', pathname);
      }
      if (authAlert?.status === 401) {
        qs.set('expired', '1');
      }
      const query = qs.toString();
      router.replace(query ? `/login?${query}` : '/login');
    }
  }, [isAuthChecking, currentUser, pathname, router, authAlert]);

  if (isAuthChecking || !currentUser) {
    return (
      <div className="min-h-screen w-full bg-[#FAFAFA] flex flex-col items-center justify-center p-4">
        <div className="polaris-card px-6 py-5 flex items-center gap-3">
          <Loader2 className="w-5 h-5 text-[#2563EB] animate-spin" />
          <div className="text-left">
            <p className="text-[13.5px] font-semibold text-[#09090B]">
              Đang kiểm tra trạng thái đăng nhập &amp; phân quyền...
            </p>
            <p className="text-[11.5px] text-[#71717A]">
              Xác thực JWT Token với Backend API (/api/v1/auth/me)
            </p>
          </div>
        </div>
      </div>
    );
  }

  // Mục 2.1 & Tiêu chí 4: Chặn tài khoản CUSTOMER truy cập mọi URL quản trị
  if (currentUser.role === 'CUSTOMER') {
    return (
      <AdminLayout pageTitle="Khu vực Quản trị (Hạn chế quyền truy cập)">
        <GlobalAuthBanner />
        <RoleGuard
          allowedRoles={['ADMIN']}
          featureName="Khu vực Quản trị (Admin Backoffice)"
          actorRequiredLabel="Quản trị viên (ADMIN)"
        >
          <div />
        </RoleGuard>
      </AdminLayout>
    );
  }

  return (
    <AdminLayout pageTitle={pageTitle}>
      <GlobalAuthBanner />
      {allowedRoles && featureName && actorRequiredLabel ? (
        <RoleGuard
          allowedRoles={allowedRoles}
          featureName={featureName}
          actorRequiredLabel={actorRequiredLabel}
        >
          {children}
        </RoleGuard>
      ) : (
        children
      )}
    </AdminLayout>
  );
}
