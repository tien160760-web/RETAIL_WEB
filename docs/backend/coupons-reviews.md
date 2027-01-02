# Bàn giao API mã giảm giá và đánh giá – UC20–UC22 (#59)

## 1. Danh sách API

Giữ nguyên 9 mục đề xuất của Issue #59. Dùng JSON và `Authorization: Bearer <access_token>`
cho các thao tác có phân quyền. Xem toàn bộ schema tại `/docs`, `/openapi.json`.
GET và PATCH trả 200. POST tạo mã hoặc đánh giá trả 201. Kiểm tra mã trả 200.

| Method | Endpoint | Quyền truy cập | Chức năng |
|---|---|---|---|
| GET | `/api/v1/admin/coupons` | ADMIN | Danh sách mã giảm giá |
| POST | `/api/v1/admin/coupons` | ADMIN | Tạo mã giảm giá |
| GET | `/api/v1/admin/coupons/{id}` | ADMIN | Chi tiết mã giảm giá |
| PATCH | `/api/v1/admin/coupons/{id}` | ADMIN | Sửa hoặc ngừng áp dụng mã |
| POST | `/api/v1/coupons/validate` | CUSTOMER | Kiểm tra mã với giỏ hàng |
| GET | `/api/v1/coupons/available` | CUSTOMER | Danh sách mã đang có hiệu lực |
| GET | `/api/v1/products/{id}/reviews` | Công khai | Xem đánh giá sản phẩm |
| POST | `/api/v1/products/{id}/reviews` | CUSTOMER | Gửi đánh giá |
| GET | `/api/v1/users/me/reviews` | CUSTOMER | Xem đánh giá của bản thân |

Danh sách dùng `?page=1&page_size=20`. Page bắt đầu từ 1, page_size từ 1 đến
100. Ví dụ trang trống `{"items":[],"page":1,"page_size":20,"total":0}`.
Mã mới tạo có ID lớn hơn hiển thị trước. Đánh giá mới nhất hiển thị trước,
nếu trùng thời gian thì ưu tiên review_id lớn hơn.

## 2. Frontend Admin – UC20

POST `/api/v1/admin/coupons` với khoảng thời gian có múi giờ.

```json
{
  "code": "test25",
  "discount_type": "PERCENTAGE",
  "discount_value": "25.00",
  "min_order_amount": "0.00",
  "max_discount_amount": null,
  "usage_limit": 1,
  "start_date": "2026-12-01T00:00:00+07:00",
  "end_date": "2027-02-01T00:00:00+07:00",
  "is_active": true
}
```

Ví dụ phản hồi tạo mã, xem chi tiết và cập nhật.

```json
{
  "coupon_id": 1,
  "code": "TEST25",
  "discount_type": "PERCENTAGE",
  "discount_value": "25.00",
  "min_order_amount": "0.00",
  "max_discount_amount": null,
  "usage_limit": 1,
  "used_count": 0,
  "start_date": "2026-12-01T00:00:00+07:00",
  "end_date": "2027-02-01T00:00:00+07:00",
  "is_active": true,
  "created_at": "2026-12-31T00:00:00+07:00"
}
```

| Trường | Điều kiện |
|---|---|
| code | 1–50 ký tự ASCII gồm chữ, số, gạch ngang hoặc gạch dưới. Bỏ khoảng trắng hai đầu, chuẩn hóa chữ hoa và kiểm tra trùng |
| discount_type, discount_value | PERCENTAGE lớn hơn 0 và tối đa 100 hoặc FIXED_AMOUNT lớn hơn 0 |
| min_order_amount | Không âm, mặc định 0 |
| max_discount_amount | Trần giảm dương hoặc null nếu không giới hạn |
| usage_limit | Tổng lượt của chương trình, số nguyên 1–2147483647 hoặc null. Không được thấp hơn số lượt đã dùng |
| start_date, end_date | Bắt đầu trước kết thúc. Hiệu lực từ thời điểm bắt đầu đến trước thời điểm kết thúc |
| is_active | Boolean, mặc định true |

Dùng chuỗi thập phân cho tiền. Tối đa 15 chữ số, trong đó tối đa 13 chữ số
phần nguyên và 2 chữ số phần lẻ. PATCH `/api/v1/admin/coupons/1` gửi ít nhất một
trường. Ví dụ `{"is_active":false}` để ngừng áp dụng, hoặc
`{"discount_type":"FIXED_AMOUNT","discount_value":"3.00","usage_limit":null}`.
Chỉ trần giảm và giới hạn lượt được phép đặt lại bằng null. Không gửi used_count,
coupon_id hoặc giá trị do máy chủ quản lý. Đơn cũ giữ nguyên số tiền đã chốt.

