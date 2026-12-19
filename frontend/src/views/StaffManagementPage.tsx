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
import { useAdminContext } from '../context/AdminContext';
import {
  createStaff,
  listBranches,
  listStaff,
  updateStaff,
  updateStaffAccess,
} from '../services/adminV2Api';
import {
  BranchItem,
  INTERNAL_ROLES,
  ROLE_BADGE_STYLES,
  StaffMember,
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
  ADMIN: 'Toàn quyền hệ thống: nhân sự, chi nhánh, danh mục, nhập hàng & tồn kho.',
  BRANCH_MANAGER:
    'Quản lý nhà cung cấp, đơn nhập hàng, nhận hàng và tồn kho trong chi nhánh được gán.',
  WAREHOUSE_STAFF:
    'Tiếp nhận hàng hóa, lập phiếu nhập kho và tra cứu tồn kho tại chi nhánh được gán.',
  SALES_STAFF:
    'Tra cứu sản phẩm, xử lý đơn bán hàng và chăm sóc sau bán tại chi nhánh được gán.',
  CUSTOMER: 'Tài khoản khách hàng mua sắm trực tuyến.',
};

interface StaffFormState {
  username: string;
  fullName: string;
  email: string;
  phone: string;
  password: string;
  roles: UserRole[];
  branchIds: number[];
  isActive: boolean;
}

const INITIAL_CREATE_FORM: StaffFormState = {
  username: '',
  fullName: '',
  email: '',
  phone: '',
  password: '',
  roles: ['SALES_STAFF'],
  branchIds: [],
  isActive: true,
};

