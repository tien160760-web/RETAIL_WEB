'use client';

import React, { useCallback, useEffect, useState } from 'react';
import {
  Building2,
  CheckCircle2,
  Edit3,
  Eye,
  Loader2,
  MapPin,
  Phone,
  Plus,
  Power,
  RefreshCw,
  Search,
  UserCheck,
  XCircle,
} from 'lucide-react';
import {
  createBranch,
  getBranchById,
  listAllStaff,
  listBranches,
  updateBranch,
} from '../services/adminV2Api';
import { BranchItem, StaffMember, UpdateBranchInput } from '../types/adminV2';
import { ROLE_LABELS } from '../types/dashboard';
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

interface BranchFormState {
  branchCode: string;
  branchName: string;
  address: string;
  phone: string;
  managerUserId: string;
  isActive: boolean;
}

const INITIAL_BRANCH_FORM: BranchFormState = {
  branchCode: '',
  branchName: '',
  address: '',
  phone: '',
  managerUserId: '',
  isActive: true,
};

export function BranchesManagementPage() {
  const [branches, setBranches] = useState<BranchItem[]>([]);
  const [staffOptions, setStaffOptions] = useState<StaffMember[]>([]);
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
  const [detailBranch, setDetailBranch] = useState<BranchItem | null>(null);
  const [isLoadingDetail, setIsLoadingDetail] = useState(false);

  // Create / Edit modal
  const [formMode, setFormMode] = useState<'create' | 'edit' | null>(null);
  const [editingBranch, setEditingBranch] = useState<BranchItem | null>(null);
  const [formState, setFormState] = useState<BranchFormState>(INITIAL_BRANCH_FORM);
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const [formServerError, setFormServerError] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [managerSearch, setManagerSearch] = useState('');
  const [searchedManagers, setSearchedManagers] = useState<StaffMember[] | null>(null);
  const [isSearchingManagers, setIsSearchingManagers] = useState(false);

  // Toggle active confirmation
  const [toggleTarget, setToggleTarget] = useState<BranchItem | null>(null);
  const [isToggling, setIsToggling] = useState(false);

  useEffect(() => {
    const timer = setTimeout(() => {
      setDebouncedQuery(searchInput.trim());
      setPage(1);
    }, 300);
    return () => clearTimeout(timer);
  }, [searchInput]);

  const fetchBranches = useCallback(async () => {
    setIsLoading(true);
    setLoadError(null);
    const res = await listBranches({
      search: debouncedQuery,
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
      setBranches(res.data.items);
      setTotal(res.data.total);
    } else {
      setBranches([]);
      setTotal(0);
      setLoadError(res.error.message);
    }
    setIsLoading(false);
  }, [debouncedQuery, statusFilter, page, pageSize]);

  const fetchManagerCandidates = useCallback(async () => {
    const res = await listAllStaff({
      isActive: 'active',
      silentAuth: true,
    });
    if (res.ok) {
      setStaffOptions(res.data);
    }
  }, []);

  useEffect(() => {
    if (formMode !== 'edit') return;
    const query = managerSearch.trim();
    if (!query) {
      setSearchedManagers(null);
      setIsSearchingManagers(false);
      return;
    }
    let active = true;
    const timer = setTimeout(async () => {
      setIsSearchingManagers(true);
      const res = await listAllStaff({
        search: query,
        isActive: 'active',
        silentAuth: true,
      });
      if (!active) return;
      if (res.ok) setSearchedManagers(res.data);
      setIsSearchingManagers(false);
    }, 250);
    return () => {
      active = false;
      clearTimeout(timer);
    };
  }, [formMode, managerSearch]);

  const managerSelectOptions = searchedManagers ?? staffOptions;

  useEffect(() => {
    void fetchBranches();
  }, [fetchBranches]);

  useEffect(() => {
    void fetchManagerCandidates();
  }, [fetchManagerCandidates]);

  const staffNameById = new Map(
    staffOptions.map((s) => [s.userId, `${s.fullName} (@${s.username})`])
  );

  const openDetailModal = async (branch: BranchItem) => {
    setDetailBranch(branch);
    setIsLoadingDetail(true);
    const res = await getBranchById(branch.branchId);
    setIsLoadingDetail(false);
    if (res.ok) {
      setDetailBranch(res.data);
    }
  };

  const openCreateModal = () => {
    setFormMode('create');
    setEditingBranch(null);
    setFormState(INITIAL_BRANCH_FORM);
    setFieldErrors({});
    setFormServerError(null);
  };

  const openEditModal = (branch: BranchItem) => {
    setFormMode('edit');
    setEditingBranch(branch);
    setManagerSearch('');
    setSearchedManagers(null);
    setFormState({
      branchCode: branch.branchCode,
      branchName: branch.branchName,
      address: branch.address,
      phone: branch.phone,
      managerUserId: branch.managerUserId != null ? String(branch.managerUserId) : '',
      isActive: branch.isActive,
    });
    setFieldErrors({});
    setFormServerError(null);
  };

  const validateForm = (): boolean => {
    const errors: Record<string, string> = {};
    const code = formState.branchCode.trim();
    if (!code) {
      errors.branchCode = 'Vui lòng nhập mã chi nhánh.';
    } else if (!/^[A-Za-z0-9_-]{2,50}$/.test(code)) {
      errors.branchCode = 'Mã chi nhánh gồm 2–50 ký tự chữ không dấu, số, gạch ngang hoặc gạch dưới (vd: CN-HN01).';
    }
    if (!formState.branchName.trim()) {
      errors.branchName = 'Vui lòng nhập tên chi nhánh.';
    }
    if (!formState.address.trim()) {
      errors.address = 'Vui lòng nhập địa chỉ chi nhánh.';
    }
    const normalizedPhone = formState.phone.trim().replace(/[\s()-]/g, '');
    if (normalizedPhone && (normalizedPhone.length > 20 || !/^\+?[0-9]+$/.test(normalizedPhone))) {
      errors.phone = 'Số điện thoại chỉ gồm chữ số (có thể bắt đầu bằng +), tối đa 20 ký tự.';
    }
    if (
      formMode === 'edit' &&
      formState.managerUserId.trim() &&
      (!/^\d+$/.test(formState.managerUserId.trim()) ||
        Number(formState.managerUserId) < 1 ||
        Number(formState.managerUserId) > 2147483647)
    ) {
      errors.managerUserId = 'ID người quản lý phải là số nguyên dương.';
    }
    setFieldErrors(errors);
    return Object.keys(errors).length === 0;
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isSubmitting) return;
    setFormServerError(null);
    if (!validateForm()) return;

    const cleanCode = formState.branchCode.trim().toUpperCase();
    const cleanName = formState.branchName.trim();
    const cleanAddress = formState.address.trim();
    const normalizedPhone = formState.phone.trim().replace(/[\s()-]/g, '') || null;

    if (formMode === 'create') {
      setIsSubmitting(true);
      const res = await createBranch({
        branch_code: cleanCode,
        branch_name: cleanName,
        address: cleanAddress,
        phone: normalizedPhone,
        is_active: formState.isActive,
      });
      setIsSubmitting(false);

      if (!res.ok) {
        setFormServerError(res.error.message);
        if (
          res.error.code.toLowerCase().includes('code') ||
          res.error.message.toLowerCase().includes('mã chi nhánh') ||
          res.error.message.toLowerCase().includes('branch_code')
        ) {
          setFieldErrors((prev) => ({
            ...prev,
            branchCode: 'Mã chi nhánh đã tồn tại trong hệ thống.',
          }));
        }
        return;
      }

      setFormMode(null);
      setToast({
        tone: 'success',
        message: `Đã thêm chi nhánh "${res.data.branchName}" (${res.data.branchCode}).`,
      });
      void fetchBranches();
      return;
    }

    if (formMode === 'edit' && editingBranch) {
      const managerId = formState.managerUserId.trim()
        ? Number(formState.managerUserId.trim())
        : null;
      const patchPayload: UpdateBranchInput = {};
      if (cleanCode !== editingBranch.branchCode) patchPayload.branch_code = cleanCode;
      if (cleanName !== editingBranch.branchName) patchPayload.branch_name = cleanName;
      if (cleanAddress !== editingBranch.address) patchPayload.address = cleanAddress;
      const prevPhone = editingBranch.phone.trim() || null;
      if (normalizedPhone !== prevPhone) patchPayload.phone = normalizedPhone;
      if (managerId !== editingBranch.managerUserId) {
        patchPayload.manager_user_id = managerId;
      }
      if (formState.isActive !== editingBranch.isActive) {
        patchPayload.is_active = formState.isActive;
      }

      if (Object.keys(patchPayload).length === 0) {
        setFormServerError('Chưa có thông tin nào thay đổi để cập nhật.');
        return;
      }

      setIsSubmitting(true);
      const res = await updateBranch(editingBranch.branchId, patchPayload);
      setIsSubmitting(false);

      if (!res.ok) {
        setFormServerError(res.error.message);
        if (
          res.error.code.toLowerCase().includes('code') ||
          res.error.message.toLowerCase().includes('mã chi nhánh') ||
          res.error.message.toLowerCase().includes('branch_code')
        ) {
          setFieldErrors((prev) => ({
            ...prev,
            branchCode: 'Mã chi nhánh đã tồn tại trong hệ thống.',
          }));
        }
        return;
      }

      setFormMode(null);
      setToast({
        tone: 'success',
        message: `Đã cập nhật thông tin chi nhánh "${res.data.branchName}".`,
      });
      void fetchBranches();
    }
  };

  const handleConfirmToggle = async () => {
    if (!toggleTarget || isToggling) return;
    setIsToggling(true);
    const nextActive = !toggleTarget.isActive;
    const res = await updateBranch(toggleTarget.branchId, { is_active: nextActive });
    setIsToggling(false);

    if (!res.ok) {
      setToast({ tone: 'error', message: res.error.message });
      setToggleTarget(null);
      return;
    }

    setToast({
      tone: 'success',
      message: nextActive
        ? `Đã kích hoạt lại chi nhánh "${toggleTarget.branchName}".`
        : `Đã ngừng hoạt động chi nhánh "${toggleTarget.branchName}" (toàn bộ lịch sử giao dịch vẫn được giữ nguyên).`,
    });
    setToggleTarget(null);
    void fetchBranches();
  };

  const activeCount = branches.filter((b) => b.isActive).length;
  const assignedManagerCount = branches.filter((b) => b.managerUserId != null).length;
  const hasFilters = Boolean(debouncedQuery) || statusFilter !== 'all';

  return (
    <div className="space-y-5">
      <PageHeader
        title="Quản lý Chi nhánh"
        description="Quản lý danh sách chi nhánh, địa chỉ và người phụ trách từng chi nhánh."
        actions={
          <>
            <button
              type="button"
              onClick={() => void fetchBranches()}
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
              <span>Thêm chi nhánh mới</span>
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
          label="Tổng chi nhánh"
          value={total}
          hint="Theo điều kiện lọc hiện tại"
          icon={<Building2 className="w-4 h-4" />}
          tone="blue"
        />
        <StatCard
          label="Đang hoạt động"
          value={activeCount}
          hint={`${Math.max(0, branches.length - activeCount)} chi nhánh tạm ngừng`}
          icon={<CheckCircle2 className="w-4 h-4" />}
          tone="green"
        />
        <StatCard
          label="Đã gán người quản lý"
          value={assignedManagerCount}
          hint={`Trên ${branches.length} chi nhánh hiển thị`}
          icon={<UserCheck className="w-4 h-4" />}
          tone="neutral"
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
            placeholder="Tìm theo mã chi nhánh, tên chi nhánh, địa chỉ hoặc số điện thoại..."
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
            aria-label="Lọc trạng thái chi nhánh"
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
            title="Đang tải danh sách chi nhánh..."
            description="Vui lòng chờ trong giây lát."
          />
        ) : loadError ? (
          <StatePanel
            kind="error"
            title="Không thể tải danh sách chi nhánh"
            description={loadError}
            onRetry={() => void fetchBranches()}
          />
        ) : branches.length === 0 ? (
          <StatePanel
            kind="empty"
            title={hasFilters ? 'Không có chi nhánh khớp bộ lọc' : 'Chưa có chi nhánh nào'}
            description={
              hasFilters
                ? 'Hãy thử từ khóa khác hoặc đặt lại bộ lọc trạng thái.'
                : 'Tạo chi nhánh đầu tiên để bắt đầu phân quyền nhân sự và nhập hàng vào kho.'
            }
            action={
              !hasFilters ? (
                <button
                  type="button"
                  onClick={openCreateModal}
                  className="h-[34px] px-3.5 rounded-[8px] btn-blue-glow text-[12.5px] font-semibold inline-flex items-center gap-1.5 cursor-pointer"
                >
                  <Plus className="w-3.5 h-3.5" />
                  <span>Thêm chi nhánh</span>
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
                    <th className="px-4 py-3">Mã / Tên chi nhánh</th>
                    <th className="px-4 py-3">Địa chỉ &amp; Điện thoại</th>
                    <th className="px-4 py-3">Quản lý chi nhánh</th>
                    <th className="px-4 py-3">Trạng thái</th>
                    <th className="px-4 py-3 text-right">Thao tác</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#E4E4E7] text-[13px]">
                  {branches.map((branch) => {
                    const resolvedManager =
                      branch.managerName ||
                      (branch.managerUserId != null
                        ? staffNameById.get(branch.managerUserId) ??
                          `Nhân viên #${branch.managerUserId}`
                        : null);
                    return (
                      <tr
                        key={branch.branchId}
                        className="hover:bg-[#FAFAFA]/80 transition-colors"
                      >
                        <td className="px-4 py-3.5">
                          <span className="inline-block px-2 py-0.5 rounded bg-[#F4F4F5] border border-[#E4E4E7] font-mono text-[11.5px] font-semibold text-[#18181B]">
                            {branch.branchCode}
                          </span>
                          <p className="font-semibold text-[#09090B] mt-1">
                            {branch.branchName}
                          </p>
                        </td>
                        <td className="px-4 py-3.5 max-w-[320px]">
                          <p className="text-[#18181B] flex items-start gap-1.5">
                            <MapPin className="w-3.5 h-3.5 text-[#71717A] mt-0.5 shrink-0" />
                            <span>{branch.address || 'Chưa cập nhật'}</span>
                          </p>
                          <p className="text-[12px] text-[#71717A] flex items-center gap-1.5 mt-1">
                            <Phone className="w-3.5 h-3.5 shrink-0" />
                            <span>{branch.phone || 'Chưa có SĐT'}</span>
                          </p>
                        </td>
                        <td className="px-4 py-3.5">
                          {resolvedManager ? (
                            <span className="font-medium text-[#09090B]">
                              {resolvedManager}
                            </span>
                          ) : (
                            <span className="text-[12px] text-[#71717A]">
                              Chưa phân công
                            </span>
                          )}
                        </td>
                        <td className="px-4 py-3.5">
                          <ActiveStatusBadge isActive={branch.isActive} />
                        </td>
                        <td className="px-4 py-3.5">
                          <div className="flex items-center justify-end gap-1.5">
                            <button
                              type="button"
                              onClick={() => void openDetailModal(branch)}
                              className="h-[30px] px-2.5 rounded-[7px] btn-glass text-[12px] font-medium inline-flex items-center gap-1 whitespace-nowrap cursor-pointer"
                            >
                              <Eye className="w-3.5 h-3.5 shrink-0" />
                              <span>Chi tiết</span>
                            </button>
                            <button
                              type="button"
                              onClick={() => openEditModal(branch)}
                              className="h-[30px] px-2.5 rounded-[7px] btn-glass text-[12px] font-medium inline-flex items-center gap-1 whitespace-nowrap cursor-pointer"
                            >
                              <Edit3 className="w-3.5 h-3.5 shrink-0" />
                              <span>Sửa</span>
                            </button>
                            <button
                              type="button"
                              onClick={() => setToggleTarget(branch)}
                              className={`h-[30px] px-2.5 rounded-[7px] border text-[12px] font-medium inline-flex items-center gap-1 whitespace-nowrap cursor-pointer ${
                                branch.isActive
                                  ? 'border-[#FECACA] bg-white hover:bg-[#FEF2F2] text-[#DC2626]'
                                  : 'border-[#BBF7D0] bg-white hover:bg-[#F0FDF4] text-[#15803D]'
                              }`}
                            >
                              {branch.isActive ? (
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

      {/* Detail Modal */}
      <ModalDialog
        open={detailBranch !== null}
        title={detailBranch ? `Chi tiết chi nhánh: ${detailBranch.branchName}` : 'Chi tiết chi nhánh'}
        subtitle={detailBranch ? `Mã chi nhánh: ${detailBranch.branchCode}` : undefined}
        onClose={() => setDetailBranch(null)}
        maxWidthClass="max-w-[540px]"
        footer={
          detailBranch && (
            <>
              <button
                type="button"
                onClick={() => setDetailBranch(null)}
                className="h-[36px] px-4 rounded-[8px] btn-glass text-[13px] font-medium cursor-pointer"
              >
                Đóng
              </button>
              <button
                type="button"
                onClick={() => {
                  const target = detailBranch;
                  setDetailBranch(null);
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
        {detailBranch && (
          <div className="space-y-3 text-[13px]">
            {isLoadingDetail && (
              <p className="text-[12px] text-[#2563EB] flex items-center gap-1.5">
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
                Đang đồng bộ chi tiết mới nhất...
              </p>
            )}
            <div className="grid grid-cols-2 gap-3 p-3.5 rounded-[10px] bg-[#FAFAFA] border border-[#E4E4E7]">
              <div>
                <p className="text-[11.5px] text-[#71717A]">Mã chi nhánh</p>
                <p className="font-mono font-semibold text-[#09090B] mt-0.5">
                  {detailBranch.branchCode}
                </p>
              </div>
              <div>
                <p className="text-[11.5px] text-[#71717A]">Trạng thái</p>
                <div className="mt-1">
                  <ActiveStatusBadge isActive={detailBranch.isActive} />
                </div>
              </div>
              <div className="col-span-2">
                <p className="text-[11.5px] text-[#71717A]">Địa chỉ</p>
                <p className="font-medium text-[#09090B] mt-0.5">
                  {detailBranch.address || 'Chưa cập nhật'}
                </p>
              </div>
              <div>
                <p className="text-[11.5px] text-[#71717A]">Số điện thoại</p>
                <p className="font-medium text-[#09090B] mt-0.5">
                  {detailBranch.phone || '—'}
                </p>
              </div>
              <div>
                <p className="text-[11.5px] text-[#71717A]">Quản lý chi nhánh</p>
                <p className="font-medium text-[#09090B] mt-0.5">
                  {detailBranch.managerName ||
                    (detailBranch.managerUserId != null
                      ? staffNameById.get(detailBranch.managerUserId) ??
                        `Nhân viên #${detailBranch.managerUserId}`
                      : 'Chưa gán')}
                </p>
              </div>
              <div>
                <p className="text-[11.5px] text-[#71717A]">Ngày tạo</p>
                <p className="text-[#52525B] mt-0.5">
                  {formatDateTimeVN(detailBranch.createdAt)}
                </p>
              </div>
              <div>
                <p className="text-[11.5px] text-[#71717A]">Cập nhật gần nhất</p>
                <p className="text-[#52525B] mt-0.5">
                  {formatDateTimeVN(detailBranch.updatedAt)}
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
            ? 'Thêm chi nhánh mới'
            : `Cập nhật chi nhánh: ${editingBranch?.branchName ?? ''}`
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
              form="branch-form"
              disabled={isSubmitting}
              className="h-[36px] px-4 rounded-[8px] btn-blue-glow text-[13px] font-semibold inline-flex items-center gap-1.5 disabled:opacity-60 cursor-pointer"
            >
              {isSubmitting && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
              <span>{formMode === 'create' ? 'Tạo chi nhánh' : 'Lưu thay đổi'}</span>
            </button>
          </>
        }
      >
        <form id="branch-form" onSubmit={handleSave} className="space-y-4">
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
                Mã chi nhánh <span className="text-[#DC2626]">*</span>
              </label>
              <input
                type="text"
                value={formState.branchCode}
                onChange={(e) => {
                  setFormState((s) => ({ ...s, branchCode: e.target.value }));
                  setFieldErrors((f) => ({ ...f, branchCode: '' }));
                }}
                placeholder="VD: CN-HN01"
                className="w-full h-[38px] px-3 rounded-[8px] border border-[#E4E4E7] bg-white font-mono text-[13px] uppercase outline-none focus:border-[#18181B]"
              />
              <FieldError message={fieldErrors.branchCode} />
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
                placeholder="024 3999 8888"
                className="w-full h-[38px] px-3 rounded-[8px] border border-[#E4E4E7] bg-white text-[13px] outline-none focus:border-[#18181B]"
              />
              <FieldError message={fieldErrors.phone} />
            </div>
          </div>

          <div>
            <label className="block text-[12.5px] font-semibold text-[#18181B] mb-1">
              Tên chi nhánh <span className="text-[#DC2626]">*</span>
            </label>
            <input
              type="text"
              value={formState.branchName}
              onChange={(e) => {
                setFormState((s) => ({ ...s, branchName: e.target.value }));
                setFieldErrors((f) => ({ ...f, branchName: '' }));
              }}
              placeholder="VD: Chi nhánh Hà Nội - Cầu Giấy"
              className="w-full h-[38px] px-3 rounded-[8px] border border-[#E4E4E7] bg-white text-[13px] outline-none focus:border-[#18181B]"
            />
            <FieldError message={fieldErrors.branchName} />
          </div>

          <div>
            <label className="block text-[12.5px] font-semibold text-[#18181B] mb-1">
              Địa chỉ <span className="text-[#DC2626]">*</span>
            </label>
            <textarea
              rows={2}
              value={formState.address}
              onChange={(e) => {
                setFormState((s) => ({ ...s, address: e.target.value }));
                setFieldErrors((f) => ({ ...f, address: '' }));
              }}
              placeholder="Số nhà, đường, phường/xã, quận/huyện, tỉnh/thành phố"
              className="w-full p-3 rounded-[8px] border border-[#E4E4E7] bg-white text-[13px] outline-none focus:border-[#18181B]"
            />
            <FieldError message={fieldErrors.address} />
          </div>

          {formMode === 'edit' ? (
            <div className="space-y-1.5">
              <label className="block text-[12.5px] font-semibold text-[#18181B]">
                Người quản lý chi nhánh
              </label>
              {staffOptions.length > 0 ? (
                <>
                  <div className="relative">
                    <Search className="w-3.5 h-3.5 text-[#71717A] absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                    <input
                      type="text"
                      value={managerSearch}
                      onChange={(e) => setManagerSearch(e.target.value)}
                      placeholder="Tìm nhanh theo họ tên hoặc username..."
                      className="w-full h-[34px] pl-8 pr-8 rounded-[8px] border border-[#E4E4E7] bg-white text-[12.5px] outline-none focus:border-[#18181B]"
                    />
                    {isSearchingManagers && (
                      <Loader2 className="w-3.5 h-3.5 text-[#71717A] animate-spin absolute right-2.5 top-1/2 -translate-y-1/2" />
                    )}
                  </div>
                  <select
                    value={formState.managerUserId}
                    onChange={(e) =>
                      setFormState((s) => ({ ...s, managerUserId: e.target.value }))
                    }
                    className="w-full h-[38px] px-3 rounded-[8px] border border-[#E4E4E7] bg-white text-[13px] outline-none focus:border-[#18181B]"
                  >
                    <option value="">-- Chưa gán người quản lý --</option>
                    {formState.managerUserId &&
                      !managerSelectOptions.some(
                        (st) => String(st.userId) === formState.managerUserId
                      ) && (
                        <option value={formState.managerUserId}>
                          {staffNameById.get(Number(formState.managerUserId)) ||
                            editingBranch?.managerName ||
                            `Nhân viên #${formState.managerUserId}`}{' '}
                          (hiện tại)
                        </option>
                      )}
                    {managerSelectOptions.map((st) => (
                      <option key={st.userId} value={String(st.userId)}>
                        {st.fullName} (@{st.username}) -{' '}
                        {st.roles.map((r) => ROLE_LABELS[r] ?? r).join(', ')}
                      </option>
                    ))}
                  </select>
                  {managerSearch.trim() && !isSearchingManagers && managerSelectOptions.length === 0 && (
                    <p className="text-[12px] text-[#71717A]">Không tìm thấy nhân viên phù hợp.</p>
                  )}
                </>
              ) : (
                <input
                  type="text"
                  value={formState.managerUserId}
                  onChange={(e) =>
                    setFormState((s) => ({ ...s, managerUserId: e.target.value }))
                  }
                  placeholder="Nhập user_id người quản lý (tùy chọn)"
                  className="w-full h-[38px] px-3 rounded-[8px] border border-[#E4E4E7] bg-white text-[13px] outline-none focus:border-[#18181B]"
                />
              )}
              <FieldError message={fieldErrors.managerUserId} />
            </div>
          ) : (
            <p className="text-[12px] text-[#71717A] p-2.5 rounded-[8px] bg-[#FAFAFA] border border-[#E4E4E7]">
              Sau khi tạo chi nhánh và phân công nhân sự quản lý vào chi nhánh này, bạn có thể bấm <strong>Sửa</strong> để gán người quản lý chi nhánh.
            </p>
          )}

          <label className="flex items-center gap-2.5 text-[13px] text-[#18181B] cursor-pointer pt-1">
            <input
              type="checkbox"
              checked={formState.isActive}
              onChange={(e) =>
                setFormState((s) => ({ ...s, isActive: e.target.checked }))
              }
              className="accent-[#18181B]"
            />
            <span>Chi nhánh đang hoạt động (cho phép nhập hàng và bán hàng)</span>
          </label>
        </form>
      </ModalDialog>

      {/* Confirm Active Toggle */}
      <ConfirmDialog
        open={toggleTarget !== null}
        title={
          toggleTarget?.isActive
            ? 'Xác nhận ngừng hoạt động chi nhánh'
            : 'Xác nhận kích hoạt chi nhánh'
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
                  Chi nhánh <strong>{toggleTarget.branchName}</strong> (
                  <code>{toggleTarget.branchCode}</code>) sẽ chuyển sang trạng thái ngừng hoạt động. Toàn bộ lịch sử tồn kho, nhập hàng và đơn hàng trước đó vẫn được bảo toàn.
                </>
              ) : (
                <>
                  Kích hoạt lại chi nhánh <strong>{toggleTarget.branchName}</strong> (
                  <code>{toggleTarget.branchCode}</code>) để tiếp tục vận hành?
                </>
              )}
            </p>
          )
        }
      />
    </div>
  );
}
