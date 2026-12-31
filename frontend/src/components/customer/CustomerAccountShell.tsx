'use client';

import { useCallback, useEffect, useRef, type ReactNode } from 'react';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import {
  LogOut,
  MapPin,
  MessageSquareText,
  PackageCheck,
  RotateCcw,
  ShieldAlert,
  ShoppingBag,
  ShoppingCart,
  UserRound,
} from 'lucide-react';
import { useAdminContext } from '../../context/AdminContext';

type CustomerAccountShellProps = {
  requireCustomerOnly?: boolean;
  children: (helpers: { handleSessionExpired: () => void }) => ReactNode;
};

export function CustomerAccountShell({
  requireCustomerOnly = false,
  children,
}: CustomerAccountShellProps) {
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

  const isCustomer = currentUser.role === 'CUSTOMER';
  const isBlockedNonCustomer = requireCustomerOnly && !isCustomer;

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
            {isCustomer ? (
              <>
                <Link
                  href="/customer/addresses"
                  className={pathname === '/customer/addresses' ? 'is-active' : ''}
                >
                  <MapPin size={16} />
                  <span>Sổ địa chỉ nhận hàng</span>
                </Link>
                <Link
                  href="/customer/orders"
                  className={
                    pathname === '/customer/orders' ||
                    pathname.startsWith('/customer/orders/')
                      ? 'is-active'
                      : ''
                  }
                >
                  <PackageCheck size={16} />
                  <span>Đơn hàng của tôi</span>
                </Link>
                <Link
                  href="/customer/reviews"
                  className={pathname === '/customer/reviews' ? 'is-active' : ''}
                >
                  <MessageSquareText size={16} />
                  <span>Đánh giá của tôi</span>
                </Link>
                <Link
                  href="/customer/returns"
                  className={pathname === '/customer/returns' ? 'is-active' : ''}
                >
                  <RotateCcw size={16} />
                  <span>Trả hàng &amp; hoàn tiền</span>
                </Link>
                <Link
                  href="/shop/cart"
                  className={pathname === '/shop/cart' ? 'is-active' : ''}
                >
                  <ShoppingCart size={16} />
                  <span>Giỏ hàng</span>
                </Link>
              </>
            ) : (
              <Link href="/products">
                <ShieldAlert size={16} />
                <span>Khu vực quản trị</span>
              </Link>
            )}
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

        <section key={currentUser.id} className="customer-account-content">
          {isBlockedNonCustomer ? (
            <div className="customer-account-card">
              <div className="customer-error-state" role="alert">
                <ShieldAlert size={32} />
                <span className="customer-eyebrow">PHÂN QUYỀN TRUY CẬP</span>
                <h1>Chỉ dành cho tài khoản khách hàng</h1>
                <p>
                  Khu vực này chỉ áp dụng cho tài khoản khách hàng (CUSTOMER).
                  Tài khoản nội bộ không thể truy cập hoặc gọi API này.
                </p>
                <div className="customer-state-actions">
                  <Link href="/products" className="customer-button customer-button-dark">
                    Về khu vực quản trị
                  </Link>
                  <Link href="/shop/products" className="customer-button customer-button-outline">
                    Xem cửa hàng
                  </Link>
                </div>
              </div>
            </div>
          ) : (
            children({ handleSessionExpired })
          )}
        </section>
      </div>
    </div>
  );
}
