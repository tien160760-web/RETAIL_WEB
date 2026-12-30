'use client';

import React, { useCallback, useEffect, useState } from 'react';
import {
  Building2,
  Edit3,
  Eye,
  KeyRound,
  Loader2,
  Lock,
  Plus,
  RefreshCw,
  Search,
  Shield,
  ShieldCheck,
  Unlock,
  UserCheck,
  Users,
} from 'lucide-react';
import {
  createStaff,
  listBranches,
  listStaff,
  updateStaff,
  updateStaffAccess,
} from '../services/adminV2Api';
import {
  BranchItem,
  ROLE_BADGE_STYLES,
  STAFF_ROLES,
  StaffMember,
  StaffRole,
  UpdateStaffInput,
} from '../types/adminV2';
import { ROLE_LABELS, UserRole } from '../types/dashboard';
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

const ROLE_PERMISSION_HINTS: Record<UserRole, string> = {
  ADMIN: 'Toàn quyền hệ thống: nhân sự, chi nhánh, danh mục, nhập hàng và tồn kho.',
  BRANCH_MANAGER:
    'Quản lý nhà cung cấp, đơn nhập hàng, nhận hàng và tồn kho trong chi nhánh được gán.',
  WAREHOUSE_STAFF:
    'Tiếp nhận hàng hóa, lập phiếu nhập kho và tra cứu tồn kho tại chi nhánh được gán.',
  SALES_STAFF:
    'Tra cứu sản phẩm, xử lý đơn bán hàng và chăm sóc sau bán tại chi nhánh được gán.',
  CUSTOMER: 'Tài khoản khách hàng mua sắm trực tuyến.',
};

function isValidStaffRole(role: string | undefined): role is StaffRole {
  return Boolean(role && (STAFF_ROLES as string[]).includes(role));
}

function getUtf8ByteLength(value: string): number {
  return new TextEncoder().encode(value).length;
}

function parsePositiveBranchId(raw: string): number | null {
  const trimmed = raw.trim();
  if (!/^\d+$/.test(trimmed)) return null;
  const num = Number(trimmed);
  if (!Number.isSafeInteger(num) || num < 1 || num > 2147483647) return null;
  return num;
}

interface StaffFormState {
  username: string;
  fullName: string;
  email: string;
  phone: string;
  password: string;
  role: StaffRole | '';
  branchId: string;
}

const INITIAL_CREATE_FORM: StaffFormState = {
  username: '',
  fullName: '',
  email: '',
  phone: '',
  password: '',
  role: '',
  branchId: '',
};

