'use client';

import { useEffect, useState, type FormEvent, type ReactNode } from 'react';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { LogOut, Search, ShoppingCart, Store, UserRound } from 'lucide-react';
import { useAdminContext } from '../../context/AdminContext';
import {
  countCartItems,
  fetchCart,
  subscribeCartUpdated,
} from '../../services/customerSales';

type CustomerLayoutProps = {
  children: ReactNode;
};

export function CustomerLayout({ children }: CustomerLayoutProps) {
  const router = useRouter();
  const pathname = usePathname();
  const { currentUser, logout } = useAdminContext();
  const [search, setSearch] = useState('');
  const [cartCount, setCartCount] = useState(0);

  const isCustomer = currentUser?.role === 'CUSTOMER';
  const currentUserId = currentUser?.id ?? null;
  const isAuthPage = pathname === '/customer/login' || pathname === '/customer/register';

  useEffect(() => {
    setCartCount(0);
    if (!currentUserId || !isCustomer) {
      return;
    }

    let cancelled = false;
    void fetchCart()
      .then((cart) => {
        if (!cancelled) {
          setCartCount(countCartItems(cart));
        }
      })
      .catch(() => {
        if (!cancelled) {
          setCartCount(0);
        }
      });

    const unsubscribe = subscribeCartUpdated((count) => {
      if (!cancelled) {
        setCartCount(count);
      }
    });

    return () => {
      cancelled = true;
      unsubscribe();
    };
  }, [currentUserId, isCustomer]);

  function handleSearch(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const query = search.trim().slice(0, 255);
    router.push(query ? `/shop/products?q=${encodeURIComponent(query)}` : '/shop/products');
  }

  function handleLogout() {
    setCartCount(0);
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
            {isCustomer && <Link href="/customer/orders">Đơn hàng</Link>}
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
            {(!currentUser || isCustomer) && (
              <Link
                href="/shop/cart"
                className="customer-icon-button customer-cart-button"
                title="Giỏ hàng"
                aria-label={`Giỏ hàng (${cartCount} sản phẩm)`}
              >
                <ShoppingCart size={18} />
                {isCustomer && cartCount > 0 && (
                  <span className="customer-cart-badge">
                    {cartCount > 99 ? '99+' : cartCount}
                  </span>
                )}
              </Link>
            )}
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
                <Link href="/shop/cart">Giỏ hàng</Link>
                <Link href="/customer/orders">Đơn hàng của tôi</Link>
                <Link href="/customer/reviews">Đánh giá của tôi</Link>
                <Link href="/customer/returns">Trả hàng &amp; hoàn tiền</Link>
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
          <div className="customer-footer-copy">© <span suppressHydrationWarning>{new Date().getFullYear()}</span> RETAIL.WEB · All rights reserved.</div>
        </div>
      </footer>
    </div>
  );
}
