'use client';

import { useCallback, useEffect, useRef, useState, type FormEvent } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import {
  AlertCircle,
  CheckCircle2,
  CreditCard,
  MapPin,
  Plus,
  RefreshCw,
  ShieldAlert,
  Store,
  Tag,
  Wallet,
  X,
} from 'lucide-react';
import { useAdminContext } from '../../context/AdminContext';
import { classifyCustomerError, type CustomerErrorInfo } from '../../services/customerCatalog';
import {
  type CustomerAddress,
  type CustomerAddressPayload,
  createCustomerAddress,
  formatFullAddress,
  isUnauthorizedError,
  validateCustomerAddress,
} from '../../services/customerAccount';
import {
  type AvailableCoupon,
  type CartResponse,
  type CheckoutPayload,
  type CheckoutPreview,
  type OrderDetail,
  type PaymentCallbackStatus,
  type PaymentMethod,
  type PaymentRecord,
  type ServingBranch,
  ORDER_STATUS_META,
  PAYMENT_ATTEMPT_STATUS_META,
  createOrder,
  fetchAllCustomerAddresses,
  fetchAvailableCoupons,
  fetchCart,
  fetchServingBranches,
  formatDateTimeVi,
  formatVnd,
  generateUuidV4,
  getPaymentDisplayLabel,
  getStatusMeta,
  notifyCartUpdated,
  previewCheckout,
  startOnlinePayment,
  submitPaymentCallback,
  validateCoupon,
} from '../../services/customerSales';

const EMPTY_ADDRESS_FORM: CustomerAddressPayload = {
  recipientName: '',
  recipientPhone: '',
  addressLine: '',
  ward: '',
  district: '',
  city: '',
  isDefault: false,
};

