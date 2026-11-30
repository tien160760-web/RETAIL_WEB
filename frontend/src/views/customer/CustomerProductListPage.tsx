'use client';

import { useMemo, useState, type FormEvent } from 'react';
import { Search, SlidersHorizontal } from 'lucide-react';
import { useRouter, useSearchParams } from 'next/navigation';
import { CustomerProductCard } from '../../components/customer/CustomerProductCard';
import { useCustomerCatalog } from '../../hooks/useCustomerCatalog';

export function CustomerProductListPage() {
  const { products, categories, isLoading, isFallback } = useCustomerCatalog();
  const router = useRouter();
  const searchParams = useSearchParams();
  const [search, setSearch] = useState(searchParams.get('q') ?? '');
  const [sort, setSort] = useState('featured');
  const selectedCategory = searchParams.get('category') ?? 'all';

  const filteredProducts = useMemo(() => {
    const query = search.trim().toLocaleLowerCase('vi-VN');
    const result = products.filter((product) => {
      const matchesText = !query || `${product.name} ${product.description} ${product.variants.map((v) => v.sku).join(' ')}`.toLocaleLowerCase('vi-VN').includes(query);
      const matchesCategory = selectedCategory === 'all' || product.categoryId === selectedCategory;
      return matchesText && matchesCategory;
    });

    if (sort === 'price-asc') result.sort((a, b) => a.basePrice - b.basePrice);
    if (sort === 'price-desc') result.sort((a, b) => b.basePrice - a.basePrice);
    if (sort === 'name') result.sort((a, b) => a.name.localeCompare(b.name, 'vi'));
    return result;
  }, [products, search, selectedCategory, sort]);

  function applySearch(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const next = new URLSearchParams(searchParams.toString());
    if (search.trim()) next.set('q', search.trim());
    else next.delete('q');
    const qs = next.toString();
    router.replace(qs ? `/shop/products?${qs}` : '/shop/products');
  }

  function selectCategory(value: string) {
    const next = new URLSearchParams(searchParams.toString());
    if (value === 'all') next.delete('category');
    else next.set('category', value);
    const qs = next.toString();
    router.replace(qs ? `/shop/products?${qs}` : '/shop/products');
  }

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
          <input value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Tìm theo tên hoặc mã SKU..." />
          <button type="submit">Tìm kiếm</button>
        </form>
        <label className="customer-sort-control">
          <SlidersHorizontal size={17} />
          <span>Sắp xếp</span>
          <select value={sort} onChange={(event) => setSort(event.target.value)}>
            <option value="featured">Mặc định</option>
            <option value="price-asc">Giá tăng dần</option>
            <option value="price-desc">Giá giảm dần</option>
            <option value="name">Tên A–Z</option>
          </select>
        </label>
      </div>

      <div className="customer-catalog-layout">
        <aside className="customer-filter-panel">
          <h2>Danh mục</h2>
          <button className={selectedCategory === 'all' ? 'is-active' : ''} onClick={() => selectCategory('all')} type="button">Tất cả sản phẩm</button>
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
            <span>{filteredProducts.length} sản phẩm</span>
            {selectedCategory !== 'all' && <button type="button" onClick={() => selectCategory('all')}>Xóa bộ lọc ×</button>}
          </div>
          {isLoading && filteredProducts.length === 0 ? (
            <div className="customer-loading">Đang tải sản phẩm...</div>
          ) : filteredProducts.length > 0 ? (
            <div className="customer-product-grid">
              {filteredProducts.map((product) => (
                <CustomerProductCard
                  key={product.id}
                  product={product}
                  categoryName={categories.find((category) => category.id === product.categoryId)?.name}
                />
              ))}
            </div>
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
