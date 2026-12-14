'use client';

import { AlertCircle, ArrowRight, BadgeCheck, PackageCheck, RefreshCw, ShieldCheck } from 'lucide-react';
import Link from 'next/link';
import { CustomerProductCard } from '../../components/customer/CustomerProductCard';
import { useCustomerCatalog } from '../../hooks/useCustomerCatalog';

export function CustomerHomePage() {
  const { products, categories, isLoading, productsError, categoriesError, reload } =
    useCustomerCatalog({
      page: 1,
      pageSize: 8,
    });
  const featured = products.slice(0, 8);
  const bannerError = productsError ?? categoriesError;

  return (
    <div className="customer-page customer-home-page">
      <section className="customer-hero">
        <div className="customer-hero-content">
          <span className="customer-eyebrow">BỘ SƯU TẬP MỚI · 2026</span>
          <h1>Phong cách của bạn.<br /><em>Chất riêng của bạn.</em></h1>
          <p>Khám phá những lựa chọn thời trang dễ phối, dễ mặc và phù hợp với nhịp sống mỗi ngày.</p>
          <div className="customer-hero-actions">
            <Link href="/shop/products" className="customer-button customer-button-dark">Khám phá sản phẩm <ArrowRight size={17} /></Link>
            <span className="customer-hero-note"><BadgeCheck size={16} /> Sản phẩm được quản lý theo tồn kho thực tế</span>
          </div>
        </div>
        <div className="customer-hero-art" aria-hidden="true">
          <div className="customer-hero-circle customer-hero-circle-one" />
          <div className="customer-hero-circle customer-hero-circle-two" />
          <div className="customer-hero-card">
            <span>EVERYDAY<br />ESSENTIALS</span>
            <div className="customer-hero-card-shape" />
            <small>NEW SEASON / 01</small>
          </div>
          <div className="customer-hero-sticker">FIND<br />YOUR<br />STYLE</div>
        </div>
      </section>

      <section className="customer-benefits" aria-label="Cam kết mua sắm">
        <div><PackageCheck size={21} /><span><strong>Giao hàng tiện lợi</strong><small>Theo dõi đơn hàng dễ dàng</small></span></div>
        <div><RefreshCw size={21} /><span><strong>Đổi trả linh hoạt</strong><small>Hỗ trợ trong 7 ngày</small></span></div>
        <div><ShieldCheck size={21} /><span><strong>Thông tin minh bạch</strong><small>Giá và biến thể rõ ràng</small></span></div>
      </section>

      {bannerError && featured.length > 0 && (
        <div className="customer-data-notice customer-data-notice-row" role="status">
          <span>{bannerError.message}</span>
          <button type="button" onClick={reload}>
            Thử lại
          </button>
        </div>
      )}

      <section className="customer-section customer-category-section">
        <div className="customer-section-heading">
          <div><span className="customer-eyebrow">CHỌN THEO NHU CẦU</span><h2>Danh mục nổi bật</h2></div>
          <Link href="/shop/products" className="customer-text-link">Tất cả sản phẩm <ArrowRight size={16} /></Link>
        </div>
        <div className="customer-category-grid">
          {categories.slice(0, 4).map((category, index) => (
            <Link
              key={category.id}
              href={`/shop/products?category=${encodeURIComponent(category.id)}`}
              className={`customer-category-tile customer-category-tile-${index + 1}`}
            >
              <span>0{index + 1}</span><strong>{category.name}</strong><small>Khám phá ngay <ArrowRight size={14} /></small>
            </Link>
          ))}
          {categories.length === 0 && (
            <div className="customer-category-empty">Danh mục sản phẩm sẽ được cập nhật tại đây.</div>
          )}
        </div>
      </section>

      <section className="customer-section customer-featured-section">
        <div className="customer-section-heading">
          <div><span className="customer-eyebrow">ĐƯỢC TUYỂN CHỌN</span><h2>Sản phẩm dành cho bạn</h2></div>
          <Link href="/shop/products" className="customer-text-link">Xem toàn bộ <ArrowRight size={16} /></Link>
        </div>
        {isLoading && products.length === 0 ? (
          <div className="customer-loading">Đang tải danh sách sản phẩm...</div>
        ) : productsError && featured.length === 0 ? (
          <div className="customer-error-state" role="alert">
            <AlertCircle size={30} />
            <h3>
              {productsError.status
                ? `Lỗi kết nối API (${productsError.status})`
                : 'Không thể kết nối tới API'}
            </h3>
            <p>{productsError.message}</p>
            <button
              type="button"
              className="customer-button customer-button-dark"
              onClick={reload}
            >
              <RefreshCw size={15} /> Thử lại
            </button>
          </div>
        ) : featured.length > 0 ? (
          <div className="customer-product-grid">
            {featured.map((product) => (
              <CustomerProductCard
                key={product.id}
                product={product}
                categoryName={categories.find((category) => category.id === product.categoryId)?.name}
              />
            ))}
          </div>
        ) : (
          <div className="customer-empty-state">Chưa có sản phẩm đang kinh doanh. Vui lòng quay lại sau.</div>
        )}
      </section>
    </div>
  );
}
