# RETAIL_WEB – Frontend Customer (Issue #13)

## 1. Cấu trúc tính năng đã triển khai

**Phân hệ:** Giao diện khách hàng – xác thực và tra cứu sản phẩm  
**Công nghệ:** React 19 + Next.js 16 (App Router) + TypeScript + Tailwind CSS v4  
**Người phụ trách:** Vũ Mạnh Hiếu  
**Backend phối hợp:** Dương Đức Tiến – `backend/issue-12-catalog-api`  
**Database phối hợp:** Phạm Đức Thắng  
**Frontend Admin phối hợp:** Phạm Ngọc Tài

### 1.1. Nền tảng và cấu trúc ứng dụng

- Chuyển frontend từ Vite sang Next.js, sử dụng Next.js App Router làm lớp khởi chạy ứng dụng.
- Sử dụng React, TypeScript và Tailwind CSS v4.
- Giữ lại các component và phần giao diện quản trị dùng chung để tích hợp với phân hệ Admin của nhóm.
- Các màn hình React hiện có được tổ chức trong `src/screens/`; component dùng chung nằm trong `src/components/`.
- `src/app/layout.tsx` cung cấp root layout của Next.js; route catch-all tại `src/app/[[...path]]/page.tsx` khởi chạy ứng dụng React hiện tại. Các đường dẫn chức năng được xử lý trong lớp định tuyến phía client hiện có.

### 1.2. Xác thực khách hàng

- Trang đăng nhập khách hàng tại `/customer/login`.
- Trang đăng ký khách hàng tại `/customer/register`.
- Tích hợp với API xác thực dùng chung của Backend:
  - `POST /api/v1/auth/register` – đăng ký tài khoản.
  - `POST /api/v1/auth/login` – đăng nhập và nhận JWT.
  - `GET /api/v1/auth/me` – xác minh phiên đăng nhập hiện tại.
- Sử dụng chung `AdminContext` và API client để quản lý phiên đăng nhập, token và xử lý phản hồi xác thực.
- Khu vực cửa hàng công khai có thể truy cập mà không cần đăng nhập; quyền Customer và quyền quản trị được phân biệt trong ứng dụng.

### 1.3. Danh mục và tra cứu sản phẩm

- Trang cửa hàng: `/shop`.
- Danh sách sản phẩm: `/shop/products`.
- Chi tiết sản phẩm: `/shop/products/:id`.
- Lấy danh mục từ Backend, hỗ trợ lọc sản phẩm theo danh mục.
- Lấy danh sách sản phẩm theo phân trang; hỗ trợ tìm kiếm theo tên/mã SKU và sắp xếp theo giá hoặc tên ở giao diện.
- Hiển thị thông tin sản phẩm gồm tên, mô tả, giá cơ bản, danh mục và ảnh đại diện.
- Trang chi tiết hiển thị bộ sưu tập ảnh và danh sách biến thể.
- Cho phép chọn biến thể theo dữ liệu Backend trả về; khi chọn, giao diện cập nhật SKU, màu sắc, kích thước, giá và ảnh tương ứng nếu có.
- Sản phẩm và biến thể không hoạt động được loại khỏi danh sách công khai theo quy tắc của Backend.

### 1.4. Kết nối API Catalog

Các API công khai của Backend Issue #12 được sử dụng:

| Phương thức | Endpoint | Mục đích |
|---|---|---|
| `GET` | `/api/v1/categories` | Lấy danh sách danh mục đang hoạt động |
| `GET` | `/api/v1/products?page=1&page_size=100` | Lấy danh sách sản phẩm có phân trang |
| `GET` | `/api/v1/products/{product_id}` | Lấy chi tiết sản phẩm, ảnh và biến thể |

Cấu trúc dữ liệu được ánh xạ từ API sang kiểu dữ liệu frontend:

