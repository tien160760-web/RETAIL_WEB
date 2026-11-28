import React from 'react';
import './styles/customer.css';
import {
  BrowserRouter,
  Navigate,
  Route,
  Routes,
  useLocation,
  useNavigate,
} from 'react-router-dom';
import {
  AlertCircle,
  ArrowLeft,
  Loader2,
  LogOut,
  ShieldAlert,
  X,
} from 'lucide-react';
import { AdminProvider, useAdminContext } from './context/AdminContext';
import { AdminLayout } from './components/layout/AdminLayout';
import { LoginPage } from './screens/LoginPage';
import { CatalogPage } from './screens/CatalogPage';
import { SuppliersPage } from './screens/SuppliersPage';
import { OrganizationPage } from './screens/OrganizationPage';
import { CustomerLayout } from './components/customer/CustomerLayout';
import { CustomerHomePage } from './screens/customer/CustomerHomePage';
import { CustomerProductListPage } from './screens/customer/CustomerProductListPage';
import { CustomerProductDetailPage } from './screens/customer/CustomerProductDetailPage';
import { CustomerLoginPage } from './screens/customer/CustomerLoginPage';
import { CustomerRegisterPage } from './screens/customer/CustomerRegisterPage';
import type { UserRole } from './types/dashboard';
import { ROLES } from './data/mockDashboardData';

