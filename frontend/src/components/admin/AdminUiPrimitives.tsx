'use client';

import React, { useEffect } from 'react';
import {
  AlertCircle,
  AlertTriangle,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Inbox,
  Loader2,
  RefreshCw,
  X,
} from 'lucide-react';

export function formatDateTimeVN(iso?: string | null): string {
  if (!iso) return '—';
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso;
  return new Intl.DateTimeFormat('vi-VN', {
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  }).format(date);
}

export function PageHeader({
  title,
  description,
  actions,
}: {
  title: string;
  description?: string;
  actions?: React.ReactNode;
}) {
  return (
    <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 mb-5">
      <div className="min-w-0">
        <h1 className="text-[20px] font-bold tracking-tight text-[#09090B]">
          {title}
        </h1>
        {description && (
          <p className="text-[13px] text-[#71717A] mt-0.5 leading-relaxed">
            {description}
          </p>
        )}
      </div>
      {actions && (
        <div className="flex flex-wrap items-center gap-2 shrink-0">
          {actions}
        </div>
      )}
    </div>
  );
}

export function StatCard({
  label,
  value,
  hint,
  icon,
  tone = 'neutral',
}: {
  label: string;
  value: string | number;
  hint?: string;
  icon?: React.ReactNode;
  tone?: 'neutral' | 'blue' | 'green' | 'amber' | 'red';
}) {
  const toneStyles: Record<
    NonNullable<typeof tone>,
    { iconBg: string; iconText: string }
  > = {
    neutral: { iconBg: '#F4F4F5', iconText: '#18181B' },
    blue: { iconBg: '#EFF6FF', iconText: '#1D4ED8' },
    green: { iconBg: '#F0FDF4', iconText: '#15803D' },
    amber: { iconBg: '#FFFBEB', iconText: '#B45309' },
    red: { iconBg: '#FEF2F2', iconText: '#B91C1C' },
  };
  const style = toneStyles[tone];

  return (
    <div className="polaris-card p-4 flex items-start justify-between gap-3">
      <div className="min-w-0">
        <p className="text-[12px] font-medium text-[#71717A]">{label}</p>
        <p className="text-[22px] font-bold text-[#09090B] tabular-nums mt-1 leading-tight">
          {value}
        </p>
        {hint && (
          <p className="text-[11.5px] text-[#71717A] mt-1 truncate">{hint}</p>
        )}
      </div>
      {icon && (
        <div
          style={{ backgroundColor: style.iconBg, color: style.iconText }}
          className="w-9 h-9 rounded-[9px] flex items-center justify-center shrink-0"
        >
          {icon}
        </div>
      )}
    </div>
  );
}

export function StatusPill({
  label,
  bg,
  border,
  text,
}: {
  label: string;
  bg: string;
  border: string;
  text: string;
}) {
  return (
    <span
      style={{ backgroundColor: bg, borderColor: border, color: text }}
      className="inline-flex items-center px-2.5 py-0.5 rounded-full border text-[11.5px] font-semibold whitespace-nowrap"
    >
      {label}
    </span>
  );
}

export function ActiveStatusBadge({
  isActive,
  activeLabel = 'Đang hoạt động',
  inactiveLabel = 'Ngừng hoạt động',
}: {
  isActive: boolean;
  activeLabel?: string;
  inactiveLabel?: string;
}) {
  return isActive ? (
    <StatusPill
      label={activeLabel}
      bg="#F0FDF4"
      border="#BBF7D0"
      text="#15803D"
    />
  ) : (
    <StatusPill
      label={inactiveLabel}
      bg="#FEF2F2"
      border="#FECACA"
      text="#B91C1C"
    />
  );
}

export function ToastBanner({
  tone,
  message,
  onDismiss,
}: {
  tone: 'success' | 'error' | 'warning';
  message: string;
  onDismiss: () => void;
}) {
  const styles =
    tone === 'success'
      ? {
          wrap: 'bg-[#F0FDF4] border-[#BBF7D0] text-[#166534]',
          icon: <CheckCircle2 className="w-4 h-4 text-[#16A34A] shrink-0" />,
        }
      : tone === 'warning'
        ? {
            wrap: 'bg-[#FFFBEB] border-[#FDE68A] text-[#92400E]',
            icon: <AlertTriangle className="w-4 h-4 text-[#D97706] shrink-0" />,
          }
        : {
            wrap: 'bg-[#FEF2F2] border-[#FECACA] text-[#991B1B]',
            icon: <AlertCircle className="w-4 h-4 text-[#DC2626] shrink-0" />,
          };

  return (
    <div
      role="alert"
      className={`mb-4 px-3.5 py-2.5 rounded-[10px] border flex items-center justify-between gap-3 text-[13px] ${styles.wrap}`}
    >
      <div className="flex items-center gap-2 min-w-0">
        {styles.icon}
        <span className="leading-snug">{message}</span>
      </div>
      <button
        type="button"
        onClick={onDismiss}
        aria-label="Đóng thông báo"
        className="w-6 h-6 rounded hover:bg-black/5 flex items-center justify-center shrink-0 cursor-pointer"
      >
        <X className="w-3.5 h-3.5" />
      </button>
    </div>
  );
}

