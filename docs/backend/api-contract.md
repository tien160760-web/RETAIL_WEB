# API Backend – Retail Web

Tài liệu bàn giao API cho Frontend Customer và Frontend Admin theo Issue #12 và Issue #37.

Phạm vi tài liệu bao gồm:

- Xác thực và quản lý phiên đăng nhập.
- Quản lý địa chỉ nhận hàng của khách hàng (UC03).
- Quản lý tài khoản nhân viên và phân quyền (UC04).
- Quản lý danh mục, sản phẩm và biến thể.

Các đường dẫn trong bảng endpoint sử dụng tiền tố `/api/v1`.
Request và response sử dụng JSON, ngoại trừ response `204 No Content`.

Đối với API yêu cầu xác thực, gửi header `Authorization: Bearer <access_token>`.

- API khách hàng yêu cầu vai trò `CUSTOMER`.
- API quản trị yêu cầu vai trò `ADMIN`.
- API công khai không yêu cầu đăng nhập.

## 1. Các endpoint

| Quyền | Method | Đường dẫn | Chức năng |
|---|---|---|---|
| Công khai | GET | `/categories` | Lấy danh mục đang hoạt động |
| Công khai | GET | `/products` | Lấy danh sách sản phẩm công khai |
| Công khai | GET | `/products/{product_id}` | Xem chi tiết sản phẩm và các biến thể đang hoạt động |
| ADMIN | GET | `/admin/categories` | Lấy danh mục cho form quản trị, gồm cả danh mục ẩn |
| ADMIN | GET | `/admin/products` | Lấy danh sách sản phẩm, gồm cả sản phẩm ẩn |
| ADMIN | GET | `/admin/products/{product_id}` | Lấy chi tiết sản phẩm, ảnh và biến thể để chỉnh sửa |
| ADMIN | POST | `/admin/products` | Tạo sản phẩm cùng các biến thể |
| ADMIN | PUT | `/admin/products/{product_id}` | Cập nhật sản phẩm, biến thể, ảnh và trạng thái hiển thị |
| CUSTOMER | GET | `/auth/me/addresses` | Lấy danh sách địa chỉ nhận hàng |
| CUSTOMER | POST | `/auth/me/addresses` | Thêm địa chỉ nhận hàng |
| CUSTOMER | PUT | `/auth/me/addresses/{address_id}` | Cập nhật địa chỉ hoặc thay đổi địa chỉ mặc định |
| CUSTOMER | DELETE | `/auth/me/addresses/{address_id}` | Xóa địa chỉ nhận hàng |
| ADMIN | GET | `/staff` | Tìm kiếm, lọc và phân trang nhân viên |
| ADMIN | POST | `/staff` | Tạo tài khoản nhân viên |
| ADMIN | PATCH | `/staff/{user_id}` | Cập nhật thông tin, khóa hoặc mở khóa tài khoản nhân viên |
| ADMIN | PUT | `/staff/{user_id}/access` | Cập nhật vai trò và phạm vi chi nhánh của nhân viên |

## 2. Danh sách, tìm kiếm, sắp xếp và phân trang sản phẩm

Áp dụng cho hai endpoint:

- `GET /api/v1/products` – Danh sách sản phẩm công khai.
- `GET /api/v1/admin/products` – Danh sách sản phẩm quản trị, yêu cầu quyền ADMIN.

### 2.1. Tham số truy vấn

| Tham số | Kiểu dữ liệu | Mặc định | Mô tả |
|---|---|---|---|
| `page` | integer | `1` | Trang hiện tại, bắt đầu từ 1 |
| `page_size` | integer | `20` | Số sản phẩm mỗi trang, từ 1 đến 100 |
| `category_id` | integer | null | Lọc theo ID danh mục |
| `q` | string | null | Tìm kiếm theo tên sản phẩm, mô tả hoặc SKU, tối đa 255 ký tự |
| `sort` | string | `newest` | Thứ tự sắp xếp sản phẩm |
| `is_active` | boolean | null | Chỉ dành cho Admin. `true` lấy sản phẩm đang bán, `false` lấy sản phẩm tạm ẩn, bỏ qua tham số để lấy tất cả |

Các giá trị hợp lệ của `sort`:

| Giá trị | Chức năng |
|---|---|
| `newest` | Sản phẩm có ID lớn hơn hiển thị trước |
| `price_asc` | Giá hiển thị (`display_price`) tăng dần |
| `price_desc` | Giá hiển thị (`display_price`) giảm dần |

### 2.2. Quy tắc xử lý

- Tìm kiếm theo một phần từ khóa, không phân biệt chữ hoa và chữ thường.
- Từ khóa rỗng hoặc chỉ chứa khoảng trắng được bỏ qua.
- Có thể kết hợp tìm kiếm, lọc danh mục, sắp xếp và phân trang.
- Backend thực hiện lọc và sắp xếp trên toàn bộ tập kết quả trước khi phân trang.
- `base_price` là giá thấp nhất của tất cả biến thể, bao gồm cả biến thể đã ẩn.
- API Customer trả `display_price` bằng giá thấp nhất của các biến thể đang hoạt động.
- API Admin trả `display_price` bằng `base_price`.
- Khi không có biến thể đang hoạt động, API Customer trả `display_price: null`.
- Sắp xếp theo giá sử dụng `display_price`. Sản phẩm có giá trị null được xếp cuối ở cả hai chiều sắp xếp.
- Khi bằng giá, sản phẩm có ID lớn hơn hiển thị trước.
- API công khai chỉ trả sản phẩm đang hoạt động thuộc danh mục đang hoạt động và các biến thể đang hoạt động.
- API Admin trả cả sản phẩm và biến thể đã ẩn.
- Khi tìm kiếm theo SKU, API công khai chỉ xét SKU của biến thể đang hoạt động.
- Khi không có kết quả, API trả `200` với `items: []` và `total: 0`.
- Tham số không hợp lệ trả `422 VALIDATION_ERROR`.
- API Admin hỗ trợ lọc theo trạng thái sản phẩm bằng `is_active`.
- Có thể kết hợp `is_active` với `category_id`, `q`, `sort` và phân trang.
- Trường `total` trả về tổng số sản phẩm thỏa mãn toàn bộ điều kiện lọc trước khi phân trang.
- API Customer vẫn chỉ trả về sản phẩm công khai thuộc danh mục đang hoạt động.

### 2.3. Ví dụ request

