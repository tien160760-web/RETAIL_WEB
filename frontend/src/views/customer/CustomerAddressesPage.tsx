'use client';

import { useCallback, useEffect, useState, type FormEvent } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  Edit3,
  MapPin,
  Phone,
  Plus,
  RefreshCw,
  Star,
  Trash2,
  X,
} from 'lucide-react';
import { CustomerAccountShell } from '../../components/customer/CustomerAccountShell';
import {
  type CustomerAddress,
  type CustomerAddressPayload,
  createCustomerAddress,
  deleteCustomerAddress,
  fetchCustomerAddresses,
  formatFullAddress,
  isAddressNotFoundError,
  isUnauthorizedError,
  setDefaultCustomerAddress,
  updateCustomerAddress,
  validateCustomerAddress,
} from '../../services/customerAccount';
import { classifyCustomerError, type CustomerErrorInfo } from '../../services/customerCatalog';

const EMPTY_FORM: CustomerAddressPayload = {
  recipientName: '',
  recipientPhone: '',
  addressLine: '',
  ward: '',
  district: '',
  city: '',
  isDefault: false,
};

function AddressesContent({
  handleSessionExpired,
}: {
  handleSessionExpired: () => void;
}) {
  const [addresses, setAddresses] = useState<CustomerAddress[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [loadError, setLoadError] = useState<CustomerErrorInfo | null>(null);
  const [bannerSuccess, setBannerSuccess] = useState('');
  const [bannerError, setBannerError] = useState('');

  // Modal state for create / edit
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [editingAddress, setEditingAddress] = useState<CustomerAddress | null>(null);
  const [form, setForm] = useState<CustomerAddressPayload>(EMPTY_FORM);
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const [formError, setFormError] = useState('');
  const [isSaving, setIsSaving] = useState(false);

  // Per-row action states
  const [settingDefaultId, setSettingDefaultId] = useState<string | null>(null);

  // Delete confirmation modal
  const [deleteTarget, setDeleteTarget] = useState<CustomerAddress | null>(null);
  const [isDeleting, setIsDeleting] = useState(false);

  const loadAddresses = useCallback(async () => {
    setIsLoading(true);
    setLoadError(null);

    try {
      const list = await fetchCustomerAddresses();
      setAddresses(list);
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
    void loadAddresses();
  }, [loadAddresses]);

  function openCreateModal() {
    setEditingAddress(null);
    setForm({
      ...EMPTY_FORM,
      isDefault: addresses.length === 0,
    });
    setFieldErrors({});
    setFormError('');
    setIsModalOpen(true);
  }

  function openEditModal(address: CustomerAddress) {
    setEditingAddress(address);
    setForm({
      recipientName: address.recipientName,
      recipientPhone: address.recipientPhone,
      addressLine: address.addressLine,
      ward: address.ward,
      district: address.district,
      city: address.city,
      isDefault: address.isDefault,
    });
    setFieldErrors({});
    setFormError('');
    setIsModalOpen(true);
  }

  function closeModal() {
    if (isSaving) return;
    setIsModalOpen(false);
  }

  async function handleSaveAddress(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (isSaving) return;

    setFormError('');
    setBannerSuccess('');
    setBannerError('');

    const errors = validateCustomerAddress(form);
    setFieldErrors(errors);
    if (Object.keys(errors).length > 0) {
      return;
    }

    setIsSaving(true);
    try {
      if (editingAddress) {
        await updateCustomerAddress(editingAddress.id, form);
        setBannerSuccess('Đã cập nhật địa chỉ nhận hàng thành công.');
      } else {
        await createCustomerAddress(form);
        setBannerSuccess('Đã thêm địa chỉ nhận hàng mới thành công.');
      }
      setIsModalOpen(false);
      await loadAddresses();
    } catch (err: unknown) {
      if (isUnauthorizedError(err)) {
        handleSessionExpired();
        return;
      }
      if (editingAddress && isAddressNotFoundError(err)) {
        setIsModalOpen(false);
        setBannerError(
          'Địa chỉ này không còn tồn tại hoặc đã bị xóa. Danh sách đã được cập nhật lại.'
        );
        await loadAddresses();
        return;
      }
      const classified = classifyCustomerError(err);
      setFormError(classified.message);
    } finally {
      setIsSaving(false);
    }
  }

  async function handleSetDefault(address: CustomerAddress) {
    if (address.isDefault || settingDefaultId) return;

    setBannerSuccess('');
    setBannerError('');
    setSettingDefaultId(address.id);
    try {
      await setDefaultCustomerAddress(address.id);
      await loadAddresses();
      setBannerSuccess(`Đã đặt địa chỉ của "${address.recipientName}" làm mặc định.`);
    } catch (err: unknown) {
      if (isUnauthorizedError(err)) {
        handleSessionExpired();
        return;
      }
      if (isAddressNotFoundError(err)) {
        setBannerError(
          'Địa chỉ này không còn tồn tại hoặc đã bị xóa. Danh sách đã được cập nhật lại.'
        );
        await loadAddresses();
        return;
      }
      setBannerError(classifyCustomerError(err).message);
    } finally {
      setSettingDefaultId(null);
    }
  }

  async function handleConfirmDelete() {
    if (!deleteTarget || isDeleting) return;

    setBannerSuccess('');
    setBannerError('');
    setIsDeleting(true);
    try {
      await deleteCustomerAddress(deleteTarget.id);
      const removedName = deleteTarget.recipientName;
      setDeleteTarget(null);
      await loadAddresses();
      setBannerSuccess(`Đã xóa địa chỉ nhận hàng của "${removedName}".`);
    } catch (err: unknown) {
      if (isUnauthorizedError(err)) {
        handleSessionExpired();
        return;
      }
      setDeleteTarget(null);
      if (isAddressNotFoundError(err)) {
        setBannerError(
          'Địa chỉ này không còn tồn tại hoặc đã bị xóa trước đó. Danh sách đã được cập nhật lại.'
        );
        await loadAddresses();
        return;
      }
      setBannerError(classifyCustomerError(err).message);
    } finally {
      setIsDeleting(false);
    }
  }

  const isDefaultLocked =
    Boolean(editingAddress?.isDefault) ||
    (!editingAddress && addresses.length === 0);

  return (
    <div className="customer-account-card">
      <div className="customer-account-card-header">
        <div>
          <span className="customer-eyebrow">SỔ ĐỊA CHỈ</span>
          <h1>Địa chỉ nhận hàng</h1>
          <p>Quản lý nhiều địa chỉ giao hàng và chọn địa chỉ mặc định khi đặt hàng.</p>
        </div>
        <button
          type="button"
          className="customer-button customer-button-dark"
          onClick={openCreateModal}
          disabled={isLoading || Boolean(loadError)}
        >
          <Plus size={16} />
          <span>Thêm địa chỉ mới</span>
        </button>
      </div>

      {bannerSuccess && (
        <div className="customer-success-message customer-banner-inline" role="status">
          <CheckCircle2 size={16} />
          <span>{bannerSuccess}</span>
        </div>
      )}

      {bannerError && (
        <div className="customer-error-message customer-banner-inline" role="alert">
          <AlertCircle size={16} />
          <span>{bannerError}</span>
        </div>
      )}

      {isLoading ? (
        <div className="customer-loading">Đang tải danh sách địa chỉ...</div>
      ) : loadError ? (
        <div className="customer-error-state" role="alert">
          <AlertCircle size={30} />
          <h3>
            {loadError.status
              ? `Lỗi kết nối API (${loadError.status})`
              : 'Không thể tải danh sách địa chỉ'}
          </h3>
          <p>{loadError.message}</p>
          <button
            type="button"
            className="customer-button customer-button-dark"
            onClick={() => void loadAddresses()}
          >
            <RefreshCw size={15} /> Thử lại
          </button>
        </div>
      ) : addresses.length === 0 ? (
        <div className="customer-empty-state customer-address-empty">
          <MapPin size={32} strokeWidth={1.5} />
          <h3>Bạn chưa có địa chỉ nhận hàng nào</h3>
          <p>Thêm địa chỉ đầu tiên để sẵn sàng cho các đơn hàng tiếp theo. Địa chỉ đầu tiên sẽ được đặt làm mặc định.</p>
          <button
            type="button"
            className="customer-button customer-button-dark"
            onClick={openCreateModal}
          >
            <Plus size={16} /> Thêm địa chỉ đầu tiên
          </button>
        </div>
      ) : (
        <div className="customer-address-grid">
          {addresses.map((address) => (
            <article
              key={address.id}
              className={`customer-address-card${address.isDefault ? ' is-default' : ''}`}
            >
              <div className="customer-address-card-top">
                <div>
                  <strong className="customer-address-recipient">
                    {address.recipientName}
                  </strong>
                  <span className="customer-address-phone">
                    <Phone size={13} /> {address.recipientPhone}
                  </span>
                </div>
                {address.isDefault && (
                  <span className="customer-default-badge">
                    <Star size={12} /> Mặc định
                  </span>
                )}
              </div>

              <p className="customer-address-text">
                <MapPin size={14} />
                <span>{formatFullAddress(address)}</span>
              </p>

              <div className="customer-address-actions">
                <button
                  type="button"
                  className="customer-text-action"
                  onClick={() => openEditModal(address)}
                  disabled={settingDefaultId === address.id || isDeleting}
                >
                  <Edit3 size={14} /> Chỉnh sửa
                </button>

                {!address.isDefault && (
                  <button
                    type="button"
                    className="customer-text-action is-primary"
                    onClick={() => void handleSetDefault(address)}
                    disabled={Boolean(settingDefaultId) || isDeleting}
                  >
                    <Star size={14} />{' '}
                    {settingDefaultId === address.id
                      ? 'Đang cập nhật...'
                      : 'Đặt làm mặc định'}
                  </button>
                )}

                <button
                  type="button"
                  className="customer-text-action is-danger"
                  onClick={() => setDeleteTarget(address)}
                  disabled={Boolean(settingDefaultId) || isDeleting}
                >
                  <Trash2 size={14} /> Xóa
                </button>
              </div>
            </article>
          ))}
        </div>
      )}

      {/* Modal thêm / sửa địa chỉ */}
      {isModalOpen && (
        <div
          className="customer-modal-backdrop"
          role="dialog"
          aria-modal="true"
          aria-labelledby="address-modal-title"
          onClick={closeModal}
        >
          <div
            className="customer-modal"
            onClick={(event) => event.stopPropagation()}
          >
            <div className="customer-modal-header">
              <h2 id="address-modal-title">
                {editingAddress ? 'Chỉnh sửa địa chỉ nhận hàng' : 'Thêm địa chỉ nhận hàng'}
              </h2>
              <button
                type="button"
                className="customer-modal-close"
                aria-label="Đóng"
                onClick={closeModal}
                disabled={isSaving}
              >
                <X size={18} />
              </button>
            </div>

            {formError && (
              <div className="customer-error-message customer-banner-inline" role="alert">
                <AlertCircle size={16} />
                <span>{formError}</span>
              </div>
            )}

            <form className="customer-account-form" onSubmit={handleSaveAddress} noValidate>
              <div className="customer-form-grid">
                <div className="customer-field">
                  <label htmlFor="addr-recipient-name">
                    Tên người nhận <span className="customer-required">*</span>
                  </label>
                  <div className={`customer-input-wrap${fieldErrors.recipientName ? ' is-invalid' : ''}`}>
                    <input
                      id="addr-recipient-name"
                      type="text"
                      maxLength={100}
                      value={form.recipientName}
                      onChange={(event) => {
                        setForm((prev) => ({ ...prev, recipientName: event.target.value }));
                        setFieldErrors((prev) => ({ ...prev, recipientName: '' }));
                      }}
                      placeholder="Nguyễn Văn A"
                    />
                  </div>
                  {fieldErrors.recipientName && (
                    <small className="customer-field-error">{fieldErrors.recipientName}</small>
                  )}
                </div>

                <div className="customer-field">
                  <label htmlFor="addr-recipient-phone">
                    Số điện thoại nhận hàng <span className="customer-required">*</span>
                  </label>
                  <div className={`customer-input-wrap${fieldErrors.recipientPhone ? ' is-invalid' : ''}`}>
                    <input
                      id="addr-recipient-phone"
                      type="tel"
                      maxLength={12}
                      value={form.recipientPhone}
                      onChange={(event) => {
                        setForm((prev) => ({ ...prev, recipientPhone: event.target.value }));
                        setFieldErrors((prev) => ({ ...prev, recipientPhone: '' }));
                      }}
                      placeholder="0901234567 hoặc +84901234567"
                    />
                  </div>
                  {fieldErrors.recipientPhone && (
                    <small className="customer-field-error">{fieldErrors.recipientPhone}</small>
                  )}
                </div>
              </div>

              <div className="customer-form-grid customer-form-grid-3">
                <div className="customer-field">
                  <label htmlFor="addr-city">
                    Tỉnh / Thành phố <span className="customer-required">*</span>
                  </label>
                  <div className={`customer-input-wrap${fieldErrors.city ? ' is-invalid' : ''}`}>
                    <input
                      id="addr-city"
                      type="text"
                      maxLength={100}
                      value={form.city}
                      onChange={(event) => {
                        setForm((prev) => ({ ...prev, city: event.target.value }));
                        setFieldErrors((prev) => ({ ...prev, city: '' }));
                      }}
                      placeholder="Hà Nội"
                    />
                  </div>
                  {fieldErrors.city && (
                    <small className="customer-field-error">{fieldErrors.city}</small>
                  )}
                </div>

                <div className="customer-field">
                  <label htmlFor="addr-district">Quận / Huyện</label>
                  <div className={`customer-input-wrap${fieldErrors.district ? ' is-invalid' : ''}`}>
                    <input
                      id="addr-district"
                      type="text"
                      maxLength={100}
                      value={form.district}
                      onChange={(event) => {
                        setForm((prev) => ({ ...prev, district: event.target.value }));
                        setFieldErrors((prev) => ({ ...prev, district: '' }));
                      }}
                      placeholder="Thanh Xuân"
                    />
                  </div>
                  {fieldErrors.district && (
                    <small className="customer-field-error">{fieldErrors.district}</small>
                  )}
                </div>

                <div className="customer-field">
                  <label htmlFor="addr-ward">Phường / Xã</label>
                  <div className={`customer-input-wrap${fieldErrors.ward ? ' is-invalid' : ''}`}>
                    <input
                      id="addr-ward"
                      type="text"
                      maxLength={100}
                      value={form.ward}
                      onChange={(event) => {
                        setForm((prev) => ({ ...prev, ward: event.target.value }));
                        setFieldErrors((prev) => ({ ...prev, ward: '' }));
                      }}
                      placeholder="Thanh Xuân Bắc"
                    />
                  </div>
                  {fieldErrors.ward && (
                    <small className="customer-field-error">{fieldErrors.ward}</small>
                  )}
                </div>
              </div>

              <div className="customer-field">
                <label htmlFor="addr-line">
                  Địa chỉ cụ thể <span className="customer-required">*</span>
                </label>
                <textarea
                  id="addr-line"
                  rows={2}
                  maxLength={500}
                  className={`customer-textarea${fieldErrors.addressLine ? ' is-invalid' : ''}`}
                  value={form.addressLine}
                  onChange={(event) => {
                    setForm((prev) => ({ ...prev, addressLine: event.target.value }));
                    setFieldErrors((prev) => ({ ...prev, addressLine: '' }));
                  }}
                  placeholder="Số nhà, tòa nhà, tên đường..."
                />
                {fieldErrors.addressLine && (
                  <small className="customer-field-error">{fieldErrors.addressLine}</small>
                )}
              </div>

              <div className="customer-field">
                <label className="customer-checkbox-row">
                  <input
                    type="checkbox"
                    checked={form.isDefault || isDefaultLocked}
                    disabled={isDefaultLocked}
                    onChange={(event) =>
                      setForm((prev) => ({ ...prev, isDefault: event.target.checked }))
                    }
                  />
                  <span>Đặt làm địa chỉ nhận hàng mặc định</span>
                </label>
                {editingAddress?.isDefault && (
                  <small className="customer-field-hint">
                    Đây đang là địa chỉ mặc định. Để đổi mặc định, hãy chọn &quot;Đặt làm mặc định&quot; ở một địa chỉ khác.
                  </small>
                )}
                {!editingAddress && addresses.length === 0 && (
                  <small className="customer-field-hint">
                    Địa chỉ đầu tiên sẽ tự động được đặt làm mặc định.
                  </small>
                )}
              </div>

              <div className="customer-modal-actions">
                <button
                  type="button"
                  className="customer-button customer-button-outline"
                  onClick={closeModal}
                  disabled={isSaving}
                >
                  Hủy
                </button>
                <button
                  type="submit"
                  className="customer-button customer-button-dark"
                  disabled={isSaving}
                >
                  {isSaving
                    ? 'Đang lưu...'
                    : editingAddress
                      ? 'Lưu thay đổi'
                      : 'Thêm địa chỉ'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Modal xác nhận xóa địa chỉ */}
      {deleteTarget && (
        <div
          className="customer-modal-backdrop"
          role="dialog"
          aria-modal="true"
          aria-labelledby="delete-address-title"
          onClick={() => !isDeleting && setDeleteTarget(null)}
        >
          <div
            className="customer-modal customer-modal-sm"
            onClick={(event) => event.stopPropagation()}
          >
            <div className="customer-modal-header">
              <h2 id="delete-address-title">Xác nhận xóa địa chỉ</h2>
              <button
                type="button"
                className="customer-modal-close"
                aria-label="Đóng"
                onClick={() => setDeleteTarget(null)}
                disabled={isDeleting}
              >
                <X size={18} />
              </button>
            </div>
            <p className="customer-confirm-text">
              Bạn có chắc muốn xóa địa chỉ nhận hàng của{' '}
              <strong>{deleteTarget.recipientName}</strong> ({deleteTarget.recipientPhone})?
            </p>
            <p className="customer-confirm-address">
              {formatFullAddress(deleteTarget)}
            </p>
            {deleteTarget.isDefault && (
              <div className="customer-data-notice" role="note">
                Đây đang là địa chỉ <strong>mặc định</strong>. Sau khi xóa, hệ thống sẽ cập nhật lại danh sách địa chỉ mặc định nếu còn địa chỉ khác.
              </div>
            )}
            <div className="customer-modal-actions">
              <button
                type="button"
                className="customer-button customer-button-outline"
                onClick={() => setDeleteTarget(null)}
                disabled={isDeleting}
              >
                Hủy
              </button>
              <button
                type="button"
                className="customer-button customer-button-danger"
                onClick={() => void handleConfirmDelete()}
                disabled={isDeleting}
              >
                <Trash2 size={15} />
                <span>{isDeleting ? 'Đang xóa...' : 'Xóa địa chỉ'}</span>
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

export function CustomerAddressesPage() {
  return (
    <CustomerAccountShell requireCustomerOnly>
      {({ handleSessionExpired }) => (
        <AddressesContent handleSessionExpired={handleSessionExpired} />
      )}
    </CustomerAccountShell>
  );
}
