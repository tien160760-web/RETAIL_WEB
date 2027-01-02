# Bàn giao API giỏ hàng và đơn hàng – UC13–UC19 (#58)

## 1. Danh sách API

Giữ nguyên 21 đường dẫn của #58 và bổ sung danh sách chi nhánh cho khách.
Dùng JSON, `Authorization: Bearer <access_token>`, xem schema đầy đủ ở `/docs`
hoặc `/openapi.json`. Thành công trả 200, riêng lập vận đơn trả 201.

| Method | Endpoint | Quyền truy cập | Chức năng |
|---|---|---|---|
| GET | `/api/v1/cart` | CUSTOMER | Xem giỏ hàng |
| POST | `/api/v1/cart/items` | CUSTOMER | Thêm sản phẩm vào giỏ |
| PATCH | `/api/v1/cart/items/{id}` | CUSTOMER | Đổi số lượng sản phẩm |
| DELETE | `/api/v1/cart/items/{id}` | CUSTOMER | Xóa sản phẩm khỏi giỏ |
| DELETE | `/api/v1/cart` | CUSTOMER | Xóa toàn bộ giỏ hàng |
| POST | `/api/v1/orders/checkout-preview` | CUSTOMER | Kiểm tra giỏ hàng, tồn kho và tổng tiền trước đặt |
| POST | `/api/v1/orders` | CUSTOMER | Đặt hàng trực tuyến |
| GET | `/api/v1/orders/{id}` | CUSTOMER | Xem đơn hàng vừa tạo |
| POST | `/api/v1/orders/{id}/payments` | CUSTOMER | Tạo giao dịch thanh toán |
| GET | `/api/v1/orders/{id}/payments` | CUSTOMER | Xem lịch sử thanh toán |
| POST | `/api/v1/payments/callback` | CUSTOMER | Nhận kết quả thanh toán trực tuyến |
| GET | `/api/v1/orders` | CUSTOMER | Danh sách đơn của khách hàng |
| GET | `/api/v1/orders/{id}/tracking` | CUSTOMER | Theo dõi trạng thái đơn |
| GET | `/api/v1/staff/orders` | SALES_STAFF | Danh sách đơn theo chi nhánh |
| GET | `/api/v1/staff/orders/{id}` | SALES_STAFF | Chi tiết đơn để nhân viên xử lý |
| PATCH | `/api/v1/staff/orders/{id}/confirm` | SALES_STAFF | Xác nhận đơn hàng |
| PATCH | `/api/v1/staff/orders/{id}/prepare` | SALES_STAFF | Chuyển sang chuẩn bị hàng |
| POST | `/api/v1/shipments` | SALES_STAFF | Tạo thông tin giao hàng |
| PATCH | `/api/v1/shipments/{id}` | SALES_STAFF | Cập nhật trạng thái giao hàng |
| POST | `/api/v1/orders/{id}/cancel` | CUSTOMER | Khách hàng yêu cầu hủy đơn |
| POST | `/api/v1/staff/orders/{id}/cancel` | SALES_STAFF | Nhân viên hủy đơn hợp lệ |
| GET | `/api/v1/customer/branches` | CUSTOMER | Chọn chi nhánh đang hoạt động |

Khách chỉ thao tác dữ liệu của mình. Nhân viên phải có đúng vai trò bán hàng và
một chi nhánh hoạt động. Cần quyền ORDER_PROCESS cho xem, xác nhận, chuẩn bị,
SHIPMENT_MANAGE cho giao hàng và ORDER_CANCEL_STAFF cho hủy. Không gửi mã
nhân viên, khách hoặc chi nhánh để mở rộng phạm vi truy cập.

## 2. Frontend Customer

Ví dụ dưới đây dùng ID giả theo `backend/tests/sales_fixture.py`. Đường dẫn rút
gọn bỏ tiền tố `/api/v1`. Phản hồi minh họa có thể lược bớt trường.

### 2.1. Giỏ hàng

- Gửi POST `/cart/items` với `{"variant_id":1,"quantity":1}`. Cùng biến thể sẽ cộng dồn.
- GET `/cart` và các thao tác ghi giỏ trả cùng cấu trúc. PATCH `/cart/items/1` với
  `{"quantity":2}` thay số lượng, DELETE cùng đường dẫn xóa dòng. DELETE `/cart` xóa cả giỏ.
