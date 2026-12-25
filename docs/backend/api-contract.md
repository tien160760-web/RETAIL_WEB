# API Backend – Retail Web

Tài liệu bàn giao API cho Frontend Customer và Frontend Admin theo Issue #12, Issue #37 và Issue #38.

Phạm vi tài liệu bao gồm:

- Xác thực và quản lý phiên đăng nhập.
- Quản lý địa chỉ nhận hàng của khách hàng (UC03).
- Quản lý tài khoản nhân viên và phân quyền (UC04).
- Xem, tìm kiếm và lựa chọn sản phẩm (UC05).
- Quản lý danh mục, sản phẩm, biến thể và hình ảnh (UC06).
- Quản lý thông tin chi nhánh (UC26).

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
| ADMIN | GET | `/branches` | Tìm kiếm, lọc và phân trang danh sách chi nhánh |
| ADMIN | GET | `/branches/{branch_id}` | Lấy thông tin chi tiết chi nhánh |
| ADMIN | POST | `/branches` | Tạo chi nhánh mới |
| ADMIN | PATCH | `/branches/{branch_id}` | Cập nhật thông tin, người quản lý và trạng thái hoạt động của chi nhánh |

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
- Không được khóa tài khoản nhân viên đang được gán làm người quản lý chi nhánh.
- Nếu tài khoản đang quản lý chi nhánh, yêu cầu khóa tài khoản trả về HTTP `409 Conflict` với mã lỗi `STAFF_IS_BRANCH_MANAGER`.
- Admin phải gỡ hoặc thay đổi người quản lý tại chi nhánh tương ứng trước khi khóa tài khoản.
- Vẫn cho phép cập nhật họ tên, email và số điện thoại hợp lệ của người quản lý.
- Khi họ tên người quản lý thay đổi, API chi nhánh trả về `manager_name` theo thông tin mới nhất của tài khoản.
- Nếu yêu cầu cập nhật thất bại, toàn bộ thông tin và trạng thái tài khoản trước đó được giữ nguyên.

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
- Nhân viên đang được gán làm người quản lý chi nhánh phải duy trì vai trò `BRANCH_MANAGER` và phạm vi chi nhánh đang quản lý.
- Không được chuyển người quản lý sang vai trò khác hoặc chi nhánh khác khi chưa gỡ quyền quản lý tại chi nhánh hiện tại.
- Nếu yêu cầu thay đổi làm mất tính hợp lệ của người quản lý, API trả về HTTP `409 Conflict` với mã lỗi `STAFF_IS_BRANCH_MANAGER`.
- Cho phép gửi lại đúng vai trò `BRANCH_MANAGER` và chi nhánh hiện tại nếu chi nhánh vẫn đang hoạt động.
- Sau khi gỡ người quản lý thông qua API `PATCH /api/v1/branches/{branch_id}`, Admin có thể thực hiện thay đổi vai trò hoặc phạm vi chi nhánh theo quy tắc thông thường.
- Việc gán vai trò `BRANCH_MANAGER` và phạm vi chi nhánh cho nhân viên không tự động cập nhật `manager_user_id` của chi nhánh.
- Sau khi xác thực dữ liệu đầu vào, Backend ưu tiên kiểm tra xung đột với nhiệm vụ quản lý chi nhánh trước khi kiểm tra trạng thái chi nhánh được phân công.
- Nếu nhân viên đang quản lý chi nhánh và yêu cầu thay đổi làm mất tính hợp lệ của người quản lý, API trả về HTTP `409 STAFF_IS_BRANCH_MANAGER`, kể cả khi chi nhánh đích không tồn tại hoặc đã ngừng hoạt động.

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

## 10. Mã lỗi và quy định tích hợp Frontend cho UC03, UC04 và UC26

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
| 409 | `STAFF_IS_BRANCH_MANAGER` | Nhân viên đang quản lý chi nhánh và yêu cầu cập nhật sẽ làm mất tính hợp lệ của người quản lý |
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

#### Nhân viên đang quản lý chi nhánh (`409 Conflict`)

```json
{
  "success": false,
  "error": {
    "code": "STAFF_IS_BRANCH_MANAGER",
    "message": "Nhân viên đang quản lý chi nhánh. Vui lòng gỡ hoặc thay đổi người quản lý trước khi thực hiện thao tác này",
    "details": null
  }
}
```

Frontend cần thông báo cho Admin gỡ hoặc thay đổi người quản lý tại chi nhánh tương ứng trước khi thực hiện lại thao tác khóa tài khoản hoặc thay đổi phân quyền.