- Sản phẩm: `product_id`, `category_id`, `product_name`, `slug`, `description`, `base_price`, `is_active`, `thumbnail_url`.
- Biến thể: `variant_id`, `sku`, `color`, `size`, `price`, `is_active`, `images`.
- Ảnh: `image_id`, `image_url`, `is_primary`, `display_order`.
- Phân trang: `items`, `total`, `page`, `page_size`.

**Lưu ý về tồn kho:** Response Catalog hiện tại của Backend chưa cung cấp `on_hand_qty` và `reserved_qty` trong `VariantOut`. Vì vậy, dữ liệu tồn kho không được suy diễn từ giá trị mặc định ở frontend; cần API tồn kho riêng hoặc bổ sung trường tồn khả dụng vào contract nếu nghiệp vụ yêu cầu hiển thị số lượng chính xác.

## 2. Hướng dẫn cấu hình và chạy trên Local

### 2.1. Yêu cầu môi trường

- Node.js phiên bản đáp ứng yêu cầu của Next.js 16 (từ 20.9 trở lên).
- npm.
- Python 3.11.
- PostgreSQL 16 trở lên (môi trường kiểm thử đã sử dụng PostgreSQL 18).
- Backend source từ branch `backend/issue-12-catalog-api`.

### 2.2. Cấu hình và chạy Backend

Lấy mã nguồn Backend từ branch `backend/issue-12-catalog-api`. Tạo môi trường Python và cài dependencies:

```powershell
cd backend

py -3.11 -m venv .venv
.\.venv\Scripts\Activate.ps1
python -m pip install --upgrade pip
pip install -r requirements.txt
```

Tạo file `backend/.env` từ `.env.example`, sau đó cấu hình database test và secret riêng cho môi trường local:

```env
DATABASE_URL=postgresql+psycopg://<username>:<password>@localhost:5432/<test_database>
SECRET_KEY=<local-development-secret>
ACCESS_TOKEN_EXPIRE_MINUTES=1440
```

Không commit `backend/.env` hoặc thông tin xác thực lên GitHub.

Đảm bảo PostgreSQL đang chạy và database test đã được tạo. Từ thư mục `backend`, chạy migration đến revision `010` và tạo dữ liệu development:

```powershell
alembic upgrade 010
alembic current
python -m scripts.seed_dev
```

Seed script tạo dữ liệu development cho tài khoản, vai trò, chi nhánh, danh mục, sản phẩm, biến thể, hình ảnh và tồn kho. Script yêu cầu thiết lập hoặc nhập mật khẩu seed cho các nhóm tài khoản; mỗi mật khẩu phải từ 12 đến 72 byte UTF-8. Không đưa mật khẩu seed vào README hoặc Git.

Khởi chạy Backend tại cổng `8012`:

```powershell
python -m uvicorn app.main:app --reload --port 8012
```

- Health check: `http://127.0.0.1:8012/health`
- Swagger UI: `http://127.0.0.1:8012/docs`
- OpenAPI JSON: `http://127.0.0.1:8012/openapi.json`

### 2.3. Cấu hình và chạy Next.js Frontend

Từ thư mục `frontend`, cài dependencies:

```powershell
npm ci
```

Tạo file `.env.local` nếu chưa có. Khi chạy local qua Next.js rewrites, để `NEXT_PUBLIC_API_BASE_URL` trống:

```env
NEXT_PUBLIC_API_BASE_URL=
```

`next.config.ts` chuyển tiếp các request `/api/*` và `/health` đến Backend tại `http://127.0.0.1:8012`. Nếu đổi địa chỉ hoặc cổng Backend, cập nhật destination tương ứng trong `next.config.ts` và khởi động lại Next.js.

Chạy ứng dụng:

```powershell
npm run dev
```

Frontend: `http://localhost:3000`

Các đường dẫn chính:

| Chức năng | Đường dẫn |
|---|---|
| Trang chủ cửa hàng | `http://localhost:3000/shop` |
| Danh sách sản phẩm | `http://localhost:3000/shop/products` |
| Chi tiết sản phẩm | `http://localhost:3000/shop/products/{id}` |
| Đăng nhập khách hàng | `http://localhost:3000/customer/login` |
| Đăng ký khách hàng | `http://localhost:3000/customer/register` |
| Đăng nhập quản trị | `http://localhost:3000/login` |
| Danh sách sản phẩm quản trị | `http://localhost:3000/products` |

Kiểm tra production build:

```powershell
npm run build
```

Chạy bản production sau khi build:

```powershell
npm run start
```

### 2.4. Kiểm tra nhanh API và proxy

Gọi trực tiếp Backend:

```powershell
Invoke-RestMethod "http://127.0.0.1:8012/health"
Invoke-RestMethod "http://127.0.0.1:8012/api/v1/categories"
Invoke-RestMethod "http://127.0.0.1:8012/api/v1/products?page=1&page_size=100"
```

Gọi qua Next.js proxy:

```powershell
Invoke-RestMethod "http://localhost:3000/health"
Invoke-RestMethod "http://localhost:3000/api/v1/categories"
Invoke-RestMethod "http://localhost:3000/api/v1/products?page=1&page_size=100"
```

Đối chiếu danh sách và chi tiết sản phẩm giữa Swagger, Backend trực tiếp và giao diện Customer để xác nhận dữ liệu cùng xuất phát từ database test.

## 3. Kết quả kiểm thử tích hợp thực tế

**Môi trường kiểm thử:**

- **Frontend:** React 19 + Next.js 16.4.6 + TypeScript + Tailwind CSS v4; development server cổng `3000`.
- **Backend:** FastAPI từ branch `backend/issue-12-catalog-api`; Uvicorn cổng `8012`; Swagger tại `http://127.0.0.1:8012/docs`.
- **Database:** PostgreSQL local; database test đã áp dụng Alembic revision `010` và dữ liệu development từ `scripts/seed_dev.py`.
- **Proxy:** Next.js rewrites `/api/*` và `/health` đến Backend `127.0.0.1:8012`.

| STT | Kịch bản kiểm thử | Kết quả kiểm thử | Trạng thái |
|:---:|---|---|:---:|
| 1 | Cài dependencies và kiểm tra production build (`npm ci`, `npm run build`) | Dependencies cài đặt thành công; Next.js build hoàn tất, không có lỗi TypeScript | **PASS** |
| 2 | Kiểm tra Backend health (`GET /health`) tại cổng `8012` | Backend trả `HTTP 200` và trạng thái `ok` | **PASS** |
| 3 | Lấy danh mục (`GET /api/v1/categories`) trực tiếp từ Backend | API trả `HTTP 200`; dữ liệu danh mục được đọc từ database test | **PASS** |
| 4 | Lấy danh sách sản phẩm (`GET /api/v1/products?page=1&page_size=100`) | API trả `HTTP 200`; response đúng cấu trúc phân trang `items`, `total`, `page`, `page_size` | **PASS** |
| 5 | Lấy chi tiết sản phẩm (`GET /api/v1/products/{product_id}`) | API trả `HTTP 200`; response gồm thông tin sản phẩm, ảnh và danh sách biến thể | **PASS** |
| 6 | Gọi health, categories và products qua Next.js rewrites | Request được chuyển tiếp đến Backend cổng `8012` và trả dữ liệu thành công | **PASS** |
| 7 | Tra cứu sản phẩm trên Customer Storefront | Danh sách sản phẩm và danh mục được tải từ API; tìm kiếm, lọc và sắp xếp được xử lý tại giao diện | **PASS** |
| 8 | Mở chi tiết và chọn biến thể | Trang chi tiết hiển thị thông tin sản phẩm, ảnh và biến thể; chọn biến thể cập nhật SKU, màu, kích thước và giá tương ứng | **PASS** |
| 9 | Kiểm tra sản phẩm/biến thể không hoạt động | API public chỉ trả các sản phẩm và biến thể hợp lệ theo điều kiện hiển thị của Backend | **PASS** |