- ID và số lượng là số nguyên 1–2147483647. Không cộng tồn nhiều chi nhánh.
  Khi sản phẩm, biến thể hoặc danh mục cha ngừng bán, khách vẫn xóa được dòng.
  Tắt nút đặt nếu dòng có `available=false`. Giỏ không giữ tồn.

```json
{"items":[{"cart_item_id":1,"variant_id":1,"product_id":1,"product_name":"Test","sku":"SKU-A","quantity":1,"unit_price":"10.00","line_total":"10.00","available":true}],"subtotal_amount":"10.00"}
```

### 2.2. Xem trước và đặt

GET `/customer/branches` trả mảng như `[{"branch_id":2,"branch_name":"B","address":"Test"}]`.
API `/branches` vẫn dành cho ADMIN. Chọn một địa chỉ đã lưu qua UC03. POST
`/orders/checkout-preview` rồi POST `/orders` dùng cùng body, mua **toàn bộ giỏ**.

```json
{"branch_id":2,"address_id":1,"payment_method":"COD","coupon_code":null}
```

```json
{"branch_id":2,"items":[{"variant_id":1,"quantity":1,"unit_price":"10.00","line_total":"10.00","available_qty":12}],"subtotal_amount":"10.00","discount_amount":"0.00","shipping_fee":"0.00","total_amount":"10.00","in_stock":true}
```

- Nếu `in_stock=false`, đổi chi nhánh hoặc sửa giỏ. Xem trước không tiêu lượt.
  Xem [điều kiện mã giảm, ví dụ tính tiền và đánh giá sau giao](coupons-reviews.md).
  Giá biến thể × số lượng tính trên máy chủ. Tiền dùng Decimal, API trả chuỗi.
  Phí giao hàng bằng 0 theo mặc định schema khi chưa có biểu phí.
  Tổng = tiền hàng − giảm + phí. Mã tính trên tiền hàng, làm tròn HALF_UP đến
  0,01, giới hạn bởi trần và tiền hàng. Ví dụ 10,00 giảm 10% còn 9,00.
- Chỉ POST `/orders` cần header `Idempotency-Key: 92a72218-56e9-4b75-ba9b-3b37359cfe93`.
  Tạo UUID mới cho lần mua mới. Dùng lại cùng UUID và body khi mất phản hồi.
  Trả lại đơn cũ kể cả khi đã thêm giỏ mới. Khác body trả 409.
- Đặt lại kiểm tra giá, kho và mã sau khi khóa. Lưu người nhận, địa chỉ, đơn giá,
  lượt mã và lịch sử cùng giao dịch giữ tồn và xóa dòng đã mua. Đổi địa chỉ sau
  đó không sửa đơn cũ. Không gửi giá, phí hoặc tổng từ trình duyệt.
- POST và GET `/orders/1` trả chi tiết, ví dụ rút gọn
  `{"order_id":1,"order_status":"PENDING_CONFIRMATION","payment_status":"UNPAID","total_amount":"10.00","items":[{"order_item_id":1,"product_id":1,"variant_id":1,"quantity":1,"unit_price":"10.00"}],"shipment":null}`.
  Lưu order_item_id cho UC22. GET `/orders?page=1&page_size=20` và danh sách
  nhân viên trả `{"items":[],"page":1,"page_size":20,"total":0}` nếu trống.
  Sắp xếp mới nhất trước, page ≥ 1 và page_size từ 1 đến 100.

### 2.3. Thanh toán và theo dõi

1. Với ONLINE_PAYMENT, POST `/orders/1/payments` không cần body. Gửi lại khi còn
   PENDING trả cùng giao dịch. Ví dụ `{"order_id":1,"transaction_ref":"SIM-example","amount":"10.00","status":"PENDING"}`.
