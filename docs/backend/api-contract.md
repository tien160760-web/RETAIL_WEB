# API danh mục và sản phẩm

Tài liệu bàn giao cho Frontend Customer và Frontend Admin theo issue #12.
Các đường dẫn dưới đây dùng tiền tố `/api/v1`. Request và response sử dụng JSON.
Khi gọi API Admin, gửi header `Authorization: Bearer <access_token>` của tài khoản có vai trò `ADMIN`.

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