export function StaffManagementPage() {
  // List & filter state
  const [staffList, setStaffList] = useState<StaffMember[]>([]);
  const [branches, setBranches] = useState<BranchItem[]>([]);
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(20);
  const [searchInput, setSearchInput] = useState('');
  const [debouncedQuery, setDebouncedQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState<'all' | 'active' | 'inactive'>('all');
  const [branchFilter, setBranchFilter] = useState<string>('all');

  const [isLoading, setIsLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [toast, setToast] = useState<{
    tone: 'success' | 'error' | 'warning';
    message: string;
  } | null>(null);

  // Create / Edit info modal
  const [formMode, setFormMode] = useState<'create' | 'edit' | null>(null);
  const [editingStaff, setEditingStaff] = useState<StaffMember | null>(null);
  const [formState, setFormState] = useState<StaffFormState>(INITIAL_CREATE_FORM);
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const [formServerError, setFormServerError] = useState<string | null>(null);
  const [isSubmittingForm, setIsSubmittingForm] = useState(false);

  // Access (Single Role & Single Branch) modal + confirmation
  const [accessTarget, setAccessTarget] = useState<StaffMember | null>(null);
  const [accessRole, setAccessRole] = useState<StaffRole | ''>('');
  const [accessBranchId, setAccessBranchId] = useState<string>('');
  const [accessLegacyWarning, setAccessLegacyWarning] = useState<string | null>(null);
  const [accessError, setAccessError] = useState<string | null>(null);
  const [pendingAccessConfirm, setPendingAccessConfirm] = useState(false);
  const [isSavingAccess, setIsSavingAccess] = useState(false);

  // Lock / Unlock confirmation
  const [toggleTarget, setToggleTarget] = useState<StaffMember | null>(null);
  const [isTogglingStatus, setIsTogglingStatus] = useState(false);

  // Permission detail viewer modal
  const [inspectStaff, setInspectStaff] = useState<StaffMember | null>(null);

  useEffect(() => {
    const timer = setTimeout(() => {
      setDebouncedQuery(searchInput.trim().slice(0, 255));
      setPage(1);
    }, 300);
    return () => clearTimeout(timer);
  }, [searchInput]);

  const fetchBranchesList = useCallback(async () => {
    const res = await listBranches({ page: 1, pageSize: 100, silentAuth: true });
    if (res.ok) {
      setBranches(res.data.items);
    }
  }, []);

  const fetchStaffList = useCallback(async () => {
    setIsLoading(true);
    setLoadError(null);
    const res = await listStaff({
      search: debouncedQuery,
      isActive: statusFilter,
      branchId: branchFilter !== 'all' ? Number(branchFilter) : null,
      page,
      pageSize,
    });
    if (res.ok) {
      if (page > 1 && res.data.items.length === 0 && res.data.total > 0) {
        setPage(Math.max(1, Math.ceil(res.data.total / pageSize)));
        setIsLoading(false);
        return;
      }
      setStaffList(res.data.items);
      setTotal(res.data.total);
    } else {
      setStaffList([]);
      setTotal(0);
      setLoadError(res.error.message);
    }
    setIsLoading(false);
  }, [debouncedQuery, statusFilter, branchFilter, page, pageSize]);

  useEffect(() => {
    void fetchBranchesList();
  }, [fetchBranchesList]);

  useEffect(() => {
    void fetchStaffList();
  }, [fetchStaffList]);

  const activeBranches = branches.filter((b) => b.isActive);
  const branchNameById = new Map(
    branches.map((b) => [
      b.branchId,
      `${b.branchCode ? `${b.branchCode} - ` : ''}${b.branchName}`,
    ])
  );

  const openCreateModal = () => {
    setFormMode('create');
    setEditingStaff(null);
    setFormState(INITIAL_CREATE_FORM);
    setFieldErrors({});
    setFormServerError(null);
  };

  const openEditModal = (member: StaffMember) => {
    setFormMode('edit');
    setEditingStaff(member);
    setFormState({
      username: member.username,
      fullName: member.fullName,
      email: member.email,
      phone: member.phone,
      password: '',
      role:
        member.roles.length === 1 && isValidStaffRole(member.roles[0])
          ? member.roles[0]
          : '',
      branchId: member.branchIds.length === 1 ? String(member.branchIds[0]) : '',
    });
    setFieldErrors({});
    setFormServerError(null);
  };

  const openAccessModal = (member: StaffMember) => {
    const validSingleRole =
      member.roles.length === 1 && isValidStaffRole(member.roles[0])
        ? member.roles[0]
        : '';
    const hasSinglePositiveBranch =
      member.branchIds.length === 1 && member.branchIds[0] >= 1;
    const isCurrentBranchActive =
      !hasSinglePositiveBranch
        ? false
        : branches.length === 0 ||
          activeBranches.some((b) => b.branchId === member.branchIds[0]);
    const validSingleBranch =
      hasSinglePositiveBranch && isCurrentBranchActive
        ? String(member.branchIds[0])
        : '';

    const warnings: string[] = [];
    if (!validSingleRole) {
      warnings.push('vai trò hiện tại không hợp lệ hoặc có nhiều hơn 1 vai trò');
    }
    if (!hasSinglePositiveBranch) {
      warnings.push('chi nhánh hiện tại chưa có hoặc có nhiều hơn 1 chi nhánh');
    } else if (!isCurrentBranchActive) {
      warnings.push('chi nhánh hiện tại đã ngừng hoạt động hoặc không tồn tại');
    }

    setAccessTarget(member);
    setAccessRole(validSingleRole);
    setAccessBranchId(validSingleBranch);
    setAccessLegacyWarning(
      warnings.length > 0
        ? `Dữ liệu phân quyền cũ có bất thường (${warnings.join('; ')}). Vui lòng chọn lại đúng 1 vai trò và 1 chi nhánh đang hoạt động.`
        : null
    );
    setAccessError(null);
    setPendingAccessConfirm(false);
  };

  const validateStaffForm = (): boolean => {
    const errors: Record<string, string> = {};
    if (formMode === 'create') {
      const uname = formState.username.trim();
      if (!uname) {
        errors.username = 'Vui lòng nhập tên đăng nhập.';
      } else if (uname.length < 3 || uname.length > 50) {
        errors.username = 'Tên đăng nhập phải từ 3 đến 50 ký tự.';
      }
      if (!formState.password || formState.password.length < 8) {
        errors.password = 'Mật khẩu tối thiểu 8 ký tự.';
      } else if (getUtf8ByteLength(formState.password) > 72) {
        errors.password = 'Mật khẩu vượt quá giới hạn 72 byte UTF-8. Vui lòng chọn mật khẩu ngắn hơn.';
      }
      if (!formState.role) {
        errors.role = 'Vui lòng chọn đúng 1 vai trò cho nhân viên.';
      }
      const parsedBranch = parsePositiveBranchId(formState.branchId);
      if (parsedBranch === null) {
        errors.branchId = 'Vui lòng chọn đúng 1 chi nhánh làm việc hợp lệ.';
      }
    }

    const cleanName = formState.fullName.trim();
    if (!cleanName) {
      errors.fullName = 'Vui lòng nhập họ và tên.';
    } else if (cleanName.length > 100) {
      errors.fullName = 'Họ và tên không được vượt quá 100 ký tự.';
    }

    const cleanEmail = formState.email.trim();
    if (!cleanEmail) {
      errors.email = 'Vui lòng nhập địa chỉ email.';
    } else if (cleanEmail.length > 255 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) {
      errors.email = 'Địa chỉ email không đúng định dạng.';
    }

    const cleanPhone = formState.phone.trim();
    if (cleanPhone && (cleanPhone.length > 20 || !/^[0-9+\-\s()]{8,20}$/.test(cleanPhone))) {
      errors.phone = 'Số điện thoại không hợp lệ (8–20 ký tự số).';
    }

    setFieldErrors(errors);
    return Object.keys(errors).length === 0;
  };

  const applyServerErrorHints = (
    code: string,
    details?: unknown
  ) => {
    const upperCode = code.toUpperCase();
    const nextErrors: Record<string, string> = {};

    if (upperCode === 'USERNAME_ALREADY_EXISTS') {
      nextErrors.username = 'Tên đăng nhập đã được sử dụng.';
    } else if (upperCode === 'EMAIL_ALREADY_EXISTS') {
      nextErrors.email = 'Email đã được sử dụng cho tài khoản khác.';
    } else if (upperCode === 'INVALID_BRANCH') {
      nextErrors.branchId = 'Chi nhánh không tồn tại hoặc đã ngừng hoạt động.';
    }

    if (upperCode === 'VALIDATION_ERROR' && Array.isArray(details)) {
      const fieldMap: Record<string, string> = {
        username: 'username',
        full_name: 'fullName',
        email: 'email',
        phone: 'phone',
        password: 'password',
        roles: 'role',
        branch_ids: 'branchId',
      };
      for (const item of details as Array<{ field?: string; message?: string }>) {
        if (!item?.field || !item?.message) continue;
        const segments = item.field.split('.');
        const rawKey = segments[0] === 'body' ? segments[1] : segments[0];
        const mappedKey = rawKey ? fieldMap[rawKey] : undefined;
        if (mappedKey && !nextErrors[mappedKey]) {
          nextErrors[mappedKey] = item.message;
        }
      }
    }

    if (Object.keys(nextErrors).length > 0) {
      setFieldErrors((prev) => ({ ...prev, ...nextErrors }));
    }
  };

  const handleSaveStaffForm = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isSubmittingForm) return;
    setFormServerError(null);
    if (!validateStaffForm()) return;

    if (formMode === 'create') {
      const parsedBranch = parsePositiveBranchId(formState.branchId);
      if (!formState.role || parsedBranch === null) return;

      setIsSubmittingForm(true);
      const res = await createStaff({
        username: formState.username.trim(),
        full_name: formState.fullName.trim(),
        email: formState.email.trim().toLowerCase(),
        phone: formState.phone.trim() || null,
        password: formState.password,
        roles: [formState.role],
        branch_ids: [parsedBranch],
      });
      setIsSubmittingForm(false);

      if (!res.ok) {
        setFormServerError(res.error.message);
        applyServerErrorHints(res.error.code, res.error.details);
        return;
      }

      setFormMode(null);
      setToast({
        tone: 'success',
        message: `Đã tạo tài khoản nhân viên "${res.data.fullName}" (${res.data.username}).`,
      });
      void fetchStaffList();
    } else if (formMode === 'edit' && editingStaff) {
      const nextFullName = formState.fullName.trim();
      const nextEmail = formState.email.trim().toLowerCase();
      const nextPhone = formState.phone.trim() || null;
      const prevPhone = editingStaff.phone.trim() || null;

      const patchPayload: UpdateStaffInput = {};
      if (nextFullName !== editingStaff.fullName) {
        patchPayload.full_name = nextFullName;
      }
      if (nextEmail !== editingStaff.email.toLowerCase()) {
        patchPayload.email = nextEmail;
      }
      if (nextPhone !== prevPhone) {
        patchPayload.phone = nextPhone;
      }

      if (Object.keys(patchPayload).length === 0) {
        setFormServerError('Chưa có thông tin nào thay đổi để cập nhật.');
        return;
      }

      setIsSubmittingForm(true);
      const res = await updateStaff(editingStaff.userId, patchPayload);
      setIsSubmittingForm(false);

      if (!res.ok) {
        setFormServerError(res.error.message);
        applyServerErrorHints(res.error.code, res.error.details);
        if (res.error.status === 404 || res.error.code === 'STAFF_NOT_FOUND') {
          void fetchStaffList();
        }
        return;
      }

      setFormMode(null);
      setToast({
        tone: 'success',
        message: `Đã cập nhật thông tin nhân viên "${res.data.fullName}".`,
      });
      void fetchStaffList();
    }
  };

  const handleConfirmToggleStatus = async () => {
    if (!toggleTarget || isTogglingStatus) return;
    setIsTogglingStatus(true);
    const nextActive = !toggleTarget.isActive;
    const res = await updateStaff(toggleTarget.userId, { is_active: nextActive });
    setIsTogglingStatus(false);

    if (!res.ok) {
      setToast({ tone: 'error', message: res.error.message });
      setToggleTarget(null);
      if (res.error.status === 404 || res.error.code === 'STAFF_NOT_FOUND') {
        void fetchStaffList();
      }
      return;
    }

    setToast({
      tone: 'success',
      message: nextActive
        ? `Đã mở khóa tài khoản "${toggleTarget.fullName}".`
        : `Đã khóa tài khoản "${toggleTarget.fullName}". Người dùng này sẽ không thể đăng nhập.`,
    });
    setToggleTarget(null);
    void fetchStaffList();
  };

  const handleRequestSaveAccess = () => {
    setAccessError(null);
    if (!accessRole) {
      setAccessError('Vui lòng chọn đúng 1 vai trò cho nhân viên.');
      return;
    }
    const parsedBranch = parsePositiveBranchId(accessBranchId);
    if (parsedBranch === null) {
      setAccessError('Vui lòng chọn đúng 1 chi nhánh làm việc hợp lệ (ID số nguyên dương).');
      return;
    }
    setPendingAccessConfirm(true);
  };

  const handleConfirmSaveAccess = async () => {
    if (!accessTarget || !accessRole || isSavingAccess) return;
    const parsedBranch = parsePositiveBranchId(accessBranchId);
    if (parsedBranch === null) return;

    setIsSavingAccess(true);
    const res = await updateStaffAccess(accessTarget.userId, {
      roles: [accessRole],
      branch_ids: [parsedBranch],
    });
    setIsSavingAccess(false);

    if (!res.ok) {
      setPendingAccessConfirm(false);
      setAccessError(res.error.message);
      if (res.error.status === 404 || res.error.code === 'STAFF_NOT_FOUND') {
        void fetchStaffList();
      }
      return;
    }

    setPendingAccessConfirm(false);
    setAccessTarget(null);
    setToast({
      tone: 'success',
      message: `Đã cập nhật vai trò và chi nhánh làm việc cho "${res.data.fullName}".`,
    });
    void fetchStaffList();
  };

  const activeCount = staffList.filter((s) => s.isActive).length;
  const managerCount = staffList.filter((s) => s.roles.includes('BRANCH_MANAGER')).length;
  const hasFilters =
    Boolean(debouncedQuery) || statusFilter !== 'all' || branchFilter !== 'all';

  const currentAccessRoleChanged =
    accessTarget != null &&
    accessRole !== '' &&
    (accessTarget.roles.length !== 1 || accessTarget.roles[0] !== accessRole);

  const parsedTargetBranchId = parsePositiveBranchId(accessBranchId);
  const currentAccessBranchChanged =
    accessTarget != null &&
    parsedTargetBranchId !== null &&
    (accessTarget.branchIds.length !== 1 ||
      accessTarget.branchIds[0] !== parsedTargetBranchId);

  return (
    <div className="space-y-5">
      <PageHeader
        title="Quản lý Nhân viên & Phân quyền"
        description="Quản lý tài khoản nhân viên, vai trò và chi nhánh được phép truy cập."
        actions={
          <>
            <button
              type="button"
              onClick={() => void fetchStaffList()}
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
              <span>Tạo tài khoản nhân viên</span>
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

      {/* Summary KPI cards */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3.5">
        <StatCard
          label="Tổng nhân sự phù hợp"
          value={total}
          hint="Theo bộ lọc hiện tại"
          icon={<Users className="w-4 h-4" />}
          tone="blue"
        />
        <StatCard
          label="Đang hoạt động"
          value={activeCount}
          hint={`${Math.max(0, staffList.length - activeCount)} tài khoản đang khóa`}
          icon={<UserCheck className="w-4 h-4" />}
          tone="green"
        />
        <StatCard
          label="Quản lý chi nhánh"
          value={managerCount}
          hint="Mỗi nhân viên gán 1 vai trò & 1 chi nhánh"
          icon={<ShieldCheck className="w-4 h-4" />}
          tone="neutral"
        />
      </div>

      {/* Filter toolbar */}
      <div className="polaris-card p-3.5 flex flex-col lg:flex-row lg:items-center gap-2.5">
        <div className="relative flex-1 min-w-0">
          <Search className="w-4 h-4 text-[#71717A] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input
            type="text"
            value={searchInput}
            maxLength={255}
            onChange={(e) => setSearchInput(e.target.value)}
            placeholder="Tìm theo tên nhân viên, username hoặc email..."
            className="w-full h-[36px] pl-9 pr-3 rounded-[8px] border border-[#E4E4E7] bg-white text-[13px] text-[#09090B] placeholder:text-[#A1A1AA] outline-none focus:border-[#18181B]"
          />
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <select
            value={branchFilter}
            onChange={(e) => {
              setBranchFilter(e.target.value);
              setPage(1);
            }}
            aria-label="Lọc theo chi nhánh"
            className="h-[36px] px-3 rounded-[8px] border border-[#E4E4E7] bg-white text-[13px] text-[#18181B] outline-none focus:border-[#18181B]"
          >
            <option value="all">Tất cả chi nhánh</option>
            {branches.map((b) => (
              <option key={b.branchId} value={String(b.branchId)}>
                {b.branchCode ? `${b.branchCode} - ` : ''}
                {b.branchName}
              </option>
            ))}
          </select>

          <select
            value={statusFilter}
            onChange={(e) => {
              setStatusFilter(e.target.value as 'all' | 'active' | 'inactive');
              setPage(1);
            }}
            aria-label="Lọc theo trạng thái"
            className="h-[36px] px-3 rounded-[8px] border border-[#E4E4E7] bg-white text-[13px] text-[#18181B] outline-none focus:border-[#18181B]"
          >
            <option value="all">Mọi trạng thái</option>
            <option value="active">Đang hoạt động</option>
            <option value="inactive">Đã khóa</option>
          </select>

          {hasFilters && (
            <button
              type="button"
              onClick={() => {
                setSearchInput('');
                setDebouncedQuery('');
                setStatusFilter('all');
                setBranchFilter('all');
                setPage(1);
              }}
              className="h-[36px] px-3 rounded-[8px] text-[12.5px] font-medium text-[#2563EB] hover:bg-[#EFF6FF] cursor-pointer"
            >
              Xóa bộ lọc
            </button>
          )}
        </div>
      </div>

      {/* Staff table */}
      <div className="polaris-card overflow-hidden">
        {isLoading ? (
          <StatePanel
            kind="loading"
            title="Đang tải danh sách nhân viên..."
            description="Vui lòng chờ trong giây lát."
          />
        ) : loadError ? (
          <StatePanel
            kind="error"
            title="Không thể tải danh sách nhân viên"
            description={loadError}
            onRetry={() => void fetchStaffList()}
          />
        ) : staffList.length === 0 ? (
          <StatePanel
            kind="empty"
            title={
              hasFilters
                ? 'Không tìm thấy nhân viên phù hợp'
                : 'Chưa có tài khoản nhân viên nào'
            }
            description={
              hasFilters
                ? 'Thử thay đổi từ khóa tìm kiếm hoặc xóa bớt bộ lọc chi nhánh, trạng thái.'
                : 'Bắt đầu bằng cách tạo tài khoản nhân viên đầu tiên và phân công chi nhánh.'
            }
            action={
              hasFilters ? (
                <button
                  type="button"
                  onClick={() => {
                    setSearchInput('');
                    setDebouncedQuery('');
                    setStatusFilter('all');
                    setBranchFilter('all');
                    setPage(1);
                  }}
                  className="h-[34px] px-3.5 rounded-[8px] btn-glass text-[12.5px] font-semibold cursor-pointer"
                >
                  Đặt lại bộ lọc
                </button>
              ) : (
                <button
                  type="button"
                  onClick={openCreateModal}
                  className="h-[34px] px-3.5 rounded-[8px] btn-blue-glow text-[12.5px] font-semibold inline-flex items-center gap-1.5 cursor-pointer"
                >
                  <Plus className="w-3.5 h-3.5" />
                  <span>Tạo nhân viên mới</span>
                </button>
              )
            }
          />
        ) : (
          <>
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="border-b border-[#E4E4E7] bg-[#FAFAFA] text-[11.5px] font-semibold uppercase tracking-[0.04em] text-[#71717A]">
                    <th className="px-4 py-3">Nhân viên</th>
                    <th className="px-4 py-3">Liên hệ</th>
                    <th className="px-4 py-3">Vai trò hiện tại</th>
                    <th className="px-4 py-3">Chi nhánh làm việc</th>
                    <th className="px-4 py-3">Trạng thái</th>
                    <th className="px-4 py-3 text-right">Thao tác</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#E4E4E7] text-[13px]">
                  {staffList.map((member) => {
                    return (
                      <tr
                        key={member.userId}
                        className="hover:bg-[#FAFAFA]/80 transition-colors"
                      >
                        <td className="px-4 py-3.5">
                          <span className="font-semibold text-[#09090B]">
                            {member.fullName}
                          </span>
                          <p className="text-[12px] font-mono text-[#71717A] mt-0.5">
                            @{member.username} · ID #{member.userId}
                          </p>
                        </td>
                        <td className="px-4 py-3.5">
                          <p className="text-[#18181B]">{member.email}</p>
                          <p className="text-[12px] text-[#71717A] mt-0.5">
                            {member.phone || 'Chưa cập nhật SĐT'}
                          </p>
                        </td>
                        <td className="px-4 py-3.5">
                          <div className="flex flex-wrap gap-1.5">
                            {member.roles.length > 0 ? (
                              member.roles.map((r) => {
                                const style =
                                  ROLE_BADGE_STYLES[r] ?? ROLE_BADGE_STYLES.CUSTOMER;
                                return (
                                  <StatusPill
                                    key={r}
                                    label={ROLE_LABELS[r] ?? r}
                                    bg={style.bg}
                                    border={style.border}
                                    text={style.text}
                                  />
                                );
                              })
                            ) : (
                              <span className="text-[12px] text-[#71717A]">Chưa gán</span>
                            )}
                          </div>
                        </td>
                        <td className="px-4 py-3.5">
                          {member.branchNames && member.branchNames.length > 0 ? (
                            <div className="flex flex-wrap gap-1">
                              {member.branchNames.map((name) => (
                                <span
                                  key={name}
                                  className="px-2 py-0.5 rounded-[6px] bg-[#F4F4F5] border border-[#E4E4E7] text-[11.5px] text-[#18181B]"
                                >
                                  {name}
                                </span>
                              ))}
                            </div>
                          ) : member.branchIds.length > 0 ? (
                            <div className="flex flex-wrap gap-1">
                              {member.branchIds.map((bId) => (
                                <span
                                  key={bId}
                                  className="inline-flex items-center gap-1 px-2 py-0.5 rounded-[6px] bg-[#F4F4F5] border border-[#E4E4E7] text-[11.5px] text-[#18181B]"
                                >
                                  <Building2 className="w-3 h-3 text-[#71717A]" />
                                  <span>{branchNameById.get(bId) ?? `Chi nhánh #${bId}`}</span>
                                </span>
                              ))}
                            </div>
                          ) : (
                            <span className="text-[12px] text-[#B45309]">
                              Chưa gán chi nhánh
                            </span>
                          )}
                        </td>
                        <td className="px-4 py-3.5">
                          <ActiveStatusBadge
                            isActive={member.isActive}
                            activeLabel="Hoạt động"
                            inactiveLabel="Đã khóa"
                          />
                          {member.createdAt && (
                            <p className="text-[11px] text-[#71717A] mt-1">
                              Tạo: {formatDateTimeVN(member.createdAt)}
                            </p>
                          )}
                        </td>
                        <td className="px-4 py-3.5">
                          <div className="flex items-center justify-end gap-1.5">
                            <button
                              type="button"
                              onClick={() => setInspectStaff(member)}
                              title="Xem chi tiết thông tin quyền hiện tại"
                              className="h-[30px] px-2.5 rounded-[7px] btn-glass text-[12px] font-medium inline-flex items-center gap-1 cursor-pointer"
                            >
                              <Eye className="w-3.5 h-3.5" />
                              <span>Quyền</span>
                            </button>
                            <button
                              type="button"
                              onClick={() => openEditModal(member)}
                              title="Chỉnh sửa thông tin nhân viên"
                              className="h-[30px] px-2.5 rounded-[7px] btn-glass text-[12px] font-medium inline-flex items-center gap-1 cursor-pointer"
                            >
                              <Edit3 className="w-3.5 h-3.5" />
                              <span>Sửa</span>
                            </button>
                            <button
                              type="button"
                              onClick={() => openAccessModal(member)}
                              title="Cập nhật vai trò và chi nhánh làm việc"
                              className="h-[30px] px-2.5 rounded-[7px] border border-[#BFDBFE] bg-[#EFF6FF] hover:bg-[#DBEAFE] text-[#1D4ED8] text-[12px] font-semibold inline-flex items-center gap-1 cursor-pointer"
                            >
                              <Shield className="w-3.5 h-3.5" />
                              <span>Phân quyền</span>
                            </button>
                            <button
                              type="button"
                              onClick={() => setToggleTarget(member)}
                              title={member.isActive ? 'Khóa tài khoản' : 'Mở khóa tài khoản'}
                              className={`h-[30px] px-2.5 rounded-[7px] border text-[12px] font-medium inline-flex items-center gap-1 cursor-pointer ${
                                member.isActive
                                  ? 'border-[#FECACA] bg-white hover:bg-[#FEF2F2] text-[#DC2626]'
                                  : 'border-[#BBF7D0] bg-white hover:bg-[#F0FDF4] text-[#15803D]'
                              }`}
                            >
                              {member.isActive ? (
                                <>
                                  <Lock className="w-3.5 h-3.5" />
                                  <span>Khóa</span>
                                </>
                              ) : (
                                <>
                                  <Unlock className="w-3.5 h-3.5" />
                                  <span>Mở khóa</span>
                                </>
                              )}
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

      {/* Inspect Current Permissions Modal */}
      <ModalDialog
        open={inspectStaff !== null}
        title={
          inspectStaff
            ? `Thông tin quyền hiện tại: ${inspectStaff.fullName}`
            : 'Thông tin quyền hiện tại'
        }
        subtitle={
          inspectStaff ? `@${inspectStaff.username} · ${inspectStaff.email}` : undefined
        }
        onClose={() => setInspectStaff(null)}
        maxWidthClass="max-w-[560px]"
        footer={
          inspectStaff && (
            <>
              <button
                type="button"
                onClick={() => setInspectStaff(null)}
                className="h-[36px] px-4 rounded-[8px] btn-glass text-[13px] font-medium cursor-pointer"
              >
                Đóng
              </button>
              <button
                type="button"
                onClick={() => {
                  const target = inspectStaff;
                  setInspectStaff(null);
                  openAccessModal(target);
                }}
                className="h-[36px] px-4 rounded-[8px] btn-blue-glow text-[13px] font-semibold inline-flex items-center gap-1.5 cursor-pointer"
              >
                <Shield className="w-3.5 h-3.5" />
                <span>Chỉnh sửa phân quyền</span>
              </button>
            </>
          )
        }
      >
        {inspectStaff && (
          <div className="space-y-4 text-[13px]">
            <div className="grid grid-cols-2 gap-3 p-3.5 rounded-[10px] bg-[#FAFAFA] border border-[#E4E4E7]">
              <div>
                <p className="text-[11.5px] text-[#71717A]">Trạng thái tài khoản</p>
                <div className="mt-1">
                  <ActiveStatusBadge
                    isActive={inspectStaff.isActive}
                    activeLabel="Hoạt động"
                    inactiveLabel="Đã khóa"
                  />
                </div>
              </div>
              <div>
                <p className="text-[11.5px] text-[#71717A]">Số điện thoại</p>
                <p className="font-medium text-[#09090B] mt-1">
                  {inspectStaff.phone || '—'}
                </p>
              </div>
              <div className="col-span-2">
                <p className="text-[11.5px] text-[#71717A]">Chi nhánh làm việc</p>
                <p className="font-medium text-[#09090B] mt-0.5">
                  {inspectStaff.branchNames && inspectStaff.branchNames.length > 0
                    ? inspectStaff.branchNames.join(', ')
                    : inspectStaff.branchIds.length > 0
                      ? inspectStaff.branchIds
                          .map((id) => branchNameById.get(id) ?? `Chi nhánh #${id}`)
                          .join(', ')
                      : 'Chưa được gán chi nhánh'}
                </p>
              </div>
            </div>

            <div className="space-y-2">
              <p className="text-[12.5px] font-semibold text-[#09090B]">
                Chi tiết vai trò &amp; phạm vi chức năng
              </p>
              {inspectStaff.roles.length === 0 ? (
                <p className="text-[12.5px] text-[#71717A]">
                  Tài khoản chưa được gán vai trò nào.
                </p>
              ) : (
                inspectStaff.roles.map((r) => {
                  const style = ROLE_BADGE_STYLES[r] ?? ROLE_BADGE_STYLES.CUSTOMER;
                  return (
                    <div
                      key={r}
                      className="p-3 rounded-[9px] border border-[#E4E4E7] bg-white space-y-1"
                    >
                      <StatusPill
                        label={ROLE_LABELS[r] ?? r}
                        bg={style.bg}
                        border={style.border}
                        text={style.text}
                      />
                      <p className="text-[12.5px] text-[#52525B] leading-relaxed">
                        {ROLE_PERMISSION_HINTS[r]}
                      </p>
                    </div>
                  );
                })
              )}
            </div>
          </div>
        )}
      </ModalDialog>

      {/* Create / Edit Staff Modal */}
      <ModalDialog
        open={formMode !== null}
        title={
          formMode === 'create'
            ? 'Tạo tài khoản nhân viên mới'
            : `Chỉnh sửa thông tin: ${editingStaff?.fullName ?? ''}`
        }
        subtitle={
          formMode === 'create'
            ? 'Mỗi nhân viên được gán đúng 1 vai trò và 1 chi nhánh đang hoạt động.'
            : 'Cập nhật hồ sơ nhân viên. Để đổi vai trò hoặc chuyển chi nhánh, dùng nút Phân quyền.'
        }
        onClose={() => !isSubmittingForm && setFormMode(null)}
        maxWidthClass="max-w-[600px]"
        footer={
          <>
            <button
              type="button"
              disabled={isSubmittingForm}
              onClick={() => setFormMode(null)}
              className="h-[36px] px-4 rounded-[8px] btn-glass text-[13px] font-medium cursor-pointer"
            >
              Hủy bỏ
            </button>
            <button
              type="submit"
              form="staff-info-form"
              disabled={isSubmittingForm}
              className="h-[36px] px-4 rounded-[8px] btn-blue-glow text-[13px] font-semibold inline-flex items-center gap-1.5 disabled:opacity-60 cursor-pointer"
            >
              {isSubmittingForm && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
              <span>{formMode === 'create' ? 'Tạo nhân viên' : 'Lưu thay đổi'}</span>
            </button>
          </>
        }
      >
        <form id="staff-info-form" onSubmit={handleSaveStaffForm} className="space-y-4">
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
                Tên đăng nhập (Username) <span className="text-[#DC2626]">*</span>
              </label>
              <input
                type="text"
                maxLength={50}
                disabled={formMode === 'edit'}
                value={formState.username}
                onChange={(e) => {
                  setFormState((s) => ({ ...s, username: e.target.value }));
                  setFieldErrors((f) => ({ ...f, username: '' }));
                }}
                placeholder="vd: nv_kho_hanoi"
                className="w-full h-[38px] px-3 rounded-[8px] border border-[#E4E4E7] bg-white disabled:bg-[#F4F4F5] disabled:text-[#71717A] text-[13px] outline-none focus:border-[#18181B]"
              />
              <FieldError message={fieldErrors.username} />
            </div>

            <div>
              <label className="block text-[12.5px] font-semibold text-[#18181B] mb-1">
                Họ và tên <span className="text-[#DC2626]">*</span>
              </label>
              <input
                type="text"
                maxLength={100}
                value={formState.fullName}
                onChange={(e) => {
                  setFormState((s) => ({ ...s, fullName: e.target.value }));
                  setFieldErrors((f) => ({ ...f, fullName: '' }));
                }}
                placeholder="Nguyễn Văn A"
                className="w-full h-[38px] px-3 rounded-[8px] border border-[#E4E4E7] bg-white text-[13px] outline-none focus:border-[#18181B]"
              />
              <FieldError message={fieldErrors.fullName} />
            </div>

            <div>
              <label className="block text-[12.5px] font-semibold text-[#18181B] mb-1">
                Email <span className="text-[#DC2626]">*</span>
              </label>
              <input
                type="email"
                maxLength={255}
                value={formState.email}
                onChange={(e) => {
                  setFormState((s) => ({ ...s, email: e.target.value }));
                  setFieldErrors((f) => ({ ...f, email: '' }));
                }}
                placeholder="nhanvien@retailweb.vn"
                className="w-full h-[38px] px-3 rounded-[8px] border border-[#E4E4E7] bg-white text-[13px] outline-none focus:border-[#18181B]"
              />
              <FieldError message={fieldErrors.email} />
            </div>

            <div>
              <label className="block text-[12.5px] font-semibold text-[#18181B] mb-1">
                Số điện thoại
              </label>
              <input
                type="text"
                maxLength={20}
                value={formState.phone}
                onChange={(e) => {
                  setFormState((s) => ({ ...s, phone: e.target.value }));
                  setFieldErrors((f) => ({ ...f, phone: '' }));
                }}
                placeholder="0912345678"
                className="w-full h-[38px] px-3 rounded-[8px] border border-[#E4E4E7] bg-white text-[13px] outline-none focus:border-[#18181B]"
              />
              <FieldError message={fieldErrors.phone} />
            </div>
          </div>

          {formMode === 'create' && (
            <>
              <div>
                <label className="block text-[12.5px] font-semibold text-[#18181B] mb-1">
                  Mật khẩu khởi tạo <span className="text-[#DC2626]">*</span>
                </label>
                <input
                  type="password"
                  value={formState.password}
                  onChange={(e) => {
                    setFormState((s) => ({ ...s, password: e.target.value }));
                    setFieldErrors((f) => ({ ...f, password: '' }));
                  }}
                  placeholder="Tối thiểu 8 ký tự (tối đa 72 byte)"
                  className="w-full h-[38px] px-3 rounded-[8px] border border-[#E4E4E7] bg-white text-[13px] outline-none focus:border-[#18181B]"
                />
                <FieldError message={fieldErrors.password} />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                <div>
                  <label className="block text-[12.5px] font-semibold text-[#18181B] mb-1">
                    Vai trò nhân viên <span className="text-[#DC2626]">*</span>
                  </label>
                  <select
                    value={formState.role}
                    onChange={(e) => {
                      setFormState((s) => ({
                        ...s,
                        role: e.target.value as StaffRole | '',
                      }));
                      setFieldErrors((f) => ({ ...f, role: '' }));
                    }}
                    className="w-full h-[38px] px-3 rounded-[8px] border border-[#E4E4E7] bg-white text-[13px] outline-none focus:border-[#18181B]"
                  >
                    <option value="">-- Chọn vai trò --</option>
                    {STAFF_ROLES.map((r) => (
                      <option key={r} value={r}>
                        {ROLE_LABELS[r]}
                      </option>
                    ))}
                  </select>
                  <FieldError message={fieldErrors.role} />
                </div>

                <div>
                  <label className="block text-[12.5px] font-semibold text-[#18181B] mb-1">
                    Chi nhánh làm việc <span className="text-[#DC2626]">*</span>
                  </label>
                  {activeBranches.length > 0 ? (
                    <select
                      value={formState.branchId}
                      onChange={(e) => {
                        setFormState((s) => ({ ...s, branchId: e.target.value }));
                        setFieldErrors((f) => ({ ...f, branchId: '' }));
                      }}
                      className="w-full h-[38px] px-3 rounded-[8px] border border-[#E4E4E7] bg-white text-[13px] outline-none focus:border-[#18181B]"
                    >
                      <option value="">-- Chọn chi nhánh đang hoạt động --</option>
                      {activeBranches.map((b) => (
                        <option key={b.branchId} value={String(b.branchId)}>
                          {b.branchCode ? `${b.branchCode} - ` : ''}
                          {b.branchName}
                        </option>
                      ))}
                    </select>
                  ) : (
                    <input
                      type="number"
                      min={1}
                      step={1}
                      value={formState.branchId}
                      onChange={(e) => {
                        setFormState((s) => ({ ...s, branchId: e.target.value }));
                        setFieldErrors((f) => ({ ...f, branchId: '' }));
                      }}
                      placeholder="Nhập ID chi nhánh (vd: 1)"
                      className="w-full h-[38px] px-3 rounded-[8px] border border-[#E4E4E7] bg-white text-[13px] outline-none focus:border-[#18181B]"
                    />
                  )}
                  <FieldError message={fieldErrors.branchId} />
                </div>
              </div>

              {formState.role && (
                <p className="text-[12px] text-[#52525B] p-2.5 rounded-[8px] bg-[#FAFAFA] border border-[#E4E4E7]">
                  <strong>Phạm vi vai trò:</strong> {ROLE_PERMISSION_HINTS[formState.role]}
                </p>
              )}
            </>
          )}
        </form>
      </ModalDialog>

      {/* Single Role & Single Branch Scope Modal */}
      <ModalDialog
        open={accessTarget !== null}
        title="Phân quyền & Chi nhánh làm việc"
        subtitle={
          accessTarget
            ? `${accessTarget.fullName} (@${accessTarget.username} · ${accessTarget.email})`
            : undefined
        }
        onClose={() => !isSavingAccess && setAccessTarget(null)}
        maxWidthClass="max-w-[560px]"
        footer={
          <>
            <button
              type="button"
              disabled={isSavingAccess}
              onClick={() => setAccessTarget(null)}
              className="h-[36px] px-4 rounded-[8px] btn-glass text-[13px] font-medium cursor-pointer"
            >
              Hủy bỏ
            </button>
            <button
              type="button"
              disabled={isSavingAccess}
              onClick={handleRequestSaveAccess}
              className="h-[36px] px-4 rounded-[8px] btn-blue-glow text-[13px] font-semibold inline-flex items-center gap-1.5 cursor-pointer"
            >
              <KeyRound className="w-3.5 h-3.5" />
              <span>Cập nhật phân quyền</span>
            </button>
          </>
        }
      >
        {accessTarget && (
          <div className="space-y-4">
            {accessLegacyWarning && (
              <ToastBanner
                tone="warning"
                message={accessLegacyWarning}
                onDismiss={() => setAccessLegacyWarning(null)}
              />
            )}

            {accessError && (
              <ToastBanner
                tone="error"
                message={accessError}
                onDismiss={() => setAccessError(null)}
              />
            )}

            <div className="p-3 rounded-[9px] bg-[#FAFAFA] border border-[#E4E4E7] text-[12.5px]">
              <p className="font-semibold text-[#09090B] mb-1">Quyền hiện tại</p>
              <p className="text-[#52525B]">
                Vai trò:{' '}
                <strong>
                  {accessTarget.roles.map((r) => ROLE_LABELS[r] ?? r).join(', ') || 'Chưa gán'}
                </strong>
              </p>
              <p className="text-[#52525B] mt-0.5">
                Chi nhánh:{' '}
                <strong>
                  {accessTarget.branchIds.length > 0
                    ? accessTarget.branchIds
                        .map((id) => branchNameById.get(id) ?? `Chi nhánh #${id}`)
                        .join(', ')
                    : 'Chưa gán chi nhánh'}
                </strong>
              </p>
            </div>

            <div>
              <label className="block text-[12.5px] font-semibold text-[#18181B] mb-1.5">
                Chọn vai trò (mỗi nhân viên 1 vai trò) <span className="text-[#DC2626]">*</span>
              </label>
              <select
                value={accessRole}
                onChange={(e) => {
                  setAccessRole(e.target.value as StaffRole | '');
                  setAccessError(null);
                }}
                className="w-full h-[38px] px-3 rounded-[8px] border border-[#E4E4E7] bg-white text-[13px] outline-none focus:border-[#18181B]"
              >
                <option value="">-- Chọn vai trò --</option>
                {STAFF_ROLES.map((r) => (
                  <option key={r} value={r}>
                    {ROLE_LABELS[r]}
                  </option>
                ))}
              </select>
              {accessRole && (
                <p className="text-[11.5px] text-[#71717A] mt-1">
                  {ROLE_PERMISSION_HINTS[accessRole]}
                </p>
              )}
            </div>

            <div>
              <label className="block text-[12.5px] font-semibold text-[#18181B] mb-1.5">
                Chọn chi nhánh làm việc (mỗi nhân viên 1 chi nhánh){' '}
                <span className="text-[#DC2626]">*</span>
              </label>
              {activeBranches.length > 0 ? (
                <select
                  value={accessBranchId}
                  onChange={(e) => {
                    setAccessBranchId(e.target.value);
                    setAccessError(null);
                  }}
                  className="w-full h-[38px] px-3 rounded-[8px] border border-[#E4E4E7] bg-white text-[13px] outline-none focus:border-[#18181B]"
                >
                  <option value="">-- Chọn chi nhánh đang hoạt động --</option>
                  {activeBranches.map((b) => (
                    <option key={b.branchId} value={String(b.branchId)}>
                      {b.branchCode ? `${b.branchCode} - ` : ''}
                      {b.branchName}
                    </option>
                  ))}
                </select>
              ) : (
                <input
                  type="number"
                  min={1}
                  step={1}
                  value={accessBranchId}
                  onChange={(e) => {
                    setAccessBranchId(e.target.value);
                    setAccessError(null);
                  }}
                  placeholder="Nhập ID chi nhánh đang hoạt động (vd: 1)"
                  className="w-full h-[38px] px-3 rounded-[8px] border border-[#E4E4E7] bg-white text-[13px] outline-none focus:border-[#18181B]"
                />
              )}
            </div>
          </div>
        )}
      </ModalDialog>

      {/* Confirm critical permission update */}
      <ConfirmDialog
        open={pendingAccessConfirm && accessTarget !== null}
        title="Xác nhận thay đổi phân quyền"
        confirmLabel="Xác nhận cập nhật"
        isSubmitting={isSavingAccess}
        onClose={() => setPendingAccessConfirm(false)}
        onConfirm={() => void handleConfirmSaveAccess()}
        description={
          accessTarget && accessRole && parsedTargetBranchId !== null && (
            <div className="space-y-2.5">
              <p>
                Bạn sắp cập nhật phân quyền cho nhân viên{' '}
                <strong>{accessTarget.fullName}</strong> (<code>@{accessTarget.username}</code>):
              </p>
              <ul className="list-disc pl-5 text-[13px] space-y-1">
                <li>
                  Vai trò mới: <strong>{ROLE_LABELS[accessRole]}</strong>
                </li>
                <li>
                  Chi nhánh làm việc mới:{' '}
                  <strong>
                    {branchNameById.get(parsedTargetBranchId) ??
                      `Chi nhánh #${parsedTargetBranchId}`}
                  </strong>
                </li>
              </ul>
              {currentAccessRoleChanged && (
                <p className="text-[12px] text-[#92400E] p-2 rounded-[7px] bg-[#FFFBEB] border border-[#FDE68A]">
                  Lưu ý đổi vai trò: Quyền hạn của nhân viên sẽ được cập nhật theo vai trò mới, các quyền thuộc vai trò cũ sẽ bị thu hồi.
                </p>
              )}
              {currentAccessBranchChanged && (
                <p className="text-[12px] text-[#92400E] p-2 rounded-[7px] bg-[#FFFBEB] border border-[#FDE68A]">
                  Lưu ý chuyển chi nhánh: Nhân viên sẽ mất quyền truy cập dữ liệu của chi nhánh cũ ngay sau khi lưu.
                </p>
              )}
            </div>
          )
        }
      />

      {/* Confirm lock / unlock account */}
      <ConfirmDialog
        open={toggleTarget !== null}
        title={
          toggleTarget?.isActive
            ? 'Xác nhận khóa tài khoản nhân viên'
            : 'Xác nhận mở khóa tài khoản nhân viên'
        }
        confirmLabel={toggleTarget?.isActive ? 'Khóa tài khoản' : 'Mở khóa tài khoản'}
        tone={toggleTarget?.isActive ? 'danger' : 'primary'}
        isSubmitting={isTogglingStatus}
        onClose={() => setToggleTarget(null)}
        onConfirm={() => void handleConfirmToggleStatus()}
        description={
          toggleTarget && (
            <p>
              {toggleTarget.isActive ? (
                <>
                  Tài khoản <strong>{toggleTarget.fullName}</strong> (
                  <code>@{toggleTarget.username}</code>) sẽ bị vô hiệu hóa ngay lập tức và không thể đăng nhập vào hệ thống quản trị.
                </>
              ) : (
                <>
                  Mở khóa lại quyền đăng nhập cho tài khoản{' '}
                  <strong>{toggleTarget.fullName}</strong> (
                  <code>@{toggleTarget.username}</code>)?
                </>
              )}
            </p>
          )
        }
      />
    </div>
  );
}