Khi so sánh mã, API và PostgreSQL cùng bỏ khoảng trắng ở hai đầu, kể cả tab,
xuống dòng và khoảng trắng Unicode, rồi chuyển sang chữ hoa. Ký tự ở giữa mã
được giữ nguyên. Nếu đã có mã `\tSALE` (tab ở đầu), tạo hoặc đổi tên mã khác
thành `SALE` trả `409 COUPON_DUPLICATE`.

Nếu dữ liệu cũ có nhiều mã trùng sau chuẩn hóa (ví dụ `sale`, `\tSALE` và `SALE`),
danh sách quản trị vẫn hiển thị từng ID. Admin có thể
khóa từng mã bằng `{"is_active":false}` và đổi tên mã trùng sang mã riêng.
Danh sách khách ẩn cả nhóm trước khi phân trang. Kiểm tra mã, xem trước và đặt
hàng trả `409 COUPON_AMBIGUOUS` đến khi mã phân biệt được, kể cả khi chỉ một mã
còn hoạt động. Khóa một mã không tự chuyển khách sang mức giảm của mã khác.
Chỉ kích hoạt lại sau khi xử lý trùng. Không tự sửa mã hoặc lượt sử dụng cũ.

## 3. Frontend Customer – UC21

1. GET `/api/v1/coupons/available` trả các mã đang hoạt động, đúng thời gian và còn
   lượt. Hiển thị cả mức tối thiểu. Khách có thể chưa đủ điều kiện về tiền hàng.
   Mỗi dòng gồm code, discount_type, discount_value, min_order_amount,
   max_discount_amount, start_date và end_date.
2. POST `/api/v1/coupons/validate` với `{"coupon_code":"TEST25"}`.
   Chỉ cần giỏ đã có hàng. Không gửi giá, số tiền giảm hoặc tổng tự tính.
3. Chuyển coupon_code sang bước [xem trước và đặt hàng UC14](orders.md).
   Chỉ bước này kiểm tra tồn tại chi nhánh đã chọn. Làm mới báo giá khi đổi giỏ.
   Xác thực và xem trước không giữ lượt. Nếu đặt trả 409, hiển thị lý do và cho
   khách chọn mã khác hoặc bỏ mã trước khi gửi lại.

```json
{"coupon_code":"TEST25","subtotal_amount":"10.00","discount_amount":"2.50","shipping_fee":"0.00","total_amount":"7.50"}
```

Cả ba thao tác dùng giá hiện tại của từng biến thể nhân số lượng. Tính giảm
trên tiền hàng, không tính phí giao. Làm tròn phần trăm HALF_UP đến 0,01 rồi
lấy giá trị nhỏ nhất giữa mức giảm, trần nếu có và tiền hàng. Ví dụ 10,05
giảm 10% được 1,01, còn 9,04. Mã cố định 50,00 cho giỏ 10,00 giảm tối đa
10,00. Đơn 0 đồng chọn COD, giao thành công không tạo giao dịch thu tiền.

| Thời điểm | Tác động |
|---|---|
| Xem trước hoặc kiểm tra mã | Không ghi coupon_usages, không tăng used_count |
| Đặt hàng | Khóa tồn theo thứ tự biến thể, khóa mã, kiểm tra lại hạn và lượt, thêm một coupon_usages theo đơn và tăng used_count |
| Gửi lại đúng Idempotency-Key và body | Trả đơn đã tạo, không tiêu thêm lượt |
| Lỗi giữa giao dịch | Hoàn tác cả đơn, thay đổi giỏ, tồn giữ và lượt mã |
| Thanh toán thất bại còn hạn hoặc giao thất bại đang giao lại | Đơn vẫn còn hiệu lực, giữ lượt hiện tại |
| Hủy hợp lệ hoặc tác vụ hết hạn online | Xóa lượt đang dùng và giảm bộ đếm một lần. Giữ coupon_id và discount_amount trên đơn |
| Hoàn thành | Giữ lượt đã dùng, thanh toán đúng total_amount |