2. POST `/payments/callback` dùng token chủ đơn và thay bằng đúng mã thực nhận.
   Đây là mô phỏng trong đồ án, không dùng để xác minh tiền thật.
   `{"order_id":1,"transaction_ref":"SIM-example","amount":"10.00","status":"FAILED"}`.
   FAILED cho phép tạo lần mới trước hạn. Gửi SUCCESS cho giao dịch mới khi
   thành công. Kết quả trùng trả giao dịch cũ, kết quả ngược bị từ chối.
3. GET `/orders/1/payments` trả mảng giao dịch theo thứ tự tạo. GET
   `/orders/1/tracking` trả trạng thái, `payment_deadline` khi chờ thanh toán,
   `history` theo thứ tự ghi và `shipment`. Hiển thị cả note để phân biệt các lần
   giao. Không nhập thông tin nội bộ vào note vì khách đọc được.
4. POST `/orders/1/cancel` hoặc `/staff/orders/1/cancel` với
   `{"reason":"Khách đổi địa chỉ"}`. Lý do bắt buộc 1–500 ký tự sau khi bỏ khoảng trắng.

## 3. Frontend Admin – nhân viên bán hàng

GET `/staff/orders/1` trả cùng cấu trúc chi tiết với khách. PATCH lần lượt
`/staff/orders/1/confirm`, `/staff/orders/1/prepare` không có body.
POST `/shipments` với `{"order_id":1,"carrier_name":"Test","tracking_number":"TEST-1"}`.
Tên và mã mỗi trường 1–100 ký tự. Một vận đơn mỗi đơn, mã không trùng.
Ví dụ `{"shipment_id":1,"order_id":1,"shipping_status":"WAITING_PICKUP"}`.
PATCH `/shipments/1` dùng **shipment_id**, trả vận đơn sau cập nhật.
Gửi `{"shipping_status":"HANDED_TO_CARRIER"}`, rồi `{"shipping_status":"IN_TRANSIT"}`.
Khi đã thu COD gửi `{"shipping_status":"DELIVERED","cod_collected":true}`.
Không bật cờ khi đã trả online hoặc tổng bằng 0. Có thể thêm note 1–500 ký tự.

| Thao tác | Trạng thái đơn sau thao tác | Thanh toán, vận chuyển và tồn |
|---|---|---|
| Đặt COD | PENDING_CONFIRMATION | UNPAID, tăng giữ và dùng lượt mã nếu có |
| Đặt online | PENDING_PAYMENT | UNPAID, giữ và dùng mã như COD |
| Online FAILED / SUCCESS | PENDING_PAYMENT / PENDING_CONFIRMATION | UNPAID / PAID, không đổi tồn |
| Xác nhận → chuẩn bị | CONFIRMED → PREPARING | Online phải PAID |
| Tạo vận đơn | PREPARING | WAITING_PICKUP, vẫn giữ hàng |
| Bàn giao | SHIPPING | HANDED_TO_CARRIER, trừ tồn thực và giữ, ghi SALE_OUT đúng một lần mỗi biến thể |
| Đang giao → thất bại → giao lại | SHIPPING | IN_TRANSIT → DELIVERY_FAILED → IN_TRANSIT, không thu COD, không tự nhập lại hàng |
| Giao thành công từ IN_TRANSIT | COMPLETED | DELIVERED, COD ghi SUCCESS đúng số thu, PAID. Đơn 0 đồng không tạo giao dịch tiền |
| Khách hủy khi chờ trả hoặc chờ xác nhận | CANCELLED | Nhả giữ và trả lượt mã, đóng giao dịch đang chờ |
| Nhân viên hủy trước bàn giao | CANCELLED | Cho phép thêm CONFIRMED và PREPARING, bỏ vận đơn chưa bàn giao, giữ mã vận đơn trong lịch sử |
| Hết hạn online | CANCELLED | Như hủy đơn chưa thu tiền |

Sau bàn giao không hủy theo UC19. Hủy đơn đã thu giữ giao dịch SUCCESS, chuyển
REFUND_PENDING cho luồng hoàn đơn hủy của #61. Không tạo phiếu trả hoặc tự hoàn.
Không cộng lại kho khi chưa có xác nhận nhận lại hàng.

