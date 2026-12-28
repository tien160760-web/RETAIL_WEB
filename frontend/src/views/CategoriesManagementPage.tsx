'use client';

import React, { useCallback, useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import {
  CheckCircle2,
  Edit3,
  Eye,
  EyeOff,
  FolderTree,
  Loader2,
  Package,
  Plus,
  RefreshCw,
  Search,
} from 'lucide-react';
import { slugifyVietnamese, useAdminContext } from '../context/AdminContext';
import {
  createAdminCategory,
  listAdminCategories,
  updateAdminCategory,
} from '../services/adminV2Api';
import { AdminCategoryItem, UpdateCategoryInput } from '../types/adminV2';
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

interface CategoryFormState {
  categoryName: string;
  slug: string;
  parentId: string;
  description: string;
  isActive: boolean;
}

const INITIAL_CATEGORY_FORM: CategoryFormState = {
  categoryName: '',
  slug: '',
  parentId: '',
  description: '',
  isActive: true,
};

export function CategoriesManagementPage() {
  const { setProductCategoryFilter, refreshProducts } = useAdminContext();

  const [categories, setCategories] = useState<AdminCategoryItem[]>([]);
  const [searchInput, setSearchInput] = useState('');
  const [statusFilter, setStatusFilter] = useState<'all' | 'active' | 'inactive'>('all');
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(15);

  const [isLoading, setIsLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [toast, setToast] = useState<{
    tone: 'success' | 'error' | 'warning';
    message: string;
  } | null>(null);

  // Create / Edit modal
  const [formMode, setFormMode] = useState<'create' | 'edit' | null>(null);
  const [editingCat, setEditingCat] = useState<AdminCategoryItem | null>(null);
  const [formState, setFormState] = useState<CategoryFormState>(INITIAL_CATEGORY_FORM);
  const [autoSlug, setAutoSlug] = useState(true);
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const [formServerError, setFormServerError] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);

  // Hide / Show confirmation
  const [toggleTarget, setToggleTarget] = useState<AdminCategoryItem | null>(null);
  const [isToggling, setIsToggling] = useState(false);

  const fetchCategories = useCallback(async () => {
    setIsLoading(true);
    setLoadError(null);
    const res = await listAdminCategories();
    if (res.ok) {
      setCategories(res.data);
    } else {
      setCategories([]);
      setLoadError(res.error.message);
    }
    setIsLoading(false);
  }, []);

  useEffect(() => {
    void fetchCategories();
  }, [fetchCategories]);

  const categoryById = useMemo(
    () => new Map(categories.map((c) => [c.categoryId, c])),
    [categories]
  );

  // Collect all descendant IDs of a category to prevent circular parent selection
  const getDescendantIds = useCallback(
    (rootId: number): Set<number> => {
      const blocked = new Set<number>([rootId]);
      let changed = true;
      while (changed) {
        changed = false;
        for (const cat of categories) {
          if (cat.parentId != null && blocked.has(cat.parentId) && !blocked.has(cat.categoryId)) {
            blocked.add(cat.categoryId);
            changed = true;
          }
        }
      }
      return blocked;
    },
    [categories]
  );

  const filteredCategories = useMemo(() => {
    const q = searchInput.trim().toLowerCase();
    return categories.filter((c) => {
      if (statusFilter === 'active' && !c.isActive) return false;
      if (statusFilter === 'inactive' && c.isActive) return false;
      if (!q) return true;
      return (
        c.categoryName.toLowerCase().includes(q) ||
        c.slug.toLowerCase().includes(q) ||
        c.description.toLowerCase().includes(q)
      );
    });
  }, [categories, searchInput, statusFilter]);

  const paginatedCategories = useMemo(() => {
    const start = (page - 1) * pageSize;
    return filteredCategories.slice(start, start + pageSize);
  }, [filteredCategories, page, pageSize]);

  useEffect(() => {
    const maxPage = Math.max(1, Math.ceil(filteredCategories.length / pageSize));
    if (page > maxPage) {
      setPage(maxPage);
    }
  }, [filteredCategories.length, page, pageSize]);

  const openCreateModal = () => {
    setFormMode('create');
    setEditingCat(null);
    setFormState(INITIAL_CATEGORY_FORM);
    setAutoSlug(true);
    setFieldErrors({});
    setFormServerError(null);
  };

  const openEditModal = (cat: AdminCategoryItem) => {
    setFormMode('edit');
    setEditingCat(cat);
    setFormState({
      categoryName: cat.categoryName,
      slug: cat.slug,
      parentId: cat.parentId != null ? String(cat.parentId) : '',
      description: cat.description,
      isActive: cat.isActive,
    });
    setAutoSlug(false);
    setFieldErrors({});
    setFormServerError(null);
  };

  const validateForm = (): boolean => {
    const errors: Record<string, string> = {};
    const name = formState.categoryName.trim();
    const slug = formState.slug.trim().toLowerCase();

    if (!name) {
      errors.categoryName = 'Vui lòng nhập tên danh mục.';
    } else if (name.length > 150) {
      errors.categoryName = 'Tên danh mục không được vượt quá 150 ký tự.';
    }

    if (!slug) {
      errors.slug = 'Vui lòng nhập đường dẫn slug.';
    } else if (!/^[a-z0-9]+(-[a-z0-9]+)*$/.test(slug)) {
      errors.slug = 'Slug chỉ gồm chữ thường không dấu, số và dấu gạch ngang (vd: ao-thun-nam).';
    }

    setFieldErrors(errors);
    return Object.keys(errors).length === 0;
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isSubmitting) return;
    setFormServerError(null);
    if (!validateForm()) return;

    const cleanName = formState.categoryName.trim();
    const cleanSlug = formState.slug.trim().toLowerCase();
    const nextParentId = formState.parentId ? Number(formState.parentId) : null;
    const nextDesc = formState.description.trim() || null;

    let res = null;
    if (formMode === 'create') {
      setIsSubmitting(true);
      res = await createAdminCategory({
        category_name: cleanName,
        slug: cleanSlug,
        parent_id: nextParentId,
        description: nextDesc,
        is_active: formState.isActive,
      });
      setIsSubmitting(false);
    } else if (editingCat) {
      const patchPayload: UpdateCategoryInput = {};
      if (cleanName !== editingCat.categoryName) patchPayload.category_name = cleanName;
      if (cleanSlug !== editingCat.slug) patchPayload.slug = cleanSlug;
      if (nextParentId !== editingCat.parentId) patchPayload.parent_id = nextParentId;
      const prevDesc = editingCat.description.trim() || null;
      if (nextDesc !== prevDesc) patchPayload.description = nextDesc;
      if (formState.isActive !== editingCat.isActive) patchPayload.is_active = formState.isActive;

      if (Object.keys(patchPayload).length === 0) {
        setFormServerError('Chưa có thông tin nào thay đổi để cập nhật.');
        return;
      }
      setIsSubmitting(true);
      res = await updateAdminCategory(editingCat.categoryId, patchPayload);
      setIsSubmitting(false);
    }

    if (!res) return;
    if (!res.ok) {
      setFormServerError(res.error.message);
      const lower = `${res.error.code} ${res.error.message}`.toLowerCase();
      if (lower.includes('slug')) {
        setFieldErrors((f) => ({ ...f, slug: 'Slug danh mục đã tồn tại.' }));
      }
      if (lower.includes('name') || lower.includes('tên danh mục')) {
        setFieldErrors((f) => ({ ...f, categoryName: 'Tên danh mục đã tồn tại.' }));
      }
      return;
    }

    setFormMode(null);
    setToast({
      tone: 'success',
      message:
        formMode === 'create'
          ? `Đã thêm danh mục "${res.data.categoryName}".`
          : `Đã cập nhật danh mục "${res.data.categoryName}".`,
    });
    void fetchCategories();
    void refreshProducts();
  };

  const handleConfirmToggle = async () => {
    if (!toggleTarget || isToggling) return;
    setIsToggling(true);
    const nextActive = !toggleTarget.isActive;
    const res = await updateAdminCategory(toggleTarget.categoryId, {
      is_active: nextActive,
    });
    setIsToggling(false);

    if (!res.ok) {
      setToast({ tone: 'error', message: res.error.message });
      setToggleTarget(null);
      return;
    }

    setToast({
      tone: 'success',
      message: nextActive
        ? `Đã hiển thị lại danh mục "${toggleTarget.categoryName}".`
        : `Đã ẩn danh mục "${toggleTarget.categoryName}" khỏi gian hàng công khai.`,
    });
    setToggleTarget(null);
    void fetchCategories();
    void refreshProducts();
  };

  const parentCandidates = useMemo(() => {
    if (!editingCat) return categories;
    const blocked = getDescendantIds(editingCat.categoryId);
    return categories.filter((c) => !blocked.has(c.categoryId));
  }, [categories, editingCat, getDescendantIds]);

  const activeCount = categories.filter((c) => c.isActive).length;
  const rootCount = categories.filter((c) => c.parentId == null).length;
  const hasFilters = Boolean(searchInput.trim()) || statusFilter !== 'all';

  return (
    <div className="space-y-5">
      <PageHeader
        title="Quản lý Danh mục Sản phẩm"
        description="Quản lý danh mục sản phẩm, danh mục cha con và trạng thái hiển thị."
        actions={
          <>
            <button
              type="button"
              onClick={() => void fetchCategories()}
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
              <span>Thêm danh mục</span>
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
          label="Tổng danh mục"
          value={categories.length}
          hint={`${rootCount} danh mục gốc`}
          icon={<FolderTree className="w-4 h-4" />}
          tone="blue"
        />
        <StatCard
          label="Đang hiển thị"
          value={activeCount}
          hint="Hiển thị trên cửa hàng khách"
          icon={<CheckCircle2 className="w-4 h-4" />}
          tone="green"
        />
        <StatCard
          label="Đang tạm ẩn"
          value={Math.max(0, categories.length - activeCount)}
          hint="Chỉ hiển thị trong quản trị"
          icon={<EyeOff className="w-4 h-4" />}
          tone="neutral"
        />
      </div>

      {/* Filter bar */}
      <div className="polaris-card p-3.5 flex flex-col sm:flex-row sm:items-center gap-2.5">
        <div className="relative flex-1 min-w-0">
          <Search className="w-4 h-4 text-[#71717A] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input
            type="text"
            value={searchInput}
            maxLength={150}
            onChange={(e) => {
              setSearchInput(e.target.value);
              setPage(1);
            }}
            placeholder="Tìm theo tên danh mục, slug hoặc mô tả..."
            className="w-full h-[36px] pl-9 pr-3 rounded-[8px] border border-[#E4E4E7] bg-white text-[13px] outline-none focus:border-[#18181B]"
          />
        </div>

        <div className="flex items-center gap-2">
          <select
            value={statusFilter}
            onChange={(e) => {
              setStatusFilter(e.target.value as 'all' | 'active' | 'inactive');
              setPage(1);
            }}
            aria-label="Lọc trạng thái danh mục"
            className="h-[36px] px-3 rounded-[8px] border border-[#E4E4E7] bg-white text-[13px] text-[#18181B] outline-none focus:border-[#18181B]"
          >
            <option value="all">Mọi trạng thái</option>
            <option value="active">Đang hiển thị</option>
            <option value="inactive">Đang tạm ẩn</option>
          </select>

          {hasFilters && (
            <button
              type="button"
              onClick={() => {
                setSearchInput('');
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

      {/* Categories Table */}
      <div className="polaris-card overflow-hidden">
        {isLoading ? (
          <StatePanel
            kind="loading"
            title="Đang tải danh sách danh mục..."
            description="Vui lòng chờ trong giây lát."
          />
        ) : loadError ? (
          <StatePanel
            kind="error"
            title="Không thể tải danh sách danh mục"
            description={loadError}
            onRetry={() => void fetchCategories()}
          />
        ) : paginatedCategories.length === 0 ? (
          <StatePanel
            kind="empty"
            title={
              hasFilters
                ? 'Không tìm thấy danh mục phù hợp'
                : 'Chưa có danh mục sản phẩm nào'
            }
            description={
              hasFilters
                ? 'Thử thay đổi từ khóa tìm kiếm hoặc bộ lọc trạng thái.'
                : 'Thêm danh mục đầu tiên để phân loại sản phẩm.'
            }
          />
        ) : (
          <>
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="border-b border-[#E4E4E7] bg-[#FAFAFA] text-[11.5px] font-semibold uppercase tracking-[0.04em] text-[#71717A]">
                    <th className="px-4 py-3">Danh mục</th>
                    <th className="px-4 py-3">Slug</th>
                    <th className="px-4 py-3">Danh mục cha</th>
                    <th className="px-4 py-3">Trạng thái</th>
                    <th className="px-4 py-3 text-right">Thao tác</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#E4E4E7] text-[13px]">
                  {paginatedCategories.map((cat) => {
                    const parent =
                      cat.parentId != null ? categoryById.get(cat.parentId) : null;
                    return (
                      <tr
                        key={cat.categoryId}
                        className="hover:bg-[#FAFAFA]/80 transition-colors"
                      >
                        <td className="px-4 py-3.5">
                          <div className="flex items-center gap-2">
                            <span className="font-semibold text-[#09090B]">
                              {cat.categoryName}
                            </span>
                            <span className="text-[11px] font-mono text-[#71717A]">
                              #{cat.categoryId}
                            </span>
                          </div>
                          {cat.description && (
                            <p className="text-[12px] text-[#71717A] mt-0.5 line-clamp-1">
                              {cat.description}
                            </p>
                          )}
                        </td>
                        <td className="px-4 py-3.5 font-mono text-[12px] text-[#52525B]">
                          {cat.slug}
                        </td>
                        <td className="px-4 py-3.5">
                          {parent ? (
                            <span className="px-2 py-0.5 rounded-[6px] bg-[#F4F4F5] border border-[#E4E4E7] text-[12px] text-[#18181B]">
                              {parent.categoryName}
                            </span>
                          ) : (
                            <span className="text-[12px] text-[#71717A]">
                              Danh mục gốc
                            </span>
                          )}
                        </td>
                        <td className="px-4 py-3.5">
                          <ActiveStatusBadge
                            isActive={cat.isActive}
                            activeLabel="Đang hiển thị"
                            inactiveLabel="Đang tạm ẩn"
                          />
                          {cat.createdAt && (
                            <p className="text-[11px] text-[#71717A] mt-1">
                              {formatDateTimeVN(cat.createdAt)}
                            </p>
                          )}
                        </td>
                        <td className="px-4 py-3.5">
                          <div className="flex items-center justify-end gap-1.5">
                            <Link
                              href="/products"
                              onClick={() =>
                                setProductCategoryFilter(String(cat.categoryId))
                              }
                              className="h-[30px] px-2.5 rounded-[7px] btn-glass text-[12px] font-medium inline-flex items-center gap-1"
                            >
                              <Package className="w-3.5 h-3.5" />
                              <span>
                                Sản phẩm
                                {cat.productCount != null ? ` (${cat.productCount})` : ''}
                              </span>
                            </Link>
                            <button
                              type="button"
                              onClick={() => openEditModal(cat)}
                              className="h-[30px] px-2.5 rounded-[7px] btn-glass text-[12px] font-medium inline-flex items-center gap-1 cursor-pointer"
                            >
                              <Edit3 className="w-3.5 h-3.5" />
                              <span>Sửa</span>
                            </button>
                            <button
                              type="button"
                              onClick={() => setToggleTarget(cat)}
                              className={`h-[30px] px-2.5 rounded-[7px] border text-[12px] font-medium inline-flex items-center gap-1 cursor-pointer ${
                                cat.isActive
                                  ? 'border-[#FECACA] bg-white hover:bg-[#FEF2F2] text-[#DC2626]'
                                  : 'border-[#BBF7D0] bg-white hover:bg-[#F0FDF4] text-[#15803D]'
                              }`}
                            >
                              {cat.isActive ? (
                                <>
                                  <EyeOff className="w-3.5 h-3.5" />
                                  <span>Ẩn</span>
                                </>
                              ) : (
                                <>
                                  <Eye className="w-3.5 h-3.5" />
                                  <span>Hiện</span>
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
              total={filteredCategories.length}
              onPageChange={setPage}
              onPageSizeChange={(size) => {
                setPageSize(size);
                setPage(1);
              }}
            />
          </>
        )}
      </div>

      {/* Create / Edit Modal */}
      <ModalDialog
        open={formMode !== null}
        title={
          formMode === 'create'
            ? 'Thêm danh mục sản phẩm mới'
            : `Chỉnh sửa danh mục: ${editingCat?.categoryName ?? ''}`
        }
        subtitle="Tên danh mục và slug là duy nhất trong toàn hệ thống."
        onClose={() => !isSubmitting && setFormMode(null)}
        maxWidthClass="max-w-[540px]"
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
              form="category-form"
              disabled={isSubmitting}
              className="h-[36px] px-4 rounded-[8px] btn-blue-glow text-[13px] font-semibold inline-flex items-center gap-1.5 disabled:opacity-60 cursor-pointer"
            >
              {isSubmitting && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
              <span>{formMode === 'create' ? 'Tạo danh mục' : 'Lưu thay đổi'}</span>
            </button>
          </>
        }
      >
        <form id="category-form" onSubmit={handleSave} className="space-y-4">
          {formServerError && (
            <ToastBanner
              tone="error"
              message={formServerError}
              onDismiss={() => setFormServerError(null)}
            />
          )}

          <div>
            <label className="block text-[12.5px] font-semibold text-[#18181B] mb-1">
              Tên danh mục <span className="text-[#DC2626]">*</span>
            </label>
            <input
              type="text"
              maxLength={150}
              value={formState.categoryName}
              onChange={(e) => {
                const nextName = e.target.value;
                setFormState((s) => ({
                  ...s,
                  categoryName: nextName,
                  slug: autoSlug ? slugifyVietnamese(nextName) : s.slug,
                }));
                setFieldErrors((f) => ({ ...f, categoryName: '', slug: '' }));
              }}
              placeholder="VD: Áo thun nam"
              className="w-full h-[38px] px-3 rounded-[8px] border border-[#E4E4E7] bg-white text-[13px] outline-none focus:border-[#18181B]"
            />
            <FieldError message={fieldErrors.categoryName} />
          </div>

          <div>
            <label className="block text-[12.5px] font-semibold text-[#18181B] mb-1">
              Đường dẫn tĩnh (Slug) <span className="text-[#DC2626]">*</span>
            </label>
            <input
              type="text"
              maxLength={180}
              value={formState.slug}
              onChange={(e) => {
                setAutoSlug(false);
                setFormState((s) => ({ ...s, slug: e.target.value }));
                setFieldErrors((f) => ({ ...f, slug: '' }));
              }}
              placeholder="ao-thun-nam"
              className="w-full h-[38px] px-3 rounded-[8px] border border-[#E4E4E7] bg-white font-mono text-[13px] outline-none focus:border-[#18181B]"
            />
            <FieldError message={fieldErrors.slug} />
          </div>

          <div>
            <label className="block text-[12.5px] font-semibold text-[#18181B] mb-1">
              Danh mục cha
            </label>
            <select
              value={formState.parentId}
              onChange={(e) =>
                setFormState((s) => ({ ...s, parentId: e.target.value }))
              }
              className="w-full h-[38px] px-3 rounded-[8px] border border-[#E4E4E7] bg-white text-[13px] outline-none focus:border-[#18181B]"
            >
              <option value="">-- Không có (Danh mục gốc) --</option>
              {parentCandidates.map((c) => (
                <option key={c.categoryId} value={String(c.categoryId)}>
                  {c.categoryName} ({c.slug})
                </option>
              ))}
            </select>
          </div>

          <div>
            <label className="block text-[12.5px] font-semibold text-[#18181B] mb-1">
              Mô tả danh mục
            </label>
            <textarea
              rows={2}
              value={formState.description}
              onChange={(e) =>
                setFormState((s) => ({ ...s, description: e.target.value }))
              }
              placeholder="Mô tả ngắn về nhóm ngành hàng..."
              className="w-full p-3 rounded-[8px] border border-[#E4E4E7] bg-white text-[13px] outline-none focus:border-[#18181B]"
            />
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
            <span>Hiển thị công khai danh mục trên cửa hàng khách hàng</span>
          </label>
        </form>
      </ModalDialog>

      {/* Confirm Hide/Show */}
      <ConfirmDialog
        open={toggleTarget !== null}
        title={
          toggleTarget?.isActive
            ? 'Xác nhận ẩn danh mục sản phẩm'
            : 'Xác nhận hiển thị lại danh mục'
        }
        confirmLabel={toggleTarget?.isActive ? 'Ẩn danh mục' : 'Hiển thị lại'}
        tone={toggleTarget?.isActive ? 'danger' : 'primary'}
        isSubmitting={isToggling}
        onClose={() => setToggleTarget(null)}
        onConfirm={() => void handleConfirmToggle()}
        description={
          toggleTarget && (
            <p>
              {toggleTarget.isActive ? (
                <>
                  Ẩn danh mục <strong>{toggleTarget.categoryName}</strong> khỏi gian hàng công khai? Các sản phẩm thuộc danh mục vẫn được giữ nguyên trong cơ sở dữ liệu.
                </>
              ) : (
                <>
                  Hiển thị lại danh mục <strong>{toggleTarget.categoryName}</strong> trên gian hàng công khai?
                </>
              )}
            </p>
          )
        }
      />
    </div>
  );
}
