'use client';

import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  CheckCircle2,
  Edit3,
  Loader2,
  Percent,
  Plus,
  Power,
  RefreshCw,
  Tag,
  TicketPercent,
} from 'lucide-react';
import {
  createAdminCoupon,
  listAdminCoupons,
  updateAdminCoupon,
} from '../services/adminV3Api';
import {
  AdminCouponItem,
  CouponDiscountType,
  UpdateCouponInput,
} from '../types/adminV3';
import { formatNumber, formatVND } from '../utils/format';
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
  StatusPill,
  ToastBanner,
} from '../components/admin/AdminUiPrimitives';

interface CouponFormState {
  code: string;
  discountType: CouponDiscountType;
  discountValue: string;
  minOrderAmount: string;
  maxDiscountAmount: string;
  usageLimit: string;
  startDate: string;
  endDate: string;
  isActive: boolean;
}

const EMPTY_FORM: CouponFormState = {
  code: '',
  discountType: 'PERCENTAGE',
  discountValue: '',
  minOrderAmount: '0',
  maxDiscountAmount: '',
  usageLimit: '',
  startDate: '',
  endDate: '',
  isActive: true,
};

function isoToVnLocalInput(iso: string): string {
  if (!iso) return '';
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '';
  const shifted = new Date(date.getTime() + 7 * 60 * 60 * 1000);
  return shifted.toISOString().slice(0, 16);
}

function vnLocalInputToIso(localVal: string): string {
  const clean = localVal.trim();
  if (!clean) return '';
  return clean.length === 16 ? `${clean}:00+07:00` : `${clean}+07:00`;
}

function formatDecimalString(num: number): string {
  return num.toFixed(2);
}

function getCouponLifecycleBadge(coupon: AdminCouponItem) {
  if (!coupon.isActive) {
    return { label: 'Đã ngừng', bg: '#F4F4F5', border: '#E4E4E7', text: '#52525B' };
  }
  const now = Date.now();
  const start = new Date(coupon.startDate).getTime();
  const end = new Date(coupon.endDate).getTime();
  if (Number.isFinite(start) && now < start) {
    return { label: 'Chưa bắt đầu', bg: '#EFF6FF', border: '#BFDBFE', text: '#1D4ED8' };
  }
  if (Number.isFinite(end) && now > end) {
    return { label: 'Đã hết hạn', bg: '#FEF2F2', border: '#FECACA', text: '#B91C1C' };
  }
  if (coupon.usageLimit != null && coupon.usedCount >= coupon.usageLimit) {
    return { label: 'Hết lượt', bg: '#FFFBEB', border: '#FDE68A', text: '#B45309' };
  }
  return { label: 'Đang hiệu lực', bg: '#F0FDF4', border: '#BBF7D0', text: '#15803D' };
}

