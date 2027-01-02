'use client';

import { useState, type FormEvent } from 'react';
import { Eye, EyeOff, LockKeyhole, Mail, ShoppingBag } from 'lucide-react';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { useAdminContext } from '../../context/AdminContext';

export function CustomerLoginPage() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const { loginWithBackend } = useAdminContext();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [error, setError] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const registered = searchParams.get('registered') === '1';
  const expired = searchParams.get('expired') === '1';
  const fromPath = searchParams.get('from');
  const isSafeFrom = Boolean(
    fromPath && fromPath.startsWith('/') && !fromPath.startsWith('//') && !/[\\\x00-\x20\x7f]/.test(fromPath)
  );

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (submitting) return;
    setError('');
    if (new TextEncoder().encode(password).length > 72) {
      setError('Sai tên đăng nhập hoặc mật khẩu.');
      return;
    }
    setSubmitting(true);
    try {
      const result = await loginWithBackend(email.trim(), password);
      if (!result.ok) {
        setError(result.error || 'Đăng nhập không thành công. Vui lòng thử lại.');
        return;
      }
      if (result.role && result.role !== 'CUSTOMER') {
        const isAllowedForStaff =
          isSafeFrom &&
          !fromPath!.startsWith('/customer/addresses') &&
          !fromPath!.startsWith('/customer/login') &&
          !fromPath!.startsWith('/customer/register');
        router.replace(isAllowedForStaff ? fromPath! : '/products');
      } else {
        const isAllowedForCustomer =
          isSafeFrom &&
          (fromPath!.startsWith('/shop') ||
            (fromPath!.startsWith('/customer/') &&
              !fromPath!.startsWith('/customer/login') &&
              !fromPath!.startsWith('/customer/register')));
        router.replace(isAllowedForCustomer ? fromPath! : '/shop');
      }
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="customer-auth-wrap">
      <div className="customer-auth-card">
        <div className="customer-auth-icon"><ShoppingBag size={25} /></div>
        <span className="customer-eyebrow">CHÀO MỪNG BẠN TRỞ LẠI</span>
        <h1>Đăng nhập</h1>
        <p className="customer-auth-subtitle">Đăng nhập để sử dụng tài khoản khách hàng RETAIL.WEB.</p>
        {registered && <div className="customer-success-message">Tạo tài khoản thành công. Hãy đăng nhập để tiếp tục.</div>}
        {expired && <div className="customer-data-notice" role="alert">Phiên đăng nhập đã hết hạn. Vui lòng đăng nhập lại để tiếp tục.</div>}
        {error && <div className="customer-error-message" role="alert">{error}</div>}

        <form className="customer-auth-form" onSubmit={handleSubmit}>
          <label>Email hoặc tên đăng nhập</label>
          <div className="customer-input-wrap"><Mail size={17} /><input type="text" autoComplete="username" required value={email} onChange={(event) => setEmail(event.target.value)} placeholder="you@example.com" /></div>
          <label>Mật khẩu</label>
          <div className="customer-input-wrap"><LockKeyhole size={17} /><input type={showPassword ? 'text' : 'password'} autoComplete="current-password" required value={password} onChange={(event) => setPassword(event.target.value)} placeholder="Nhập mật khẩu" /><button type="button" className="customer-password-toggle" onClick={() => setShowPassword((value) => !value)} aria-label={showPassword ? 'Ẩn mật khẩu' : 'Hiện mật khẩu'}>{showPassword ? <EyeOff size={17} /> : <Eye size={17} />}</button></div>
          <button className="customer-button customer-button-dark customer-auth-submit" type="submit" disabled={submitting}>{submitting ? 'Đang đăng nhập...' : 'Đăng nhập'}</button>
        </form>

        <p className="customer-auth-switch">Chưa có tài khoản? <Link href="/customer/register">Đăng ký ngay</Link></p>
        <Link href="/shop" className="customer-auth-back">Tiếp tục xem sản phẩm khi chưa đăng nhập</Link>
      </div>
    </div>
  );
}