Tìm kiếm theo SKU:

```http
GET /api/v1/products?q=AO-COTTON-DEN-M
```

Lọc danh mục và sắp xếp giá tăng dần:

```http
GET /api/v1/products?category_id=2&sort=price_asc&page=1&page_size=20
```

Tìm kiếm sản phẩm trong trang quản trị:

```http
GET /api/v1/admin/products?q=cotton&sort=newest&page=1&page_size=20
Authorization: Bearer <access_token>
```
Lọc sản phẩm đang bán trong trang quản trị:

```http
GET /api/v1/admin/products?is_active=true&page=1&page_size=20
Authorization: Bearer <access_token>
```

Lọc sản phẩm tạm ẩn trong trang quản trị:

```http
GET /api/v1/admin/products?is_active=false&page=1&page_size=20
Authorization: Bearer <access_token>
```

Kết hợp lọc trạng thái, tìm kiếm và danh mục:

```http
GET /api/v1/admin/products?is_active=true&q=cotton&category_id=2
Authorization: Bearer <access_token>
```

### 2.4. Cấu trúc response

Ví dụ response `200`:

```json
{
  "items": [
    {
      "product_id": 12,
      "category_id": 2,
      "product_name": "Áo thun cơ bản",
      "slug": "ao-thun-co-ban",
      "description": "Áo cotton",
      "base_price": "150000.00",
      "display_price": "150000.00",
      "is_active": true,
      "thumbnail_url": null,
      "variant_count": 2,
      "variants": [
        {
          "variant_id": 31,
          "sku": "AO-COTTON-DEN-M",
          "color": "Đen",
          "size": "M",
          "price": "150000.00",
          "is_active": true
        },
        {
          "variant_id": 32,
          "sku": "AO-COTTON-TRANG-L",
          "color": "Trắng",
          "size": "L",
          "price": "160000.00",
          "is_active": true
        }
      ]
    }
  ],
  "total": 1,
  "page": 1,
  "page_size": 20
}
```

### 2.5. Quy định tích hợp Frontend

| Trường | Ý nghĩa |
|---|---|
| `base_price` | Giá cơ bản của sản phẩm, tính trên tất cả biến thể |
| `display_price` | Giá hiển thị theo quyền truy cập, dạng chuỗi thập phân hoặc null |
| `variant_count` | Số biến thể được trả về theo quyền truy cập |
| `variants` | Danh sách biến thể của sản phẩm |
| `sku` | Mã định danh biến thể |
| `color` | Màu sắc, có thể null |
| `size` | Kích cỡ hoặc quy cách, có thể null |
| `price` | Giá bán của biến thể, trả về dạng chuỗi thập phân |
| `is_active` | Trạng thái hoạt động |
| `total` | Tổng số sản phẩm sau khi lọc, trước khi phân trang |

Frontend Admin:

- Sử dụng `variant_count` để hiển thị số lượng biến thể.
- Sử dụng `variants` để hiển thị SKU, màu sắc, kích cỡ và giá bán.
- Gửi tham số `q` đến Backend khi tìm kiếm theo tên hoặc SKU.
- Gọi API chi tiết khi mở form chỉnh sửa để lấy đầy đủ thông tin và hình ảnh.

Frontend Customer:

- Sử dụng `display_price` để hiển thị giá sản phẩm trên danh sách.
- Khi `display_price` là null, hiển thị "Tạm ngừng bán" và không sử dụng `base_price` làm giá thay thế.
- Khi khách hàng chọn biến thể trên trang chi tiết, hiển thị `price` của biến thể được chọn.
- Gửi tham số `q` khi tìm kiếm sản phẩm.
- Gửi tham số `sort` khi thay đổi thứ tự sắp xếp.
- Gọi API chi tiết khi mở sản phẩm để lấy đầy đủ hình ảnh và thông tin biến thể.

Cả hai giao diện:

- Sử dụng `total` và `page_size` để tính tổng số trang.
- Đưa `page` về 1 khi thay đổi từ khóa, danh mục hoặc thứ tự sắp xếp.
- Sử dụng kết quả tìm kiếm, sắp xếp và phân trang do Backend trả về.
- Khi tìm kiếm khớp một SKU, sản phẩm được trả về cùng toàn bộ biến thể mà người dùng có quyền xem.
## 3. Tạo, sửa và ẩn sản phẩm

Ví dụ request `POST /api/v1/admin/products`. Thay `category_id` bằng ID có thật từ `/admin/categories`.

```json
{
  "category_id": 2,
  "product_name": "Áo thun cơ bản",
  "slug": "ao-thun-co-ban",
  "description": "Áo cotton",
  "base_price": 150000,
  "is_active": true,
  "images": [],
  "variants": [
    {
      "sku": "AO-COTTON-DEN-M",
      "color": "Đen",
      "size": "M",
      "price": 150000,
      "is_active": true,
      "images": []
    }
  ]
}
```

Tạo thành công trả `201` cùng chi tiết sản phẩm, gồm `product_id` và `variant_id` do backend cấp. Backend tính lại `base_price` theo giá thấp nhất của các biến thể.

Khi sửa, gọi `GET /admin/products/{product_id}` để lấy dữ liệu hiện tại, sau đó gửi đầy đủ các trường bắt buộc bằng `PUT /admin/products/{product_id}`. Cập nhật thành công trả `200` cùng chi tiết mới.

- Giữ `variant_id` của biến thể đã có. Bỏ `variant_id` khi thêm biến thể mới. Biến thể cũ bị bỏ khỏi danh sách gửi lên sẽ chuyển sang trạng thái ẩn.
- Với trường `images`, bỏ trường hoặc gửi `null` để giữ ảnh hiện tại. Gửi `[]` để xóa hết ảnh, hoặc gửi danh sách URL để thay thế.
- Để ẩn sản phẩm, gửi payload cập nhật với `is_active: false`. Sau khi lưu, sản phẩm biến mất khỏi danh sách công khai và `GET /products/{product_id}` trả `404`. Admin vẫn đọc được sản phẩm qua endpoint quản trị.

## 4. Các lỗi frontend cần xử lý