export function CustomerCheckoutPage() {
  const router = useRouter();
  const { currentUser, isAuthChecking, logout } = useAdminContext();
  const currentUserId = currentUser?.id ?? null;
  const isCustomer = currentUser?.role === 'CUSTOMER';

  const [cart, setCart] = useState<CartResponse | null>(null);
  const [branches, setBranches] = useState<ServingBranch[]>([]);
  const [addresses, setAddresses] = useState<CustomerAddress[]>([]);
  const [coupons, setCoupons] = useState<AvailableCoupon[]>([]);
  const [isLoadingInit, setIsLoadingInit] = useState(true);
  const [initError, setInitError] = useState<CustomerErrorInfo | null>(null);

  const [selectedBranchId, setSelectedBranchId] = useState<number | null>(null);
  const [selectedAddressId, setSelectedAddressId] = useState<number | null>(null);
  const [paymentMethod, setPaymentMethod] = useState<PaymentMethod>('COD');

  // Coupon state
  const [couponInput, setCouponInput] = useState('');
  const [appliedCouponCode, setAppliedCouponCode] = useState<string | null>(null);
  const [couponValidating, setCouponValidating] = useState(false);
  const [couponError, setCouponError] = useState('');
  const [couponMessage, setCouponMessage] = useState('');

  // Preview state
  const [preview, setPreview] = useState<CheckoutPreview | null>(null);
  const [previewLoading, setPreviewLoading] = useState(false);
  const [previewError, setPreviewError] = useState('');
  const [priceChangedAckNeeded, setPriceChangedAckNeeded] = useState(false);
  const baselineSubtotalRef = useRef<string | null>(null);
  const previewReqIdRef = useRef(0);

  // Order submission state
  const [submitError, setSubmitError] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);
  const submitLockRef = useRef(false);
  const idempotencyRef = useRef<{ signature: string; key: string } | null>(null);

  // Post-order state
  const [createdOrder, setCreatedOrder] = useState<OrderDetail | null>(null);
  const [activePayment, setActivePayment] = useState<PaymentRecord | null>(null);
  const [paymentBusy, setPaymentBusy] = useState(false);
  const [paymentMessage, setPaymentMessage] = useState('');
  const [paymentError, setPaymentError] = useState('');

  // Inline create address modal
  const [isAddressModalOpen, setIsAddressModalOpen] = useState(false);
  const [addressForm, setAddressForm] = useState<CustomerAddressPayload>(EMPTY_ADDRESS_FORM);
  const [addressFieldErrors, setAddressFieldErrors] = useState<Record<string, string>>({});
  const [addressFormError, setAddressFormError] = useState('');
  const [savingAddress, setSavingAddress] = useState(false);

  const logoutRef = useRef(logout);
  useEffect(() => {
    logoutRef.current = logout;
  }, [logout]);

  useEffect(() => {
    if (!isAuthChecking && !currentUser) {
      router.replace('/customer/login?from=%2Fshop%2Fcheckout');
    }
  }, [currentUser, isAuthChecking, router]);

  const handleSessionExpired = useCallback(() => {
    notifyCartUpdated(0);
    logoutRef.current();
    router.replace('/customer/login?expired=1&from=%2Fshop%2Fcheckout');
  }, [router]);

  const loadInitialData = useCallback(async () => {
    if (!currentUserId || !isCustomer) return;
    setIsLoadingInit(true);
    setInitError(null);
    setSubmitError('');
    try {
      const [cartData, branchList, addressList, couponPage] = await Promise.all([
        fetchCart(),
        fetchServingBranches(),
        fetchAllCustomerAddresses(),
        fetchAvailableCoupons({ page: 1, pageSize: 50 }).catch(() => ({
          items: [],
          page: 1,
          page_size: 50,
          total: 0,
        })),
      ]);

      setCart(cartData);
      baselineSubtotalRef.current = cartData.subtotal_amount;
      setBranches(branchList);
      setAddresses(addressList);
      setCoupons(couponPage.items ?? []);

      if (branchList.length > 0) {
        setSelectedBranchId((prev) =>
          prev && branchList.some((b) => b.branch_id === prev)
            ? prev
            : branchList[0].branch_id
        );
      } else {
        setSelectedBranchId(null);
      }

      if (addressList.length > 0) {
        const defaultAddr = addressList.find((a) => a.isDefault) ?? addressList[0];
        const parsedId = Number(defaultAddr.id);
        setSelectedAddressId((prev) =>
          prev && addressList.some((a) => Number(a.id) === prev)
            ? prev
            : Number.isInteger(parsedId)
              ? parsedId
              : null
        );
      } else {
        setSelectedAddressId(null);
      }
    } catch (err: unknown) {
      if (isUnauthorizedError(err)) {
        handleSessionExpired();
        return;
      }
      setInitError(classifyCustomerError(err));
    } finally {
      setIsLoadingInit(false);
    }
  }, [currentUserId, handleSessionExpired, isCustomer]);

  useEffect(() => {
    setCart(null);
    setBranches([]);
    setAddresses([]);
    setCoupons([]);
    setPreview(null);
    setCreatedOrder(null);
    setActivePayment(null);
    setAppliedCouponCode(null);
    setCouponInput('');
    setCouponError('');
    setCouponMessage('');
    setPriceChangedAckNeeded(false);
    idempotencyRef.current = null;
    if (!isAuthChecking && currentUserId && isCustomer) {
      void loadInitialData();
    } else if (!isAuthChecking) {
      setIsLoadingInit(false);
    }
  }, [currentUserId, isAuthChecking, isCustomer, loadInitialData]);

  const runPreview = useCallback(
    async (
      branchId: number,
      addressId: number,
      method: PaymentMethod,
      couponCode: string | null
    ) => {
      const reqId = ++previewReqIdRef.current;
      setPreviewLoading(true);
      setPreviewError('');
      try {
        const result = await previewCheckout({
          branch_id: branchId,
          address_id: addressId,
          payment_method: method,
          coupon_code: couponCode,
        });
        if (reqId !== previewReqIdRef.current) return;
        setPreview(result);

        if (
          baselineSubtotalRef.current !== null &&
          Number(result.subtotal_amount) !== Number(baselineSubtotalRef.current)
        ) {
          setPriceChangedAckNeeded(true);
        }
        if (Number(result.total_amount) === 0 && method === 'ONLINE_PAYMENT') {
          setPaymentMethod('COD');
        }
      } catch (err: unknown) {
        if (reqId !== previewReqIdRef.current) return;
        if (isUnauthorizedError(err)) {
          handleSessionExpired();
          return;
        }
        const info = classifyCustomerError(err);
        setPreview(null);
        setPreviewError(info.message);
        if (info.code.startsWith('COUPON_')) {
          setCouponError(info.message);
          setCouponMessage('');
        }
      } finally {
        if (reqId === previewReqIdRef.current) {
          setPreviewLoading(false);
        }
      }
    },
    [handleSessionExpired]
  );

  useEffect(() => {
    if (
      createdOrder ||
      !cart ||
      cart.items.length === 0 ||
      cart.items.some((i) => !i.available) ||
      !selectedBranchId ||
      !selectedAddressId
    ) {
      return;
    }
    void runPreview(selectedBranchId, selectedAddressId, paymentMethod, appliedCouponCode);
  }, [
    appliedCouponCode,
    cart,
    createdOrder,
    paymentMethod,
    runPreview,
    selectedAddressId,
    selectedBranchId,
  ]);

  async function handleApplyCoupon(codeToApply?: string) {
    const clean = (codeToApply ?? couponInput).trim();
    if (!clean || couponValidating) return;

    setCouponValidating(true);
    setCouponError('');
    setCouponMessage('');
    try {
      const quote = await validateCoupon(clean);
      setCouponInput(quote.coupon_code);
      setAppliedCouponCode(quote.coupon_code);
      setCouponMessage(
        `Đã áp dụng mã ${quote.coupon_code}: giảm ${formatVnd(quote.discount_amount)}.`
      );
    } catch (err: unknown) {
      if (isUnauthorizedError(err)) {
        handleSessionExpired();
        return;
      }
      setCouponError(classifyCustomerError(err).message);
    } finally {
      setCouponValidating(false);
    }
  }

  function handleRemoveCoupon() {
    setAppliedCouponCode(null);
    setCouponInput('');
    setCouponError('');
    setCouponMessage('');
  }

  async function handleCreateInlineAddress(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (savingAddress) return;
    setAddressFormError('');

    const errors = validateCustomerAddress(addressForm);
    setAddressFieldErrors(errors);
    if (Object.keys(errors).length > 0) return;

    setSavingAddress(true);
    try {
      const created = await createCustomerAddress({
        ...addressForm,
        isDefault: addresses.length === 0 ? true : addressForm.isDefault,
      });
      const updatedList = await fetchAllCustomerAddresses();
      setAddresses(updatedList);
      const parsedId = Number(created.id);
      if (Number.isInteger(parsedId)) {
        setSelectedAddressId(parsedId);
      }
      setIsAddressModalOpen(false);
      setAddressForm(EMPTY_ADDRESS_FORM);
    } catch (err: unknown) {
      if (isUnauthorizedError(err)) {
        handleSessionExpired();
        return;
      }
      setAddressFormError(classifyCustomerError(err).message);
    } finally {
      setSavingAddress(false);
    }
  }

  async function handlePlaceOrder() {
    if (
      submitLockRef.current ||
      isSubmitting ||
      !selectedBranchId ||
      !selectedAddressId ||
      !preview ||
      !preview.in_stock ||
      priceChangedAckNeeded
    ) {
      return;
    }

    const payload: CheckoutPayload = {
      branch_id: selectedBranchId,
      address_id: selectedAddressId,
      payment_method: Number(preview.total_amount) === 0 ? 'COD' : paymentMethod,
      coupon_code: appliedCouponCode,
    };

    const signature = JSON.stringify(payload);
    if (!idempotencyRef.current || idempotencyRef.current.signature !== signature) {
      idempotencyRef.current = {
        signature,
        key: generateUuidV4(),
      };
    }

    submitLockRef.current = true;
    setIsSubmitting(true);
    setSubmitError('');

    try {
      const order = await createOrder(payload, idempotencyRef.current.key);
      setCreatedOrder(order);
      setCart({ items: [], subtotal_amount: '0.00' });
      idempotencyRef.current = null;

      if (order.payment_method === 'ONLINE_PAYMENT' && order.payment_status === 'UNPAID') {
        setPaymentBusy(true);
        setPaymentError('');
        try {
          const payment = await startOnlinePayment(order.order_id);
          setActivePayment(payment);
        } catch (payErr: unknown) {
          setPaymentError(classifyCustomerError(payErr).message);
        } finally {
          setPaymentBusy(false);
        }
      }
    } catch (err: unknown) {
      if (isUnauthorizedError(err)) {
        handleSessionExpired();
        return;
      }
      const info = classifyCustomerError(err);
      setSubmitError(info.message);

      if (info.code === 'OUT_OF_STOCK' || info.code === 'MISSING_STOCK' || info.code === 'UNAVAILABLE' || info.code === 'RESERVATION_CONFLICT') {
        idempotencyRef.current = null;
        void loadInitialData();
      } else if (info.code.startsWith('COUPON_')) {
        idempotencyRef.current = null;
        setCouponError(info.message);
      } else if (info.code === 'IDEMPOTENCY_CONFLICT') {
        idempotencyRef.current = null;
      }
    } finally {
      submitLockRef.current = false;
      setIsSubmitting(false);
    }
  }

  async function handleStartOrRetryPayment() {
    if (!createdOrder || paymentBusy) return;
    setPaymentBusy(true);
    setPaymentError('');
    setPaymentMessage('');
    try {
      const payment = await startOnlinePayment(createdOrder.order_id);
      setActivePayment(payment);
    } catch (err: unknown) {
      if (isUnauthorizedError(err)) {
        handleSessionExpired();
        return;
      }
      setPaymentError(classifyCustomerError(err).message);
    } finally {
      setPaymentBusy(false);
    }
  }

  async function handleSimulateCallback(status: PaymentCallbackStatus) {
    if (!createdOrder || !activePayment || !activePayment.transaction_ref || paymentBusy) {
      return;
    }
    setPaymentBusy(true);
    setPaymentError('');
    setPaymentMessage('');
    try {
      const updated = await submitPaymentCallback({
        orderId: createdOrder.order_id,
        transactionRef: activePayment.transaction_ref,
        amount: activePayment.amount,
        status,
      });
      setActivePayment(updated);
      if (updated.status === 'SUCCESS') {
        setCreatedOrder((prev) =>
          prev
            ? {
                ...prev,
                payment_status: 'PAID',
                order_status: 'PENDING_CONFIRMATION',
              }
            : prev
        );
        setPaymentMessage('Thanh toán trực tuyến mô phỏng thành công! Đơn hàng đã chuyển sang Chờ xác nhận.');
      } else {
        setPaymentMessage('Thanh toán mô phỏng thất bại. Bạn có thể thử tạo giao dịch mới khi đơn còn trong hạn 20 phút.');
      }
    } catch (err: unknown) {
      if (isUnauthorizedError(err)) {
        handleSessionExpired();
        return;
      }
      setPaymentError(classifyCustomerError(err).message);
    } finally {
      setPaymentBusy(false);
    }
  }

  if (isAuthChecking || !currentUser) {
    return (
      <div className="customer-sales-page">
        <div className="customer-loading">Đang kiểm tra phiên đăng nhập...</div>
      </div>
    );
  }

  if (!isCustomer) {
    return (
      <div className="customer-sales-page">
        <div className="customer-panel">
          <div className="customer-error-state" role="alert">
            <ShieldAlert size={32} />
            <span className="customer-eyebrow">PHÂN QUYỀN TRUY CẬP</span>
            <h1>Chỉ dành cho tài khoản khách hàng</h1>
            <p>Chức năng đặt hàng chỉ áp dụng cho tài khoản khách hàng (CUSTOMER).</p>
            <div className="customer-state-actions">
              <Link href="/products" className="customer-button customer-button-dark">
                Về khu vực quản trị
              </Link>
              <Link href="/shop/products" className="customer-button customer-button-outline">
                Xem cửa hàng
              </Link>
            </div>
          </div>
        </div>
      </div>
    );
  }

  if (createdOrder) {
    const orderMeta = getStatusMeta(ORDER_STATUS_META, createdOrder.order_status);
    const paymentLabel = getPaymentDisplayLabel(
      createdOrder.payment_method,
      createdOrder.payment_status
    );
    const canRetryOnline =
      createdOrder.payment_method === 'ONLINE_PAYMENT' &&
      createdOrder.payment_status === 'UNPAID' &&
      createdOrder.order_status === 'PENDING_PAYMENT';

    return (
      <div className="customer-sales-page">
        <div className="customer-panel" style={{ maxWidth: 720, margin: '0 auto' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 10, marginBottom: 14 }}>
            <CheckCircle2 size={28} color="#2f6820" />
            <div>
              <span className="customer-eyebrow">ĐẶT HÀNG THÀNH CÔNG</span>
              <h1 style={{ margin: '4px 0 0', fontSize: 24 }}>
                Mã đơn: <span className="customer-order-code">{createdOrder.order_number}</span>
              </h1>
            </div>
          </div>

          <div className="customer-order-meta-grid" style={{ marginBottom: 18 }}>
            <div>
              <small>Trạng thái đơn</small>
              <span className={`customer-badge is-${orderMeta.tone}`}>{orderMeta.label}</span>
            </div>
            <div>
              <small>Thanh toán</small>
              <strong>{paymentLabel}</strong>
            </div>
            <div>
              <small>Tổng tiền phải trả</small>
              <strong>{formatVnd(createdOrder.total_amount)}</strong>
            </div>
          </div>

          {createdOrder.payment_method === 'COD' && (
            <div className="customer-data-notice" role="note" style={{ marginBottom: 16 }}>
              Bạn đã chọn <strong>Thanh toán khi nhận hàng (COD)</strong>. Đơn hàng hiện ở trạng thái{' '}
              <strong>Chưa thu tiền</strong>; bạn chỉ thanh toán khi nhận hàng thành công.
            </div>
          )}

          {paymentMessage && (
            <div
              className={
                activePayment?.status === 'SUCCESS'
                  ? 'customer-success-message'
                  : 'customer-data-notice'
              }
              style={{ marginBottom: 14 }}
              role="status"
            >
              {paymentMessage}
            </div>
          )}

          {paymentError && (
            <div className="customer-error-message" style={{ marginBottom: 14 }} role="alert">
              {paymentError}
            </div>
          )}

          {canRetryOnline && (
            <div className="customer-payment-box" style={{ marginBottom: 18 }}>
              <strong style={{ fontSize: 14 }}>Thanh toán trực tuyến mô phỏng</strong>
              <small style={{ color: '#475569' }}>
                Đây là bước mô phỏng trong đồ án (không thu tiền thật). Vui lòng hoàn tất trong vòng 20 phút kể từ lúc đặt đơn.
              </small>
              {activePayment ? (
                <>
                  <div className="customer-order-meta-grid">
                    <div>
                      <small>Mã giao dịch</small>
                      <strong className="customer-order-code">
                        {activePayment.transaction_ref || '—'}
                      </strong>
                    </div>
                    <div>
                      <small>Số tiền</small>
                      <strong>{formatVnd(activePayment.amount)}</strong>
                    </div>
                    <div>
                      <small>Trạng thái giao dịch</small>
                      <span
                        className={`customer-badge is-${
                          getStatusMeta(PAYMENT_ATTEMPT_STATUS_META, activePayment.status).tone
                        }`}
                      >
                        {getStatusMeta(PAYMENT_ATTEMPT_STATUS_META, activePayment.status).label}
                      </span>
                    </div>
                    <div>
                      <small>Thời gian tạo</small>
                      <strong>{formatDateTimeVi(activePayment.created_at)}</strong>
                    </div>
                  </div>
                  {activePayment.status === 'PENDING' ? (
                    <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap', marginTop: 6 }}>
                      <button
                        type="button"
                        className="customer-button customer-button-dark"
                        disabled={paymentBusy}
                        onClick={() => void handleSimulateCallback('SUCCESS')}
                      >
                        Mô phỏng thanh toán thành công
                      </button>
                      <button
                        type="button"
                        className="customer-button customer-button-outline"
                        disabled={paymentBusy}
                        onClick={() => void handleSimulateCallback('FAILED')}
                      >
                        Mô phỏng thất bại
                      </button>
                    </div>
                  ) : activePayment.status === 'FAILED' ? (
                    <button
                      type="button"
                      className="customer-button customer-button-dark"
                      disabled={paymentBusy}
                      onClick={() => void handleStartOrRetryPayment()}
                    >
                      <RefreshCw size={15} />
                      <span>{paymentBusy ? 'Đang tạo giao dịch...' : 'Thử thanh toán lại'}</span>
                    </button>
                  ) : null}
                </>
              ) : (
                <button
                  type="button"
                  className="customer-button customer-button-dark"
                  disabled={paymentBusy}
                  onClick={() => void handleStartOrRetryPayment()}
                >
                  {paymentBusy ? 'Đang khởi tạo...' : 'Tạo giao dịch thanh toán'}
                </button>
              )}
            </div>
          )}

          <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap' }}>
            <Link
              href={`/customer/orders/${createdOrder.order_id}`}
              className="customer-button customer-button-dark"
            >
              Xem chi tiết &amp; theo dõi đơn hàng
            </Link>
            <Link href="/customer/orders" className="customer-button customer-button-outline">
              Danh sách đơn hàng
            </Link>
            <Link href="/shop/products" className="customer-button customer-button-outline">
              Tiếp tục mua sắm
            </Link>
          </div>
        </div>
      </div>
    );
  }

  const cartItems = cart?.items ?? [];
  const hasUnavailableCartItem = cartItems.some((item) => !item.available);
  const previewTotalNum = preview ? Number(preview.total_amount) : null;
  const canSubmitOrder =
    !isSubmitting &&
    !previewLoading &&
    !hasUnavailableCartItem &&
    Boolean(selectedBranchId) &&
    Boolean(selectedAddressId) &&
    Boolean(preview) &&
    Boolean(preview?.in_stock) &&
    !priceChangedAckNeeded;

  return (
    <div className="customer-sales-page">
      <div className="customer-sales-heading">
        <div>
          <span className="customer-eyebrow">THANH TOÁN &amp; XÁC NHẬN ĐƠN</span>
          <h1>Đặt hàng trực tuyến</h1>
          <p>Kiểm tra chi nhánh phục vụ, địa chỉ giao hàng, mã giảm giá và tổng thanh toán trước khi đặt.</p>
        </div>
        <Link href="/shop/cart" className="customer-button customer-button-outline">
          Quay lại giỏ hàng
        </Link>
      </div>

      {isLoadingInit ? (
        <div className="customer-loading">Đang chuẩn bị thông tin đặt hàng...</div>
      ) : initError ? (
        <div className="customer-error-state" role="alert">
          <AlertCircle size={30} />
          <h3>
            {initError.status
              ? `Lỗi kết nối API (${initError.status})`
              : 'Không thể tải dữ liệu đặt hàng'}
          </h3>
          <p>{initError.message}</p>
          <button
            type="button"
            className="customer-button customer-button-dark"
            onClick={() => void loadInitialData()}
          >
            <RefreshCw size={15} /> Thử lại
          </button>
        </div>
      ) : cartItems.length === 0 ? (
        <div className="customer-empty-state">
          <Store size={32} strokeWidth={1.5} />
          <h3>Giỏ hàng đang trống</h3>
          <p>Hãy thêm sản phẩm vào giỏ trước khi tiến hành đặt hàng.</p>
          <Link href="/shop/products" className="customer-button customer-button-dark">
            Khám phá sản phẩm
          </Link>
        </div>
      ) : hasUnavailableCartItem ? (
        <div className="customer-error-state" role="alert">
          <AlertCircle size={30} />
          <h3>Giỏ hàng có sản phẩm đã ngừng kinh doanh</h3>
          <p>Vui lòng quay lại giỏ hàng để xóa các phân loại ngừng bán trước khi đặt đơn.</p>
          <Link href="/shop/cart" className="customer-button customer-button-dark">
            Về giỏ hàng xử lý
          </Link>
        </div>
      ) : (
        <div className="customer-sales-layout">
          <div className="customer-stack">
            {/* 1. Chi nhánh phục vụ */}
            <section className="customer-panel">
              <div className="customer-panel-header">
                <h2>1. Chọn chi nhánh phục vụ</h2>
              </div>
              {branches.length === 0 ? (
                <div className="customer-error-message" role="alert">
                  Hiện chưa có chi nhánh nào đang hoạt động để phục vụ đơn hàng.
                </div>
              ) : (
                <div className="customer-option-grid">
                  {branches.map((branch) => (
                    <button
                      key={branch.branch_id}
                      type="button"
                      className={`customer-option-card${
                        selectedBranchId === branch.branch_id ? ' is-selected' : ''
                      }`}
                      onClick={() => setSelectedBranchId(branch.branch_id)}
                    >
                      <strong>{branch.branch_name}</strong>
                      <small>{branch.address}</small>
                    </button>
                  ))}
                </div>
              )}
            </section>

            {/* 2. Địa chỉ nhận hàng */}
            <section className="customer-panel">
              <div className="customer-panel-header">
                <h2>2. Địa chỉ giao hàng</h2>
                <button
                  type="button"
                  className="customer-button customer-button-outline"
                  onClick={() => {
                    setAddressForm({
                      ...EMPTY_ADDRESS_FORM,
                      isDefault: addresses.length === 0,
                    });
                    setAddressFieldErrors({});
                    setAddressFormError('');
                    setIsAddressModalOpen(true);
                  }}
                >
                  <Plus size={15} />
                  <span>Thêm địa chỉ mới</span>
                </button>
              </div>
              {addresses.length === 0 ? (
                <div className="customer-data-notice" role="note">
                  Bạn chưa có địa chỉ nhận hàng nào. Vui lòng bấm <strong>Thêm địa chỉ mới</strong> để tiếp tục đặt hàng.
                </div>
              ) : (
                <div className="customer-option-grid">
                  {addresses.map((address) => {
                    const addrNum = Number(address.id);
                    return (
                      <button
                        key={address.id}
                        type="button"
                        className={`customer-option-card${
                          selectedAddressId === addrNum ? ' is-selected' : ''
                        }`}
                        onClick={() => setSelectedAddressId(addrNum)}
                      >
                        <strong>
                          {address.recipientName}{' '}
                          {address.isDefault && (
                            <span className="customer-badge is-success" style={{ marginLeft: 6 }}>
                              Mặc định
                            </span>
                          )}
                        </strong>
                        <small>{address.recipientPhone}</small>
                        <small>
                          <MapPin size={12} style={{ display: 'inline', marginRight: 4 }} />
                          {formatFullAddress(address)}
                        </small>
                      </button>
                    );
                  })}
                </div>
              )}
            </section>

            {/* 3. Mã giảm giá (UC21) */}
            <section className="customer-panel">
              <div className="customer-panel-header">
                <h2>3. Mã giảm giá</h2>
                {appliedCouponCode && (
                  <button
                    type="button"
                    className="customer-text-action is-danger"
                    onClick={handleRemoveCoupon}
                  >
                    <X size={14} /> Bỏ mã {appliedCouponCode}
                  </button>
                )}
              </div>

              <div className="customer-coupon-row">
                <div className="customer-input-wrap">
                  <Tag size={16} />
                  <input
                    type="text"
                    maxLength={50}
                    value={couponInput}
                    onChange={(event) => {
                      setCouponInput(event.target.value);
                      setCouponError('');
                    }}
                    placeholder="Nhập mã giảm giá (VD: WELCOME10)"
                    aria-label="Mã giảm giá"
                  />
                </div>
                <button
                  type="button"
                  className="customer-button customer-button-dark"
                  disabled={couponValidating || !couponInput.trim()}
                  onClick={() => void handleApplyCoupon()}
                >
                  {couponValidating ? 'Đang kiểm tra...' : 'Áp dụng'}
                </button>
              </div>

              {couponMessage && (
                <div className="customer-success-message" style={{ marginTop: 10 }} role="status">
                  {couponMessage}
                </div>
              )}
              {couponError && (
                <div className="customer-error-message" style={{ marginTop: 10 }} role="alert">
                  {couponError}
                </div>
              )}

              {coupons.length > 0 && (
                <div style={{ marginTop: 12 }}>
                  <small className="customer-field-hint">Mã giảm giá khả dụng:</small>
                  <div className="customer-coupon-chips">
                    {coupons.map((coupon) => {
                      const label =
                        coupon.discount_type === 'PERCENTAGE'
                          ? `Giảm ${Number(coupon.discount_value)}%`
                          : `Giảm ${formatVnd(coupon.discount_value)}`;
                      const cap = coupon.max_discount_amount
                        ? ` (tối đa ${formatVnd(coupon.max_discount_amount)})`
                        : '';
                      return (
                        <button
                          key={coupon.code}
                          type="button"
                          className={`customer-coupon-chip${
                            appliedCouponCode === coupon.code ? ' is-selected' : ''
                          }`}
                          disabled={couponValidating}
                          onClick={() => void handleApplyCoupon(coupon.code)}
                        >
                          <strong>{coupon.code}</strong>
                          <span>
                            {label}
                            {cap}
                          </span>
                          <span>Đơn tối thiểu: {formatVnd(coupon.min_order_amount)}</span>
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}
            </section>

            {/* 4. Phương thức thanh toán */}
            <section className="customer-panel">
              <h2>4. Phương thức thanh toán</h2>
              <div className="customer-option-grid">
                <button
                  type="button"
                  className={`customer-option-card${
                    paymentMethod === 'COD' ? ' is-selected' : ''
                  }`}
                  onClick={() => setPaymentMethod('COD')}
                >
                  <strong style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
                    <Wallet size={15} /> Thanh toán khi nhận hàng (COD)
                  </strong>
                  <small>Chưa thu tiền khi đặt đơn; thanh toán trực tiếp cho nhân viên giao hàng.</small>
                </button>
                <button
                  type="button"
                  disabled={previewTotalNum === 0}
                  className={`customer-option-card${
                    paymentMethod === 'ONLINE_PAYMENT' ? ' is-selected' : ''
                  }`}
                  onClick={() => setPaymentMethod('ONLINE_PAYMENT')}
                >
                  <strong style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
                    <CreditCard size={15} /> Thanh toán trực tuyến (mô phỏng)
                  </strong>
                  <small>
                    {previewTotalNum === 0
                      ? 'Đơn 0 ₫ vui lòng chọn COD.'
                      : 'Tạo giao dịch mô phỏng ngay sau khi đặt, thời hạn thanh toán 20 phút.'}
                  </small>
                </button>
              </div>
            </section>

            {/* 5. Kiểm tra sản phẩm & tồn kho chi nhánh */}
            <section className="customer-panel">
              <h2>5. Kiểm tra sản phẩm &amp; tồn kho tại chi nhánh</h2>
              <div className="customer-table-wrap">
                <table className="customer-table">
                  <thead>
                    <tr>
                      <th>Sản phẩm</th>
                      <th>Đơn giá</th>
                      <th>SL</th>
                      <th>Tồn khả dụng</th>
                      <th>Thành tiền</th>
                    </tr>
                  </thead>
                  <tbody>
                    {cartItems.map((line) => {
                      const pLine = preview?.items.find((p) => p.variant_id === line.variant_id);
                      const insufficient = pLine ? pLine.available_qty < line.quantity : false;
                      return (
                        <tr key={line.cart_item_id}>
                          <td>
                            <strong>{line.product_name}</strong>
                            <div style={{ fontSize: 11, color: '#7a8477' }}>SKU: {line.sku}</div>
                          </td>
                          <td>{formatVnd(pLine?.unit_price ?? line.unit_price)}</td>
                          <td>{line.quantity}</td>
                          <td>
                            {pLine ? (
                              <span
                                className={`customer-badge is-${
                                  insufficient ? 'danger' : 'success'
                                }`}
                              >
                                {pLine.available_qty}
                                {insufficient ? ' (Không đủ)' : ''}
                              </span>
                            ) : (
                              '—'
                            )}
                          </td>
                          <td>
                            <strong>{formatVnd(pLine?.line_total ?? line.line_total)}</strong>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </section>
          </div>

          <aside className="customer-summary-card">
            <h2>Tóm tắt đơn hàng</h2>

            {previewLoading ? (
              <p className="customer-field-hint">Đang tính lại giá &amp; kiểm tra tồn kho...</p>
            ) : previewError ? (
              <div className="customer-error-message" role="alert" style={{ marginBottom: 12 }}>
                {previewError}
              </div>
            ) : null}

            {preview && !preview.in_stock && (
              <div className="customer-error-message" role="alert" style={{ marginBottom: 12 }}>
                Chi nhánh đã chọn không đủ tồn kho cho một số sản phẩm. Vui lòng đổi chi nhánh khác hoặc giảm số lượng trong giỏ.
              </div>
            )}

            {priceChangedAckNeeded && preview && (
              <div className="customer-data-notice" role="alert" style={{ marginBottom: 12 }}>
                <p style={{ margin: '0 0 8px' }}>
                  Giá sản phẩm đã thay đổi so với lúc mở trang ({formatVnd(baselineSubtotalRef.current)} →{' '}
                  <strong>{formatVnd(preview.subtotal_amount)}</strong>). Vui lòng kiểm tra lại trước khi đặt.
                </p>
                <button
                  type="button"
                  className="customer-button customer-button-outline"
                  onClick={() => {
                    baselineSubtotalRef.current = preview.subtotal_amount;
                    setPriceChangedAckNeeded(false);
                  }}
                >
                  Tôi đã kiểm tra lại giá
                </button>
              </div>
            )}

            <div className="customer-summary-rows">
              <div className="customer-summary-row">
                <span>Tiền hàng</span>
                <strong>{formatVnd(preview?.subtotal_amount ?? cart?.subtotal_amount)}</strong>
              </div>
              <div className="customer-summary-row is-discount">
                <span>Giảm giá{appliedCouponCode ? ` (${appliedCouponCode})` : ''}</span>
                <strong>−{formatVnd(preview?.discount_amount ?? '0')}</strong>
              </div>
              <div className="customer-summary-row">
                <span>Phí giao hàng</span>
                <strong>{formatVnd(preview?.shipping_fee ?? '0')}</strong>
              </div>
            </div>

            <div className="customer-summary-total">
              <span>Tổng thanh toán</span>
              <span>{formatVnd(preview?.total_amount ?? cart?.subtotal_amount)}</span>
            </div>

            {submitError && (
              <div className="customer-error-message" role="alert" style={{ marginBottom: 12 }}>
                {submitError}
              </div>
            )}

            <button
              type="button"
              className="customer-button customer-button-dark"
              style={{ width: '100%' }}
              disabled={!canSubmitOrder}
              onClick={() => void handlePlaceOrder()}
            >
              {isSubmitting ? 'Đang tạo đơn hàng...' : 'Xác nhận đặt hàng'}
            </button>
            <p className="customer-field-hint" style={{ marginTop: 10 }}>
              {paymentMethod === 'COD'
                ? 'COD: Đơn hàng sẽ ở trạng thái Chờ xác nhận – chưa thu tiền.'
                : 'Thanh toán online mô phỏng: Đơn giữ tồn trong 20 phút để hoàn tất.'}
            </p>
          </aside>
        </div>
      )}

      {/* Modal thêm địa chỉ mới ngay tại Checkout */}
      {isAddressModalOpen && (
        <div
          className="customer-modal-backdrop"
          role="dialog"
          aria-modal="true"
          aria-labelledby="checkout-address-title"
          onClick={() => !savingAddress && setIsAddressModalOpen(false)}
        >
          <div className="customer-modal" onClick={(e) => e.stopPropagation()}>
            <div className="customer-modal-header">
              <h2 id="checkout-address-title">Thêm địa chỉ giao hàng mới</h2>
              <button
                type="button"
                className="customer-modal-close"
                aria-label="Đóng"
                disabled={savingAddress}
                onClick={() => setIsAddressModalOpen(false)}
              >
                <X size={18} />
              </button>
            </div>
            {addressFormError && (
              <div className="customer-error-message customer-banner-inline" role="alert">
                <AlertCircle size={16} />
                <span>{addressFormError}</span>
              </div>
            )}
            <form className="customer-account-form" onSubmit={handleCreateInlineAddress} noValidate>
              <div className="customer-form-grid">
                <div className="customer-field">
                  <label htmlFor="co-name">
                    Tên người nhận <span className="customer-required">*</span>
                  </label>
                  <div className={`customer-input-wrap${addressFieldErrors.recipientName ? ' is-invalid' : ''}`}>
                    <input
                      id="co-name"
                      type="text"
                      maxLength={100}
                      value={addressForm.recipientName}
                      onChange={(e) => {
                        setAddressForm((p) => ({ ...p, recipientName: e.target.value }));
                        setAddressFieldErrors((p) => ({ ...p, recipientName: '' }));
                      }}
                    />
                  </div>
                  {addressFieldErrors.recipientName && (
                    <small className="customer-field-error">{addressFieldErrors.recipientName}</small>
                  )}
                </div>
                <div className="customer-field">
                  <label htmlFor="co-phone">
                    Số điện thoại <span className="customer-required">*</span>
                  </label>
                  <div className={`customer-input-wrap${addressFieldErrors.recipientPhone ? ' is-invalid' : ''}`}>
                    <input
                      id="co-phone"
                      type="tel"
                      maxLength={12}
                      placeholder="0901234567"
                      value={addressForm.recipientPhone}
                      onChange={(e) => {
                        setAddressForm((p) => ({ ...p, recipientPhone: e.target.value }));
                        setAddressFieldErrors((p) => ({ ...p, recipientPhone: '' }));
                      }}
                    />
                  </div>
                  {addressFieldErrors.recipientPhone && (
                    <small className="customer-field-error">{addressFieldErrors.recipientPhone}</small>
                  )}
                </div>
              </div>
              <div className="customer-form-grid customer-form-grid-3">
                <div className="customer-field">
                  <label htmlFor="co-city">
                    Tỉnh / Thành phố <span className="customer-required">*</span>
                  </label>
                  <div className={`customer-input-wrap${addressFieldErrors.city ? ' is-invalid' : ''}`}>
                    <input
                      id="co-city"
                      type="text"
                      maxLength={100}
                      value={addressForm.city}
                      onChange={(e) => {
                        setAddressForm((p) => ({ ...p, city: e.target.value }));
                        setAddressFieldErrors((p) => ({ ...p, city: '' }));
                      }}
                    />
                  </div>
                  {addressFieldErrors.city && (
                    <small className="customer-field-error">{addressFieldErrors.city}</small>
                  )}
                </div>
                <div className="customer-field">
                  <label htmlFor="co-district">Quận / Huyện</label>
                  <div className="customer-input-wrap">
                    <input
                      id="co-district"
                      type="text"
                      maxLength={100}
                      value={addressForm.district}
                      onChange={(e) =>
                        setAddressForm((p) => ({ ...p, district: e.target.value }))
                      }
                    />
                  </div>
                </div>
                <div className="customer-field">
                  <label htmlFor="co-ward">Phường / Xã</label>
                  <div className="customer-input-wrap">
                    <input
                      id="co-ward"
                      type="text"
                      maxLength={100}
                      value={addressForm.ward}
                      onChange={(e) =>
                        setAddressForm((p) => ({ ...p, ward: e.target.value }))
                      }
                    />
                  </div>
                </div>
              </div>
              <div className="customer-field">
                <label htmlFor="co-line">
                  Địa chỉ cụ thể <span className="customer-required">*</span>
                </label>
                <textarea
                  id="co-line"
                  rows={2}
                  maxLength={500}
                  className={`customer-textarea${addressFieldErrors.addressLine ? ' is-invalid' : ''}`}
                  value={addressForm.addressLine}
                  onChange={(e) => {
                    setAddressForm((p) => ({ ...p, addressLine: e.target.value }));
                    setAddressFieldErrors((p) => ({ ...p, addressLine: '' }));
                  }}
                />
                {addressFieldErrors.addressLine && (
                  <small className="customer-field-error">{addressFieldErrors.addressLine}</small>
                )}
              </div>
              <div className="customer-modal-actions">
                <button
                  type="button"
                  className="customer-button customer-button-outline"
                  disabled={savingAddress}
                  onClick={() => setIsAddressModalOpen(false)}
                >
                  Hủy
                </button>
                <button
                  type="submit"
                  className="customer-button customer-button-dark"
                  disabled={savingAddress}
                >
                  {savingAddress ? 'Đang lưu...' : 'Lưu & sử dụng địa chỉ này'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
