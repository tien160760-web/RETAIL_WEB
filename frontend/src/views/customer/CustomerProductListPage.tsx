'use client';

import { useEffect, useMemo, useState, type FormEvent } from 'react';
import { ChevronLeft, ChevronRight, Search, SlidersHorizontal } from 'lucide-react';
import { useRouter, useSearchParams } from 'next/navigation';
import { CustomerProductCard } from '../../components/customer/CustomerProductCard';
import { useCustomerCatalog } from '../../hooks/useCustomerCatalog';
import {
  CUSTOMER_DEFAULT_PAGE_SIZE,
  CUSTOMER_SEARCH_MAX_LENGTH,
  type CustomerProductSort,
  normalizeCustomerProductSort,
} from '../../services/customerCatalog';

function parsePositivePage(value: string | null): number {
  if (!value) return 1;
  const parsed = Number(value);
  return Number.isInteger(parsed) && parsed >= 1 ? parsed : 1;
}

function getPaginationItems(currentPage: number, totalPages: number): Array<number | 'ellipsis'> {
  if (totalPages <= 7) {
    return Array.from({ length: totalPages }, (_, index) => index + 1);
  }

  const items: Array<number | 'ellipsis'> = [1];
  const start = Math.max(2, currentPage - 1);
  const end = Math.min(totalPages - 1, currentPage + 1);

  if (start > 2) {
    items.push('ellipsis');
  }

  for (let pageNumber = start; pageNumber <= end; pageNumber += 1) {
    items.push(pageNumber);
  }

  if (end < totalPages - 1) {
    items.push('ellipsis');
  }

  items.push(totalPages);
  return items;
}