| HTTP | Mã lỗi | Trường hợp |
|---|---|---|
| 401 | `HTTP_401` | Sai tên đăng nhập hoặc mật khẩu, thiếu token, token hết hạn hoặc không hợp lệ |
| 403 | `HTTP_403` | Tài khoản bị vô hiệu hóa hoặc người dùng không có quyền truy cập API quản trị |
| 404 | `PRODUCT_NOT_FOUND` | ID không tồn tại hoặc khách mở sản phẩm đã ẩn |
| 404 | `CATEGORY_NOT_FOUND` | Gửi `category_id` không tồn tại khi lưu |
| 409 | `SKU_ALREADY_EXISTS` | SKU xung đột với dữ liệu đã lưu |
| 409 | `SLUG_ALREADY_EXISTS` | Slug xung đột với sản phẩm đã lưu |
| 422 | `INVALID_VARIANT_ID` | Gửi ID biến thể khi tạo mới, hoặc ID không thuộc sản phẩm đang sửa |
| 422 | `VALIDATION_ERROR` | Dữ liệu sai định dạng, mật khẩu vượt quá 72 byte UTF-8, giá không hợp lệ, SKU lặp trong request, từ khóa vượt 255 ký tự, tham số phân trang hoặc sắp xếp không hợp lệ |

Ví dụ response khi trùng SKU:

```json
{
  "success": false,
  "error": {
    "code": "SKU_ALREADY_EXISTS",
    "message": "SKU đã được sử dụng",
    "details": null
  }
}
```

Nếu lưu sản phẩm hoặc bất kỳ biến thể nào thất bại, backend rollback toàn bộ thay đổi của lần lưu đó. Frontend giữ nguyên dữ liệu trên form và hiển thị lỗi để người dùng sửa rồi gửi lại.
## 5. Response mẫu cho API danh mục

`GET /api/v1/categories` trả về mảng các danh mục đang hoạt động. `parent_id` bằng `null` với danh mục gốc.

```json
[
  {"category_id": 1, "parent_id": null, "category_name": "Điện thoại", "slug": "dien-thoai", "is_active": true}
]
```

`GET /api/v1/admin/categories` yêu cầu token ADMIN và trả về cả danh mục đang hoạt động lẫn danh mục đã ẩn. Ví dụ, với cùng bộ dữ liệu, Admin thấy thêm danh mục có `is_active: false`.

```json
[
  {"category_id": 1, "parent_id": null, "category_name": "Điện thoại", "slug": "dien-thoai", "is_active": true},
  {"category_id": 2, "parent_id": 1, "category_name": "Phụ kiện cũ", "slug": "phu-kien-cu", "is_active": false}
]
```

Cả hai endpoint trả `200` với mảng `[]` khi không có danh mục phù hợp.

## 6. Dữ liệu ảnh sản phẩm và biến thể

Khi đọc chi tiết sản phẩm, `images` chứa ảnh chung của sản phẩm. Mỗi phần tử trong `variants` cũng có mảng `images` riêng. Hai mảng dùng cùng cấu trúc:

```json
[
  {"image_id": 31, "image_url": "https://example.com/ao-den-truoc.jpg", "is_primary": true, "display_order": 0},
  {"image_id": 32, "image_url": "https://example.com/ao-den-sau.jpg", "is_primary": false, "display_order": 1}
]
```

`image_id` là ID do backend cấp. `image_url` là địa chỉ dùng để hiển thị ảnh. Backend trả ảnh chính trước, sau đó sắp theo `display_order` tăng dần. Nếu thứ tự trùng nhau, ảnh có `image_id` nhỏ hơn đứng trước.

Khi tạo hoặc cập nhật sản phẩm, frontend gửi `images` dưới dạng mảng URL theo thứ tự muốn hiển thị, ví dụ `["https://example.com/ao-den-truoc.jpg", "https://example.com/ao-den-sau.jpg"]`. Backend đặt ảnh đầu tiên làm ảnh chính và gán `display_order` từ 0. Gửi `[]` để xóa hết ảnh trong mảng tương ứng. Khi cập nhật, bỏ trường `images` hoặc gửi `null` để giữ nguyên ảnh.

## 7. Lấy token, gửi token và xử lý hết phiên

1. Gọi `POST /api/v1/auth/login` với `Content-Type: application/json`. Trường `username` chấp nhận tên đăng nhập hoặc email.

   ```json
   {"username": "dev-admin@example.test", "password": "<mật khẩu của tài khoản>"}
   ```

2. Khi đăng nhập thành công (`200`), lấy giá trị `access_token` trong response. Khi gọi API quản trị, gửi token trong HTTP header:

   ```http
   Authorization: Bearer <access_token>
   ```

3. Nếu một API cần xác thực trả `401` do token hết hạn hoặc không hợp lệ, frontend xóa token đã lưu và yêu cầu người dùng đăng nhập lại. Backend hiện chưa có endpoint refresh token.
4. Nếu API trả `403`, frontend thông báo tài khoản không có quyền hoặc đã bị vô hiệu hóa. Ví dụ, tài khoản CUSTOMER có token còn hạn vẫn nhận `403` khi gọi `/api/v1/admin/products`.

### 7.1. Quy tắc kiểm tra mật khẩu

Áp dụng cho hai endpoint:

- `POST /api/v1/auth/register` – Đăng ký tài khoản khách hàng.
- `POST /api/v1/auth/login` – Đăng nhập tài khoản.

Quy tắc xử lý:

- Mật khẩu đăng ký phải có tối thiểu 8 ký tự.
- Mật khẩu đăng ký và đăng nhập không được vượt quá 72 byte sau khi mã hóa UTF-8.
- Backend kiểm tra độ dài mật khẩu trước khi thực hiện băm hoặc xác thực bằng bcrypt.
- Backend không tự động cắt ngắn mật khẩu.
- Mật khẩu vượt giới hạn trả `422 VALIDATION_ERROR`.

Ví dụ cách tính độ dài mật khẩu:

| Dữ liệu | Số ký tự | Số byte UTF-8 | Kết quả kiểm tra độ dài |
|---|---|---|---|
| Ký tự `a` lặp 72 lần | 72 | 72 | Hợp lệ |
| Ký tự `a` lặp 73 lần | 73 | 73 | Không hợp lệ |
| Ký tự `á` lặp 36 lần | 36 | 72 | Hợp lệ |
| Ký tự `á` lặp 37 lần | 37 | 74 | Không hợp lệ |

### 7.2. Xử lý kết quả đăng nhập