### 10.6. Hướng dẫn xử lý lỗi phía Frontend

| HTTP | Hướng xử lý |
|---|---|
| 400 | Hiển thị thông báo nghiệp vụ và yêu cầu kiểm tra lại dữ liệu |
| 401 | Kiểm tra phiên đăng nhập và yêu cầu đăng nhập lại khi token hết hạn |
| 403 | Thông báo tài khoản bị vô hiệu hóa hoặc không đủ quyền |
| 404 | Thông báo không tìm thấy dữ liệu và tải lại danh sách |
| 409 | Giữ dữ liệu trên form, thông báo xung đột và yêu cầu người dùng kiểm tra lại |
| 422 | Kiểm tra `error.code`. Với `VALIDATION_ERROR`, đọc `error.details` để hiển thị lỗi theo trường. Với lỗi nghiệp vụ, hiển thị thông báo phù hợp từ `error.message` |
| 500 | Hiển thị thông báo lỗi hệ thống và cho phép người dùng thử lại sau |

Frontend nên xử lý theo `error.code` thay vì so sánh nội dung `error.message`, vì nội dung thông báo có thể thay đổi.

Đối với `VALIDATION_ERROR`, trường `field` có thể mang các giá trị như `body`, `body.email`, `body.roles.0`, `query.page` hoặc `path.user_id`.

### 10.7. Mã lỗi quản lý chi nhánh (UC26)

| HTTP | Mã lỗi | Trường hợp |
|---|---|---|
| 401 | `HTTP_401` | Thiếu token, token không hợp lệ hoặc token hết hạn |
| 403 | `HTTP_403` | Tài khoản bị vô hiệu hóa hoặc không có quyền quản lý chi nhánh |
| 404 | `BRANCH_NOT_FOUND` | Không tìm thấy chi nhánh theo ID |
| 409 | `BRANCH_CODE_ALREADY_EXISTS` | Mã chi nhánh đã được sử dụng |
| 409 | `MANAGER_ALREADY_ASSIGNED` | Người quản lý đã được gán cho chi nhánh khác |
| 422 | `VALIDATION_ERROR` | Dữ liệu đầu vào, tham số đường dẫn hoặc tham số truy vấn không hợp lệ |
| 422 | `INVALID_BRANCH_MANAGER` | Người quản lý không tồn tại, tài khoản bị vô hiệu hóa hoặc không có đúng vai trò `BRANCH_MANAGER` |
| 422 | `MANAGER_BRANCH_MISMATCH` | Người quản lý không được phân công đúng một chi nhánh tương ứng với chi nhánh đang cập nhật |
| 500 | `INTERNAL_SERVER_ERROR` | Lỗi xử lý ngoài dự kiến |

## 11. Quản lý thông tin chi nhánh (UC26)

### 11.1. Tổng quan và phân quyền

Chức năng quản lý chi nhánh cho phép Admin tạo mới, tra cứu,
cập nhật thông tin, phân công người quản lý, kích hoạt và
ngừng hoạt động chi nhánh.

Tất cả endpoint thuộc UC26 yêu cầu đăng nhập với vai trò `ADMIN`.

#### Danh sách API

| Method | Endpoint | Chức năng | HTTP thành công |
|---|---|---|---|
| GET | `/api/v1/branches` | Danh sách chi nhánh | 200 |
| GET | `/api/v1/branches/{branch_id}` | Chi tiết chi nhánh | 200 |
| POST | `/api/v1/branches` | Tạo chi nhánh | 201 |
| PATCH | `/api/v1/branches/{branch_id}` | Cập nhật chi nhánh | 200 |

#### Header xác thực

```http
Authorization: Bearer <access_token>
```

Đối với POST và PATCH, gửi thêm header:

```http
Content-Type: application/json
```

#### Ma trận phân quyền

| Đối tượng | GET danh sách | GET chi tiết | POST | PATCH |
|---|---|---|---|---|
| Chưa đăng nhập | 401 | 401 | 401 | 401 |
| Token không hợp lệ hoặc hết hạn | 401 | 401 | 401 | 401 |
| CUSTOMER | 403 | 403 | 403 | 403 |
| SALES_STAFF | 403 | 403 | 403 | 403 |
| WAREHOUSE_STAFF | 403 | 403 | 403 | 403 |
| BRANCH_MANAGER | 403 | 403 | 403 | 403 |
| ADMIN đang hoạt động | 200 | 200 | 201 | 200 |

Tài khoản bị vô hiệu hóa nhận HTTP `403 Forbidden` khi sử dụng
token còn hạn.

