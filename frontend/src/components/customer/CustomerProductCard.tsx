'use client';

import { ArrowUpRight, Package } from 'lucide-react';
import Link from 'next/link';
import type { CatalogProduct } from '../../types/dashboard';

function formatVnd(value: number) {
  return new Intl.NumberFormat('vi-VN', {
    style: 'currency',
    currency: 'VND',
    maximumFractionDigits: 0,
  }).format(value || 0);
}

type CustomerProductCardProps = {
  product: CatalogProduct;
  categoryName?: string;
};

export function CustomerProductCard({ product, categoryName }: CustomerProductCardProps) {
  const hasDisplayPrice =
    typeof product.displayPrice === 'number' &&
    Number.isFinite(product.displayPrice);

  return (
    <article className="customer-product-card">
      <Link href={`/shop/products/${encodeURIComponent(product.id)}`} className="customer-product-image-link">
        {product.imageUrl ? (
          <img className="customer-product-image" src={product.imageUrl} alt={product.name} loading="lazy" />
        ) : (
          <div className="customer-product-placeholder"><Package size={38} strokeWidth={1.25} /></div>
        )}
      </Link>
      <div className="customer-product-info">
        <span className="customer-product-category">{categoryName || 'Bộ sưu tập'}</span>
        <Link href={`/shop/products/${encodeURIComponent(product.id)}`} className="customer-product-name">
          {product.name}
        </Link>
        <div className="customer-product-bottom">
          {hasDisplayPrice ? (
            <strong>{formatVnd(product.displayPrice!)}</strong>
          ) : (
            <strong className="customer-product-unavailable">Tạm ngừng bán</strong>
          )}
          <Link
            href={`/shop/products/${encodeURIComponent(product.id)}`}
            className="customer-product-open"
            aria-label={`Xem ${product.name}`}
          >
            <ArrowUpRight size={17} />
          </Link>
        </div>
      </div>
    </article>
  );
}