| HTTP | Trường hợp | Xử lý phía Frontend |
|---|---|---|
| 200 | Đăng nhập thành công | Lưu access token và chuyển đến giao diện phù hợp với vai trò |
| 401 | Sai tên đăng nhập hoặc mật khẩu | Hiển thị thông báo đăng nhập không thành công |
| 403 | Tài khoản bị vô hiệu hóa | Thông báo tài khoản đã bị vô hiệu hóa |
| 422 | Mật khẩu vượt quá 72 byte hoặc dữ liệu đầu vào không hợp lệ | Hiển thị thông báo lỗi validation tương ứng |

### 7.3. Quy định tích hợp Frontend

- Kiểm tra độ dài mật khẩu theo số byte UTF-8 trước khi gửi yêu cầu.
- Có thể sử dụng `new TextEncoder().encode(password).length` trong JavaScript để tính số byte UTF-8.
- Không tự động cắt ngắn mật khẩu người dùng nhập.
- Khi nhận `422 VALIDATION_ERROR`, đọc thông tin lỗi trong `error.details` để hiển thị thông báo phù hợp với từng trường dữ liệu.
- Phân biệt lỗi `401` khi đăng nhập sai thông tin với lỗi `401` do token hết hạn khi gọi API cần xác thực.

## V2 · UC07–UC10

Tiền tố /api/v1. Dùng Bearer, JSON snake_case, ngày YYYY-MM-DD, thời điểm có múi giờ, tiền dạng chuỗi thập phân. GET danh sách nhận q, page từ 1, page_size 1–100 (mặc định 20), trả {"items":[],"page":1,"page_size":20,"total":0}. Chi tiết và thao tác ghi trả đối tượng trực tiếp. POST tạo NCC và PO trả 201, nhận hàng kể cả retry trả 200.

Bảng đồng bộ với Admin #41. Tạm xếp chi tiết phiếu vào phần mở rộng để giữ 12 API chính và 3 API kho. Cần reviewer đối chiếu danh mục thiết kế gốc.

| Method | Path | Quyền và tham số |
|---|---|---|
| GET | /suppliers | SUPPLIER_MANAGE hoặc PO_CREATE hoặc PO_RECEIVE, is_active, q theo mã/tên/điện thoại |
| GET | /suppliers/{supplier_id} | Như danh sách, NCC dùng chung |
| POST | /suppliers | SUPPLIER_MANAGE, supplier_code, supplier_name, phone, tùy chọn email, contact_name, address, is_active |
| PATCH | /suppliers/{supplier_id} | SUPPLIER_MANAGE, cập nhật từng trường kể cả is_active, giữ lịch sử |
| GET | /purchase-orders | PO_CREATE hoặc PO_RECEIVE, branch_id, supplier_id, status, q |
| GET | /purchase-orders/{po_id} | Như danh sách, kèm items |
| POST | /purchase-orders | PO_CREATE, supplier_id, branch_id, items, tùy chọn expected_delivery_date, note |
| PATCH | /purchase-orders/{po_id} | PO_CREATE, chỉ DRAFT. items thay toàn bộ nếu truyền |
| POST | /purchase-orders/{po_id}/confirm | PO_CREATE, DRAFT → PENDING_RECEIPT |
| POST | /purchase-orders/{po_id}/cancel | PO_CREATE, DRAFT hoặc PENDING_RECEIPT chưa nhận → CANCELLED, reason tùy chọn |
| POST | /purchase-orders/{po_id}/receipts | PO_RECEIVE, Idempotency-Key UUID, items và note |
| GET | /purchase-receipts | PO_CREATE hoặc PO_RECEIVE, branch_id, po_id, q |
| GET | /purchase-receipts/{receipt_id} | Quyền đọc phiếu, mở rộng cho Admin |
| GET | /inventory | INVENTORY_VIEW, branch_id, product_id, variant_id, stock_status (out_of_stock ≤ 0, low_stock dương đến reorder_level, in_stock trên ngưỡng) |
| GET | /inventory/variants/{variant_id} | INVENTORY_VIEW, tổng và branches trong phạm vi được cấp |
| GET | /inventory/movements | INVENTORY_VIEW, branch_id, variant_id, movement_type, date_from và date_to bao gồm cả ngày theo giờ Việt Nam |

ADMIN có quyền tương ứng xem mọi chi nhánh hoạt động. Người khác cần user_branch_access kể cả khi không lọc. Backend lấy nhân viên từ phiên xác thực. 401 chưa xác thực, 403 thiếu quyền, 404 không tìm thấy, 409 trùng mã, trạng thái hoặc lượng xung đột, 422 dữ liệu sai, 400 lỗi quy tắc nghiệp vụ.

Ví dụ tạo PO và các trường chính trả về

~~~json
{"branch_id":2,"supplier_id":1,"items":[{"variant_id":1,"ordered_qty":3,"unit_cost":"10.50"}]}
~~~
~~~json
{"po_id":7,"status":"DRAFT","total_amount":"31.50","items":[{"po_item_id":12,"variant_id":1,"ordered_qty":3,"received_qty":0,"unit_cost":"10.50","line_total":"31.50"}]}
~~~

Sau confirm, gửi POST /purchase-orders/7/receipts với Idempotency-Key do client tạo một lần mỗi đợt. Giữ nguyên UUID khi mất phản hồi. Cùng PO, người nhận, dòng, số lượng và ghi chú trả lại cùng receipt_id kể cả khi đã hoàn tất. Đổi nội dung cùng khóa trả 409. Đợt thực nhận mới dùng UUID mới. Nhận thiếu chuyển PARTIALLY_RECEIVED, đủ mọi dòng chuyển COMPLETED.

~~~json
{"note":"Đợt 1","items":[{"po_item_id":12,"variant_id":1,"received_qty":2}]}
~~~

### Tra cứu chi nhánh dùng chung cho Admin

GET /api/v1/procurement/branches trả Page với branch_id, branch_code, branch_name và is_active. Chỉ trả chi nhánh hoạt động thuộc phạm vi PO_CREATE, PO_RECEIVE hoặc INVENTORY_VIEW. Nhận q, page và page_size. Đây là tra cứu phụ trợ cho bộ chọn chi nhánh của #41, nằm ngoài bảng 16 thao tác bên trên. GET /api/v1/branches dành riêng cho quản lý chi nhánh (#38).