export function StatePanel({
  kind,
  title,
  description,
  onRetry,
  action,
}: {
  kind: 'loading' | 'empty' | 'error';
  title: string;
  description?: string;
  onRetry?: () => void;
  action?: React.ReactNode;
}) {
  return (
    <div className="py-12 px-6 text-center flex flex-col items-center justify-center">
      {kind === 'loading' ? (
        <div className="w-11 h-11 rounded-full bg-[#EFF6FF] border border-[#BFDBFE] text-[#2563EB] flex items-center justify-center mb-3">
          <Loader2 className="w-5 h-5 animate-spin" />
        </div>
      ) : kind === 'error' ? (
        <div className="w-11 h-11 rounded-full bg-[#FEF2F2] border border-[#FECACA] text-[#DC2626] flex items-center justify-center mb-3">
          <AlertCircle className="w-5 h-5" />
        </div>
      ) : (
        <div className="w-11 h-11 rounded-full bg-[#F4F4F5] border border-[#E4E4E7] text-[#71717A] flex items-center justify-center mb-3">
          <Inbox className="w-5 h-5" />
        </div>
      )}

      <p className="text-[14px] font-semibold text-[#09090B]">{title}</p>
      {description && (
        <p className="text-[12.5px] text-[#71717A] mt-1 max-w-[460px] leading-relaxed">
          {description}
        </p>
      )}
      <div className="mt-4 flex flex-wrap items-center justify-center gap-2">
        {kind === 'error' && onRetry && (
          <button
            type="button"
            onClick={onRetry}
            className="h-[34px] px-3.5 rounded-[8px] bg-[#18181B] hover:bg-[#27272A] text-white text-[12.5px] font-semibold inline-flex items-center gap-1.5 cursor-pointer"
          >
            <RefreshCw className="w-3.5 h-3.5" />
            <span>Thử lại</span>
          </button>
        )}
        {action}
      </div>
    </div>
  );
}

export function PaginationBar({
  page,
  pageSize,
  total,
  onPageChange,
  onPageSizeChange,
}: {
  page: number;
  pageSize: number;
  total: number;
  onPageChange: (page: number) => void;
  onPageSizeChange?: (size: number) => void;
}) {
  const totalPages = Math.max(1, Math.ceil(total / pageSize));
  const from = total === 0 ? 0 : (page - 1) * pageSize + 1;
  const to = Math.min(total, page * pageSize);

  return (
    <div className="px-4 py-3 border-t border-[#E4E4E7] flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2.5 text-[12.5px] text-[#52525B]">
      <div className="flex items-center gap-3">
        <span className="tabular-nums">
          Hiển thị <strong className="text-[#09090B]">{from}</strong>–
          <strong className="text-[#09090B]">{to}</strong> /{' '}
          <strong className="text-[#09090B]">{total}</strong> bản ghi
        </span>
        {onPageSizeChange && (
          <select
            value={pageSize}
            onChange={(e) => onPageSizeChange(Number(e.target.value))}
            aria-label="Số dòng mỗi trang"
            className="h-[30px] px-2 rounded-[7px] border border-[#E4E4E7] bg-white text-[12px] text-[#18181B] outline-none focus:border-[#18181B]"
          >
            {[10, 15, 20, 50].map((size) => (
              <option key={size} value={size}>
                {size} / trang
              </option>
            ))}
          </select>
        )}
      </div>

      <div className="flex items-center gap-1.5">
        <button
          type="button"
          disabled={page <= 1}
          onClick={() => onPageChange(page - 1)}
          className="h-[30px] px-2.5 rounded-[7px] border border-[#E4E4E7] bg-white hover:bg-[#F4F4F5] disabled:opacity-45 disabled:cursor-not-allowed text-[#18181B] inline-flex items-center gap-1 cursor-pointer"
        >
          <ChevronLeft className="w-3.5 h-3.5" />
          <span>Trước</span>
        </button>
        <span className="px-2.5 tabular-nums font-medium text-[#09090B]">
          Trang {page} / {totalPages}
        </span>
        <button
          type="button"
          disabled={page >= totalPages}
          onClick={() => onPageChange(page + 1)}
          className="h-[30px] px-2.5 rounded-[7px] border border-[#E4E4E7] bg-white hover:bg-[#F4F4F5] disabled:opacity-45 disabled:cursor-not-allowed text-[#18181B] inline-flex items-center gap-1 cursor-pointer"
        >
          <span>Sau</span>
          <ChevronRight className="w-3.5 h-3.5" />
        </button>
      </div>
    </div>
  );
}

