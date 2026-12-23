'use client';

import { useCallback, useEffect, useRef, type ReactNode } from 'react';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { LogOut, MapPin, ShoppingBag, UserRound } from 'lucide-react';
import { useAdminContext } from '../../context/AdminContext';

type CustomerAccountShellProps = {
  children: (helpers: { handleSessionExpired: () => void }) => ReactNode;
};

export function CustomerAccountShell({ children }: CustomerAccountShellProps) {
  const router = useRouter();
  const pathname = usePathname();
  const { currentUser, isAuthChecking, logout } = useAdminContext();

  useEffect(() => {
    if (!isAuthChecking && !currentUser) {
      const from = pathname ? `&from=${encodeURIComponent(pathname)}` : '';
      router.replace(`/customer/login?${from.replace(/^&/, '')}`);
    }
  }, [currentUser, isAuthChecking, pathname, router]);

  const pathnameRef = useRef(pathname);
  const logoutRef = useRef(logout);
  useEffect(() => {
    pathnameRef.current = pathname;
  }, [pathname]);
  useEffect(() => {
    logoutRef.current = logout;
  }, [logout]);

  const handleSessionExpired = useCallback(() => {
    logoutRef.current();
    const currentPath = pathnameRef.current;
    const from = currentPath ? `&from=${encodeURIComponent(currentPath)}` : '';
    router.replace(`/customer/login?expired=1${from}`);
  }, [router]);

  const handleLogout = () => {
    logout();
    router.replace('/shop');
  };

  if (isAuthChecking || !currentUser) {
    return (
      <div className="customer-page">
        <div className="customer-loading">Đang kiểm tra phiên đăng nhập...</div>
      </div>
    );
  }

  return (
    <div className="customer-page customer-account-page">
      <div className="customer-account-layout">
        <aside className="customer-account-sidebar" aria-label="Điều hướng tài khoản">
          <div className="customer-account-summary">
            <span className="customer-account-avatar" aria-hidden="true">
              <UserRound size={22} />
            </span>
            <div>
              <strong>{currentUser.fullName}</strong>
              <small title={currentUser.email}>{currentUser.email}</small>
            </div>
          </div>

          <nav className="customer-account-nav">
            <Link
              href="/customer/account"
              className={pathname === '/customer/account' ? 'is-active' : ''}
            >
              <UserRound size={16} />
              <span>Thông tin cá nhân</span>
            </Link>
            <Link
              href="/customer/addresses"
              className={pathname === '/customer/addresses' ? 'is-active' : ''}
            >
              <MapPin size={16} />
              <span>Sổ địa chỉ nhận hàng</span>
            </Link>
            <Link href="/shop/products">
              <ShoppingBag size={16} />
              <span>Tiếp tục mua sắm</span>
            </Link>
            <button
              type="button"
              className="customer-account-logout"
              onClick={handleLogout}
            >
              <LogOut size={16} />
              <span>Đăng xuất</span>
            </button>
          </nav>
        </aside>

        <section className="customer-account-content">
          {children({ handleSessionExpired })}
        </section>
      </div>
    </div>
  );
}