Bên gọi cần giữ Idempotency-Key theo người dùng và PO khi thử lại. Sau lỗi mạng gửi lại trong cùng tab với cùng nội dung. Sau khi nhận kết quả thành công, client bỏ khóa. Khi xung đột, đối chiếu lịch sử và số lượng còn lại trước khi lập đợt mới. Nếu đã đóng tab hoặc đổi thiết bị cũng phải kiểm tra lịch sử trước khi nhập lại.

## 8. Quản lý địa chỉ nhận hàng của khách hàng (UC03)

Yêu cầu đăng nhập với vai trò `CUSTOMER`.

Backend xác định khách hàng thông qua access token. Frontend không truyền `user_id` trong request body.

### 8.1. Danh sách địa chỉ nhận hàng

`GET /api/v1/auth/me/addresses`

#### Tham số truy vấn

| Tham số | Kiểu dữ liệu | Mặc định | Mô tả |
|---|---|---|---|
| `page` | integer | `1` | Trang hiện tại, bắt đầu từ 1 |
| `page_size` | integer | `20` | Số địa chỉ mỗi trang, từ 1 đến 100 |

#### Ví dụ request

```http
GET /api/v1/auth/me/addresses?page=1&page_size=20
Authorization: Bearer <access_token>
```

#### Response thành công (`200 OK`)

```json
{
  "items": [
    {
      "address_id": 15,
      "user_id": 6,
      "recipient_name": "Nguyễn Văn An",
      "recipient_phone": "0901234567",
      "address_line": "123 Nguyễn Trãi",
      "ward": "Thanh Xuân",
      "district": "Thanh Xuân",
      "city": "Hà Nội",
      "is_default": true,
      "created_at": "2026-12-24T09:00:00+07:00",
      "updated_at": "2026-12-24T09:00:00+07:00"
    }
  ],
  "page": 1,
  "page_size": 20,
  "total": 1
}
```

Nếu khách hàng chưa có địa chỉ, backend trả `200 OK` với `items: []` và `total: 0`.

### 8.2. Thêm địa chỉ nhận hàng

`POST /api/v1/auth/me/addresses`

#### Request body

| Trường | Kiểu dữ liệu | Bắt buộc | Quy định |
|---|---|---|---|
| `recipient_name` | string | Có | Từ 1 đến 100 ký tự |
| `recipient_phone` | string | Có | Bắt đầu bằng `0` hoặc `+84`, theo sau là 9 chữ số với chữ số đầu từ 1 đến 9 |
| `address_line` | string | Có | Địa chỉ chi tiết, tối thiểu 1 ký tự |
| `ward` | string hoặc null | Không | Tối đa 100 ký tự |
| `district` | string hoặc null | Không | Tối đa 100 ký tự |
| `city` | string | Có | Từ 1 đến 100 ký tự |
| `is_default` | boolean | Không | Mặc định `false` |

#### Ví dụ request

```json
{
  "recipient_name": "Nguyễn Văn An",
  "recipient_phone": "0901234567",
  "address_line": "123 Nguyễn Trãi",
  "ward": "Thanh Xuân",
  "district": "Thanh Xuân",
  "city": "Hà Nội",
  "is_default": false
}
```

#### Response thành công (`201 Created`)

Ví dụ khi khách hàng tạo địa chỉ đầu tiên.

```json
{
  "address_id": 15,
  "user_id": 6,
  "recipient_name": "Nguyễn Văn An",
  "recipient_phone": "0901234567",
  "address_line": "123 Nguyễn Trãi",
  "ward": "Thanh Xuân",
  "district": "Thanh Xuân",
  "city": "Hà Nội",
  "is_default": true,
  "created_at": "2026-12-24T09:00:00+07:00",
  "updated_at": "2026-12-24T09:00:00+07:00"
}
```

#### Quy tắc nghiệp vụ

- Địa chỉ đầu tiên được tự động đặt làm địa chỉ mặc định, kể cả khi gửi `is_default: false`.
- Mỗi khách hàng có tối đa một địa chỉ mặc định.
- Khi thêm địa chỉ mới với `is_default: true`, backend bỏ trạng thái mặc định của địa chỉ cũ.
- Các trường ngoài schema bị từ chối với mã `422 VALIDATION_ERROR`.

### 8.3. Cập nhật địa chỉ nhận hàng

`PUT /api/v1/auth/me/addresses/{address_id}`

| Tham số đường dẫn | Kiểu dữ liệu | Quy định |
|---|---|---|
| `address_id` | integer | Từ 1 đến 2147483647 |

API hỗ trợ cập nhật từng phần. Frontend chỉ cần gửi các trường muốn thay đổi.

#### Ví dụ request

```http
PUT /api/v1/auth/me/addresses/15
Authorization: Bearer <access_token>
Content-Type: application/json
```

```json
{
  "recipient_name": "Nguyễn Văn Bình",
  "recipient_phone": "0987654321",
  "address_line": "456 Nguyễn Trãi",
  "is_default": true
}
```

#### Response thành công (`200 OK`)

```json
{
  "address_id": 15,
  "user_id": 6,
  "recipient_name": "Nguyễn Văn Bình",
  "recipient_phone": "0987654321",
  "address_line": "456 Nguyễn Trãi",
  "ward": "Thanh Xuân",
  "district": "Thanh Xuân",
  "city": "Hà Nội",
  "is_default": true,
  "created_at": "2026-12-24T09:00:00+07:00",
  "updated_at": "2026-12-24T09:30:00+07:00"
}
```

#### Quy tắc cập nhật

- Chỉ được cập nhật địa chỉ thuộc tài khoản đang đăng nhập.
- Các trường không được gửi lên sẽ giữ nguyên giá trị.
- `ward` và `district` có thể nhận `null` để xóa dữ liệu.
- Các trường còn lại không được nhận `null`.
- Để chuyển địa chỉ mặc định, gửi `is_default: true` cho địa chỉ mới.
- Không được gửi `is_default: false` cho địa chỉ đang là mặc định. Trường hợp này trả `400 DEFAULT_ADDRESS_REQUIRED`.

### 8.4. Xóa địa chỉ nhận hàng

`DELETE /api/v1/auth/me/addresses/{address_id}`

#### Ví dụ request

```http
DELETE /api/v1/auth/me/addresses/15
Authorization: Bearer <access_token>
```

#### Response thành công (`204 No Content`)

Response không có nội dung. Frontend không gọi `response.json()` đối với kết quả này.

#### Quy tắc nghiệp vụ