export function ModalDialog({
  open,
  title,
  subtitle,
  onClose,
  maxWidthClass = 'max-w-[640px]',
  footer,
  children,
}: {
  open: boolean;
  title: string;
  subtitle?: string;
  onClose: () => void;
  maxWidthClass?: string;
  footer?: React.ReactNode;
  children: React.ReactNode;
}) {
  useEffect(() => {
    if (!open) return;
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', handleKey);
    return () => window.removeEventListener('keydown', handleKey);
  }, [open, onClose]);

  if (!open) return null;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
      <div
        className="fixed inset-0 bg-black/45 backdrop-blur-[1px]"
        onClick={onClose}
      />
      <div
        role="dialog"
        aria-modal="true"
        className={`relative z-10 w-full ${maxWidthClass} max-h-[90vh] bg-white border border-[#E4E4E7] rounded-[14px] shadow-xl flex flex-col overflow-hidden`}
      >
        <div className="px-5 py-4 border-b border-[#E4E4E7] flex items-start justify-between gap-3 shrink-0">
          <div className="min-w-0">
            <h2 className="text-[16px] font-bold text-[#09090B]">{title}</h2>
            {subtitle && (
              <p className="text-[12.5px] text-[#71717A] mt-0.5">{subtitle}</p>
            )}
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Đóng cửa sổ"
            className="w-8 h-8 rounded-[8px] border border-[#E4E4E7] hover:bg-[#F4F4F5] text-[#52525B] flex items-center justify-center shrink-0 cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-5 overflow-y-auto admin-scroll flex-1">{children}</div>

        {footer && (
          <div className="px-5 py-3.5 border-t border-[#E4E4E7] bg-[#FAFAFA] flex flex-wrap items-center justify-end gap-2 shrink-0">
            {footer}
          </div>
        )}
      </div>
    </div>
  );
}

export function ConfirmDialog({
  open,
  title,
  description,
  confirmLabel = 'Xác nhận',
  cancelLabel = 'Hủy bỏ',
  tone = 'primary',
  isSubmitting = false,
  onConfirm,
  onClose,
}: {
  open: boolean;
  title: string;
  description: React.ReactNode;
  confirmLabel?: string;
  cancelLabel?: string;
  tone?: 'primary' | 'danger';
  isSubmitting?: boolean;
  onConfirm: () => void;
  onClose: () => void;
}) {
  return (
    <ModalDialog
      open={open}
      title={title}
      onClose={isSubmitting ? () => {} : onClose}
      maxWidthClass="max-w-[460px]"
      footer={
        <>
          <button
            type="button"
            disabled={isSubmitting}
            onClick={onClose}
            className="h-[36px] px-4 rounded-[8px] border border-[#E4E4E7] bg-white hover:bg-[#F4F4F5] text-[13px] font-medium text-[#18181B] disabled:opacity-50 cursor-pointer"
          >
            {cancelLabel}
          </button>
          <button
            type="button"
            disabled={isSubmitting}
            onClick={onConfirm}
            className={`h-[36px] px-4 rounded-[8px] text-[13px] font-semibold text-white inline-flex items-center gap-1.5 disabled:opacity-60 cursor-pointer ${
              tone === 'danger'
                ? 'bg-[#DC2626] hover:bg-[#B91C1C]'
                : 'bg-[#18181B] hover:bg-[#27272A]'
            }`}
          >
            {isSubmitting && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
            <span>{confirmLabel}</span>
          </button>
        </>
      }
    >
      <div className="text-[13.5px] text-[#3F3F46] leading-relaxed">
        {description}
      </div>
    </ModalDialog>
  );
}

export function FieldError({ message }: { message?: string }) {
  if (!message) return null;
  return (
    <p className="text-[11.5px] text-[#DC2626] mt-1 flex items-center gap-1">
      <AlertCircle className="w-3 h-3 shrink-0" />
      <span>{message}</span>
    </p>
  );
}