Quyền quản lý thông tin chi nhánh thuộc Admin. Vai trò
`BRANCH_MANAGER` thực hiện các nghiệp vụ được phân quyền
trong phạm vi chi nhánh được giao.

### 11.2. Cấu trúc dữ liệu chi nhánh

Các API trả về thông tin chi nhánh theo cấu trúc sau.

| Trường | Kiểu dữ liệu | Có thể null | Ý nghĩa |
|---|---|---|---|
| `branch_id` | integer | Không | ID chi nhánh |
| `branch_code` | string | Không | Mã chi nhánh duy nhất |
| `branch_name` | string | Không | Tên chi nhánh |
| `address` | string | Không | Địa chỉ chi nhánh |
| `phone` | string | Có | Số điện thoại liên hệ |
| `manager_user_id` | integer | Có | ID tài khoản người quản lý |
| `manager_name` | string | Có | Họ tên người quản lý |
| `is_active` | boolean | Không | Trạng thái hoạt động |
| `created_at` | datetime | Không | Thời điểm tạo |
| `updated_at` | datetime | Không | Thời điểm cập nhật gần nhất |

#### Quy tắc dữ liệu

- `branch_id` là định danh duy nhất do Backend cấp.
- `branch_code` được chuẩn hóa thành chữ hoa trước khi lưu.
- `manager_name` được lấy từ `full_name` của tài khoản người quản lý.
- Khi chưa có người quản lý, `manager_user_id` và `manager_name` đều bằng `null`.
- Khi tài khoản người quản lý thay đổi họ tên, lần truy vấn tiếp theo trả về tên mới.
- Các trường thời gian sử dụng định dạng ISO 8601.
- `is_active = true` thể hiện chi nhánh đang hoạt động.
- `is_active = false` thể hiện chi nhánh đã ngừng hoạt động.

ID, tên, địa chỉ và số điện thoại trong các ví dụ dưới đây
chỉ dùng để minh họa.

### 11.3. Danh sách, tìm kiếm và phân trang chi nhánh

`GET /api/v1/branches`

#### Tham số truy vấn

| Tham số | Kiểu dữ liệu | Mặc định | Quy định |
|---|---|---|---|
| `page` | integer | `1` | Trang hiện tại, từ 1 đến 2147483647 |
| `page_size` | integer | `20` | Số chi nhánh mỗi trang, từ 1 đến 100 |
| `search` | string | null | Từ khóa tìm kiếm, tối đa 255 ký tự |
| `is_active` | boolean | null | Lọc theo trạng thái hoạt động |

#### Quy tắc xử lý

- Tìm kiếm theo mã chi nhánh, tên chi nhánh, địa chỉ hoặc số điện thoại.
- Tìm kiếm theo một phần từ khóa, không phân biệt chữ hoa và chữ thường.
- Bỏ qua khoảng trắng đầu và cuối từ khóa.
- Từ khóa rỗng hoặc chỉ chứa khoảng trắng được bỏ qua.
- Các ký tự `%` và `_` trong từ khóa được xử lý như ký tự tìm kiếm thông thường.
- Có thể kết hợp tìm kiếm, trạng thái và phân trang.
- `is_active=true` chỉ lấy chi nhánh đang hoạt động.
- `is_active=false` chỉ lấy chi nhánh đã ngừng hoạt động.
- Bỏ qua `is_active` để lấy cả hai trạng thái.
- Danh sách được sắp xếp giảm dần theo `branch_id`.
- Backend thực hiện tìm kiếm và lọc trước khi phân trang.
- `total` là tổng số chi nhánh phù hợp với điều kiện lọc trước khi phân trang.
- Trang vượt phạm vi trả về danh sách rỗng và giữ nguyên `total`.
- Tham số truy vấn không hợp lệ trả về HTTP `422`.

#### Ví dụ request

Lấy danh sách mặc định:

```http
GET /api/v1/branches
Authorization: Bearer <access_token>
```

Tìm kiếm theo mã chi nhánh:

```http
GET /api/v1/branches?search=HN
Authorization: Bearer <access_token>
```

Lọc chi nhánh đang hoạt động:

```http
GET /api/v1/branches?is_active=true
Authorization: Bearer <access_token>
```

Kết hợp tìm kiếm, trạng thái và phân trang:

```http
GET /api/v1/branches?page=1&page_size=20&search=HN&is_active=true
Authorization: Bearer <access_token>
```

#### Response thành công (`200 OK`)