- Khách hàng chỉ được xóa địa chỉ của chính mình.
- Khi xóa địa chỉ mặc định, backend tự động chọn một địa chỉ còn lại làm mặc định nếu có.
- Khi xóa địa chỉ cuối cùng, danh sách địa chỉ trở thành danh sách rỗng.
- Địa chỉ không tồn tại hoặc thuộc khách hàng khác trả `404 ADDRESS_NOT_FOUND`.

### 8.5. Quy định tích hợp Frontend

- Sử dụng access token của khách hàng đang đăng nhập.
- Không gửi `user_id`, `address_id`, `created_at` hoặc `updated_at` trong request body.
- Sau khi thêm, sửa hoặc xóa địa chỉ, tải lại danh sách để đồng bộ trạng thái mặc định.
- Hiển thị trạng thái chưa có địa chỉ khi `total` bằng 0.
- Khi muốn đổi địa chỉ mặc định, chỉ gửi một request cập nhật địa chỉ được chọn.

## 9. Quản lý tài khoản nhân viên và phân quyền (UC04)

Tất cả endpoint thuộc UC04 yêu cầu đăng nhập với vai trò `ADMIN`.

### 9.1. Vai trò và phạm vi chi nhánh

| Mã vai trò | Ý nghĩa |
|---|---|
| `BRANCH_MANAGER` | Quản lý chi nhánh |
| `WAREHOUSE_STAFF` | Nhân viên kho |
| `SALES_STAFF` | Nhân viên bán hàng |

Quy tắc phân quyền:

- Mỗi nhân viên phải được gán đúng một vai trò và một chi nhánh.
- Vai trò hợp lệ gồm `BRANCH_MANAGER`, `WAREHOUSE_STAFF` và `SALES_STAFF`.
- Không cho phép gán nhiều vai trò hoặc nhiều chi nhánh cho cùng một nhân viên.
- Chỉ được gán chi nhánh tồn tại và đang hoạt động.
- Nhân viên chỉ được phép thực hiện nghiệp vụ trong phạm vi chi nhánh được phân công và theo quyền của vai trò hiện tại.
- Khi thay đổi chi nhánh, quyền truy cập chi nhánh cũ bị thu hồi.
- Khi thay đổi vai trò, quyền của vai trò cũ bị thu hồi.
- Không cho phép gán vai trò `ADMIN` hoặc `CUSTOMER` thông qua API nhân viên.
- Tài khoản có vai trò ngoài nhóm nhân viên không thuộc phạm vi quản lý của UC04.
- Tài khoản nhân viên có dữ liệu phân quyền cũ không hợp lệ sẽ bị từ chối truy cập các API sử dụng cơ chế kiểm tra quyền chi nhánh cho đến khi Admin phân công lại.

### 9.2. Danh sách, tìm kiếm và phân trang nhân viên

`GET /api/v1/staff`

#### Tham số truy vấn

| Tham số | Kiểu dữ liệu | Mặc định | Mô tả |
|---|---|---|---|
| `page` | integer | `1` | Trang hiện tại, bắt đầu từ 1 |
| `page_size` | integer | `20` | Số nhân viên mỗi trang, từ 1 đến 100 |
| `search` | string | null | Tìm kiếm theo username, email hoặc họ tên, tối đa 255 ký tự |
| `branch_id` | integer | null | Lọc theo ID chi nhánh, từ 1 đến 2147483647 |
| `is_active` | boolean | null | `true` lấy tài khoản hoạt động, `false` lấy tài khoản bị khóa |

#### Quy tắc xử lý

- Tìm kiếm không phân biệt chữ hoa và chữ thường.
- Có thể kết hợp tìm kiếm, chi nhánh và trạng thái.
- Bỏ qua `is_active` để lấy cả tài khoản hoạt động và bị khóa.
- Danh sách được sắp xếp tăng dần theo `user_id`.
- `total` là tổng số nhân viên phù hợp với điều kiện lọc trước khi phân trang.
- Mỗi nhân viên được phân công một vai trò và một chi nhánh.
- Khi lọc theo `branch_id`, kết quả chỉ bao gồm nhân viên được phân công tại chi nhánh tương ứng.

#### Ví dụ request

```http
GET /api/v1/staff?page=1&page_size=20&search=test_staff_01&branch_id=1&is_active=true
Authorization: Bearer <access_token>
```

#### Response thành công (`200 OK`)

```json
{
  "items": [
    {
      "user_id": 9,
      "username": "test_staff_01",
      "email": "test_staff_01@example.com",
      "full_name": "Nhân viên kiểm thử 01",
      "phone": "0901234567",
      "is_active": true,
      "roles": ["SALES_STAFF"],
      "branch_ids": [1],
      "created_at": "2026-12-24T09:00:00+07:00"
    }
  ],
  "page": 1,
  "page_size": 20,
  "total": 1
}
```

Nếu không tìm thấy nhân viên phù hợp, backend trả `200 OK` với `items: []` và `total: 0`.

### 9.3. Tạo tài khoản nhân viên

`POST /api/v1/staff`

#### Request body

| Trường | Kiểu dữ liệu | Bắt buộc | Quy định |
|---|---|---|---|
| `username` | string | Có | Từ 3 đến 50 ký tự, không trùng tên đăng nhập đã tồn tại |
| `email` | string | Có | Đúng định dạng email, tối đa 255 ký tự, không trùng email đã tồn tại |
| `password` | string | Có | Tối thiểu 8 ký tự, tối đa 72 byte UTF-8 |
| `full_name` | string | Có | Từ 1 đến 100 ký tự |
| `phone` | string hoặc null | Không | Từ 1 đến 20 ký tự nếu có giá trị |
| `roles` | array of string | Có | Bắt buộc chứa đúng 1 vai trò nhân viên hợp lệ |
| `branch_ids` | array of integer | Có | Bắt buộc chứa đúng 1 ID chi nhánh tồn tại và đang hoạt động |

#### Ví dụ request

```json
{
  "username": "test_staff_01",
  "email": "test_staff_01@example.com",
  "password": "Example@12345",
  "full_name": "Nhân viên kiểm thử 01",
  "phone": "0901234567",
  "roles": ["SALES_STAFF"],
  "branch_ids": [1]
}
```

Giá trị mật khẩu và ID chi nhánh trong ví dụ chỉ dùng để minh họa.

#### Response thành công (`201 Created`)