export function StaffManagementPage() {
  const { currentUser } = useAdminContext();

  // List & filter state
  const [staffList, setStaffList] = useState<StaffMember[]>([]);
  const [branches, setBranches] = useState<BranchItem[]>([]);
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(10);
  const [searchInput, setSearchInput] = useState('');
  const [debouncedQuery, setDebouncedQuery] = useState('');
  const [roleFilter, setRoleFilter] = useState<string>('all');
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

  // Access (Role & Branch Scope) modal + confirmation
  const [accessTarget, setAccessTarget] = useState<StaffMember | null>(null);
  const [accessRoles, setAccessRoles] = useState<UserRole[]>([]);
  const [accessBranchIds, setAccessBranchIds] = useState<number[]>([]);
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
      setDebouncedQuery(searchInput.trim());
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
      q: debouncedQuery,
      role: roleFilter,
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
  }, [debouncedQuery, roleFilter, statusFilter, branchFilter, page, pageSize]);

  useEffect(() => {
    void fetchBranchesList();
  }, [fetchBranchesList]);

  useEffect(() => {
    void fetchStaffList();
  }, [fetchStaffList]);

  const branchNameById = new Map(
    branches.map((b) => [b.branchId, `${b.branchCode ? `${b.branchCode} - ` : ''}${b.branchName}`])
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
      roles: member.roles,
      branchIds: member.branchIds,
      isActive: member.isActive,
    });
    setFieldErrors({});
    setFormServerError(null);
  };

  const openAccessModal = (member: StaffMember) => {
    setAccessTarget(member);
    setAccessRoles(member.roles.length > 0 ? [...member.roles] : ['SALES_STAFF']);
    setAccessBranchIds([...member.branchIds]);
    setAccessError(null);
    setPendingAccessConfirm(false);
  };

  const toggleRoleSelection = (
    role: UserRole,
    list: UserRole[],
    setter: (next: UserRole[]) => void
  ) => {
    if (list.includes(role)) {
      setter(list.filter((r) => r !== role));
    } else {
      setter([...list, role]);
    }
  };

  const toggleBranchSelection = (
    branchId: number,
    list: number[],
    setter: (next: number[]) => void
  ) => {
    if (list.includes(branchId)) {
      setter(list.filter((id) => id !== branchId));
    } else {
      setter([...list, branchId]);
    }
  };

  const validateStaffForm = (): boolean => {
    const errors: Record<string, string> = {};
    if (formMode === 'create') {
      const uname = formState.username.trim();
      if (!uname) {
        errors.username = 'Vui lòng nhập tên đăng nhập.';
      } else if (!/^[a-zA-Z0-9._-]{3,50}$/.test(uname)) {
        errors.username = 'Tên đăng nhập gồm 3–50 ký tự chữ, số, dấu chấm, gạch ngang hoặc gạch dưới.';
      }
      if (!formState.password || formState.password.length < 6) {
        errors.password = 'Mật khẩu tối thiểu 6 ký tự.';
      } else if (formState.password.length > 72) {
        errors.password = 'Mật khẩu không được vượt quá 72 ký tự.';
      }
      if (formState.roles.length === 0) {
        errors.roles = 'Vui lòng chọn ít nhất một vai trò.';
      }
      const needsBranch =
        formState.roles.length > 0 && !formState.roles.includes('ADMIN');
      if (needsBranch && branches.length > 0 && formState.branchIds.length === 0) {
        errors.branchIds = 'Nhân sự không phải Admin cần được gán ít nhất 1 chi nhánh.';
      }
    } else if (formState.password) {
      if (formState.password.length < 6) {
        errors.password = 'Mật khẩu mới tối thiểu 6 ký tự.';
      } else if (formState.password.length > 72) {
        errors.password = 'Mật khẩu không được vượt quá 72 ký tự.';
      }
    }

    if (!formState.fullName.trim()) {
      errors.fullName = 'Vui lòng nhập họ và tên.';
    }
    const cleanEmail = formState.email.trim();
    if (!cleanEmail) {
      errors.email = 'Vui lòng nhập địa chỉ email.';
    } else if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) {
      errors.email = 'Địa chỉ email không đúng định dạng.';
    }
    if (formState.phone.trim() && !/^[0-9+\-\s]{8,20}$/.test(formState.phone.trim())) {
      errors.phone = 'Số điện thoại không hợp lệ (8–20 chữ số).';
    }

    setFieldErrors(errors);
    return Object.keys(errors).length === 0;
  };

  const applyDuplicateHints = (message: string, code: string) => {
    const lower = `${code} ${message}`.toLowerCase();
    const nextErrors: Record<string, string> = {};
    if (lower.includes('username') || lower.includes('tên đăng nhập')) {
      nextErrors.username = 'Tên đăng nhập đã tồn tại trong hệ thống. Vui lòng chọn tên khác.';
    }
    if (lower.includes('email')) {
      nextErrors.email = 'Email này đã được sử dụng cho tài khoản khác.';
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

    setIsSubmittingForm(true);
    if (formMode === 'create') {
      const res = await createStaff({
        username: formState.username.trim(),
        full_name: formState.fullName.trim(),
        email: formState.email.trim().toLowerCase(),
        phone: formState.phone.trim() || null,
        password: formState.password,
        roles: formState.roles,
        branch_ids: formState.roles.includes('ADMIN') ? [] : formState.branchIds,
        is_active: formState.isActive,
      });
      setIsSubmittingForm(false);

      if (!res.ok) {
        setFormServerError(res.error.message);
        applyDuplicateHints(res.error.message, res.error.code);
        return;
      }

      setFormMode(null);
      setToast({
        tone: 'success',
        message: `Đã tạo tài khoản nhân viên "${res.data.fullName}" (${res.data.username}).`,
      });
      void fetchStaffList();
    } else if (formMode === 'edit' && editingStaff) {
      const res = await updateStaff(editingStaff.userId, {
        full_name: formState.fullName.trim(),
        email: formState.email.trim().toLowerCase(),
        phone: formState.phone.trim() || null,
        ...(formState.password ? { password: formState.password } : {}),
      });
      setIsSubmittingForm(false);

      if (!res.ok) {
        setFormServerError(res.error.message);
        applyDuplicateHints(res.error.message, res.error.code);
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
    if (accessRoles.length === 0) {
      setAccessError('Vui lòng chọn ít nhất một vai trò cho nhân viên.');
      return;
    }
    const needsBranch = !accessRoles.includes('ADMIN');
    if (needsBranch && branches.length > 0 && accessBranchIds.length === 0) {
      setAccessError('Vui lòng chọn ít nhất một chi nhánh cho vai trò theo chi nhánh.');
      return;
    }
    setPendingAccessConfirm(true);
  };

  const handleConfirmSaveAccess = async () => {
    if (!accessTarget || isSavingAccess) return;
    setIsSavingAccess(true);
    const res = await updateStaffAccess(accessTarget.userId, {
      roles: accessRoles,
      branch_ids: accessRoles.includes('ADMIN') ? [] : accessBranchIds,
    });
    setIsSavingAccess(false);

    if (!res.ok) {
      setPendingAccessConfirm(false);
      setAccessError(res.error.message);
      return;
    }

    setPendingAccessConfirm(false);
    setAccessTarget(null);
    setToast({
      tone: 'success',
      message: `Đã cập nhật phân quyền và phạm vi chi nhánh cho "${res.data.fullName}".`,
    });
    void fetchStaffList();
  };

  const activeCount = staffList.filter((s) => s.isActive).length;
  const adminCount = staffList.filter((s) => s.roles.includes('ADMIN')).length;
  const hasFilters =
    Boolean(debouncedQuery) ||
    roleFilter !== 'all' ||
    statusFilter !== 'all' ||
    branchFilter !== 'all';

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
          label="Quản trị viên"
          value={adminCount}
          hint="Phạm vi toàn hệ thống"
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
            maxLength={120}
            onChange={(e) => setSearchInput(e.target.value)}
            placeholder="Tìm theo tên nhân viên, username, email hoặc số điện thoại..."
            className="w-full h-[36px] pl-9 pr-3 rounded-[8px] border border-[#E4E4E7] bg-white text-[13px] text-[#09090B] placeholder:text-[#A1A1AA] outline-none focus:border-[#18181B]"
          />
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <select
            value={roleFilter}
            onChange={(e) => {
              setRoleFilter(e.target.value);
              setPage(1);
            }}
            aria-label="Lọc theo vai trò"
            className="h-[36px] px-3 rounded-[8px] border border-[#E4E4E7] bg-white text-[13px] text-[#18181B] outline-none focus:border-[#18181B]"
          >
            <option value="all">Tất cả vai trò</option>
            {INTERNAL_ROLES.map((r) => (
              <option key={r} value={r}>
                {ROLE_LABELS[r]}
              </option>
            ))}
          </select>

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
                setRoleFilter('all');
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
                ? 'Thử thay đổi từ khóa tìm kiếm hoặc xóa bớt bộ lọc vai trò, chi nhánh.'
                : 'Bắt đầu bằng cách tạo tài khoản nhân viên đầu tiên và phân quyền chi nhánh.'
            }
            action={
              hasFilters ? (
                <button
                  type="button"
                  onClick={() => {
                    setSearchInput('');
                    setDebouncedQuery('');
                    setRoleFilter('all');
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
                    <th className="px-4 py-3">Phạm vi chi nhánh</th>
                    <th className="px-4 py-3">Trạng thái</th>
                    <th className="px-4 py-3 text-right">Thao tác</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#E4E4E7] text-[13px]">
                  {staffList.map((member) => {
                    const isSelf = String(member.userId) === currentUser?.id;
                    const isAdminMember = member.roles.includes('ADMIN');
                    return (
                      <tr
                        key={member.userId}
                        className="hover:bg-[#FAFAFA]/80 transition-colors"
                      >
                        <td className="px-4 py-3.5">
                          <div className="flex items-center gap-2">
                            <span className="font-semibold text-[#09090B]">
                              {member.fullName}
                            </span>
                            {isSelf && (
                              <span className="px-1.5 py-0.5 rounded bg-[#EFF6FF] text-[#1D4ED8] text-[10.5px] font-semibold">
                                Bạn
                              </span>
                            )}
                          </div>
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
                          {isAdminMember ? (
                            <span className="inline-flex items-center gap-1 text-[12px] font-medium text-[#1D4ED8]">
                              <Building2 className="w-3.5 h-3.5" />
                              Toàn hệ thống
                            </span>
                          ) : member.branchNames && member.branchNames.length > 0 ? (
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
                                  className="px-2 py-0.5 rounded-[6px] bg-[#F4F4F5] border border-[#E4E4E7] text-[11.5px] text-[#18181B]"
                                >
                                  {branchNameById.get(bId) ?? `Chi nhánh #${bId}`}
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
                              title="Cập nhật vai trò và phạm vi chi nhánh"
                              className="h-[30px] px-2.5 rounded-[7px] border border-[#BFDBFE] bg-[#EFF6FF] hover:bg-[#DBEAFE] text-[#1D4ED8] text-[12px] font-semibold inline-flex items-center gap-1 cursor-pointer"
                            >
                              <Shield className="w-3.5 h-3.5" />
                              <span>Phân quyền</span>
                            </button>
                            <button
                              type="button"
                              disabled={isSelf}
                              onClick={() => setToggleTarget(member)}
                              title={
                                isSelf
                                  ? 'Không thể tự khóa tài khoản đang đăng nhập'
                                  : member.isActive
                                    ? 'Khóa tài khoản'
                                    : 'Mở khóa tài khoản'
                              }
                              className={`h-[30px] px-2.5 rounded-[7px] border text-[12px] font-medium inline-flex items-center gap-1 disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer ${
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
          inspectStaff
            ? `@${inspectStaff.username} · ${inspectStaff.email}`
            : undefined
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
                <p className="text-[11.5px] text-[#71717A]">Phạm vi chi nhánh</p>
                <p className="font-medium text-[#09090B] mt-0.5">
                  {inspectStaff.roles.includes('ADMIN')
                    ? 'Toàn hệ thống (Tất cả chi nhánh)'
                    : inspectStaff.branchNames && inspectStaff.branchNames.length > 0
                      ? inspectStaff.branchNames.join(', ')
                      : inspectStaff.branchIds.length > 0
                        ? inspectStaff.branchIds
                            .map((id) => branchNameById.get(id) ?? `Chi nhánh #${id}`)
                            .join(', ')
                        : 'Chưa được gán chi nhánh nào'}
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
            ? 'Mật khẩu được mã hóa một chiều phía Backend; tài khoản không tự đăng ký công khai.'
            : 'Cập nhật thông tin hồ sơ nhân viên. Để đổi vai trò hoặc chi nhánh, dùng nút Phân quyền.'
        }
        onClose={() => !isSubmittingForm && setFormMode(null)}
        maxWidthClass="max-w-[620px]"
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

          <div>
            <label className="block text-[12.5px] font-semibold text-[#18181B] mb-1">
              {formMode === 'create' ? 'Mật khẩu khởi tạo' : 'Đặt lại mật khẩu (tùy chọn)'}{' '}
              {formMode === 'create' && <span className="text-[#DC2626]">*</span>}
            </label>
            <input
              type="password"
              value={formState.password}
              onChange={(e) => {
                setFormState((s) => ({ ...s, password: e.target.value }));
                setFieldErrors((f) => ({ ...f, password: '' }));
              }}
              placeholder={
                formMode === 'create'
                  ? 'Tối thiểu 6 ký tự'
                  : 'Để trống nếu giữ nguyên mật khẩu hiện tại'
              }
              className="w-full h-[38px] px-3 rounded-[8px] border border-[#E4E4E7] bg-white text-[13px] outline-none focus:border-[#18181B]"
            />
            <FieldError message={fieldErrors.password} />
          </div>

          {formMode === 'create' && (
            <>
              <div>
                <label className="block text-[12.5px] font-semibold text-[#18181B] mb-1.5">
                  Vai trò khởi tạo <span className="text-[#DC2626]">*</span>
                </label>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  {INTERNAL_ROLES.map((r) => {
                    const checked = formState.roles.includes(r);
                    return (
                      <label
                        key={r}
                        className={`p-2.5 rounded-[9px] border text-[12.5px] cursor-pointer flex items-start gap-2.5 transition-colors ${
                          checked
                            ? 'border-[#2563EB] bg-[#EFF6FF]/60'
                            : 'border-[#E4E4E7] bg-white hover:bg-[#FAFAFA]'
                        }`}
                      >
                        <input
                          type="checkbox"
                          checked={checked}
                          onChange={() => {
                            toggleRoleSelection(r, formState.roles, (next) =>
                              setFormState((s) => ({ ...s, roles: next }))
                            );
                            setFieldErrors((f) => ({ ...f, roles: '' }));
                          }}
                          className="mt-0.5 accent-[#2563EB]"
                        />
                        <div className="min-w-0">
                          <p className="font-semibold text-[#09090B]">{ROLE_LABELS[r]}</p>
                          <p className="text-[11px] text-[#71717A] leading-snug mt-0.5">
                            {ROLE_PERMISSION_HINTS[r]}
                          </p>
                        </div>
                      </label>
                    );
                  })}
                </div>
                <FieldError message={fieldErrors.roles} />
              </div>

              {!formState.roles.includes('ADMIN') && (
                <div>
                  <label className="block text-[12.5px] font-semibold text-[#18181B] mb-1.5">
                    Phạm vi chi nhánh được phân công
                  </label>
                  {branches.length === 0 ? (
                    <p className="text-[12px] text-[#71717A] p-3 rounded-[8px] bg-[#FAFAFA] border border-[#E4E4E7]">
                      Chưa tải được danh sách chi nhánh từ Backend. Bạn có thể gán chi nhánh sau qua nút Phân quyền.
                    </p>
                  ) : (
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 max-h-[160px] overflow-y-auto admin-scroll p-1">
                      {branches.map((b) => {
                        const checked = formState.branchIds.includes(b.branchId);
                        return (
                          <label
                            key={b.branchId}
                            className={`px-3 py-2 rounded-[8px] border text-[12.5px] flex items-center gap-2 cursor-pointer ${
                              checked
                                ? 'border-[#18181B] bg-[#F4F4F5]'
                                : 'border-[#E4E4E7] bg-white hover:bg-[#FAFAFA]'
                            }`}
                          >
                            <input
                              type="checkbox"
                              checked={checked}
                              onChange={() => {
                                toggleBranchSelection(b.branchId, formState.branchIds, (next) =>
                                  setFormState((s) => ({ ...s, branchIds: next }))
                                );
                                setFieldErrors((f) => ({ ...f, branchIds: '' }));
                              }}
                              className="accent-[#18181B]"
                            />
                            <span className="truncate font-medium text-[#18181B]">
                              {b.branchCode ? `${b.branchCode} - ` : ''}
                              {b.branchName}
                            </span>
                          </label>
                        );
                      })}
                    </div>
                  )}
                  <FieldError message={fieldErrors.branchIds} />
                </div>
              )}
            </>
          )}
        </form>
      </ModalDialog>

      {/* Role & Branch Scope Modal */}
      <ModalDialog
        open={accessTarget !== null}
        title={`Phân quyền & Phạm vi chi nhánh`}
        subtitle={
          accessTarget
            ? `${accessTarget.fullName} (@${accessTarget.username} · ${accessTarget.email})`
            : undefined
        }
        onClose={() => !isSavingAccess && setAccessTarget(null)}
        maxWidthClass="max-w-[600px]"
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
              <span>Cập nhật quyền truy cập</span>
            </button>
          </>
        }
      >
        {accessTarget && (
          <div className="space-y-4">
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
                Phạm vi:{' '}
                <strong>
                  {accessTarget.roles.includes('ADMIN')
                    ? 'Toàn hệ thống'
                    : accessTarget.branchIds.length > 0
                      ? accessTarget.branchIds
                          .map((id) => branchNameById.get(id) ?? `Chi nhánh #${id}`)
                          .join(', ')
                      : 'Chưa gán chi nhánh'}
                </strong>
              </p>
            </div>

            <div>
              <p className="text-[12.5px] font-semibold text-[#18181B] mb-2">
                Chọn vai trò áp dụng
              </p>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                {INTERNAL_ROLES.map((r) => {
                  const checked = accessRoles.includes(r);
                  return (
                    <label
                      key={r}
                      className={`p-2.5 rounded-[9px] border text-[12.5px] cursor-pointer flex items-start gap-2.5 ${
                        checked
                          ? 'border-[#2563EB] bg-[#EFF6FF]/60'
                          : 'border-[#E4E4E7] bg-white hover:bg-[#FAFAFA]'
                      }`}
                    >
                      <input
                        type="checkbox"
                        checked={checked}
                        onChange={() => toggleRoleSelection(r, accessRoles, setAccessRoles)}
                        className="mt-0.5 accent-[#2563EB]"
                      />
                      <div>
                        <p className="font-semibold text-[#09090B]">{ROLE_LABELS[r]}</p>
                        <p className="text-[11px] text-[#71717A] leading-snug mt-0.5">
                          {ROLE_PERMISSION_HINTS[r]}
                        </p>
                      </div>
                    </label>
                  );
                })}
              </div>
            </div>

            <div>
              <p className="text-[12.5px] font-semibold text-[#18181B] mb-1.5">
                Phạm vi chi nhánh
              </p>
              {accessRoles.includes('ADMIN') ? (
                <div className="p-3 rounded-[9px] bg-[#EFF6FF] border border-[#BFDBFE] text-[12.5px] text-[#1D4ED8]">
                  Vai trò <strong>Quản trị viên (Admin)</strong> mặc định có quyền truy cập toàn bộ chi nhánh trong hệ thống.
                </div>
              ) : branches.length === 0 ? (
                <p className="text-[12px] text-[#71717A] p-3 rounded-[8px] bg-[#FAFAFA] border border-[#E4E4E7]">
                  Chưa tải được danh sách chi nhánh. Vui lòng thử lại sau.
                </p>
              ) : (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 max-h-[190px] overflow-y-auto admin-scroll p-1">
                  {branches.map((b) => {
                    const checked = accessBranchIds.includes(b.branchId);
                    return (
                      <label
                        key={b.branchId}
                        className={`px-3 py-2 rounded-[8px] border text-[12.5px] flex items-center justify-between gap-2 cursor-pointer ${
                          checked
                            ? 'border-[#18181B] bg-[#F4F4F5]'
                            : 'border-[#E4E4E7] bg-white hover:bg-[#FAFAFA]'
                        }`}
                      >
                        <div className="flex items-center gap-2 min-w-0">
                          <input
                            type="checkbox"
                            checked={checked}
                            onChange={() =>
                              toggleBranchSelection(
                                b.branchId,
                                accessBranchIds,
                                setAccessBranchIds
                              )
                            }
                            className="accent-[#18181B]"
                          />
                          <span className="truncate font-medium text-[#18181B]">
                            {b.branchCode ? `${b.branchCode} - ` : ''}
                            {b.branchName}
                          </span>
                        </div>
                        {!b.isActive && (
                          <span className="text-[10.5px] text-[#B91C1C] shrink-0">
                            Ngừng HĐ
                          </span>
                        )}
                      </label>
                    );
                  })}
                </div>
              )}
            </div>
          </div>
        )}
      </ModalDialog>

      {/* Confirm critical permission update */}
      <ConfirmDialog
        open={pendingAccessConfirm && accessTarget !== null}
        title="Xác nhận thay đổi phân quyền"
        confirmLabel="Xác nhận cập nhật quyền"
        isSubmitting={isSavingAccess}
        onClose={() => setPendingAccessConfirm(false)}
        onConfirm={() => void handleConfirmSaveAccess()}
        description={
          accessTarget && (
            <div className="space-y-2">
              <p>
                Bạn sắp thay đổi quyền truy cập của tài khoản{' '}
                <strong>{accessTarget.fullName}</strong> (<code>@{accessTarget.username}</code>):
              </p>
              <ul className="list-disc pl-5 text-[13px] space-y-1">
                <li>
                  Vai trò mới:{' '}
                  <strong>
                    {accessRoles.map((r) => ROLE_LABELS[r] ?? r).join(', ')}
                  </strong>
                </li>
                <li>
                  Phạm vi chi nhánh:{' '}
                  <strong>
                    {accessRoles.includes('ADMIN')
                      ? 'Toàn hệ thống'
                      : accessBranchIds
                          .map((id) => branchNameById.get(id) ?? `Chi nhánh #${id}`)
                          .join(', ') || 'Không giới hạn / chưa chọn'}
                  </strong>
                </li>
              </ul>
              <p className="text-[12px] text-[#71717A]">
                Thay đổi sẽ có hiệu lực ngay lập tức với các yêu cầu API tiếp theo của nhân viên này.
              </p>
              {String(accessTarget.userId) === currentUser?.id &&
                !accessRoles.includes('ADMIN') && (
                  <p className="text-[12px] font-semibold text-[#B91C1C] p-2.5 rounded-[8px] bg-[#FEF2F2] border border-[#FECACA]">
                    Cảnh báo: Bạn đang tự gỡ quyền Quản trị viên (ADMIN) khỏi chính tài khoản của mình. Sau khi lưu, bạn sẽ mất quyền truy cập trang quản lý nhân viên và chi nhánh.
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