```json
{
  "items": [
    {
      "branch_id": 3,
      "branch_code": "HN03",
      "branch_name": "Chi nhánh Thanh Xuân",
      "address": "123 Nguyễn Trãi, Thanh Xuân, Hà Nội",
      "phone": "0901234567",
      "manager_user_id": 11,
      "manager_name": "Nguyễn Văn An",
      "is_active": true,
      "created_at": "2026-12-25T08:00:00+07:00",
      "updated_at": "2026-12-25T10:00:00+07:00"
    },
    {
      "branch_id": 2,
      "branch_code": "HN02",
      "branch_name": "Chi nhánh Cầu Giấy",
      "address": "456 Xuân Thủy, Cầu Giấy, Hà Nội",
      "phone": null,
      "manager_user_id": null,
      "manager_name": null,
      "is_active": true,
      "created_at": "2026-12-24T08:00:00+07:00",
      "updated_at": "2026-12-24T08:00:00+07:00"
    }
  ],
  "page": 1,
  "page_size": 20,
  "total": 2
}
```

#### Response khi không có kết quả (`200 OK`)

```json
{
  "items": [],
  "page": 1,
  "page_size": 20,
  "total": 0
}
```

#### Response khi trang vượt phạm vi (`200 OK`)

Ví dụ có tổng cộng 2 chi nhánh phù hợp và Frontend yêu cầu trang 3
với kích thước trang bằng 20.

```json
{
  "items": [],
  "page": 3,
  "page_size": 20,
  "total": 2
}
```

### 11.4. Lấy thông tin chi tiết chi nhánh

`GET /api/v1/branches/{branch_id}`

#### Tham số đường dẫn

| Tham số | Kiểu dữ liệu | Bắt buộc | Quy định |
|---|---|---|---|
| `branch_id` | integer | Có | Từ 1 đến 2147483647 |

#### Ví dụ request

```http
GET /api/v1/branches/3
Authorization: Bearer <access_token>
```

#### Response thành công (`200 OK`)

```json
{
  "branch_id": 3,
  "branch_code": "HN03",
  "branch_name": "Chi nhánh Thanh Xuân",
  "address": "123 Nguyễn Trãi, Thanh Xuân, Hà Nội",
  "phone": "0901234567",
  "manager_user_id": 11,
  "manager_name": "Nguyễn Văn An",
  "is_active": true,
  "created_at": "2026-12-25T08:00:00+07:00",
  "updated_at": "2026-12-25T10:00:00+07:00"
}
```

#### Quy tắc nghiệp vụ

- Admin được xem cả chi nhánh đang hoạt động và đã ngừng hoạt động.
- Chi nhánh chưa được gán người quản lý trả về `manager_user_id` và `manager_name` bằng `null`.
- ID chi nhánh không hợp lệ trả về HTTP `422 VALIDATION_ERROR`.
- Chi nhánh không tồn tại trả về HTTP `404 BRANCH_NOT_FOUND`.

### 11.5. Tạo chi nhánh

`POST /api/v1/branches`

#### Request body

| Trường | Kiểu dữ liệu | Bắt buộc | Quy định |
|---|---|---|---|
| `branch_code` | string | Có | Từ 1 đến 50 ký tự, duy nhất trong hệ thống |
| `branch_name` | string | Có | Từ 1 đến 255 ký tự |
| `address` | string | Có | Không được rỗng |
| `phone` | string hoặc null | Không | Tối đa 20 ký tự, mặc định `null` |
| `is_active` | boolean | Không | Mặc định `true` |

#### Ví dụ request đầy đủ

```http
POST /api/v1/branches
Authorization: Bearer <access_token>
Content-Type: application/json
```

```json
{
  "branch_code": "HN04",
  "branch_name": "Chi nhánh Hà Đông",
  "address": "100 Quang Trung, Hà Đông, Hà Nội",
  "phone": "0987654321",
  "is_active": true
}
```

#### Ví dụ request tối thiểu

```json
{
  "branch_code": "HN05",
  "branch_name": "Chi nhánh Hoàng Mai",
  "address": "200 Giải Phóng, Hoàng Mai, Hà Nội"
}
```

#### Response thành công (`201 Created`)

Ví dụ response tương ứng với request đầy đủ.

```json
{
  "branch_id": 4,
  "branch_code": "HN04",
  "branch_name": "Chi nhánh Hà Đông",
  "address": "100 Quang Trung, Hà Đông, Hà Nội",
  "phone": "0987654321",
  "manager_user_id": null,
  "manager_name": null,
  "is_active": true,
  "created_at": "2026-12-25T11:00:00+07:00",
  "updated_at": "2026-12-25T11:00:00+07:00"
}
```