```json
{
  "user_id": 9,
  "username": "test_staff_01",
  "email": "test_staff_01@example.com",
  "full_name": "Nhân viên kiểm thử 01",
  "phone": "0901234567",
  "is_active": true,
  "roles": ["SALES_STAFF"],
  "branch_ids": [1],
  "created_at": "2026-12-24T09:00:00+07:00"
}
```

#### Quy tắc nghiệp vụ

- Tài khoản mới được tạo với `is_active: true`.
- Frontend không truyền `is_active` khi tạo mới.
- Backend thực hiện băm mật khẩu trước khi lưu.
- Response không chứa mật khẩu hoặc giá trị băm mật khẩu.
- Nếu tạo tài khoản hoặc gán quyền thất bại, backend rollback toàn bộ thay đổi trong transaction.

### 9.4. Cập nhật thông tin, khóa và mở khóa tài khoản

`PATCH /api/v1/staff/{user_id}`

| Tham số đường dẫn | Kiểu dữ liệu | Quy định |
|---|---|---|
| `user_id` | integer | Từ 1 đến 2147483647 |

#### Các trường được phép cập nhật

| Trường | Kiểu dữ liệu | Quy định |
|---|---|---|
| `email` | string | Email hợp lệ, không trùng tài khoản khác |
| `full_name` | string | Từ 1 đến 100 ký tự |
| `phone` | string hoặc null | Tối đa 20 ký tự, gửi `null` để xóa số điện thoại |
| `is_active` | boolean | `false` để khóa, `true` để mở khóa |

Frontend phải gửi ít nhất một trường cần cập nhật.

#### Ví dụ cập nhật thông tin

```http
PATCH /api/v1/staff/9
Authorization: Bearer <access_token>
Content-Type: application/json
```

```json
{
  "full_name": "Nguyễn Văn Kiểm Thử",
  "email": "test_staff_01_updated@example.com",
  "phone": "0987654321"
}
```

#### Response thành công (`200 OK`)

```json
{
  "user_id": 9,
  "username": "test_staff_01",
  "email": "test_staff_01_updated@example.com",
  "full_name": "Nguyễn Văn Kiểm Thử",
  "phone": "0987654321",
  "is_active": true,
  "roles": ["SALES_STAFF"],
  "branch_ids": [1],
  "created_at": "2026-12-24T09:00:00+07:00"
}
```

#### Ví dụ khóa tài khoản

```json
{
  "is_active": false
}
```

#### Ví dụ mở khóa tài khoản

```json
{
  "is_active": true
}
```

#### Ví dụ xóa số điện thoại

```json
{
  "phone": null
}
```

#### Quy tắc cập nhật

- Các trường không gửi lên giữ nguyên giá trị.
- Chỉ `phone` được phép nhận `null`.
- Không được cập nhật `username`, `password`, `roles` hoặc `branch_ids` qua endpoint này.
- Tài khoản bị khóa không thể đăng nhập.
- Trong thời gian tài khoản bị khóa, các yêu cầu sử dụng token đã cấp trước đó bị từ chối với HTTP `403`.
- Sau khi mở khóa, nhân viên có thể đăng nhập lại.

### 9.5. Cập nhật vai trò và phạm vi chi nhánh

`PUT /api/v1/staff/{user_id}/access`

| Tham số đường dẫn | Kiểu dữ liệu | Quy định |
|---|---|---|
| `user_id` | integer | Từ 1 đến 2147483647 |

#### Request body

| Trường | Kiểu dữ liệu | Bắt buộc | Quy định |
|---|---|---|---|
| `roles` | array of string | Có | Bắt buộc chứa đúng 1 vai trò nhân viên hợp lệ |
| `branch_ids` | array of integer | Có | Bắt buộc chứa đúng 1 ID chi nhánh tồn tại và đang hoạt động |

#### Ví dụ request

```http
PUT /api/v1/staff/9/access
Authorization: Bearer <access_token>
Content-Type: application/json
```

```json
{
  "roles": ["WAREHOUSE_STAFF"],
  "branch_ids": [2]
}
```

#### Response thành công (`200 OK`)

```json
{
  "user_id": 9,
  "username": "test_staff_01",
  "email": "test_staff_01_updated@example.com",
  "full_name": "Nguyễn Văn Kiểm Thử",
  "phone": "0987654321",
  "is_active": true,
  "roles": ["WAREHOUSE_STAFF"],
  "branch_ids": [2],
  "created_at": "2026-12-24T09:00:00+07:00"
}
```

#### Quy tắc nghiệp vụ

- PUT thay thế toàn bộ vai trò và phạm vi chi nhánh hiện tại của nhân viên.
- Mỗi nhân viên chỉ được gán đúng một vai trò và một chi nhánh.
- Frontend phải gửi đầy đủ cả `roles` và `branch_ids` trong mỗi yêu cầu cập nhật.
- Mỗi danh sách phải chứa đúng một phần tử.
- Không được gửi danh sách rỗng, nhiều phần tử hoặc phần tử trùng lặp.
- ID chi nhánh phải là số nguyên từ 1 đến 2147483647. Không gửi ID dưới dạng chuỗi.
- Chi nhánh được phân công phải tồn tại và đang hoạt động.
- Nếu dữ liệu đầu vào không hợp lệ, API trả về HTTP 422 với mã lỗi `VALIDATION_ERROR`.
- Nếu chi nhánh không tồn tại hoặc đã ngừng hoạt động, API trả về HTTP 400 với mã lỗi `INVALID_BRANCH`.
- Nếu cập nhật thất bại, backend giữ nguyên vai trò và chi nhánh trước đó.
- Gửi lại cùng vai trò và chi nhánh không tạo bản ghi phân quyền trùng lặp.
- Khi thay đổi vai trò hoặc chi nhánh thành công, quyền cũ bị thu hồi.
- Backend kiểm tra quyền hiện tại trong database khi xử lý yêu cầu có xác thực.
- Token còn hiệu lực có thể sử dụng quyền mới và bị từ chối đối với quyền đã thu hồi.

### 9.6. Quy định tích hợp Frontend

