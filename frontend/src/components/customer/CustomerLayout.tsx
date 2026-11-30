import { useState, type FormEvent, type ReactNode } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { LogOut, Search, Store, UserRound } from 'lucide-react';
import { useAdminContext } from '../../context/AdminContext';

type CustomerLayoutProps = {
  children: ReactNode;
};

export function CustomerLayout({ children }: CustomerLayoutProps) {
  const navigate = useNavigate();
  const location = useLocation();
  const { currentUser, logout } = useAdminContext();
  const [search, setSearch] = useState('');

  const isCustomer = currentUser?.role === 'CUSTOMER';
  const isAuthPage = location.pathname === '/customer/login' || location.pathname === '/customer/register';

  function handleSearch(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const query = search.trim();
    navigate(query ? `/shop/products?q=${encodeURIComponent(query)}` : '/shop/products');
  }

  function handleLogout() {
    logout();
    navigate('/shop', { replace: true });
  }

  return (
    <div className="customer-site">
      <div className="customer-topline">
        Miễn phí giao hàng cho đơn hàng từ 499.000đ · Đổi trả trong 7 ngày
      </div>
      <header className="customer-header">
        <div className="customer-header-inner">
          <Link to="/shop" className="customer-brand" aria-label="Retail home">
            <span className="customer-brand-mark"><Store size={21} /></span>
            <span>RETAIL<span className="customer-brand-light">.WEB</span></span>
          </Link>

          <nav className="customer-nav" aria-label="Điều hướng chính">
            <Link to="/shop">Trang chủ</Link>
            <Link to="/shop/products">Sản phẩm</Link>
            <a href="/shop#about">Về chúng tôi</a>
          </nav>

          <form className="customer-search" onSubmit={handleSearch} role="search">
            <Search size={17} />
            <input
              value={search}
              onChange={(event) => setSearch(event.target.value)}
              placeholder="Tìm kiếm sản phẩm..."
              aria-label="Tìm kiếm sản phẩm"
            />
          </form>

          <div className="customer-header-actions">
            {currentUser ? (
              <>
                <span className="customer-user-name" title={currentUser.email}>
                  <UserRound size={16} /> {currentUser.fullName}
                </span>
                {isCustomer ? (
                  <button className="customer-icon-button" type="button" onClick={handleLogout} title="Đăng xuất">
                    <LogOut size={18} />
                  </button>
                ) : (
                  <Link className="customer-admin-link" to="/products">Khu vực quản trị</Link>
                )}
              </>
            ) : (
              <Link className="customer-account-link" to="/customer/login">
                <UserRound size={17} /> <span>Đăng nhập</span>
              </Link>
            )}
            {!currentUser && !isAuthPage && (
              <Link className="customer-register-link" to="/customer/register">Đăng ký</Link>
            )}
          </div>
        </div>
      </header>

      <main className="customer-main">{children}</main>

      <footer className="customer-footer" id="about">
        <div className="customer-footer-inner">
          <div>
            <Link to="/shop" className="customer-brand customer-footer-brand">
              <span className="customer-brand-mark"><Store size={19} /></span>
              <span>RETAIL<span className="customer-brand-light">.WEB</span></span>
            </Link>
            <p>Trải nghiệm mua sắm thời trang tiện lợi, minh bạch và gần gũi.</p>
          </div>
          <div className="customer-footer-links">
            <Link to="/shop/products">Khám phá sản phẩm</Link>
            <Link to="/customer/login">Tài khoản khách hàng</Link>
            <Link to="/customer/register">Tạo tài khoản</Link>
          </div>
          <div className="customer-footer-copy">© {new Date().getFullYear()} RETAIL.WEB · All rights reserved.</div>
        </div>
      </footer>
    </div>
  );
}