#### Quy tắc chuẩn hóa dữ liệu

- Loại bỏ khoảng trắng đầu và cuối các chuỗi dữ liệu.
- Mã chi nhánh được chuyển thành chữ hoa trước khi lưu.
- Mã chi nhánh chỉ chấp nhận chữ cái ASCII, chữ số, dấu gạch ngang và dấu gạch dưới.
- Mã chi nhánh phải phù hợp với biểu thức `^[A-Za-z0-9_-]+$`.
- Tên và địa chỉ không được rỗng hoặc chỉ chứa khoảng trắng.
- Số điện thoại chỉ chấp nhận chữ số và một dấu `+` tùy chọn ở đầu.
- Số điện thoại phải phù hợp với biểu thức `^\+?[0-9]+$`.
- `is_active` phải là giá trị boolean JSON.
- Không chấp nhận chuỗi `"true"`, `"false"` hoặc số `0`, `1` cho trường `is_active` trong request body.

#### Ví dụ chuẩn hóa mã chi nhánh

| Dữ liệu gửi lên | Kết quả |
|---|---|
| `hn01` | `HN01` |
| ` Hn01 ` | `HN01` |
| `hcm_02` | `HCM_02` |
| `dn-03` | `DN-03` |
| `HN 01` | Không hợp lệ |
| `HN@01` | Không hợp lệ |

#### Quy tắc nghiệp vụ

- Không cho phép trùng mã chi nhánh, kể cả mã thuộc chi nhánh đã ngừng hoạt động.
- Mã chi nhánh trùng trả về HTTP `409 BRANCH_CODE_ALREADY_EXISTS`.
- Cho phép tạo chi nhánh với trạng thái hoạt động hoặc ngừng hoạt động.
- Chi nhánh mới chưa có người quản lý.
- Không được truyền `manager_user_id` khi tạo chi nhánh.
- Không được truyền `branch_id`, `manager_name`, `created_at`, `updated_at` hoặc các trường ngoài request body.
- Muốn gán người quản lý, Admin sử dụng API cập nhật chi nhánh sau khi đã phân công nhân viên phù hợp.
- Nếu tạo chi nhánh thất bại, Backend rollback toàn bộ thay đổi của transaction.

### 11.6. Cập nhật thông tin chi nhánh

`PATCH /api/v1/branches/{branch_id}`

#### Tham số đường dẫn

| Tham số | Kiểu dữ liệu | Bắt buộc | Quy định |
|---|---|---|---|
| `branch_id` | integer | Có | Từ 1 đến 2147483647 |

#### Các trường được phép cập nhật

| Trường | Kiểu dữ liệu | Bắt buộc | Cho phép null |
|---|---|---|---|
| `branch_code` | string | Không | Không |
| `branch_name` | string | Không | Không |
| `address` | string | Không | Không |
| `phone` | string | Không | Có |
| `manager_user_id` | integer | Không | Có |
| `is_active` | boolean | Không | Không |

Các trường chuỗi áp dụng cùng quy tắc chuẩn hóa và giới hạn
độ dài như API tạo chi nhánh.

#### Ví dụ cập nhật thông tin

```http
PATCH /api/v1/branches/4
Authorization: Bearer <access_token>
Content-Type: application/json
```

```json
{
  "branch_name": "Chi nhánh Hà Đông Central",
  "address": "101 Quang Trung, Hà Đông, Hà Nội",
  "phone": "0912345678"
}
```

#### Response thành công (`200 OK`)

```json
{
  "branch_id": 4,
  "branch_code": "HN04",
  "branch_name": "Chi nhánh Hà Đông Central",
  "address": "101 Quang Trung, Hà Đông, Hà Nội",
  "phone": "0912345678",
  "manager_user_id": null,
  "manager_name": null,
  "is_active": true,
  "created_at": "2026-12-25T11:00:00+07:00",
  "updated_at": "2026-12-25T11:30:00+07:00"
}
```

#### Ví dụ thay đổi mã chi nhánh

```json
{
  "branch_code": "HN-HD-04"
}
```

#### Ví dụ xóa số điện thoại

```json
{
  "phone": null
}
```

#### Quy tắc cập nhật