- Chỉ hiển thị chức năng quản lý nhân viên cho tài khoản `ADMIN`.
- Sử dụng `user_id` từ response làm định danh khi cập nhật nhân viên.
- Khi thay đổi điều kiện tìm kiếm hoặc lọc, đưa `page` về 1.
- Không gửi lại toàn bộ object response khi thực hiện PATCH.
- Sử dụng PATCH để cập nhật thông tin hoặc trạng thái tài khoản.
- Sử dụng PUT để thay thế vai trò và phạm vi chi nhánh.
- Khi cần đồng bộ quyền của tài khoản đang đăng nhập, gọi `GET /api/v1/auth/me`.
- Không lưu mật khẩu nhân viên trong localStorage, sessionStorage hoặc log ứng dụng.
- Sử dụng trường chọn đơn (Single Select) khi chọn vai trò nhân viên.
- Sử dụng trường chọn đơn (Single Select) khi chọn chi nhánh làm việc.
- Không sử dụng Multi Select để phân quyền nhân viên.
- Dù giao diện chỉ cho phép chọn một giá trị, Frontend vẫn phải gửi `roles` và `branch_ids` dưới dạng mảng chứa đúng một phần tử theo cấu trúc API.
- Khi chuyển chi nhánh, Frontend cần thông báo cho Admin rằng nhân viên sẽ mất quyền truy cập chi nhánh cũ.
- Khi thay đổi vai trò, Frontend cần thông báo cho Admin rằng quyền hạn của nhân viên sẽ được cập nhật theo vai trò mới.
- Không tự động chọn phần tử đầu tiên để che giấu dữ liệu phân quyền cũ không hợp lệ. Cần yêu cầu Admin phân công lại.

## 10. Mã lỗi và quy định tích hợp Frontend cho UC03, UC04

### 10.1. Cấu trúc response lỗi

Backend trả response lỗi theo cấu trúc thống nhất.

```json
{
  "success": false,
  "error": {
    "code": "ERROR_CODE",
    "message": "Thông báo lỗi",
    "details": null
  }
}
```

| Trường | Ý nghĩa |
|---|---|
| `success` | Luôn bằng `false` khi có lỗi theo cấu trúc này |
| `error.code` | Mã lỗi để Frontend xác định cách xử lý |
| `error.message` | Thông báo lỗi |
| `error.details` | Thông tin lỗi chi tiết hoặc `null` |

### 10.2. Mã lỗi dùng chung

| HTTP | Mã lỗi | Trường hợp |
|---|---|---|
| 401 | `HTTP_401` | Thiếu token, token hết hạn hoặc token không hợp lệ |
| 403 | `HTTP_403` | Tài khoản bị vô hiệu hóa hoặc không có quyền thực hiện thao tác |
| 422 | `VALIDATION_ERROR` | Request body, path parameter hoặc query parameter không hợp lệ |
| 500 | `INTERNAL_SERVER_ERROR` | Lỗi xử lý ngoài dự kiến |

### 10.3. Mã lỗi quản lý địa chỉ khách hàng (UC03)

| HTTP | Mã lỗi | Trường hợp |
|---|---|---|
| 400 | `DEFAULT_ADDRESS_REQUIRED` | Cố bỏ trạng thái mặc định của địa chỉ đang được chọn |
| 404 | `ADDRESS_NOT_FOUND` | Địa chỉ không tồn tại hoặc không thuộc khách hàng hiện tại |

### 10.4. Mã lỗi quản lý nhân viên (UC04)

| HTTP | Mã lỗi | Trường hợp |
|---|---|---|
| 400 | `INVALID_BRANCH` | Chi nhánh không tồn tại hoặc đã ngừng hoạt động |
| 404 | `STAFF_NOT_FOUND` | Nhân viên không tồn tại hoặc tài khoản nằm ngoài phạm vi quản lý nhân viên |
| 409 | `USERNAME_ALREADY_EXISTS` | Tên đăng nhập đã được sử dụng |
| 409 | `EMAIL_ALREADY_EXISTS` | Email đã được sử dụng |
| 409 | `ACCOUNT_CONFLICT` | Xung đột dữ liệu khi tạo hoặc cập nhật tài khoản |
| 409 | `STAFF_ACCESS_CONFLICT` | Xung đột dữ liệu khi cập nhật phân quyền |
| 500 | `STAFF_ROLE_NOT_FOUND` | Hệ thống chưa cấu hình đầy đủ vai trò nhân viên |

### 10.5. Ví dụ response lỗi

#### Trùng tên đăng nhập (`409 Conflict`)

```json
{
  "success": false,
  "error": {
    "code": "USERNAME_ALREADY_EXISTS",
    "message": "Tên đăng nhập đã được sử dụng",
    "details": null
  }
}
```

#### Chi nhánh không hợp lệ (`400 Bad Request`)

```json
{
  "success": false,
  "error": {
    "code": "INVALID_BRANCH",
    "message": "Chi nhánh không tồn tại hoặc đã ngừng hoạt động",
    "details": null
  }
}
```

#### Không tìm thấy nhân viên (`404 Not Found`)

```json
{
  "success": false,
  "error": {
    "code": "STAFF_NOT_FOUND",
    "message": "Không tìm thấy nhân viên",
    "details": null
  }
}
```

#### Dữ liệu đầu vào không hợp lệ (`422 Unprocessable Content`)

```json
{
  "success": false,
  "error": {
    "code": "VALIDATION_ERROR",
    "message": "Du lieu dau vao khong hop le",
    "details": [
      {
        "field": "body.username",
        "message": "String should have at least 3 characters"
      }
    ]
  }
}
```

### 10.6. Hướng dẫn xử lý lỗi phía Frontend

| HTTP | Hướng xử lý |
|---|---|
| 400 | Hiển thị thông báo nghiệp vụ và yêu cầu kiểm tra lại dữ liệu |
| 401 | Kiểm tra phiên đăng nhập và yêu cầu đăng nhập lại khi token hết hạn |
| 403 | Thông báo tài khoản bị vô hiệu hóa hoặc không đủ quyền |
| 404 | Thông báo không tìm thấy dữ liệu và tải lại danh sách |
| 409 | Giữ dữ liệu trên form, thông báo xung đột và yêu cầu người dùng kiểm tra lại |
| 422 | Đọc `error.details` để hiển thị lỗi tương ứng với từng trường |
| 500 | Hiển thị thông báo lỗi hệ thống và cho phép người dùng thử lại sau |

Frontend nên xử lý theo `error.code` thay vì so sánh nội dung `error.message`, vì nội dung thông báo có thể thay đổi.

Đối với `VALIDATION_ERROR`, trường `field` có thể mang các giá trị như `body`, `body.email`, `body.roles.0`, `query.page` hoặc `path.user_id`.