'use client';

import { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import {
  AlertCircle,
  ChevronLeft,
  ChevronRight,
  MessageSquareText,
  RefreshCw,
  Star,
} from 'lucide-react';
import { CustomerAccountShell } from '../../components/customer/CustomerAccountShell';
import {
  classifyCustomerError,
  fetchCustomerProductById,
  type CustomerErrorInfo,
} from '../../services/customerCatalog';
import { isUnauthorizedError } from '../../services/customerAccount';
import {
  type MyReview,
  fetchMyReviews,
} from '../../services/customerAfterSales';
import { formatDateTimeVi } from '../../services/customerSales';

function parsePositivePage(value: string | null): number {
  if (!value) return 1;
  const parsed = Number(value);
  return Number.isInteger(parsed) && parsed >= 1 ? parsed : 1;
}

function ReviewsContent({
  handleSessionExpired,
}: {
  handleSessionExpired: () => void;
}) {
  const router = useRouter();
  const searchParams = useSearchParams();
  const currentPage = parsePositivePage(searchParams.get('page'));

  const [reviews, setReviews] = useState<MyReview[]>([]);
  const [productNames, setProductNames] = useState<Record<number, string>>({});
  const [page, setPage] = useState(currentPage);
  const [total, setTotal] = useState(0);
  const [totalPages, setTotalPages] = useState(1);
  const [isLoading, setIsLoading] = useState(true);
  const [loadError, setLoadError] = useState<CustomerErrorInfo | null>(null);

  const loadReviews = useCallback(
    async (targetPage: number = currentPage) => {
      setIsLoading(true);
      setLoadError(null);
      try {
        const result = await fetchMyReviews({ page: targetPage, pageSize: 20 });
        if (result.total === 0 && targetPage > 1) {
          router.replace('/customer/reviews');
          if (targetPage === currentPage) return;
        } else if (result.total > 0 && targetPage > result.totalPages) {
          router.replace(
            result.totalPages === 1
              ? '/customer/reviews'
              : `/customer/reviews?page=${result.totalPages}`
          );
          if (targetPage === currentPage) return;
        }
        setReviews(result.items);
        setPage(result.page);
        setTotal(result.total);
        setTotalPages(result.totalPages);

        const uniqueIds = Array.from(new Set(result.items.map((r) => r.product_id)));
        const nameMap: Record<number, string> = {};
        await Promise.all(
          uniqueIds.map(async (pid) => {
            try {
              const p = await fetchCustomerProductById(String(pid));
              if (p) nameMap[pid] = p.name;
            } catch {
              // ignore hidden/deleted products
            }
          })
        );
        setProductNames((prev) => ({ ...prev, ...nameMap }));
      } catch (err: unknown) {
        if (isUnauthorizedError(err)) {
          handleSessionExpired();
          return;
        }
        setLoadError(classifyCustomerError(err));
      } finally {
        setIsLoading(false);
      }
    },
    [currentPage, handleSessionExpired, router]
  );

  useEffect(() => {
    void loadReviews(currentPage);
  }, [currentPage, loadReviews]);

  const goToPage = (nextPage: number) => {
    const clamped = Math.max(1, Math.min(totalPages, nextPage));
    if (clamped === currentPage) return;
    router.replace(clamped <= 1 ? '/customer/reviews' : `/customer/reviews?page=${clamped}`);
  };

  return (
    <div className="customer-account-card">
      <div className="customer-account-card-header">
        <div>
          <span className="customer-eyebrow">CỘNG ĐỒNG SẢN PHẨM</span>
          <h1>Đánh giá của tôi</h1>
          <p>Lịch sử điểm xếp hạng và nhận xét bạn đã gửi cho các sản phẩm đã nhận.</p>
        </div>
        <button
          type="button"
          className="customer-button customer-button-outline"
          disabled={isLoading}
          onClick={() => void loadReviews(currentPage)}
        >
          <RefreshCw size={15} /> Làm mới
        </button>
      </div>

      {isLoading ? (
        <div className="customer-loading">Đang tải đánh giá của bạn...</div>
      ) : loadError ? (
        <div className="customer-error-state" role="alert">
          <AlertCircle size={30} />
          <h3>Không thể tải danh sách đánh giá</h3>
          <p>{loadError.message}</p>
          <button
            type="button"
            className="customer-button customer-button-dark"
            onClick={() => void loadReviews(currentPage)}
          >
            <RefreshCw size={15} /> Thử lại
          </button>
        </div>
      ) : total === 0 ? (
        <div className="customer-empty-state">
          <MessageSquareText size={32} strokeWidth={1.5} />
          <h3>Bạn chưa gửi đánh giá nào</h3>
          <p>Sau khi đơn hàng được giao thành công, bạn có thể vào chi tiết đơn để đánh giá từng sản phẩm.</p>
          <Link href="/customer/orders" className="customer-button customer-button-dark">
            Xem đơn hàng của tôi
          </Link>
        </div>
      ) : (
        <>
          <div className="customer-results-heading">
            <span>Tổng cộng {total} đánh giá</span>
          </div>
          <div className="customer-review-list">
            {reviews.map((review) => (
              <article key={review.review_id} className="customer-review-card">
                <div className="customer-review-card-top">
                  <div>
                    <Link
                      href={`/shop/products/${review.product_id}`}
                      style={{ fontWeight: 750, fontSize: 14, color: '#1b2a1d' }}
                    >
                      {productNames[review.product_id] ?? `Sản phẩm #${review.product_id}`}
                    </Link>
                    <div className="customer-stars" style={{ display: 'flex', marginTop: 4 }}>
                      {[1, 2, 3, 4, 5].map((star) => (
                        <Star
                          key={star}
                          size={15}
                          fill={star <= review.rating ? '#d29112' : 'none'}
                          color={star <= review.rating ? '#d29112' : '#cbd2c8'}
                        />
                      ))}
                    </div>
                  </div>
                  <small style={{ color: '#7a8477', fontSize: 12 }}>
                    {formatDateTimeVi(review.created_at)}
                  </small>
                </div>
                <p>{review.comment || 'Không có nhận xét.'}</p>
              </article>
            ))}
          </div>

          {totalPages > 1 && (
            <nav className="customer-pagination" aria-label="Phân trang đánh giá của tôi">
              <button
                type="button"
                className="customer-pagination-nav"
                disabled={page <= 1 || isLoading}
                onClick={() => goToPage(page - 1)}
              >
                <ChevronLeft size={16} />
                <span>Trang trước</span>
              </button>
              <span style={{ fontSize: 12, color: '#566254' }}>
                Trang {page}/{totalPages}
              </span>
              <button
                type="button"
                className="customer-pagination-nav"
                disabled={page >= totalPages || isLoading}
                onClick={() => goToPage(page + 1)}
              >
                <span>Trang sau</span>
                <ChevronRight size={16} />
              </button>
            </nav>
          )}
        </>
      )}
    </div>
  );
}

export function CustomerReviewsPage() {
  return (
    <CustomerAccountShell requireCustomerOnly>
      {({ handleSessionExpired }) => (
        <ReviewsContent handleSessionExpired={handleSessionExpired} />
      )}
    </CustomerAccountShell>
  );
}
