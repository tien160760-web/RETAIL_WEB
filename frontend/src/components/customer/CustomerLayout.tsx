'use client';

import { useState, type FormEvent, type ReactNode } from 'react';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { LogOut, Search, Store, UserRound } from 'lucide-react';
import { useAdminContext } from '../../context/AdminContext';

type CustomerLayoutProps = {
  children: ReactNode;
};

export function CustomerLayout({ children }: CustomerLayoutProps) {
  const router = useRouter();
  const pathname = usePathname();
  const { currentUser, logout } = useAdminContext();
  const [search, setSearch] = useState('');

  const isCustomer = currentUser?.role === 'CUSTOMER';
  const isAuthPage = pathname === '/customer/login' || pathname === '/customer/register';

  function handleSearch(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const query = search.trim().slice(0, 255);
    router.push(query ? `/shop/products?q=${encodeURIComponent(query)}` : '/shop/products');
  }

  function handleLogout() {
    logout();
    router.replace('/shop');
  }

  return (
    <div className="customer-site">
      <div className="customer-topline">
        Miễn phí giao hàng cho đơn hàng từ 499.000đ · Đổi trả trong 7 ngày
      </div>
      <header className="customer-header">
        <div className="customer-header-inner">
          <Link href="/shop" className="customer-brand" aria-label="Retail home">
            <span className="customer-brand-mark"><Store size={21} /></span>
            <span>RETAIL<span className="customer-brand-light">.WEB</span></span>
          </Link>

          <nav className="customer-nav" aria-label="Điều hướng chính">
            <Link href="/shop">Trang chủ</Link>
            <Link href="/shop/products">Sản phẩm</Link>
            {isCustomer && <Link href="/customer/account">Tài khoản</Link>}
            {isCustomer && <Link href="/customer/addresses">Địa chỉ</Link>}
            <a href="/shop#about">Về chúng tôi</a>
          </nav>

          <form className="customer-search" onSubmit={handleSearch} role="search">
            <Search size={17} />
            <input
              value={search}
              maxLength={255}
              onChange={(event) => setSearch(event.target.value)}
              placeholder="Tìm kiếm sản phẩm..."
              aria-label="Tìm kiếm sản phẩm"
            />
          </form>

          <div className="customer-header-actions">
            {currentUser ? (
              <>
                {isCustomer ? (
                  <Link
                    href="/customer/account"
                    className="customer-user-name customer-user-link"
                    title={`Tài khoản: ${currentUser.email}`}
                    aria-label="Trang tài khoản khách hàng"
                  >
                    <UserRound size={16} /> <span>{currentUser.fullName}</span>
                  </Link>
                ) : (
                  <span className="customer-user-name" title={currentUser.email}>
                    <UserRound size={16} /> <span>{currentUser.fullName}</span>
                  </span>
                )}
                {isCustomer ? (
                  <button className="customer-icon-button" type="button" onClick={handleLogout} title="Đăng xuất" aria-label="Đăng xuất">
                    <LogOut size={18} />
                  </button>
                ) : (
                  <Link className="customer-admin-link" href="/products">Khu vực quản trị</Link>
                )}
              </>
            ) : (
              <Link className="customer-account-link" href="/customer/login">
                <UserRound size={17} /> <span>Đăng nhập</span>
              </Link>
            )}
            {!currentUser && !isAuthPage && (
              <Link className="customer-register-link" href="/customer/register">Đăng ký</Link>
            )}
          </div>
        </div>
      </header>

      <main className="customer-main">{children}</main>

      <footer className="customer-footer" id="about">
        <div className="customer-footer-inner">
          <div>
            <Link href="/shop" className="customer-brand customer-footer-brand">
              <span className="customer-brand-mark"><Store size={19} /></span>
              <span>RETAIL<span className="customer-brand-light">.WEB</span></span>
            </Link>
            <p>Trải nghiệm mua sắm thời trang tiện lợi, minh bạch và gần gũi.</p>
          </div>
          <div className="customer-footer-links">
            <Link href="/shop/products">Khám phá sản phẩm</Link>
            {isCustomer ? (
              <>
                <Link href="/customer/account">Thông tin cá nhân</Link>
                <Link href="/customer/addresses">Sổ địa chỉ nhận hàng</Link>
              </>
            ) : (
              <>
                <Link href="/customer/login">Tài khoản khách hàng</Link>
                <Link href="/customer/register">Tạo tài khoản</Link>
              </>
            )}
          </div>
          <div className="customer-footer-copy">© {new Date().getFullYear()} RETAIL.WEB · All rights reserved.</div>
        </div>
      </footer>
    </div>
  );
}