- PATCH phải chứa ít nhất một trường được phép cập nhật.
- Các trường không gửi lên giữ nguyên giá trị.
- Chỉ `phone` và `manager_user_id` được phép nhận `null`.
- Gửi `phone = null` để xóa số điện thoại.
- Gửi `manager_user_id = null` để gỡ người quản lý.
- Cho phép giữ nguyên mã của chính chi nhánh đang cập nhật.
- Không được sử dụng mã đã thuộc về chi nhánh khác.
- Không cho phép cập nhật `branch_id`, `manager_name`, `created_at` hoặc `updated_at`.
- Request body rỗng hoặc chứa trường không được phép trả về HTTP `422 VALIDATION_ERROR`.
- Nếu cập nhật thất bại, toàn bộ dữ liệu trước đó được giữ nguyên.

### 11.7. Gán và gỡ người quản lý chi nhánh

Sử dụng API `PATCH /api/v1/branches/{branch_id}`.

#### Điều kiện gán người quản lý

- `manager_user_id` phải là số nguyên từ 1 đến 2147483647.
- Tài khoản người quản lý phải tồn tại và đang hoạt động.
- Tài khoản phải có đúng một vai trò là `BRANCH_MANAGER`.
- Tài khoản phải được phân công đúng một chi nhánh.
- Chi nhánh được phân công phải trùng với chi nhánh đang cập nhật.
- Một nhân viên không được đồng thời quản lý nhiều chi nhánh.

#### Ví dụ gán người quản lý

```http
PATCH /api/v1/branches/4
Authorization: Bearer <access_token>
Content-Type: application/json
```

```json
{
  "manager_user_id": 12
}
```

#### Response thành công (`200 OK`)

```json
{
  "branch_id": 4,
  "branch_code": "HN04",
  "branch_name": "Chi nhánh Hà Đông Central",
  "address": "101 Quang Trung, Hà Đông, Hà Nội",
  "phone": "0912345678",
  "manager_user_id": 12,
  "manager_name": "Trần Văn Bình",
  "is_active": true,
  "created_at": "2026-12-25T11:00:00+07:00",
  "updated_at": "2026-12-25T12:00:00+07:00"
}
```

#### Ví dụ gỡ người quản lý

```json
{
  "manager_user_id": null
}
```

Sau khi gỡ thành công, response trả về `manager_user_id`
và `manager_name` bằng `null`.

#### Quy tắc nghiệp vụ

- Cho phép gán lại chính người quản lý hiện tại nếu tài khoản vẫn đáp ứng các điều kiện.
- Cho phép thay thế người quản lý bằng một nhân viên hợp lệ khác.
- Gỡ người quản lý không xóa tài khoản nhân viên.
- Gỡ người quản lý không tự động thay đổi vai trò hoặc phạm vi chi nhánh của nhân viên.
- Thông tin người quản lý không hợp lệ trả về HTTP `422 INVALID_BRANCH_MANAGER`.
- Người quản lý đã quản lý chi nhánh khác trả về HTTP `409 MANAGER_ALREADY_ASSIGNED`.
- Phân công chi nhánh không phù hợp trả về HTTP `422 MANAGER_BRANCH_MISMATCH`.

### 11.8. Kích hoạt và ngừng hoạt động chi nhánh

Sử dụng API `PATCH /api/v1/branches/{branch_id}`.

#### Ngừng hoạt động chi nhánh

```http
PATCH /api/v1/branches/4
Authorization: Bearer <access_token>
Content-Type: application/json
```

```json
{
  "is_active": false
}
```

#### Kích hoạt lại chi nhánh

```json
{
  "is_active": true
}
```

#### Quy tắc nghiệp vụ

- Thay đổi trạng thái hoạt động không xóa bản ghi chi nhánh.
- Khi chỉ cập nhật trạng thái, thông tin chi nhánh và người quản lý được giữ nguyên.
- Admin vẫn có thể xem, chỉnh sửa và kích hoạt lại chi nhánh đã ngừng hoạt động.
- Mã chi nhánh đã ngừng hoạt động vẫn được giữ lại và không được sử dụng để tạo chi nhánh khác.
- Không tự động khóa tài khoản nhân viên khi chi nhánh ngừng hoạt động.
- Không tự động xóa phân công nhân viên tại chi nhánh.
- Không cho phép phân công nhân viên mới vào chi nhánh đã ngừng hoạt động.
- Các API nghiệp vụ sử dụng cơ chế `require_active_branch_access` từ chối thao tác tại chi nhánh đã ngừng hoạt động.
- Khi kích hoạt lại, nhân viên có phân công và vai trò hợp lệ có thể tiếp tục thực hiện các nghiệp vụ được phép.

#### Bảo toàn lịch sử giao dịch

Việc ngừng hoạt động hoặc kích hoạt lại chi nhánh giữ nguyên
dữ liệu giao dịch đã phát sinh, bao gồm các nhóm dữ liệu sau:

| Nhóm dữ liệu | Bảng liên quan |
|---|---|
| Đơn nhập hàng | `purchase_orders`, `purchase_order_items` |
| Phiếu nhập kho | `purchase_receipts`, `purchase_receipt_items` |
| Tồn kho | `inventory_levels` |
| Biến động kho | `stock_movements` |
| Đơn hàng | `orders`, `order_items` |
| Lịch sử trạng thái đơn hàng | `order_status_history` |
| Thanh toán | `payments` |
| Phân công nhân viên | `user_branch_access` |

Không cung cấp API DELETE chi nhánh trong phạm vi UC26.
Frontend sử dụng PATCH với trường `is_active` để thay đổi trạng thái.

### 11.9. Tích hợp quản lý nhân viên và chi nhánh

#### Quy trình tạo chi nhánh và gán người quản lý

1. Admin tạo chi nhánh đang hoạt động bằng `POST /api/v1/branches`.
2. Lấy `branch_id` từ response.
3. Tạo nhân viên bằng `POST /api/v1/staff` hoặc cập nhật phân quyền nhân viên hiện có bằng `PUT /api/v1/staff/{user_id}/access`.
4. Gán đúng vai trò `BRANCH_MANAGER` và chi nhánh vừa tạo cho nhân viên.
5. Lấy `user_id` của nhân viên.
6. Gán người quản lý bằng `PATCH /api/v1/branches/{branch_id}`.
7. Đọc lại chi tiết chi nhánh để đồng bộ dữ liệu hiển thị.

#### Ví dụ phân công nhân viên

```http
PUT /api/v1/staff/12/access
Authorization: Bearer <access_token>
Content-Type: application/json
```

```json
{
  "roles": ["BRANCH_MANAGER"],
  "branch_ids": [4]
}
```

#### Ví dụ gán người quản lý sau khi phân công

```http
PATCH /api/v1/branches/4
Authorization: Bearer <access_token>
Content-Type: application/json
```

```json
{
  "manager_user_id": 12
}
```

#### Quy trình thay đổi vai trò hoặc khóa tài khoản người quản lý

1. Kiểm tra chi nhánh nhân viên đang quản lý.
2. Gỡ người quản lý hiện tại hoặc thay thế bằng một nhân viên hợp lệ khác.
3. Xác nhận cập nhật chi nhánh thành công.
4. Thực hiện khóa tài khoản hoặc thay đổi vai trò và phạm vi chi nhánh.
5. Tải lại dữ liệu nhân viên và chi nhánh.

Nếu chưa gỡ hoặc thay đổi người quản lý, yêu cầu làm mất
tính hợp lệ của người quản lý trả về HTTP `409 STAFF_IS_BRANCH_MANAGER`.

Mỗi request là một transaction riêng. Nếu quy trình gồm nhiều
request và một bước thất bại, các bước đã hoàn thành trước đó
vẫn có thể đã được lưu. Frontend cần tải lại dữ liệu trước khi
cho phép Admin tiếp tục.

### 11.10. Ví dụ response lỗi

#### Trùng mã chi nhánh (`409 Conflict`)

```json
{
  "success": false,
  "error": {
    "code": "BRANCH_CODE_ALREADY_EXISTS",
    "message": "Mã chi nhánh đã tồn tại",
    "details": null
  }
}
```

#### Không tìm thấy chi nhánh (`404 Not Found`)

```json
{
  "success": false,
  "error": {
    "code": "BRANCH_NOT_FOUND",
    "message": "Không tìm thấy chi nhánh",
    "details": null
  }
}
```

#### Người quản lý không tồn tại (`422 Unprocessable Content`)

```json
{
  "success": false,
  "error": {
    "code": "INVALID_BRANCH_MANAGER",
    "message": "Người quản lý không tồn tại",
    "details": null
  }
}
```

#### Tài khoản người quản lý bị vô hiệu hóa (`422 Unprocessable Content`)

```json
{
  "success": false,
  "error": {
    "code": "INVALID_BRANCH_MANAGER",
    "message": "Tài khoản người quản lý đã bị vô hiệu hóa",
    "details": null
  }
}
```

#### Vai trò người quản lý không hợp lệ (`422 Unprocessable Content`)

```json
{
  "success": false,
  "error": {
    "code": "INVALID_BRANCH_MANAGER",
    "message": "Người quản lý phải có đúng vai trò BRANCH_MANAGER",
    "details": null
  }
}
```

#### Người quản lý đã quản lý chi nhánh khác (`409 Conflict`)