function RoleGuard({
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
  const navigate = useNavigate();
  const { currentUser, logout } = useAdminContext();
  const userRole = currentUser?.role ?? 'CUSTOMER';

  if (allowedRoles.includes(userRole)) return <>{children}</>;

  const currentRoleLabel = userRole === 'CUSTOMER'
    ? 'Khách hàng (CUSTOMER)'
    : ROLES.find((role) => role.id === userRole)?.shortLabel ?? userRole;
  const fallbackPath = userRole === 'BRANCH_MANAGER' ? '/suppliers' : '/products';

  return (
    <div className="my-8 mx-auto max-w-[560px] space-y-4 rounded-xl border border-red-200 bg-white p-6 text-center shadow-sm">
      <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-full bg-red-50 text-red-600"><ShieldAlert size={24} /></div>
      <span className="inline-block rounded-full border border-red-200 bg-red-50 px-3 py-1 text-xs font-bold text-red-700">403 Forbidden · Từ chối truy cập</span>
      <h2 className="text-lg font-bold text-zinc-900">Bạn không có quyền sử dụng chức năng “{featureName}”</h2>
      <p className="text-sm leading-6 text-zinc-600">
        Chức năng này chỉ dành cho <strong>{actorRequiredLabel}</strong>. Tài khoản hiện tại
        ({' '}<strong>{currentUser?.email}</strong>) có vai trò <strong>{currentRoleLabel}</strong>.
      </p>
      <div className="flex flex-wrap justify-center gap-2">
        {userRole !== 'CUSTOMER' && (
          <button type="button" onClick={() => navigate(fallbackPath, { replace: true })} className="inline-flex h-9 items-center gap-2 rounded-lg bg-zinc-900 px-4 text-xs font-semibold text-white">
            <ArrowLeft size={14} /> Quay về màn hình được phân quyền
          </button>
        )}
        <button type="button" onClick={() => { logout(); navigate('/login', { replace: true }); }} className="inline-flex h-9 items-center gap-2 rounded-lg border border-zinc-200 px-4 text-xs font-semibold text-zinc-800">
          <LogOut size={14} /> Đăng xuất
        </button>
      </div>
    </div>
  );
}

function GlobalAuthBanner() {
  const { authAlert, clearAuthAlert } = useAdminContext();
  if (!authAlert) return null;
  return (
    <div className="mb-4 flex items-center justify-between gap-3 rounded-lg border border-red-200 bg-red-50 p-3.5 text-sm text-red-800">
      <div className="flex items-center gap-2.5"><AlertCircle size={17} /><span><strong>HTTP {authAlert.status}:</strong> {authAlert.message}</span></div>
      <button type="button" onClick={clearAuthAlert} className="flex h-7 w-7 items-center justify-center rounded hover:bg-red-100" aria-label="Đóng thông báo"><X size={15} /></button>
    </div>
  );
}

function CustomerRoutes({ isLoggedIn, role }: { isLoggedIn: boolean; role?: UserRole }) {
  const accountDestination = role === 'CUSTOMER' ? '/shop' : '/products';
  return (
    <Routes>
      <Route path="/" element={<Navigate to="/shop" replace />} />
      <Route path="/shop" element={<CustomerLayout><CustomerHomePage /></CustomerLayout>} />
      <Route path="/shop/products" element={<CustomerLayout><CustomerProductListPage /></CustomerLayout>} />
      <Route path="/shop/products/:id" element={<CustomerLayout><CustomerProductDetailPage /></CustomerLayout>} />
      <Route path="/customer/login" element={isLoggedIn ? <Navigate to={accountDestination} replace /> : <CustomerLayout><CustomerLoginPage /></CustomerLayout>} />
      <Route path="/customer/register" element={isLoggedIn ? <Navigate to={accountDestination} replace /> : <CustomerLayout><CustomerRegisterPage /></CustomerLayout>} />
      <Route path="*" element={<Navigate to="/shop" replace />} />
    </Routes>
  );
}

function AppRoutes() {
  const location = useLocation();
  const { currentUser, isAuthChecking } = useAdminContext();

  if (isAuthChecking) {
    return (
      <div className="flex min-h-screen w-full flex-col items-center justify-center bg-zinc-50 p-4">
        <div className="flex items-center gap-3 rounded-xl border border-zinc-200 bg-white px-6 py-5 shadow-sm">
          <Loader2 className="h-5 w-5 animate-spin text-blue-600" />
          <div><p className="text-sm font-semibold text-zinc-900">Đang kiểm tra trạng thái đăng nhập...</p><p className="text-xs text-zinc-500">Xác thực phiên làm việc với Backend API</p></div>
        </div>
      </div>
    );
  }

  const path = location.pathname;
  const isCustomerArea = path === '/' || path === '/shop' || path.startsWith('/shop/') || path === '/customer/login' || path === '/customer/register';
  if (isCustomerArea) {
    return <CustomerRoutes isLoggedIn={Boolean(currentUser)} role={currentUser?.role} />;
  }

  if (!currentUser) {
    return (
      <Routes>
        <Route path="/login" element={<LoginPage />} />
        <Route path="*" element={<Navigate to="/login" replace state={{ from: location.pathname }} />} />
      </Routes>
    );
  }

  if (currentUser.role === 'CUSTOMER') {
    return (
      <AdminLayout pageTitle="Khu vực Quản trị (Hạn chế quyền truy cập)">
        <GlobalAuthBanner />
        <RoleGuard allowedRoles={['ADMIN']} featureName="Khu vực Quản trị (Admin Backoffice)" actorRequiredLabel="Quản trị viên (ADMIN)">
          <div />
        </RoleGuard>
      </AdminLayout>
    );
  }

  const defaultRoute = currentUser.role === 'BRANCH_MANAGER' ? '/suppliers' : '/products';
  if (path === '/login') return <Navigate to={defaultRoute} replace />;

  let pageTitle = 'Quản lý Danh mục & Sản phẩm';
  if (path === '/products/new') pageTitle = 'Thêm Sản phẩm mới';
  else if (/^\/products\/[^/]+\/edit$/.test(path)) pageTitle = 'Chỉnh sửa Sản phẩm';
  else if (path.startsWith('/suppliers')) pageTitle = 'Quản lý Nhà cung cấp';
  else if (path.startsWith('/staff')) pageTitle = 'Quản lý Tài khoản & Phân quyền Nhân viên';

  return (
    <AdminLayout pageTitle={pageTitle}>
      <GlobalAuthBanner />
      <Routes>
        <Route path="/" element={<Navigate to={defaultRoute} replace />} />
        <Route path="/products" element={<CatalogPage />} />
        <Route path="/products/new" element={<RoleGuard allowedRoles={['ADMIN']} featureName="Thêm sản phẩm mới" actorRequiredLabel="Quản trị viên (ADMIN)"><CatalogPage routeAction="create" /></RoleGuard>} />
        <Route path="/products/:id/edit" element={<RoleGuard allowedRoles={['ADMIN']} featureName="Chỉnh sửa sản phẩm" actorRequiredLabel="Quản trị viên (ADMIN)"><CatalogPage routeAction="edit" /></RoleGuard>} />
        <Route path="/suppliers" element={<RoleGuard allowedRoles={['ADMIN', 'BRANCH_MANAGER']} featureName="Quản lý Nhà cung cấp" actorRequiredLabel="Quản lý chi nhánh / Quản trị viên"><SuppliersPage /></RoleGuard>} />
        <Route path="/staff" element={<RoleGuard allowedRoles={['ADMIN']} featureName="Quản lý tài khoản và phân quyền nhân viên" actorRequiredLabel="Quản trị viên (Admin)"><OrganizationPage /></RoleGuard>} />
        <Route path="*" element={<Navigate to={defaultRoute} replace />} />
      </Routes>
    </AdminLayout>
  );
}

export default function App() {
  return (
    <BrowserRouter>
      <AdminProvider><AppRoutes /></AdminProvider>
    </BrowserRouter>
  );
}
