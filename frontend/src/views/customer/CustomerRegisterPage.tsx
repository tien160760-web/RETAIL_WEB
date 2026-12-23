'use client';

import { useState, type FormEvent } from 'react';
import { Eye, EyeOff, LockKeyhole, Mail, Phone, ShoppingBag, UserRound } from 'lucide-react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useAdminContext } from '../../context/AdminContext';
import { validateVietnamesePhone } from '../../services/customerAccount';

export function CustomerRegisterPage() {
  const router = useRouter();
  const { registerCustomerWithBackend } = useAdminContext();
  const [fullName, setFullName] = useState('');
  const [email, setEmail] = useState('');
  const [phone, setPhone] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [error, setError] = useState('');
  const [submitting, setSubmitting] = useState(false);

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError('');
    const trimmedName = fullName.trim();
    const trimmedEmail = email.trim();
    const trimmedPhone = phone.trim();

    if (trimmedName.length < 2) {
      setError('Họ và tên cần có ít nhất 2 ký tự.');
      return;
    }
    const phoneErr = validateVietnamesePhone(trimmedPhone, false);
    if (phoneErr) {
      setError(phoneErr);
      return;
    }
    if (password.length < 8) {
      setError('Mật khẩu cần có ít nhất 8 ký tự.');
      return;
    }
    if (new TextEncoder().encode(password).length > 72) {
      setError('Mật khẩu vượt quá độ dài tối đa 72 byte. Vui lòng chọn mật khẩu ngắn hơn.');
      return;
    }
    if (password !== confirmPassword) {
      setError('Mật khẩu xác nhận không khớp.');
      return;
    }

    setSubmitting(true);
    try {
      const result = await registerCustomerWithBackend({
        fullName: trimmedName,
        email: trimmedEmail,
        phone: trimmedPhone,
        password,
      });
      if (!result.ok) {
        setError(result.error || 'Không thể tạo tài khoản. Vui lòng thử lại.');
        return;
      }
      router.replace('/customer/login?registered=1');
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="customer-auth-wrap">
      <div className="customer-auth-card customer-register-card">
        <div className="customer-auth-icon"><ShoppingBag size={25} /></div>
        <span className="customer-eyebrow">THÀNH VIÊN RETAIL.WEB</span>
        <h1>Tạo tài khoản</h1>
        <p className="customer-auth-subtitle">Điền thông tin để bắt đầu trải nghiệm mua sắm.</p>
        {error && <div className="customer-error-message" role="alert">{error}</div>}

        <form className="customer-auth-form" onSubmit={handleSubmit}>
          <label>Họ và tên</label>
          <div className="customer-input-wrap"><UserRound size={17} /><input required minLength={2} maxLength={100} value={fullName} onChange={(event) => setFullName(event.target.value)} placeholder="Nguyễn Văn A" /></div>
          <label>Email</label>
          <div className="customer-input-wrap"><Mail size={17} /><input type="email" required autoComplete="email" value={email} onChange={(event) => setEmail(event.target.value)} placeholder="you@example.com" /></div>
          <label>Số điện thoại</label>
          <div className="customer-input-wrap"><Phone size={17} /><input type="tel" maxLength={20} value={phone} onChange={(event) => setPhone(event.target.value)} placeholder="09xxxxxxxx" /></div>
          <label>Mật khẩu <small>(ít nhất 8 ký tự)</small></label>
          <div className="customer-input-wrap"><LockKeyhole size={17} /><input type={showPassword ? 'text' : 'password'} required minLength={8} autoComplete="new-password" value={password} onChange={(event) => setPassword(event.target.value)} placeholder="Tạo mật khẩu" /><button type="button" className="customer-password-toggle" onClick={() => setShowPassword((value) => !value)} aria-label={showPassword ? 'Ẩn mật khẩu' : 'Hiện mật khẩu'}>{showPassword ? <EyeOff size={17} /> : <Eye size={17} />}</button></div>
          <label>Xác nhận mật khẩu</label>
          <div className="customer-input-wrap"><LockKeyhole size={17} /><input type={showPassword ? 'text' : 'password'} required minLength={8} autoComplete="new-password" value={confirmPassword} onChange={(event) => setConfirmPassword(event.target.value)} placeholder="Nhập lại mật khẩu" /></div>
          <button className="customer-button customer-button-dark customer-auth-submit" type="submit" disabled={submitting}>{submitting ? 'Đang tạo tài khoản...' : 'Đăng ký tài khoản'}</button>
        </form>

        <p className="customer-auth-switch">Đã có tài khoản? <Link href="/customer/login">Đăng nhập</Link></p>
        <Link href="/shop" className="customer-auth-back">Quay lại cửa hàng</Link>
      </div>
    </div>
  );
}