Không thể tắt chi nhánh khi còn đơn bán ngoài hai trạng thái CANCELLED và COMPLETED.
Nếu dữ liệu cũ có đơn đang xử lý tại chi nhánh đã tắt, ADMIN cần kích hoạt lại
chi nhánh. Tạo giao dịch và ghi kết quả mới sẽ trả 409 khi chi nhánh đã tắt.
Gửi lại cùng kết quả đã ghi với đúng mã và số tiền vẫn trả giao dịch cũ.

## 4. Xử lý lỗi

```json
{"success":false,"error":{"code":"CANNOT_CANCEL","message":"Đơn không còn được phép hủy","details":null}}
```

| HTTP | Mã và cách xử lý |
|---|---|
| 400 | EMPTY_ITEMS, INVALID_BRANCH – tải lại giỏ hoặc chọn chi nhánh |
| 401 / 403 | HTTP_401, HTTP_403, FORBIDDEN, BRANCH_ACCESS_DENIED – kiểm tra đăng nhập và phân công |
| 404 | CART_ITEM_NOT_FOUND, ADDRESS_NOT_FOUND, ORDER_NOT_FOUND, PAYMENT_NOT_FOUND, SHIPMENT_NOT_FOUND, COUPON_NOT_FOUND – sai ID hoặc ngoài phạm vi |
| 409 | UNAVAILABLE, OUT_OF_STOCK, MISSING_STOCK, RESERVATION_CONFLICT, AMOUNT_TOO_LARGE – tải lại tồn và giỏ |
| 409 | COUPON_AMBIGUOUS, COUPON_INACTIVE, COUPON_NOT_STARTED, COUPON_EXPIRED, COUPON_EXHAUSTED, COUPON_MINIMUM, COUPON_NO_DISCOUNT, COUPON_CONFLICT – đổi mã hoặc bỏ mã |
| 409 | NOT_PAYABLE, PAYMENT_EXPIRED, PAYMENT_CONFLICT, AMOUNT_MISMATCH, PAYMENT_REQUIRED, ZERO_PAYMENT – kiểm tra lịch sử, chọn COD nếu tổng bằng 0 |
| 409 | BRANCH_HAS_OPEN_SALES_ORDERS – hoàn tất hoặc hủy hợp lệ trước khi tắt chi nhánh. BRANCH_INACTIVE – kiểm tra trạng thái chi nhánh trước khi thanh toán |
| 409 | IDEMPOTENCY_CONFLICT, ORDER_STATE, TRACKING_CONFLICT, SHIPMENT_STATE, COD_COLLECTION, CANNOT_CANCEL, DATA_CONFLICT – tải lại trạng thái trước khi thao tác tiếp |
| 422 | VALIDATION_ERROR – hiển thị từng phần tử `details` dạng `{"field":"body.quantity","message":"..."}` theo trường |

## 5. Kiểm tra và tác vụ hết hạn

Từ `backend`, đặt DATABASE_URL và RETAIL_TEST_DATABASE_URL vào hai database
PostgreSQL thử nghiệm riêng, SECRET_KEY thử nghiệm. Dùng `python -m alembic upgrade head`
trên database thử nghiệm. Chạy `python -m pytest -q tests/test_cart.py tests/test_order_checkout.py tests/test_order_payments.py tests/test_fulfillment.py tests/test_sales_contract.py tests/test_branch_sales.py`.
Các test tạo schema riêng. Khách 5 có địa chỉ 1, nhân viên 4 phụ trách chi nhánh 2.
Với biến thể 1 giá 10,00, tồn thực/giữ là 12/0 → đặt 12/1 → bàn giao 11/0.
Giao thành công thu 10,00. Nếu hủy trước bàn giao, tồn trở về 12/0.

Chạy `python -m scripts.expire_orders` trong môi trường đã cấu hình DATABASE_URL.
Mỗi lần xử lý tối đa 500 đơn online UNPAID đang PENDING_PAYMENT từ đủ 20 phút
tính từ lúc đặt, bỏ qua đơn đang khóa hoặc có SUCCESS. Chạy lại định kỳ để xử lý
phần còn lại. Callback kiểm tra đồng hồ PostgreSQL sau khi khóa đơn, kể cả khi
tác vụ chưa chạy. Không có lịch chạy tự động được cài bởi thay đổi này.