```json
{
  "success": false,
  "error": {
    "code": "MANAGER_ALREADY_ASSIGNED",
    "message": "Người quản lý đã được gán cho chi nhánh khác",
    "details": null
  }
}
```

#### Người quản lý không thuộc đúng chi nhánh (`422 Unprocessable Content`)

```json
{
  "success": false,
  "error": {
    "code": "MANAGER_BRANCH_MISMATCH",
    "message": "Người quản lý phải được phân công đúng chi nhánh này",
    "details": null
  }
}
```

### 11.11. Quy định tích hợp Frontend

#### Danh sách chi nhánh

- Chỉ hiển thị chức năng quản lý chi nhánh cho tài khoản `ADMIN`.
- Sử dụng `branch_id` làm định danh khi xem chi tiết hoặc cập nhật chi nhánh.
- Khi thay đổi từ khóa tìm kiếm hoặc bộ lọc trạng thái, đưa `page` về 1.
- Sử dụng `total` và `page_size` để tính tổng số trang.
- Không gửi tham số `is_active` khi cần lấy cả hai trạng thái.
- Khi chọn chi nhánh để phân công nhân viên, chỉ lấy chi nhánh đang hoạt động bằng `GET /api/v1/branches?is_active=true`.

#### Form tạo và cập nhật

- Không gửi `manager_user_id` trong request tạo chi nhánh.
- Không gửi lại toàn bộ object response khi thực hiện PATCH.
- Chỉ gửi các trường người dùng thực sự thay đổi.
- Không gửi chuỗi rỗng để xóa số điện thoại. Sử dụng `null`.
- Không gửi `null` cho các trường bắt buộc.
- Gửi `is_active` dưới dạng boolean JSON.
- Gửi `manager_user_id` dưới dạng số nguyên hoặc `null`.
- Sử dụng dữ liệu response thành công để cập nhật giao diện, bao gồm mã chi nhánh đã được Backend chuẩn hóa.

#### Lựa chọn người quản lý

- Sử dụng `GET /api/v1/staff` để lấy danh sách nhân viên.
- Có thể kết hợp `branch_id` và `is_active=true` để lấy danh sách tài khoản nhân viên đang hoạt động và được phân công tại chi nhánh tương ứng.
- Tham số `is_active` của API Staff thể hiện trạng thái tài khoản nhân viên.
- Khi cần xác định trạng thái hoạt động của chi nhánh, sử dụng trường `is_active` từ API Branch Management.
- Chỉ hiển thị ứng viên có đúng vai trò `BRANCH_MANAGER` và được phân công đúng chi nhánh.
- Lưu ý API Staff có phân trang khi xây dựng danh sách lựa chọn.
- Backend kiểm tra lại toàn bộ điều kiện gán người quản lý khi lưu.
- Hiển thị trạng thái chưa phân công khi `manager_user_id` và `manager_name` bằng `null`.

#### Thay đổi trạng thái

- Hiển thị xác nhận trước khi ngừng hoạt động chi nhánh.
- Thông báo cho Admin về ảnh hưởng đến nghiệp vụ và phân công nhân viên.
- Cho phép kích hoạt lại chi nhánh đã ngừng hoạt động.
- Giữ chức năng xem chi tiết đối với chi nhánh đã ngừng hoạt động.

#### Xử lý lỗi

- Sử dụng `error.code` để xác định cách xử lý.
- Với `BRANCH_CODE_ALREADY_EXISTS`, hiển thị lỗi tại trường mã chi nhánh.
- Với `INVALID_BRANCH_MANAGER`, yêu cầu Admin kiểm tra lại tài khoản người quản lý.
- Với `MANAGER_ALREADY_ASSIGNED`, thông báo người quản lý đã được gán cho chi nhánh khác.
- Với `MANAGER_BRANCH_MISMATCH`, yêu cầu kiểm tra lại phân công chi nhánh của nhân viên.
- Với `STAFF_IS_BRANCH_MANAGER`, hướng dẫn Admin gỡ hoặc thay đổi người quản lý trước khi cập nhật tài khoản nhân viên.
- Với `VALIDATION_ERROR`, đọc `error.details` và hiển thị lỗi theo từng trường nếu có.
- Các giá trị `field` có thể gồm `body`, `body.branch_code`, `body.branch_name`, `body.phone`, `body.manager_user_id`, `query.page`, `query.page_size`, `query.search` hoặc `path.branch_id`.
- Với lỗi có `field = body`, hiển thị thông báo ở cấp biểu mẫu.
- Giữ nguyên dữ liệu người dùng đã nhập khi request thất bại để người dùng có thể chỉnh sửa.