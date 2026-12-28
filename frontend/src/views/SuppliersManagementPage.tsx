'use client';

import React, { useCallback, useEffect, useState } from 'react';
import {
  CheckCircle2,
  Edit3,
  Eye,
  Loader2,
  Mail,
  MapPin,
  Phone,
  Plus,
  Power,
  RefreshCw,
  Search,
  Truck,
  User,
  XCircle,
} from 'lucide-react';
import {
  createSupplier,
  getSupplierById,
  listSuppliers,
  updateSupplier,
} from '../services/adminV2Api';
import { SupplierItem } from '../types/adminV2';
import {
  ActiveStatusBadge,
  ConfirmDialog,
  FieldError,
  formatDateTimeVN,
  ModalDialog,
  PageHeader,
  PaginationBar,
  StatCard,
  StatePanel,
  ToastBanner,
} from '../components/admin/AdminUiPrimitives';

interface SupplierFormState {
  supplierCode: string;
  supplierName: string;
  contactName: string;
  email: string;
  phone: string;
  address: string;
  isActive: boolean;
}

const INITIAL_SUPPLIER_FORM: SupplierFormState = {
  supplierCode: '',
  supplierName: '',
  contactName: '',
  email: '',
  phone: '',
  address: '',
  isActive: true,
};

export function SuppliersManagementPage() {
  const [suppliers, setSuppliers] = useState<SupplierItem[]>([]);
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(10);
  const [searchInput, setSearchInput] = useState('');
  const [debouncedQuery, setDebouncedQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState<'all' | 'active' | 'inactive'>('all');

  const [isLoading, setIsLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [toast, setToast] = useState<{
    tone: 'success' | 'error' | 'warning';
    message: string;
  } | null>(null);

  // Detail modal
  const [detailSupplier, setDetailSupplier] = useState<SupplierItem | null>(null);
  const [isLoadingDetail, setIsLoadingDetail] = useState(false);

  // Create / Edit modal
  const [formMode, setFormMode] = useState<'create' | 'edit' | null>(null);
  const [editingSupplier, setEditingSupplier] = useState<SupplierItem | null>(null);
  const [formState, setFormState] = useState<SupplierFormState>(INITIAL_SUPPLIER_FORM);
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const [formServerError, setFormServerError] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);

  // Active toggle confirmation
  const [toggleTarget, setToggleTarget] = useState<SupplierItem | null>(null);
  const [isToggling, setIsToggling] = useState(false);

  useEffect(() => {
    const timer = setTimeout(() => {
      setDebouncedQuery(searchInput.trim());
      setPage(1);
    }, 300);
    return () => clearTimeout(timer);
  }, [searchInput]);

  const fetchSuppliers = useCallback(async () => {
    setIsLoading(true);
    setLoadError(null);
    const res = await listSuppliers({
      q: debouncedQuery,
      isActive: statusFilter,
      page,
      pageSize,
    });
    if (res.ok) {
      if (page > 1 && res.data.items.length === 0 && res.data.total > 0) {
        setPage(Math.max(1, Math.ceil(res.data.total / pageSize)));
        setIsLoading(false);
        return;
      }
      setSuppliers(res.data.items);
      setTotal(res.data.total);
    } else {
      setSuppliers([]);
      setTotal(0);
      setLoadError(res.error.message);
    }
    setIsLoading(false);
  }, [debouncedQuery, statusFilter, page, pageSize]);

  useEffect(() => {
    void fetchSuppliers();
  }, [fetchSuppliers]);

  const openDetailModal = async (supplier: SupplierItem) => {
    setDetailSupplier(supplier);
    setIsLoadingDetail(true);
    const res = await getSupplierById(supplier.supplierId);
    setIsLoadingDetail(false);
    if (res.ok) {
      setDetailSupplier(res.data);
    }
  };

  const openCreateModal = () => {
    setFormMode('create');
    setEditingSupplier(null);
    setFormState(INITIAL_SUPPLIER_FORM);
    setFieldErrors({});
    setFormServerError(null);
  };

  const openEditModal = (supplier: SupplierItem) => {
    setFormMode('edit');
    setEditingSupplier(supplier);
    setFormState({
      supplierCode: supplier.supplierCode,
      supplierName: supplier.supplierName,
      contactName: supplier.contactName,
      email: supplier.email,
      phone: supplier.phone,
      address: supplier.address,
      isActive: supplier.isActive,
    });
    setFieldErrors({});
    setFormServerError(null);
  };

  const validateForm = (): boolean => {
    const errors: Record<string, string> = {};
    const code = formState.supplierCode.trim();
    if (!code) {
      errors.supplierCode = 'Vui lòng nhập mã nhà cung cấp.';
    } else if (!/^[A-Za-z0-9_-]{2,50}$/.test(code)) {
      errors.supplierCode =
        'Mã nhà cung cấp gồm 2–50 ký tự chữ không dấu, số, gạch ngang hoặc gạch dưới (vd: NCC-001).';
    }
    if (!formState.supplierName.trim()) {
      errors.supplierName = 'Vui lòng nhập tên nhà cung cấp.';
    }
    const phone = formState.phone.trim();
    const digitCount = (phone.match(/\d/g) ?? []).length;
    if (!phone) {
      errors.phone = 'Vui lòng nhập số điện thoại liên hệ.';
    } else if (!/^[0-9+() -]{8,20}$/.test(phone) || digitCount < 8) {
      errors.phone = 'Số điện thoại không đúng định dạng (cần ít nhất 8 chữ số, tối đa 20 ký tự).';
    }
    const email = formState.email.trim();
    if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      errors.email = 'Địa chỉ email không hợp lệ.';
    }
    if (formState.address.trim().length > 255) {
      errors.address = 'Địa chỉ không được vượt quá 255 ký tự.';
    }
    setFieldErrors(errors);
    return Object.keys(errors).length === 0;
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isSubmitting) return;
    setFormServerError(null);
    if (!validateForm()) return;

    setIsSubmitting(true);
    const payload = {
      supplier_code: formState.supplierCode.trim().toUpperCase(),
      supplier_name: formState.supplierName.trim(),
      contact_name: formState.contactName.trim() || null,
      email: formState.email.trim().toLowerCase() || null,
      phone: formState.phone.trim(),
      address: formState.address.trim() || null,
      is_active: formState.isActive,
    };

    const res =
      formMode === 'create'
        ? await createSupplier(payload)
        : editingSupplier
          ? await updateSupplier(editingSupplier.supplierId, payload)
          : null;
    setIsSubmitting(false);

    if (!res) return;
    if (!res.ok) {
      setFormServerError(res.error.message);
      const lower = `${res.error.code} ${res.error.message}`.toLowerCase();
      if (lower.includes('code') || lower.includes('mã nhà cung cấp')) {
        setFieldErrors((prev) => ({
          ...prev,
          supplierCode: 'Mã nhà cung cấp đã tồn tại trong hệ thống.',
        }));
      }
      return;
    }

    setFormMode(null);
    setToast({
      tone: 'success',
      message:
        formMode === 'create'
          ? `Đã thêm nhà cung cấp "${res.data.supplierName}" (${res.data.supplierCode}).`
          : `Đã cập nhật nhà cung cấp "${res.data.supplierName}".`,
    });
    void fetchSuppliers();
  };

  const handleConfirmToggle = async () => {
    if (!toggleTarget || isToggling) return;
    setIsToggling(true);
    const nextActive = !toggleTarget.isActive;
    const res = await updateSupplier(toggleTarget.supplierId, { is_active: nextActive });
    setIsToggling(false);

    if (!res.ok) {
      setToast({ tone: 'error', message: res.error.message });
      setToggleTarget(null);
      return;
    }

    setToast({
      tone: 'success',
      message: nextActive
        ? `Đã kích hoạt lại nhà cung cấp "${toggleTarget.supplierName}".`
        : `Đã ngừng hợp tác với nhà cung cấp "${toggleTarget.supplierName}" (lịch sử đơn nhập hàng vẫn được giữ nguyên).`,
    });
    setToggleTarget(null);
    void fetchSuppliers();
  };

  const activeCount = suppliers.filter((s) => s.isActive).length;
  const hasFilters = Boolean(debouncedQuery) || statusFilter !== 'all';

  return (
    <div className="space-y-5">
      <PageHeader
        title="Quản lý Nhà cung cấp"
        description="Quản lý thông tin liên hệ và trạng thái hoạt động của các nhà cung cấp."
        actions={
          <>
            <button
              type="button"
              onClick={() => void fetchSuppliers()}
              className="h-[36px] px-3.5 rounded-[8px] btn-glass text-[13px] font-medium inline-flex items-center gap-1.5 cursor-pointer"
            >
              <RefreshCw className="w-3.5 h-3.5" />
              <span>Làm mới</span>
            </button>
            <button
              type="button"
              onClick={openCreateModal}
              className="h-[36px] px-4 rounded-[8px] btn-blue-glow text-[13px] font-semibold inline-flex items-center gap-1.5 cursor-pointer"
            >
              <Plus className="w-4 h-4" />
              <span>Thêm nhà cung cấp</span>
            </button>
          </>
        }
      />

      {toast && (
        <ToastBanner
          tone={toast.tone}
          message={toast.message}
          onDismiss={() => setToast(null)}
        />
      )}

      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3.5">
        <StatCard
          label="Tổng nhà cung cấp"
          value={total}
          hint="Theo điều kiện tìm kiếm"
          icon={<Truck className="w-4 h-4" />}
          tone="blue"
        />
        <StatCard
          label="Đang hợp tác"
          value={activeCount}
          hint="Có thể tạo đơn nhập hàng mới"
          icon={<CheckCircle2 className="w-4 h-4" />}
          tone="green"
        />
        <StatCard
          label="Ngừng hoạt động"
          value={Math.max(0, suppliers.length - activeCount)}
          hint="Vẫn giữ nguyên lịch sử nhập hàng"
          icon={<XCircle className="w-4 h-4" />}
          tone="red"
        />
      </div>

      {/* Filter Bar */}
      <div className="polaris-card p-3.5 flex flex-col sm:flex-row sm:items-center gap-2.5">
        <div className="relative flex-1 min-w-0">
          <Search className="w-4 h-4 text-[#71717A] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input
            type="text"
            value={searchInput}
            maxLength={120}
            onChange={(e) => setSearchInput(e.target.value)}
            placeholder="Tìm theo mã NCC, tên công ty, người liên hệ, email hoặc SĐT..."
            className="w-full h-[36px] pl-9 pr-3 rounded-[8px] border border-[#E4E4E7] bg-white text-[13px] text-[#09090B] placeholder:text-[#A1A1AA] outline-none focus:border-[#18181B]"
          />
        </div>

        <div className="flex items-center gap-2">
          <select
            value={statusFilter}
            onChange={(e) => {
              setStatusFilter(e.target.value as 'all' | 'active' | 'inactive');
              setPage(1);
            }}
            aria-label="Lọc trạng thái nhà cung cấp"
            className="h-[36px] px-3 rounded-[8px] border border-[#E4E4E7] bg-white text-[13px] text-[#18181B] outline-none focus:border-[#18181B]"
          >
            <option value="all">Mọi trạng thái</option>
            <option value="active">Đang hoạt động</option>
            <option value="inactive">Ngừng hoạt động</option>
          </select>

          {hasFilters && (
            <button
              type="button"
              onClick={() => {
                setSearchInput('');
                setDebouncedQuery('');
                setStatusFilter('all');
                setPage(1);
              }}
              className="h-[36px] px-3 rounded-[8px] text-[12.5px] font-medium text-[#2563EB] hover:bg-[#EFF6FF] cursor-pointer"
            >
              Xóa bộ lọc
            </button>
          )}
        </div>
      </div>

      {/* Table */}
      <div className="polaris-card overflow-hidden">
        {isLoading ? (
          <StatePanel
            kind="loading"
            title="Đang tải danh sách nhà cung cấp..."
            description="Vui lòng chờ trong giây lát."
          />
        ) : loadError ? (
          <StatePanel
            kind="error"
            title="Không thể tải danh sách nhà cung cấp"
            description={loadError}
            onRetry={() => void fetchSuppliers()}
          />
        ) : suppliers.length === 0 ? (
          <StatePanel
            kind="empty"
            title={
              hasFilters
                ? 'Không có nhà cung cấp nào khớp bộ lọc'
                : 'Chưa có nhà cung cấp nào'
            }
            description={
              hasFilters
                ? 'Hãy thử thay đổi từ khóa tìm kiếm hoặc bộ lọc trạng thái.'
                : 'Thêm nhà cung cấp đầu tiên để bắt đầu lập đơn nhập hàng vào kho.'
            }
            action={
              !hasFilters ? (
                <button
                  type="button"
                  onClick={openCreateModal}
                  className="h-[34px] px-3.5 rounded-[8px] btn-blue-glow text-[12.5px] font-semibold inline-flex items-center gap-1.5 cursor-pointer"
                >
                  <Plus className="w-3.5 h-3.5" />
                  <span>Thêm nhà cung cấp</span>
                </button>
              ) : undefined
            }
          />
        ) : (
          <>
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="border-b border-[#E4E4E7] bg-[#FAFAFA] text-[11.5px] font-semibold uppercase tracking-[0.04em] text-[#71717A]">
                    <th className="px-4 py-3">Mã / Tên nhà cung cấp</th>
                    <th className="px-4 py-3">Đầu mối liên hệ</th>
                    <th className="px-4 py-3">Địa chỉ</th>
                    <th className="px-4 py-3">Trạng thái</th>
                    <th className="px-4 py-3 text-right">Thao tác</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#E4E4E7] text-[13px]">
                  {suppliers.map((sup) => (
                    <tr
                      key={sup.supplierId}
                      className="hover:bg-[#FAFAFA]/80 transition-colors"
                    >
                      <td className="px-4 py-3.5">
                        <span className="inline-block px-2 py-0.5 rounded bg-[#F4F4F5] border border-[#E4E4E7] font-mono text-[11.5px] font-semibold text-[#18181B]">
                          {sup.supplierCode}
                        </span>
                        <p className="font-semibold text-[#09090B] mt-1">
                          {sup.supplierName}
                        </p>
                      </td>
                      <td className="px-4 py-3.5 space-y-0.5">
                        <p className="text-[#09090B] font-medium flex items-center gap-1.5">
                          <User className="w-3.5 h-3.5 text-[#71717A] shrink-0" />
                          <span>{sup.contactName || 'Chưa cập nhật'}</span>
                        </p>
                        <p className="text-[12px] text-[#52525B] flex items-center gap-1.5">
                          <Phone className="w-3.5 h-3.5 text-[#71717A] shrink-0" />
                          <span>{sup.phone}</span>
                        </p>
                        {sup.email && (
                          <p className="text-[12px] text-[#71717A] flex items-center gap-1.5">
                            <Mail className="w-3.5 h-3.5 shrink-0" />
                            <span>{sup.email}</span>
                          </p>
                        )}
                      </td>
                      <td className="px-4 py-3.5 max-w-[260px]">
                        <p className="text-[12.5px] text-[#52525B] flex items-start gap-1.5">
                          <MapPin className="w-3.5 h-3.5 text-[#71717A] mt-0.5 shrink-0" />
                          <span>{sup.address || 'Chưa cập nhật địa chỉ'}</span>
                        </p>
                      </td>
                      <td className="px-4 py-3.5">
                        <ActiveStatusBadge isActive={sup.isActive} />
                      </td>
                      <td className="px-4 py-3.5">
                        <div className="flex items-center justify-end gap-1.5">
                          <button
                            type="button"
                            onClick={() => void openDetailModal(sup)}
                            className="h-[30px] px-2.5 rounded-[7px] btn-glass text-[12px] font-medium inline-flex items-center gap-1 cursor-pointer"
                          >
                            <Eye className="w-3.5 h-3.5" />
                            <span>Chi tiết</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => openEditModal(sup)}
                            className="h-[30px] px-2.5 rounded-[7px] btn-glass text-[12px] font-medium inline-flex items-center gap-1 cursor-pointer"
                          >
                            <Edit3 className="w-3.5 h-3.5" />
                            <span>Sửa</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => setToggleTarget(sup)}
                            className={`h-[30px] px-2.5 rounded-[7px] border text-[12px] font-medium inline-flex items-center gap-1 cursor-pointer ${
                              sup.isActive
                                ? 'border-[#FECACA] bg-white hover:bg-[#FEF2F2] text-[#DC2626]'
                                : 'border-[#BBF7D0] bg-white hover:bg-[#F0FDF4] text-[#15803D]'
                            }`}
                          >
                            {sup.isActive ? (
                              <>
                                <XCircle className="w-3.5 h-3.5" />
                                <span>Ngừng</span>
                              </>
                            ) : (
                              <>
                                <Power className="w-3.5 h-3.5" />
                                <span>Kích hoạt</span>
                              </>
                            )}
                          </button>
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            <PaginationBar
              page={page}
              pageSize={pageSize}
              total={total}
              onPageChange={setPage}
              onPageSizeChange={(size) => {
                setPageSize(size);
                setPage(1);
              }}
            />
          </>
        )}
      </div>

      {/* Detail Modal */}
      <ModalDialog
        open={detailSupplier !== null}
        title={detailSupplier ? detailSupplier.supplierName : 'Chi tiết nhà cung cấp'}
        subtitle={detailSupplier ? `Mã nhà cung cấp: ${detailSupplier.supplierCode}` : undefined}
        onClose={() => setDetailSupplier(null)}
        maxWidthClass="max-w-[540px]"
        footer={
          detailSupplier && (
            <>
              <button
                type="button"
                onClick={() => setDetailSupplier(null)}
                className="h-[36px] px-4 rounded-[8px] btn-glass text-[13px] font-medium cursor-pointer"
              >
                Đóng
              </button>
              <button
                type="button"
                onClick={() => {
                  const target = detailSupplier;
                  setDetailSupplier(null);
                  openEditModal(target);
                }}
                className="h-[36px] px-4 rounded-[8px] btn-blue-glow text-[13px] font-semibold inline-flex items-center gap-1.5 cursor-pointer"
              >
                <Edit3 className="w-3.5 h-3.5" />
                <span>Chỉnh sửa</span>
              </button>
            </>
          )
        }
      >
        {detailSupplier && (
          <div className="space-y-3 text-[13px]">
            {isLoadingDetail && (
              <p className="text-[12px] text-[#2563EB] flex items-center gap-1.5">
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
                Đang tải thông tin mới nhất...
              </p>
            )}
            <div className="grid grid-cols-2 gap-3 p-3.5 rounded-[10px] bg-[#FAFAFA] border border-[#E4E4E7]">
              <div>
                <p className="text-[11.5px] text-[#71717A]">Mã nhà cung cấp</p>
                <p className="font-mono font-semibold text-[#09090B] mt-0.5">
                  {detailSupplier.supplierCode}
                </p>
              </div>
              <div>
                <p className="text-[11.5px] text-[#71717A]">Trạng thái</p>
                <div className="mt-1">
                  <ActiveStatusBadge isActive={detailSupplier.isActive} />
                </div>
              </div>
              <div>
                <p className="text-[11.5px] text-[#71717A]">Người liên hệ</p>
                <p className="font-medium text-[#09090B] mt-0.5">
                  {detailSupplier.contactName || '—'}
                </p>
              </div>
              <div>
                <p className="text-[11.5px] text-[#71717A]">Số điện thoại</p>
                <p className="font-medium text-[#09090B] mt-0.5">
                  {detailSupplier.phone}
                </p>
              </div>
              <div className="col-span-2">
                <p className="text-[11.5px] text-[#71717A]">Email</p>
                <p className="font-medium text-[#09090B] mt-0.5">
                  {detailSupplier.email || '—'}
                </p>
              </div>
              <div className="col-span-2">
                <p className="text-[11.5px] text-[#71717A]">Địa chỉ</p>
                <p className="text-[#18181B] mt-0.5">
                  {detailSupplier.address || 'Chưa cập nhật'}
                </p>
              </div>
              <div>
                <p className="text-[11.5px] text-[#71717A]">Ngày tạo</p>
                <p className="text-[#52525B] mt-0.5">
                  {formatDateTimeVN(detailSupplier.createdAt)}
                </p>
              </div>
              <div>
                <p className="text-[11.5px] text-[#71717A]">Cập nhật gần nhất</p>
                <p className="text-[#52525B] mt-0.5">
                  {formatDateTimeVN(detailSupplier.updatedAt)}
                </p>
              </div>
            </div>
          </div>
        )}
      </ModalDialog>

      {/* Create / Edit Modal */}
      <ModalDialog
        open={formMode !== null}
        title={
          formMode === 'create'
            ? 'Thêm nhà cung cấp mới'
            : `Cập nhật nhà cung cấp: ${editingSupplier?.supplierName ?? ''}`
        }
        onClose={() => !isSubmitting && setFormMode(null)}
        maxWidthClass="max-w-[560px]"
        footer={
          <>
            <button
              type="button"
              disabled={isSubmitting}
              onClick={() => setFormMode(null)}
              className="h-[36px] px-4 rounded-[8px] btn-glass text-[13px] font-medium cursor-pointer"
            >
              Hủy bỏ
            </button>
            <button
              type="submit"
              form="supplier-form"
              disabled={isSubmitting}
              className="h-[36px] px-4 rounded-[8px] btn-blue-glow text-[13px] font-semibold inline-flex items-center gap-1.5 disabled:opacity-60 cursor-pointer"
            >
              {isSubmitting && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
              <span>{formMode === 'create' ? 'Tạo nhà cung cấp' : 'Lưu thay đổi'}</span>
            </button>
          </>
        }
      >
        <form id="supplier-form" onSubmit={handleSave} className="space-y-4">
          {formServerError && (
            <ToastBanner
              tone="error"
              message={formServerError}
              onDismiss={() => setFormServerError(null)}
            />
          )}

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
            <div>
              <label className="block text-[12.5px] font-semibold text-[#18181B] mb-1">
                Mã nhà cung cấp <span className="text-[#DC2626]">*</span>
              </label>
              <input
                type="text"
                value={formState.supplierCode}
                onChange={(e) => {
                  setFormState((s) => ({ ...s, supplierCode: e.target.value }));
                  setFieldErrors((f) => ({ ...f, supplierCode: '' }));
                }}
                placeholder="VD: NCC-001"
                className="w-full h-[38px] px-3 rounded-[8px] border border-[#E4E4E7] bg-white font-mono text-[13px] uppercase outline-none focus:border-[#18181B]"
              />
              <FieldError message={fieldErrors.supplierCode} />
            </div>

            <div>
              <label className="block text-[12.5px] font-semibold text-[#18181B] mb-1">
                Số điện thoại <span className="text-[#DC2626]">*</span>
              </label>
              <input
                type="text"
                value={formState.phone}
                onChange={(e) => {
                  setFormState((s) => ({ ...s, phone: e.target.value }));
                  setFieldErrors((f) => ({ ...f, phone: '' }));
                }}
                placeholder="0901234567"
                className="w-full h-[38px] px-3 rounded-[8px] border border-[#E4E4E7] bg-white text-[13px] outline-none focus:border-[#18181B]"
              />
              <FieldError message={fieldErrors.phone} />
            </div>
          </div>

          <div>
            <label className="block text-[12.5px] font-semibold text-[#18181B] mb-1">
              Tên nhà cung cấp <span className="text-[#DC2626]">*</span>
            </label>
            <input
              type="text"
              value={formState.supplierName}
              onChange={(e) => {
                setFormState((s) => ({ ...s, supplierName: e.target.value }));
                setFieldErrors((f) => ({ ...f, supplierName: '' }));
              }}
              placeholder="VD: Công ty TNHH Phân phối Minh Phát"
              className="w-full h-[38px] px-3 rounded-[8px] border border-[#E4E4E7] bg-white text-[13px] outline-none focus:border-[#18181B]"
            />
            <FieldError message={fieldErrors.supplierName} />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
            <div>
              <label className="block text-[12.5px] font-semibold text-[#18181B] mb-1">
                Người liên hệ
              </label>
              <input
                type="text"
                value={formState.contactName}
                onChange={(e) =>
                  setFormState((s) => ({ ...s, contactName: e.target.value }))
                }
                placeholder="Trần Thị B"
                className="w-full h-[38px] px-3 rounded-[8px] border border-[#E4E4E7] bg-white text-[13px] outline-none focus:border-[#18181B]"
              />
            </div>

            <div>
              <label className="block text-[12.5px] font-semibold text-[#18181B] mb-1">
                Email
              </label>
              <input
                type="email"
                value={formState.email}
                onChange={(e) => {
                  setFormState((s) => ({ ...s, email: e.target.value }));
                  setFieldErrors((f) => ({ ...f, email: '' }));
                }}
                placeholder="contact@nhacungcap.vn"
                className="w-full h-[38px] px-3 rounded-[8px] border border-[#E4E4E7] bg-white text-[13px] outline-none focus:border-[#18181B]"
              />
              <FieldError message={fieldErrors.email} />
            </div>
          </div>

          <div>
            <label className="block text-[12.5px] font-semibold text-[#18181B] mb-1">
              Địa chỉ
            </label>
            <textarea
              rows={2}
              maxLength={255}
              value={formState.address}
              onChange={(e) => {
                setFormState((s) => ({ ...s, address: e.target.value }));
                setFieldErrors((f) => ({ ...f, address: '' }));
              }}
              placeholder="Địa chỉ trụ sở / kho xuất hàng của nhà cung cấp"
              className="w-full p-3 rounded-[8px] border border-[#E4E4E7] bg-white text-[13px] outline-none focus:border-[#18181B]"
            />
            <FieldError message={fieldErrors.address} />
          </div>

          <label className="flex items-center gap-2.5 text-[13px] text-[#18181B] cursor-pointer">
            <input
              type="checkbox"
              checked={formState.isActive}
              onChange={(e) =>
                setFormState((s) => ({ ...s, isActive: e.target.checked }))
              }
              className="accent-[#18181B]"
            />
            <span>Đang hợp tác (hiển thị khi tạo đơn nhập hàng mới)</span>
          </label>
        </form>
      </ModalDialog>

      {/* Confirm Status Toggle */}
      <ConfirmDialog
        open={toggleTarget !== null}
        title={
          toggleTarget?.isActive
            ? 'Xác nhận ngừng hợp tác nhà cung cấp'
            : 'Xác nhận kích hoạt nhà cung cấp'
        }
        confirmLabel={toggleTarget?.isActive ? 'Ngừng hoạt động' : 'Kích hoạt lại'}
        tone={toggleTarget?.isActive ? 'danger' : 'primary'}
        isSubmitting={isToggling}
        onClose={() => setToggleTarget(null)}
        onConfirm={() => void handleConfirmToggle()}
        description={
          toggleTarget && (
            <p>
              {toggleTarget.isActive ? (
                <>
                  Nhà cung cấp <strong>{toggleTarget.supplierName}</strong> (
                  <code>{toggleTarget.supplierCode}</code>) sẽ chuyển sang ngừng hoạt động và không thể chọn khi tạo đơn nhập mới. Toàn bộ lịch sử đơn nhập cũ vẫn được lưu giữ.
                </>
              ) : (
                <>
                  Kích hoạt lại nhà cung cấp{' '}
                  <strong>{toggleTarget.supplierName}</strong> để tiếp tục tạo đơn nhập hàng?
                </>
              )}
            </p>
          )
        }
      />
    </div>
  );
}