export function CouponsManagementPage() {
  const [coupons, setCoupons] = useState<AdminCouponItem[]>([]);
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(15);
  const [isLoading, setIsLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [toast, setToast] = useState<{
    tone: 'success' | 'error' | 'warning';
    message: string;
  } | null>(null);

  const [formMode, setFormMode] = useState<'create' | 'edit' | null>(null);
  const [editingCoupon, setEditingCoupon] = useState<AdminCouponItem | null>(null);
  const [formState, setFormState] = useState<CouponFormState>(EMPTY_FORM);
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const [formServerError, setFormServerError] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);

  const [toggleTarget, setToggleTarget] = useState<AdminCouponItem | null>(null);
  const [isToggling, setIsToggling] = useState(false);

  const listRequestRef = useRef(0);

  const fetchCoupons = useCallback(async () => {
    const request = ++listRequestRef.current;
    setIsLoading(true);
    setLoadError(null);
    const res = await listAdminCoupons({ page, pageSize });
    if (request !== listRequestRef.current) return;
    if (res.ok) {
      if (page > 1 && res.data.items.length === 0 && res.data.total > 0) {
        setPage(Math.max(1, Math.ceil(res.data.total / pageSize)));
        setIsLoading(false);
        return;
      }
      setCoupons(res.data.items);
      setTotal(res.data.total);
    } else {
      setCoupons([]);
      setTotal(0);
      setLoadError(res.error.message);
    }
    setIsLoading(false);
  }, [page, pageSize]);

  useEffect(() => {
    void fetchCoupons();
  }, [fetchCoupons]);

  const openCreateModal = () => {
    const now = new Date();
    const nextMonth = new Date(now.getTime() + 30 * 24 * 60 * 60 * 1000);
    setFormMode('create');
    setEditingCoupon(null);
    setFormState({
      ...EMPTY_FORM,
      startDate: isoToVnLocalInput(now.toISOString()),
      endDate: isoToVnLocalInput(nextMonth.toISOString()),
    });
    setFieldErrors({});
    setFormServerError(null);
  };

  const openEditModal = (coupon: AdminCouponItem) => {
    setFormMode('edit');
    setEditingCoupon(coupon);
    setFormState({
      code: coupon.code,
      discountType: coupon.discountType,
      discountValue: String(coupon.discountValue),
      minOrderAmount: String(coupon.minOrderAmount),
      maxDiscountAmount:
        coupon.maxDiscountAmount != null ? String(coupon.maxDiscountAmount) : '',
      usageLimit: coupon.usageLimit != null ? String(coupon.usageLimit) : '',
      startDate: isoToVnLocalInput(coupon.startDate),
      endDate: isoToVnLocalInput(coupon.endDate),
      isActive: coupon.isActive,
    });
    setFieldErrors({});
    setFormServerError(null);
  };

  const validateForm = (): boolean => {
    const errors: Record<string, string> = {};
    const cleanCode = formState.code.trim().toUpperCase();
    if (!cleanCode) {
      errors.code = 'Vui lòng nhập mã giảm giá.';
    } else if (!/^[A-Z0-9_-]{1,50}$/.test(cleanCode)) {
      errors.code = 'Mã chỉ gồm chữ không dấu, số, gạch ngang hoặc gạch dưới (tối đa 50 ký tự).';
    }

    const val = Number(formState.discountValue);
    if (
      formState.discountValue.trim() === '' ||
      !Number.isFinite(val) ||
      val <= 0 ||
      val !== Number(val.toFixed(2))
    ) {
      errors.discountValue = 'Mức giảm phải lớn hơn 0 và tối đa 2 chữ số thập phân.';
    } else if (formState.discountType === 'PERCENTAGE' && val > 100) {
      errors.discountValue = 'Mức giảm theo phần trăm không được vượt quá 100%.';
    }

    const minAmt = Number(formState.minOrderAmount);
    if (
      formState.minOrderAmount.trim() === '' ||
      !Number.isFinite(minAmt) ||
      minAmt < 0 ||
      minAmt !== Number(minAmt.toFixed(2))
    ) {
      errors.minOrderAmount = 'Đơn tối thiểu phải >= 0 và tối đa 2 chữ số thập phân.';
    }

    if (formState.maxDiscountAmount.trim() !== '') {
      const maxAmt = Number(formState.maxDiscountAmount);
      if (!Number.isFinite(maxAmt) || maxAmt <= 0 || maxAmt !== Number(maxAmt.toFixed(2))) {
        errors.maxDiscountAmount = 'Giảm tối đa phải lớn hơn 0 và tối đa 2 chữ số thập phân.';
      }
    }

    if (formState.usageLimit.trim() !== '') {
      const limit = Number(formState.usageLimit);
      if (!Number.isInteger(limit) || limit < 1 || limit > 2147483647) {
        errors.usageLimit = 'Giới hạn lượt dùng phải là số nguyên dương.';
      } else if (editingCoupon && limit < editingCoupon.usedCount) {
        errors.usageLimit = `Giới hạn lượt dùng không thể nhỏ hơn số lượt đã dùng (${editingCoupon.usedCount}).`;
      }
    }

    if (!formState.startDate) {
      errors.startDate = 'Vui lòng chọn thời điểm bắt đầu.';
    }
    if (!formState.endDate) {
      errors.endDate = 'Vui lòng chọn thời điểm kết thúc.';
    }
    if (formState.startDate && formState.endDate && formState.startDate >= formState.endDate) {
      errors.endDate = 'Thời điểm kết thúc phải lớn hơn thời điểm bắt đầu.';
    }

    setFieldErrors(errors);
    return Object.keys(errors).length === 0;
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isSubmitting) return;
    setFormServerError(null);
    if (!validateForm()) return;

    const cleanCode = formState.code.trim().toUpperCase();
    const valStr = formatDecimalString(Number(formState.discountValue));
    const minStr = formatDecimalString(Number(formState.minOrderAmount));
    const maxStr =
      formState.maxDiscountAmount.trim() !== ''
        ? formatDecimalString(Number(formState.maxDiscountAmount))
        : null;
    const limitNum =
      formState.usageLimit.trim() !== '' ? Math.trunc(Number(formState.usageLimit)) : null;
    const startIso = vnLocalInputToIso(formState.startDate);
    const endIso = vnLocalInputToIso(formState.endDate);

    if (formMode === 'create') {
      setIsSubmitting(true);
      const res = await createAdminCoupon({
        code: cleanCode,
        discount_type: formState.discountType,
        discount_value: valStr,
        min_order_amount: minStr,
        max_discount_amount: maxStr,
        usage_limit: limitNum,
        start_date: startIso,
        end_date: endIso,
        is_active: formState.isActive,
      });
      setIsSubmitting(false);

      if (!res.ok) {
        setFormServerError(res.error.message);
        if (res.error.code === 'COUPON_DUPLICATE') {
          setFieldErrors((f) => ({ ...f, code: res.error.message }));
        }
        return;
      }

      setFormMode(null);
      setToast({
        tone: 'success',
        message: `Đã tạo mã giảm giá "${res.data.code}".`,
      });
      void fetchCoupons();
      return;
    }

    if (formMode === 'edit' && editingCoupon) {
      const patch: UpdateCouponInput = {};
      if (cleanCode !== editingCoupon.code) patch.code = cleanCode;
      if (formState.discountType !== editingCoupon.discountType) {
        patch.discount_type = formState.discountType;
      }
      if (Number(valStr) !== editingCoupon.discountValue) {
        patch.discount_value = valStr;
      }
      if (Number(minStr) !== editingCoupon.minOrderAmount) {
        patch.min_order_amount = minStr;
      }
      const prevMax = editingCoupon.maxDiscountAmount;
      if ((maxStr === null) !== (prevMax === null) || (maxStr !== null && Number(maxStr) !== prevMax)) {
        patch.max_discount_amount = maxStr;
      }
      if (limitNum !== editingCoupon.usageLimit) {
        patch.usage_limit = limitNum;
      }
      if (formState.startDate !== isoToVnLocalInput(editingCoupon.startDate)) {
        patch.start_date = startIso;
      }
      if (formState.endDate !== isoToVnLocalInput(editingCoupon.endDate)) {
        patch.end_date = endIso;
      }
      if (formState.isActive !== editingCoupon.isActive) {
        patch.is_active = formState.isActive;
      }

      if (Object.keys(patch).length === 0) {
        setFormServerError('Chưa có thông tin nào thay đổi để cập nhật.');
        return;
      }

      setIsSubmitting(true);
      const res = await updateAdminCoupon(editingCoupon.couponId, patch);
      setIsSubmitting(false);

      if (!res.ok) {
        setFormServerError(res.error.message);
        if (res.error.code === 'COUPON_DUPLICATE') {
          setFieldErrors((f) => ({ ...f, code: res.error.message }));
        } else if (res.error.code === 'COUPON_LIMIT') {
          setFieldErrors((f) => ({ ...f, usageLimit: res.error.message }));
        }
        return;
      }

      setFormMode(null);
      setToast({
        tone: 'success',
        message: `Đã cập nhật mã giảm giá "${res.data.code}".`,
      });
      void fetchCoupons();
    }
  };

  const handleConfirmToggle = async () => {
    if (!toggleTarget || isToggling) return;
    setIsToggling(true);
    const res = await updateAdminCoupon(toggleTarget.couponId, {
      is_active: !toggleTarget.isActive,
    });
    setIsToggling(false);

    if (!res.ok) {
      setToast({ tone: 'error', message: res.error.message });
      setToggleTarget(null);
      return;
    }

    setToast({
      tone: 'success',
      message: res.data.isActive
        ? `Đã kích hoạt lại mã "${res.data.code}".`
        : `Đã ngừng áp dụng mã "${res.data.code}".`,
    });
    setToggleTarget(null);
    void fetchCoupons();
  };

  const activeCount = coupons.filter((c) => c.isActive).length;
  const totalUsedOnPage = coupons.reduce((s, c) => s + c.usedCount, 0);

  return (
    <div className="space-y-5">
      <PageHeader
        title="Quản lý Mã giảm giá"
        description="Tạo, chỉnh sửa điều kiện áp dụng, giới hạn lượt dùng và thời gian hiệu lực các mã khuyến mãi."
        actions={
          <>
            <button
              type="button"
              onClick={() => void fetchCoupons()}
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
              <span>Tạo mã giảm giá</span>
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
          label="Tổng mã giảm giá"
          value={total}
          hint="Toàn hệ thống"
          icon={<TicketPercent className="w-4 h-4" />}
        />
        <StatCard
          label="Đang bật (trang này)"
          value={activeCount}
          hint="Cho phép áp dụng nếu còn hạn & lượt"
          icon={<CheckCircle2 className="w-4 h-4" />}
          tone="green"
        />
        <StatCard
          label="Lượt đã sử dụng (trang này)"
          value={formatNumber(totalUsedOnPage)}
          hint="Cộng dồn lượt dùng của các mã"
          icon={<Tag className="w-4 h-4" />}
          tone="blue"
        />
      </div>

      <div className="polaris-card overflow-hidden">
        {isLoading ? (
          <StatePanel
            kind="loading"
            title="Đang tải danh sách mã giảm giá..."
            description="Vui lòng chờ trong giây lát."
          />
        ) : loadError ? (
          <StatePanel
            kind="error"
            title="Không tải được danh sách mã giảm giá"
            description={loadError}
            onRetry={() => void fetchCoupons()}
          />
        ) : coupons.length === 0 ? (
          <StatePanel
            kind="empty"
            title="Chưa có mã giảm giá nào"
            description="Tạo mã giảm giá đầu tiên theo phần trăm hoặc số tiền cố định."
            action={
              <button
                type="button"
                onClick={openCreateModal}
                className="h-[34px] px-3.5 rounded-[8px] btn-blue-glow text-[12.5px] font-semibold inline-flex items-center gap-1.5 cursor-pointer"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>Tạo mã giảm giá</span>
              </button>
            }
          />
        ) : (
          <>
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="border-b border-[#E4E4E7] bg-[#FAFAFA] text-[11.5px] font-semibold uppercase tracking-wider text-[#71717A]">
                    <th className="px-4 py-3">Mã giảm giá</th>
                    <th className="px-4 py-3">Mức giảm</th>
                    <th className="px-4 py-3 text-right">Đơn tối thiểu</th>
                    <th className="px-4 py-3 text-right">Lượt dùng</th>
                    <th className="px-4 py-3">Hiệu lực</th>
                    <th className="px-4 py-3">Trạng thái</th>
                    <th className="px-4 py-3 text-right">Thao tác</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#E4E4E7] text-[13px]">
                  {coupons.map((coupon) => {
                    const life = getCouponLifecycleBadge(coupon);
                    return (
                      <tr key={coupon.couponId} className="hover:bg-[#FAFAFA]/80">
                        <td className="px-4 py-3">
                          <p className="font-mono font-bold text-[#09090B]">{coupon.code}</p>
                          <p className="text-[11.5px] text-[#71717A]">
                            {coupon.discountType === 'PERCENTAGE'
                              ? 'Giảm theo %'
                              : 'Giảm số tiền cố định'}
                          </p>
                        </td>
                        <td className="px-4 py-3">
                          <p className="font-mono font-semibold text-[#09090B]">
                            {coupon.discountType === 'PERCENTAGE'
                              ? `${coupon.discountValue}%`
                              : formatVND(coupon.discountValue)}
                          </p>
                          {coupon.maxDiscountAmount != null && (
                            <p className="text-[11.5px] text-[#71717A]">
                              Tối đa {formatVND(coupon.maxDiscountAmount)}
                            </p>
                          )}
                        </td>
                        <td className="px-4 py-3 text-right font-mono tabular-nums text-[#18181B]">
                          {formatVND(coupon.minOrderAmount)}
                        </td>
                        <td className="px-4 py-3 text-right font-mono tabular-nums">
                          <strong className="text-[#09090B]">
                            {formatNumber(coupon.usedCount)}
                          </strong>
                          <span className="text-[#71717A]">
                            {' '}
                            / {coupon.usageLimit != null ? formatNumber(coupon.usageLimit) : '∞'}
                          </span>
                        </td>
                        <td className="px-4 py-3 text-[12px] text-[#52525B]">
                          <p>{formatDateTimeVN(coupon.startDate)}</p>
                          <p className="text-[#71717A]">→ {formatDateTimeVN(coupon.endDate)}</p>
                        </td>
                        <td className="px-4 py-3">
                          <div className="flex flex-col items-start gap-1">
                            <StatusPill
                              label={life.label}
                              bg={life.bg}
                              border={life.border}
                              text={life.text}
                            />
                            <ActiveStatusBadge isActive={coupon.isActive} />
                          </div>
                        </td>
                        <td className="px-4 py-3 text-right">
                          <div className="inline-flex items-center gap-1.5">
                            <button
                              type="button"
                              onClick={() => openEditModal(coupon)}
                              className="h-[30px] px-2.5 rounded-[7px] btn-glass text-[12px] font-medium inline-flex items-center gap-1 cursor-pointer"
                            >
                              <Edit3 className="w-3.5 h-3.5" />
                              <span>Sửa</span>
                            </button>
                            <button
                              type="button"
                              onClick={() => setToggleTarget(coupon)}
                              className={`h-[30px] px-2.5 rounded-[7px] border text-[12px] font-medium inline-flex items-center gap-1 cursor-pointer ${
                                coupon.isActive
                                  ? 'border-[#FECACA] bg-[#FEF2F2] text-[#B91C1C] hover:bg-[#FEE2E2]'
                                  : 'border-[#BBF7D0] bg-[#F0FDF4] text-[#15803D] hover:bg-[#DCFCE7]'
                              }`}
                            >
                              <Power className="w-3.5 h-3.5" />
                              <span>{coupon.isActive ? 'Ngừng' : 'Bật lại'}</span>
                            </button>
                          </div>
                        </td>
                      </tr>
                    );
                  })}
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

      <ModalDialog
        open={formMode !== null}
        title={
          formMode === 'create'
            ? 'Tạo mã giảm giá mới'
            : `Chỉnh sửa mã giảm giá: ${editingCoupon?.code ?? ''}`
        }
        subtitle="Giảm giá tính trên tiền hàng (không tính phí giao hàng). Thời gian hiệu lực theo giờ Việt Nam (UTC+7)."
        maxWidthClass="max-w-[640px]"
        onClose={() => !isSubmitting && setFormMode(null)}
        footer={
          <>
            <button
              type="button"
              disabled={isSubmitting}
              onClick={() => setFormMode(null)}
              className="h-[36px] px-4 rounded-[8px] btn-glass text-[13px] font-medium cursor-pointer"
            >
              Hủy
            </button>
            <button
              type="submit"
              form="coupon-form"
              disabled={isSubmitting}
              className="h-[36px] px-4 rounded-[8px] btn-blue-glow text-[13px] font-semibold inline-flex items-center gap-1.5 disabled:opacity-60 cursor-pointer"
            >
              {isSubmitting && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
              <span>{formMode === 'create' ? 'Tạo mã' : 'Lưu thay đổi'}</span>
            </button>
          </>
        }
      >
        <form id="coupon-form" onSubmit={handleSave} className="space-y-4">
          {formServerError && (
            <ToastBanner
              tone="error"
              message={formServerError}
              onDismiss={() => setFormServerError(null)}
            />
          )}

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-[12.5px] font-semibold text-[#18181B] mb-1">
                Mã giảm giá <span className="text-[#DC2626]">*</span>
              </label>
              <input
                type="text"
                maxLength={50}
                value={formState.code}
                onChange={(e) => {
                  setFormState((s) => ({ ...s, code: e.target.value.toUpperCase() }));
                  setFieldErrors((f) => ({ ...f, code: '' }));
                }}
                placeholder="VD: SAVE10, TET2027"
                className="w-full h-[38px] px-3 rounded-[8px] border border-[#E4E4E7] bg-white text-[13px] font-mono uppercase outline-none focus:border-[#18181B]"
              />
              <FieldError message={fieldErrors.code} />
            </div>

            <div>
              <label className="block text-[12.5px] font-semibold text-[#18181B] mb-1">
                Loại giảm giá <span className="text-[#DC2626]">*</span>
              </label>
              <select
                value={formState.discountType}
                onChange={(e) => {
                  setFormState((s) => ({
                    ...s,
                    discountType: e.target.value as CouponDiscountType,
                  }));
                  setFieldErrors((f) => ({ ...f, discountValue: '' }));
                }}
                className="w-full h-[38px] px-3 rounded-[8px] border border-[#E4E4E7] bg-white text-[13px] outline-none focus:border-[#18181B]"
              >
                <option value="PERCENTAGE">Phần trăm (%)</option>
                <option value="FIXED_AMOUNT">Số tiền cố định (VNĐ)</option>
              </select>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div>
              <label className="block text-[12.5px] font-semibold text-[#18181B] mb-1">
                Mức giảm <span className="text-[#DC2626]">*</span>
              </label>
              <div className="relative">
                <input
                  type="number"
                  min={0.01}
                  max={formState.discountType === 'PERCENTAGE' ? 100 : undefined}
                  step={0.01}
                  value={formState.discountValue}
                  onChange={(e) => {
                    setFormState((s) => ({ ...s, discountValue: e.target.value }));
                    setFieldErrors((f) => ({ ...f, discountValue: '' }));
                  }}
                  placeholder={formState.discountType === 'PERCENTAGE' ? '10' : '50000'}
                  className="w-full h-[38px] px-3 pr-8 rounded-[8px] border border-[#E4E4E7] bg-white text-[13px] font-mono outline-none focus:border-[#18181B]"
                />
                {formState.discountType === 'PERCENTAGE' && (
                  <Percent className="w-3.5 h-3.5 text-[#71717A] absolute right-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                )}
              </div>
              <FieldError message={fieldErrors.discountValue} />
            </div>

            <div>
              <label className="block text-[12.5px] font-semibold text-[#18181B] mb-1">
                Đơn tối thiểu (VNĐ)
              </label>
              <input
                type="number"
                min={0}
                step={0.01}
                value={formState.minOrderAmount}
                onChange={(e) => {
                  setFormState((s) => ({ ...s, minOrderAmount: e.target.value }));
                  setFieldErrors((f) => ({ ...f, minOrderAmount: '' }));
                }}
                placeholder="0"
                className="w-full h-[38px] px-3 rounded-[8px] border border-[#E4E4E7] bg-white text-[13px] font-mono outline-none focus:border-[#18181B]"
              />
              <FieldError message={fieldErrors.minOrderAmount} />
            </div>

            <div>
              <label className="block text-[12.5px] font-semibold text-[#18181B] mb-1">
                Giảm tối đa (tùy chọn)
              </label>
              <input
                type="number"
                min={0.01}
                step={0.01}
                value={formState.maxDiscountAmount}
                onChange={(e) => {
                  setFormState((s) => ({ ...s, maxDiscountAmount: e.target.value }));
                  setFieldErrors((f) => ({ ...f, maxDiscountAmount: '' }));
                }}
                placeholder="Để trống nếu không trần"
                className="w-full h-[38px] px-3 rounded-[8px] border border-[#E4E4E7] bg-white text-[13px] font-mono outline-none focus:border-[#18181B]"
              />
              <FieldError message={fieldErrors.maxDiscountAmount} />
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div>
              <label className="block text-[12.5px] font-semibold text-[#18181B] mb-1">
                Giới hạn lượt dùng
              </label>
              <input
                type="number"
                min={editingCoupon ? Math.max(1, editingCoupon.usedCount) : 1}
                step={1}
                value={formState.usageLimit}
                onChange={(e) => {
                  setFormState((s) => ({ ...s, usageLimit: e.target.value }));
                  setFieldErrors((f) => ({ ...f, usageLimit: '' }));
                }}
                placeholder="Không giới hạn"
                className="w-full h-[38px] px-3 rounded-[8px] border border-[#E4E4E7] bg-white text-[13px] font-mono outline-none focus:border-[#18181B]"
              />
              <FieldError message={fieldErrors.usageLimit} />
            </div>

            <div>
              <label className="block text-[12.5px] font-semibold text-[#18181B] mb-1">
                Bắt đầu áp dụng <span className="text-[#DC2626]">*</span>
              </label>
              <input
                type="datetime-local"
                value={formState.startDate}
                onChange={(e) => {
                  setFormState((s) => ({ ...s, startDate: e.target.value }));
                  setFieldErrors((f) => ({ ...f, startDate: '', endDate: '' }));
                }}
                className="w-full h-[38px] px-2.5 rounded-[8px] border border-[#E4E4E7] bg-white text-[12.5px] outline-none focus:border-[#18181B]"
              />
              <FieldError message={fieldErrors.startDate} />
            </div>

            <div>
              <label className="block text-[12.5px] font-semibold text-[#18181B] mb-1">
                Kết thúc áp dụng <span className="text-[#DC2626]">*</span>
              </label>
              <input
                type="datetime-local"
                value={formState.endDate}
                onChange={(e) => {
                  setFormState((s) => ({ ...s, endDate: e.target.value }));
                  setFieldErrors((f) => ({ ...f, endDate: '' }));
                }}
                className="w-full h-[38px] px-2.5 rounded-[8px] border border-[#E4E4E7] bg-white text-[12.5px] outline-none focus:border-[#18181B]"
              />
              <FieldError message={fieldErrors.endDate} />
            </div>
          </div>

          <label className="flex items-center gap-2.5 text-[13px] text-[#18181B] cursor-pointer pt-1">
            <input
              type="checkbox"
              checked={formState.isActive}
              onChange={(e) =>
                setFormState((s) => ({ ...s, isActive: e.target.checked }))
              }
              className="accent-[#18181B]"
            />
            <span>Kích hoạt áp dụng mã giảm giá này</span>
          </label>
        </form>
      </ModalDialog>

      <ConfirmDialog
        open={toggleTarget !== null}
        title={
          toggleTarget?.isActive
            ? 'Ngừng áp dụng mã giảm giá'
            : 'Kích hoạt lại mã giảm giá'
        }
        description={
          toggleTarget?.isActive
            ? `Khách hàng sẽ không thể áp mã "${toggleTarget.code}" cho các đơn mới nữa. Các đơn đã áp mã trước đó không bị ảnh hưởng.`
            : `Bật lại mã giảm giá "${toggleTarget?.code ?? ''}" để khách hàng có thể áp dụng nếu còn trong thời hạn và lượt dùng.`
        }
        confirmLabel={toggleTarget?.isActive ? 'Ngừng áp dụng' : 'Bật lại'}
        tone={toggleTarget?.isActive ? 'danger' : 'primary'}
        isSubmitting={isToggling}
        onClose={() => setToggleTarget(null)}
        onConfirm={() => void handleConfirmToggle()}
      />
    </div>
  );
}