export function CustomerProductListPage() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const urlQuery = searchParams.get('q') ?? '';
  const selectedCategory = searchParams.get('category') ?? 'all';
  const selectedSort = normalizeCustomerProductSort(searchParams.get('sort'));
  const currentPage = parsePositivePage(searchParams.get('page'));

  const [search, setSearch] = useState(urlQuery);

  useEffect(() => {
    setSearch(urlQuery);
  }, [urlQuery]);

  const {
    products,
    categories,
    page,
    pageSize,
    total,
    totalPages,
    isLoading,
    isFallback,
  } = useCustomerCatalog({
    page: currentPage,
    pageSize: CUSTOMER_DEFAULT_PAGE_SIZE,
    categoryId: selectedCategory === 'all' ? null : selectedCategory,
    searchQuery: urlQuery,
    sort: selectedSort,
  });

  // Nếu người dùng đang ở trang vượt quá tổng số trang thực tế (ví dụ sản phẩm vừa bị ẩn hoặc gõ URL sai),
  // tự động chuyển về trang cuối hợp lệ.
  useEffect(() => {
    if (!isLoading && total > 0 && currentPage > totalPages) {
      const next = new URLSearchParams(searchParams.toString());
      if (totalPages <= 1) next.delete('page');
      else next.set('page', String(totalPages));
      const qs = next.toString();
      router.replace(qs ? `/shop/products?${qs}` : '/shop/products');
    }
  }, [currentPage, isLoading, router, searchParams, total, totalPages]);

  function navigateWithParams(
    updater: (params: URLSearchParams) => void,
    mode: 'push' | 'replace' = 'replace'
  ) {
    const next = new URLSearchParams(searchParams.toString());
    updater(next);
    const qs = next.toString();
    const target = qs ? `/shop/products?${qs}` : '/shop/products';
    if (mode === 'push') {
      router.push(target);
    } else {
      router.replace(target);
    }
  }

  function applySearch(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const trimmed = search.trim().slice(0, CUSTOMER_SEARCH_MAX_LENGTH);
    navigateWithParams((next) => {
      if (trimmed) next.set('q', trimmed);
      else next.delete('q');
      next.delete('page');
    });
  }

  function selectCategory(value: string) {
    navigateWithParams((next) => {
      if (value === 'all') next.delete('category');
      else next.set('category', value);
      next.delete('page');
    });
  }

  function selectSort(value: CustomerProductSort) {
    navigateWithParams((next) => {
      if (value === 'newest') next.delete('sort');
      else next.set('sort', value);
      next.delete('page');
    });
  }

  function clearFilters() {
    setSearch('');
    router.replace('/shop/products');
  }

  function goToPage(nextPage: number) {
    const clamped = Math.min(Math.max(1, nextPage), totalPages);
    if (clamped === currentPage) return;

    navigateWithParams(
      (next) => {
        if (clamped <= 1) next.delete('page');
        else next.set('page', String(clamped));
      },
      'push'
    );

    if (typeof window !== 'undefined') {
      window.scrollTo({ top: 0, behavior: 'smooth' });
    }
  }

  const paginationItems = useMemo(
    () => getPaginationItems(page, totalPages),
    [page, totalPages]
  );

  const rangeStart = total > 0 && products.length > 0 ? (page - 1) * pageSize + 1 : 0;
  const rangeEnd = total > 0 && products.length > 0
    ? Math.min(total, rangeStart + products.length - 1)
    : 0;
  const hasActiveFilters =
    selectedCategory !== 'all' ||
    Boolean(urlQuery.trim()) ||
    selectedSort !== 'newest';

  return (
    <div className="customer-page customer-list-page">
      <div className="customer-page-intro">
        <span className="customer-eyebrow">RETAIL / CỬA HÀNG</span>
        <h1>Tất cả sản phẩm</h1>
        <p>Tìm kiếm sản phẩm phù hợp với phong cách và nhu cầu của bạn.</p>
      </div>

      {isFallback && (
        <div className="customer-data-notice" role="status">
          Không thể tải dữ liệu từ Backend. Hãy kiểm tra kết nối API và thử lại.
        </div>
      )}

      <div className="customer-catalog-toolbar">
        <form className="customer-catalog-search" onSubmit={applySearch}>
          <Search size={18} />
          <input
            value={search}
            maxLength={CUSTOMER_SEARCH_MAX_LENGTH}
            onChange={(event) => setSearch(event.target.value)}
            placeholder="Tìm theo tên hoặc mã SKU..."
          />
          <button type="submit">Tìm kiếm</button>
        </form>
        <label className="customer-sort-control">
          <SlidersHorizontal size={17} />
          <span>Sắp xếp</span>
          <select
            value={selectedSort}
            onChange={(event) =>
              selectSort(normalizeCustomerProductSort(event.target.value))
            }
          >
            <option value="newest">Mới nhất</option>
            <option value="price_asc">Giá tăng dần</option>
            <option value="price_desc">Giá giảm dần</option>
          </select>
        </label>
      </div>

      <div className="customer-catalog-layout">
        <aside className="customer-filter-panel">
          <h2>Danh mục</h2>
          <button
            className={selectedCategory === 'all' ? 'is-active' : ''}
            onClick={() => selectCategory('all')}
            type="button"
          >
            Tất cả sản phẩm
          </button>
          {categories.map((category) => (
            <button
              key={category.id}
              className={selectedCategory === category.id ? 'is-active' : ''}
              onClick={() => selectCategory(category.id)}
              type="button"
            >
              {category.name}
            </button>
          ))}
        </aside>

        <section className="customer-catalog-results" aria-live="polite">
          <div className="customer-results-heading">
            <span>
              {total > 0 && rangeStart > 0
                ? `Hiển thị ${rangeStart}–${rangeEnd} / ${total} sản phẩm · Trang ${page}/${totalPages}`
                : `${total} sản phẩm`}
            </span>
            {hasActiveFilters && (
              <button type="button" onClick={clearFilters}>
                Xóa bộ lọc ×
              </button>
            )}
          </div>

          {isLoading ? (
            <div className="customer-loading">Đang tải sản phẩm...</div>
          ) : products.length > 0 ? (
            <>
              <div className="customer-product-grid">
                {products.map((product) => (
                  <CustomerProductCard
                    key={product.id}
                    product={product}
                    categoryName={
                      categories.find((category) => category.id === product.categoryId)?.name
                    }
                  />
                ))}
              </div>

              {totalPages > 1 && (
                <nav className="customer-pagination" aria-label="Phân trang sản phẩm">
                  <button
                    type="button"
                    className="customer-pagination-nav"
                    disabled={page <= 1}
                    onClick={() => goToPage(page - 1)}
                  >
                    <ChevronLeft size={16} />
                    <span>Trang trước</span>
                  </button>

                  <div className="customer-pagination-pages">
                    {paginationItems.map((item, index) =>
                      item === 'ellipsis' ? (
                        <span
                          key={`ellipsis-${index}`}
                          className="customer-pagination-ellipsis"
                          aria-hidden="true"
                        >
                          …
                        </span>
                      ) : (
                        <button
                          key={item}
                          type="button"
                          className={`customer-pagination-page${item === page ? ' is-active' : ''}`}
                          aria-current={item === page ? 'page' : undefined}
                          onClick={() => goToPage(item)}
                        >
                          {item}
                        </button>
                      )
                    )}
                  </div>

                  <button
                    type="button"
                    className="customer-pagination-nav"
                    disabled={page >= totalPages}
                    onClick={() => goToPage(page + 1)}
                  >
                    <span>Trang sau</span>
                    <ChevronRight size={16} />
                  </button>
                </nav>
              )}
            </>
          ) : (
            <div className="customer-empty-state">
              Không tìm thấy sản phẩm phù hợp. Hãy thử từ khóa hoặc danh mục khác.
            </div>
          )}
        </section>
      </div>
    </div>
  );
}
