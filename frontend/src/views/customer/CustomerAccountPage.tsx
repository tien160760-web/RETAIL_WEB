'use client';

import { useCallback, useEffect, useRef, useState, type FormEvent } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  Mail,
  Phone,
  RefreshCw,
  Save,
  ShieldCheck,
  UserRound,
} from 'lucide-react';
import { useAdminContext } from '../../context/AdminContext';
import { CustomerAccountShell } from '../../components/customer/CustomerAccountShell';
import {
  type CustomerProfile,
  fetchCustomerProfile,
  isUnauthorizedError,
  updateCustomerProfile,
  validateCustomerProfileInput,
} from '../../services/customerAccount';
import { classifyCustomerError, type CustomerErrorInfo } from '../../services/customerCatalog';

function formatDateVi(raw: string): string {
  if (!raw) return '—';
  const date = new Date(raw);
  if (Number.isNaN(date.getTime())) return '—';
  return new Intl.DateTimeFormat('vi-VN', {
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
  }).format(date);
}

function ProfileContent({
  handleSessionExpired,
}: {
  handleSessionExpired: () => void;
}) {
  const { syncCurrentUserProfile } = useAdminContext();
  const [profile, setProfile] = useState<CustomerProfile | null>(null);
  const [fullName, setFullName] = useState('');
  const [phone, setPhone] = useState('');
  const [isLoading, setIsLoading] = useState(true);
  const [loadError, setLoadError] = useState<CustomerErrorInfo | null>(null);
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const [submitError, setSubmitError] = useState('');
  const [successMsg, setSuccessMsg] = useState('');
  const [submitting, setSubmitting] = useState(false);

  const syncRef = useRef(syncCurrentUserProfile);
  useEffect(() => {
    syncRef.current = syncCurrentUserProfile;
  }, [syncCurrentUserProfile]);

  const loadProfile = useCallback(async () => {
    setIsLoading(true);
    setLoadError(null);
    setSubmitError('');

    try {
      const data = await fetchCustomerProfile();
      setProfile(data);
      setFullName(data.fullName);
      setPhone(data.phone);
      syncRef.current({
        fullName: data.fullName,
        phone: data.phone,
        email: data.email,
        isActive: data.isActive,
      });
    } catch (err: unknown) {
      if (isUnauthorizedError(err)) {
        handleSessionExpired();
        return;
      }
      setLoadError(classifyCustomerError(err));
    } finally {
      setIsLoading(false);
    }
  }, [handleSessionExpired]);

  useEffect(() => {
    void loadProfile();
  }, [loadProfile]);

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (submitting) return;

    setSuccessMsg('');
    setSubmitError('');

    const errors = validateCustomerProfileInput({ fullName, phone });
    setFieldErrors(errors);
    if (Object.keys(errors).length > 0) {
      return;
    }

    const clearedExistingPhone =
      Boolean(profile?.phone.trim()) && phone.trim() === '';

    setSubmitting(true);
    try {
      const updated = await updateCustomerProfile({
        fullName: fullName.trim(),
        phone: phone.trim() || null,
      });
      setProfile(updated);
      setFullName(updated.fullName);
      setPhone(updated.phone);
      setFieldErrors({});
      syncCurrentUserProfile({
        fullName: updated.fullName,
        phone: updated.phone,
        email: updated.email,
        isActive: updated.isActive,
      });
      if (clearedExistingPhone && updated.phone.trim() !== '') {
        setSuccessMsg(
          'Đã cập nhật họ và tên. Lưu ý: Backend hiện chưa hỗ trợ xóa trống số điện thoại đã lưu.'
        );
      } else {
        setSuccessMsg('Đã cập nhật thông tin cá nhân thành công.');
      }
    } catch (err: unknown) {
      if (isUnauthorizedError(err)) {
        handleSessionExpired();
        return;
      }
      const classified = classifyCustomerError(err);
      setSubmitError(classified.message);
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="customer-account-card">
      <div className="customer-account-card-header">
        <div>
          <span className="customer-eyebrow">TÀI KHOẢN CỦA TÔI</span>
          <h1>Thông tin cá nhân</h1>
          <p>Xem và cập nhật họ tên, số điện thoại liên hệ của bạn.</p>
        </div>
      </div>

      {isLoading ? (
        <div className="customer-loading">Đang tải thông tin tài khoản...</div>
      ) : loadError ? (
        <div className="customer-error-state" role="alert">
          <AlertCircle size={30} />
          <h3>
            {loadError.status
              ? `Lỗi kết nối API (${loadError.status})`
              : 'Không thể tải thông tin tài khoản'}
          </h3>
          <p>{loadError.message}</p>
          <button
            type="button"
            className="customer-button customer-button-dark"
            onClick={() => void loadProfile()}
          >
            <RefreshCw size={15} /> Thử lại
          </button>
        </div>
      ) : profile ? (
        <>
          <div className="customer-profile-meta">
            <div>
              <small>Tên đăng nhập</small>
              <strong>{profile.username || '—'}</strong>
            </div>
            <div>
              <small>Email</small>
              <strong>{profile.email || '—'}</strong>
            </div>
            <div>
              <small>Trạng thái</small>
              <span className={`customer-status-pill${profile.isActive ? ' is-active' : ' is-inactive'}`}>
                <ShieldCheck size={13} />
                {profile.isActive ? 'Đang hoạt động' : 'Bị vô hiệu hóa'}
              </span>
            </div>
            <div>
              <small>Ngày tham gia</small>
              <strong>{formatDateVi(profile.createdAt)}</strong>
            </div>
          </div>

          {successMsg && (
            <div className="customer-success-message customer-banner-inline" role="status">
              <CheckCircle2 size={16} />
              <span>{successMsg}</span>
            </div>
          )}

          {submitError && (
            <div className="customer-error-message customer-banner-inline" role="alert">
              <AlertCircle size={16} />
              <span>{submitError}</span>
            </div>
          )}

          <form className="customer-account-form" onSubmit={handleSubmit} noValidate>
            <div className="customer-field">
              <label htmlFor="profile-email">Email đăng nhập</label>
              <div className="customer-input-wrap is-readonly">
                <Mail size={16} />
                <input
                  id="profile-email"
                  type="email"
                  value={profile.email}
                  readOnly
                  disabled
                />
              </div>
              <small className="customer-field-hint">
                Email gắn với tài khoản và hiện không thể thay đổi.
              </small>
            </div>

            <div className="customer-field">
              <label htmlFor="profile-fullname">
                Họ và tên <span className="customer-required">*</span>
              </label>
              <div className={`customer-input-wrap${fieldErrors.fullName ? ' is-invalid' : ''}`}>
                <UserRound size={16} />
                <input
                  id="profile-fullname"
                  type="text"
                  maxLength={100}
                  value={fullName}
                  onChange={(event) => {
                    setFullName(event.target.value);
                    setFieldErrors((prev) => ({ ...prev, fullName: '' }));
                    setSuccessMsg('');
                  }}
                  placeholder="Nguyễn Văn A"
                  aria-invalid={Boolean(fieldErrors.fullName)}
                />
              </div>
              {fieldErrors.fullName && (
                <small className="customer-field-error">{fieldErrors.fullName}</small>
              )}
            </div>

            <div className="customer-field">
              <label htmlFor="profile-phone">Số điện thoại</label>
              <div className={`customer-input-wrap${fieldErrors.phone ? ' is-invalid' : ''}`}>
                <Phone size={16} />
                <input
                  id="profile-phone"
                  type="tel"
                  maxLength={20}
                  value={phone}
                  onChange={(event) => {
                    setPhone(event.target.value);
                    setFieldErrors((prev) => ({ ...prev, phone: '' }));
                    setSuccessMsg('');
                  }}
                  placeholder="09xxxxxxxx"
                  aria-invalid={Boolean(fieldErrors.phone)}
                />
              </div>
              {fieldErrors.phone && (
                <small className="customer-field-error">{fieldErrors.phone}</small>
              )}
            </div>

            <div className="customer-form-actions">
              <button
                type="submit"
                className="customer-button customer-button-dark"
                disabled={submitting}
              >
                <Save size={16} />
                <span>{submitting ? 'Đang lưu thay đổi...' : 'Lưu thông tin'}</span>
              </button>
              <button
                type="button"
                className="customer-button customer-button-outline"
                disabled={submitting}
                onClick={() => {
                  setFullName(profile.fullName);
                  setPhone(profile.phone);
                  setFieldErrors({});
                  setSubmitError('');
                  setSuccessMsg('');
                }}
              >
                Khôi phục
              </button>
            </div>
          </form>
        </>
      ) : null}
    </div>
  );
}

export function CustomerAccountPage() {
  return (
    <CustomerAccountShell>
      {({ handleSessionExpired }) => (
        <ProfileContent handleSessionExpired={handleSessionExpired} />
      )}
    </CustomerAccountShell>
  );
}