Quy tắc thời hạn 20 phút, lệnh `python -m scripts.expire_orders` và bảng trạng thái
được mô tả trong [hợp đồng đơn hàng](orders.md#5-kiểm-tra-và-tác-vụ-hết-hạn).

## 4. Frontend Customer – UC22

Lấy product_id và order_item_id từ chi tiết đơn của khách. Khi đơn COMPLETED và
vận đơn DELIVERED, cho đánh giá mỗi dòng một lần. POST
`/api/v1/products/1/reviews` với ID dương, điểm nguyên từ 1 đến 5 và nhận xét
1–2000 ký tự sau khi bỏ khoảng trắng hai đầu. Hiển thị nhận xét dưới dạng văn bản.

```json
{"order_item_id":1,"rating":5,"comment":"Đúng mẫu."}
```

POST trả đánh giá vừa tạo. GET `/api/v1/users/me/reviews` trả trang chỉ gồm đánh giá
của chủ tài khoản, mỗi dòng cùng cấu trúc như dưới đây.

```json
{"review_id":1,"order_item_id":1,"product_id":1,"rating":5,"comment":"Đúng mẫu.","created_at":"2026-12-31T00:03:39+07:00"}
```

GET `/api/v1/products/1/reviews` dùng quy tắc hiển thị sản phẩm của UC05.
Không có thông tin người mua, mã đơn hoặc mã dòng đơn trong phản hồi công khai.

```json
{"items":[{"product_id":1,"rating":5,"comment":"Đúng mẫu.","created_at":"2026-12-31T00:03:39+07:00"}],"page":1,"page_size":20,"total":1}
```

## 5. Xử lý lỗi

```json
{"success":false,"error":{"code":"COUPON_EXHAUSTED","message":"Mã giảm giá đã hết lượt","details":null}}
```

| HTTP | Mã lỗi | Hướng xử lý |
|---|---|---|
| 400 | COUPON_DATES, COUPON_PERCENTAGE | Sửa thời gian hoặc phần trăm sau khi ghép dữ liệu cập nhật |
| 400 | EMPTY_ITEMS | Thêm hàng trước khi kiểm tra mã |
| 401 / 403 | HTTP_401, HTTP_403 | Đăng nhập lại hoặc kiểm tra vai trò |
| 404 | COUPON_NOT_FOUND, PRODUCT_NOT_FOUND, PURCHASE_NOT_FOUND | Kiểm tra mã, sản phẩm hoặc dòng đã mua của tài khoản hiện tại |
| 409 | COUPON_DUPLICATE, COUPON_LIMIT | Đổi mã hoặc chọn giới hạn từ số lượt đã dùng trở lên |
| 409 | COUPON_AMBIGUOUS | Mã trùng giữa nhiều chương trình. Khách bỏ mã hoặc chọn mã khác, Admin kiểm tra từng ID và đổi tên |
| 409 | COUPON_INACTIVE, COUPON_NOT_STARTED, COUPON_EXPIRED, COUPON_EXHAUSTED | Mã bị khóa, chưa đến ngày, hết hạn hoặc hết lượt |
| 409 | COUPON_MINIMUM, COUPON_NO_DISCOUNT | Chưa đủ mức tối thiểu hoặc không phát sinh giảm giá |
| 409 | UNAVAILABLE, AMOUNT_TOO_LARGE | Kiểm tra lại mặt hàng hoặc tổng giỏ |
| 409 | NOT_DELIVERED, ALREADY_REVIEWED | Chưa nhận hàng hoặc dòng đã có đánh giá |
| 422 | VALIDATION_ERROR | Hiển thị error.details theo field và message |

## 6. Dữ liệu kiểm thử

Dùng PostgreSQL thử nghiệm riêng theo [hướng dẫn UC14](orders.md). Từ backend chạy
`python -m pytest -q tests/test_coupons.py tests/test_product_reviews.py tests/test_coupon_review_contract.py`. Các fixture chỉ ghi dữ liệu vào schema thử nghiệm.

| Mã mẫu trong test_coupons.py | Thiết lập tương đối theo thời điểm chạy |
|---|---|
| VALID | Giảm 10%, đơn tối thiểu 10,00, bắt đầu hôm qua và hết hạn ngày mai |
| EXPIRED | Kết thúc trước thời điểm chạy một giờ |
| LOCKED | Đã cập nhật is_active thành false |
| LAST | Còn một lượt, khách 5 và 6 đặt tại hai chi nhánh khác nhau |

Có thể tạo lại từng tình huống bằng API quản trị với thời gian tương ứng.
Không cần thay đổi seed dùng chung hay migration.
