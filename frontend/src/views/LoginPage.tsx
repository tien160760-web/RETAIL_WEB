'use client';

import { useEffect, useState } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import {
  AlertCircle,
  ArrowRight,
  CheckCircle2,
  Eye,
  EyeOff,
  Lock,
  Mail,
  Phone,
  Store,
  User,
} from 'lucide-react';
import { useAdminContext } from '../context/AdminContext';

export function LoginPage() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const {
    currentUser,
    isAuthChecking,
    loginWithBackend,
    registerCustomerWithBackend,
    authAlert,
    clearAuthAlert,
  } = useAdminContext();

  useEffect(() => {
    if (isAuthChecking || !currentUser) return;
    const fromPath = searchParams.get('from');
    const isSafePath = Boolean(
      fromPath && fromPath.startsWith('/') && !fromPath.startsWith('//')
    );
    if (currentUser.role === 'CUSTOMER') {
      router.replace(isSafePath && fromPath!.startsWith('/shop') ? fromPath! : '/shop');
      return;
    }
    if (isSafePath && fromPath !== '/login') {
      router.replace(fromPath!);
      return;
    }
    router.replace('/products');
  }, [currentUser, isAuthChecking, router, searchParams]);

  const [mode, setMode] = useState<'login' | 'register'>('login');
  const [isSubmitting, setIsSubmitting] = useState(false);

  // Login form state (không điền sẵn tài khoản mock)
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);

  // Customer Registration form state
  const [regName, setRegName] = useState('');
  const [regEmail, setRegEmail] = useState('');
  const [regPhone, setRegPhone] = useState('');
  const [regPassword, setRegPassword] = useState('');
  const [regConfirmPassword, setRegConfirmPassword] = useState('');

  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);

  const handleLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    setSuccessMsg(null);

    if (!email.trim() || !password.trim()) {
      setErrorMsg('Vui lòng nhập đầy đủ email / tên đăng nhập và mật khẩu.');
      return;
    }

    setIsSubmitting(true);
    const res = await loginWithBackend(email, password);
    setIsSubmitting(false);

    if (!res.ok) {
      setErrorMsg(res.error ?? 'Đăng nhập thất bại.');
      return;
    }

    const fromPath = searchParams.get('from');
    const isSafePath = Boolean(
      fromPath && fromPath.startsWith('/') && !fromPath.startsWith('//')
    );
    if (res.role === 'CUSTOMER') {
      router.replace(isSafePath && fromPath!.startsWith('/shop') ? fromPath! : '/shop');
      return;
    }

    if (isSafePath && fromPath !== '/login') {
      router.replace(fromPath!);
      return;
    }

    router.replace('/products');
  };

  const handleRegisterCustomer = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    setSuccessMsg(null);

    const cleanName = regName.trim();
    const cleanEmail = regEmail.trim().toLowerCase();
    const cleanPhone = regPhone.trim();

    if (!cleanName || !cleanEmail || !cleanPhone || !regPassword) {
      setErrorMsg('Thông tin không hợp lệ hoặc thiếu trường bắt buộc.');
      return;
    }

    if (!/^0\d{9,10}$/.test(cleanPhone)) {
      setErrorMsg('Số điện thoại không đúng định dạng (10-11 chữ số, bắt đầu bằng 0).');
      return;
    }

    if (regPassword.length < 8) {
      setErrorMsg('Mật khẩu phải có ít nhất 8 ký tự.');
      return;
    }

    if (new TextEncoder().encode(regPassword).length > 72) {
      setErrorMsg('Mật khẩu tối đa 72 byte.');
      return;
    }

    if (regPassword !== regConfirmPassword) {
      setErrorMsg('Mật khẩu xác nhận không khớp.');
      return;
    }

    setIsSubmitting(true);
    const res = await registerCustomerWithBackend({
      fullName: cleanName,
      email: cleanEmail,
      phone: cleanPhone,
      password: regPassword,
    });
    setIsSubmitting(false);

    if (!res.ok) {
      setErrorMsg(res.error ?? 'Đăng ký thất bại.');
      return;
    }

    setRegName('');
    setRegEmail('');
    setRegPhone('');
    setRegPassword('');
    setRegConfirmPassword('');
    setMode('login');
    setSuccessMsg(
      `Đăng ký thành công tài khoản khách hàng "${cleanName}" (${cleanEmail}) trên hệ thống Backend API.`
    );
  };

  return (
    <div className="min-h-screen w-full bg-[#FAFAFA] flex flex-col justify-center items-center p-4 sm:p-6">
      {/* Top Brand Header */}
      <div className="mb-6 flex flex-col items-center text-center">
        <div className="w-10 h-10 rounded-[10px] bg-[#18181B] text-white flex items-center justify-center shadow-sm mb-3">
          <Store className="w-5 h-5" />
        </div>
        <div className="inline-flex items-center gap-2">
          <h1 className="text-[20px] font-bold tracking-tight text-[#09090B]">
            RETAIL_WEB
          </h1>
          <span className="px-2 py-0.5 rounded-full bg-[#F4F4F5] border border-[#E4E4E7] text-[11px] font-mono font-medium text-[#52525B]">
            Backoffice
          </span>
        </div>
        <p className="text-[13px] text-[#71717A] mt-1">
          Hệ thống Website Bán hàng Đa chi nhánh
        </p>
      </div>

      {/* Main Auth Card */}
      <div className="w-full max-w-[460px] bg-white rounded-[12px] border border-[#E4E4E7] shadow-[0_1px_3px_0_rgba(0,0,0,0.04)] overflow-hidden">
        {/* Segmented Control Tabs */}
        <div className="p-3 bg-[#FAFAFA] border-b border-[#E4E4E7]">
          <div className="grid grid-cols-2 gap-1 p-1 rounded-[9px] bg-[#E4E4E7]/60">
            <button
              type="button"
              onClick={() => {
                setMode('login');
                setErrorMsg(null);
              }}
              className={`h-[34px] rounded-[7px] text-[12.5px] font-semibold transition-all cursor-pointer ${
                mode === 'login'
                  ? 'bg-white text-[#09090B] shadow-2xs'
                  : 'text-[#52525B] hover:text-[#09090B]'
              }`}
            >
              Đăng nhập
            </button>
            <button
              type="button"
              onClick={() => {
                setMode('register');
                setErrorMsg(null);
                setSuccessMsg(null);
              }}
              className={`h-[34px] rounded-[7px] text-[12.5px] font-semibold transition-all cursor-pointer ${
                mode === 'register'
                  ? 'bg-white text-[#09090B] shadow-2xs'
                  : 'text-[#52525B] hover:text-[#09090B]'
              }`}
            >
              Đăng ký tài khoản
            </button>
          </div>
        </div>

        <div className="p-6">
          {/* 401 / 403 Redirect Notice */}
          {authAlert && (
            <div className="mb-4 p-3 rounded-[8px] bg-[#FEF2F2] border border-[#FECACA] flex items-start justify-between gap-2 text-[12.5px] text-[#991B1B]">
              <div className="flex items-start gap-2">
                <AlertCircle className="w-4 h-4 text-[#DC2626] shrink-0 mt-0.5" />
                <span>
                  <strong>HTTP {authAlert.status}:</strong> {authAlert.message}
                </span>
              </div>
              <button
                type="button"
                onClick={clearAuthAlert}
                className="text-[11px] font-bold underline cursor-pointer shrink-0"
              >
                Đóng
              </button>
            </div>
          )}

          {/* Alerts */}
          {errorMsg && (
            <div className="mb-4 p-3 rounded-[8px] bg-[#FEF2F2] border border-[#FECACA] flex items-start gap-2.5 text-[12.5px] text-[#991B1B]">
              <AlertCircle className="w-4 h-4 text-[#DC2626] shrink-0 mt-0.5" />
              <span>{errorMsg}</span>
            </div>
          )}

          {successMsg && (
            <div className="mb-4 p-3 rounded-[8px] bg-[#F0FDF4] border border-[#BBF7D0] flex items-start gap-2.5 text-[12.5px] text-[#166534]">
              <CheckCircle2 className="w-4 h-4 text-[#16A34A] shrink-0 mt-0.5" />
              <span>{successMsg}</span>
            </div>
          )}

          {mode === 'login' ? (
            <form onSubmit={handleLogin} className="space-y-4">
              <div>
                <label className="block text-[12.5px] font-medium text-[#18181B] mb-1.5">
                  Email hoặc tên đăng nhập
                </label>
                <div className="h-[38px] rounded-[8px] border border-[#E4E4E7] bg-white focus-within:border-[#18181B] focus-within:ring-2 focus-within:ring-[#18181B]/10 px-3 flex items-center gap-2.5 transition-all">
                  <Mail className="w-4 h-4 text-[#71717A] shrink-0" />
                  <input
                    type="text"
                    value={email}
                    onChange={(e) => {
                      setEmail(e.target.value);
                      setErrorMsg(null);
                    }}
                    placeholder="dev-admin@example.test hoặc dev-admin"
                    className="w-full bg-transparent text-[13px] text-[#09090B] placeholder:text-[#A1A1AA] outline-none"
                  />
                </div>
              </div>

              <div>
                <div className="flex items-center justify-between mb-1.5">
                  <label className="text-[12.5px] font-medium text-[#18181B]">
                    Mật khẩu
                  </label>
                </div>
                <div className="h-[38px] rounded-[8px] border border-[#E4E4E7] bg-white focus-within:border-[#18181B] focus-within:ring-2 focus-within:ring-[#18181B]/10 px-3 flex items-center gap-2.5 transition-all">
                  <Lock className="w-4 h-4 text-[#71717A] shrink-0" />
                  <input
                    type={showPassword ? 'text' : 'password'}
                    value={password}
                    onChange={(e) => {
                      setPassword(e.target.value);
                      setErrorMsg(null);
                    }}
                    placeholder="Nhập mật khẩu"
                    className="w-full bg-transparent text-[13px] text-[#09090B] placeholder:text-[#A1A1AA] outline-none"
                  />
                  <button
                    type="button"
                    onClick={() => setShowPassword((prev) => !prev)}
                    className="text-[#71717A] hover:text-[#09090B] cursor-pointer"
                    title="Hiện/ẩn mật khẩu"
                  >
                    {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                  </button>
                </div>
              </div>

              <button
                type="submit"
                disabled={isSubmitting}
                className="w-full h-[38px] rounded-[8px] bg-[#18181B] hover:bg-[#27272A] disabled:opacity-60 text-white text-[13px] font-semibold flex items-center justify-center gap-2 transition-colors cursor-pointer"
              >
                <span>{isSubmitting ? 'Đang xác thực API...' : 'Đăng nhập'}</span>
                <ArrowRight className="w-4 h-4" />
              </button>
            </form>
          ) : (
            <form onSubmit={handleRegisterCustomer} className="space-y-3.5">
              <div className="p-2.5 rounded-[8px] bg-[#EFF6FF] border border-[#BFDBFE] text-[12px] text-[#1E40AF]">
                Tài khoản đăng ký tại đây được tạo với vai trò <strong>Khách hàng</strong>. Tài khoản Nhân viên nội bộ chỉ do Quản trị viên (Admin) cấp.
              </div>

              <div>
                <label className="block text-[12px] font-medium text-[#18181B] mb-1">
                  Họ và tên *
                </label>
                <div className="h-[36px] rounded-[8px] border border-[#E4E4E7] bg-white focus-within:border-[#18181B] px-3 flex items-center gap-2">
                  <User className="w-4 h-4 text-[#71717A] shrink-0" />
                  <input
                    type="text"
                    value={regName}
                    onChange={(e) => setRegName(e.target.value)}
                    placeholder="Nguyễn Văn A"
                    className="w-full bg-transparent text-[13px] text-[#09090B] outline-none"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-[12px] font-medium text-[#18181B] mb-1">
                    Email *
                  </label>
                  <div className="h-[36px] rounded-[8px] border border-[#E4E4E7] bg-white focus-within:border-[#18181B] px-2.5 flex items-center gap-2">
                    <Mail className="w-3.5 h-3.5 text-[#71717A] shrink-0" />
                    <input
                      type="email"
                      value={regEmail}
                      onChange={(e) => setRegEmail(e.target.value)}
                      placeholder="khachhang@gmail.com"
                      className="w-full bg-transparent text-[12.5px] text-[#09090B] outline-none"
                    />
                  </div>
                </div>

                <div>
                  <label className="block text-[12px] font-medium text-[#18181B] mb-1">
                    Số điện thoại *
                  </label>
                  <div className="h-[36px] rounded-[8px] border border-[#E4E4E7] bg-white focus-within:border-[#18181B] px-2.5 flex items-center gap-2">
                    <Phone className="w-3.5 h-3.5 text-[#71717A] shrink-0" />
                    <input
                      type="text"
                      value={regPhone}
                      onChange={(e) => setRegPhone(e.target.value)}
                      placeholder="0901234567"
                      className="w-full bg-transparent text-[12.5px] text-[#09090B] outline-none"
                    />
                  </div>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-[12px] font-medium text-[#18181B] mb-1">
                    Mật khẩu *
                  </label>
                  <input
                    type="password"
                    value={regPassword}
                    onChange={(e) => setRegPassword(e.target.value)}
                    placeholder="Nhập mật khẩu"
                    className="w-full h-[36px] rounded-[8px] border border-[#E4E4E7] bg-white px-3 text-[12.5px] text-[#09090B] outline-none focus:border-[#18181B]"
                  />
                </div>

                <div>
                  <label className="block text-[12px] font-medium text-[#18181B] mb-1">
                    Xác nhận mật khẩu *
                  </label>
                  <input
                    type="password"
                    value={regConfirmPassword}
                    onChange={(e) => setRegConfirmPassword(e.target.value)}
                    placeholder="Nhập lại mật khẩu"
                    className="w-full h-[36px] rounded-[8px] border border-[#E4E4E7] bg-white px-3 text-[12.5px] text-[#09090B] outline-none focus:border-[#18181B]"
                  />
                </div>
              </div>

              <button
                type="submit"
                disabled={isSubmitting}
                className="w-full h-[38px] rounded-[8px] bg-[#18181B] hover:bg-[#27272A] disabled:opacity-60 text-white text-[13px] font-semibold transition-colors cursor-pointer mt-1"
              >
                {isSubmitting ? 'Đang tạo tài khoản...' : 'Đăng ký tài khoản'}
              </button>
            </form>
          )}
        </div>

        {/* Footer removed */}
      </div>
    </div>
  );
}
