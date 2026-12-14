# Frontend Admin – RETAIL_WEB (Issue #14 – v1)

**Phân hệ:** Giao diện Quản trị & Quản lý Sản phẩm (Admin Backoffice)  
**Công nghệ:** React 19 + Next.js 15 (App Router) + TypeScript + Tailwind CSS v4  
**Người phụ trách:** Phạm Ngọc Tài  
**Người kiểm tra (Reviewer):** Vũ Mạnh Hiếu  
**Thành viên phối hợp:** Dương Đức Tiến, Phạm Đức Thắng  

---

## 1. Phạm vi tính năng đã triển khai (v1)

### 1.1. Khu vực quản trị & Phân quyền
- **Định tuyến quản trị Next.js App Router (`src/app/`):**
  - `/login` (`src/app/login/page.tsx`): Trang đăng nhập quản trị & đăng ký tài khoản khách hàng (xác thực trực tiếp qua Backend API, không dùng tài khoản mock hay đăng nhập fallback).
  - `/products` (`src/app/products/page.tsx`): Danh sách sản phẩm quản trị (cả trạng thái **Đang bán** và **Tạm ẩn**), hiển thị trạng thái đang tải, lỗi API kèm nút Thử lại, hoặc trạng thái trống.
  - `/products/new` (`src/app/products/new/page.tsx`): Mở trực tiếp form thêm sản phẩm mới.
  - `/products/[id]/edit` (`src/app/products/[id]/edit/page.tsx`): Mở trực tiếp form chỉnh sửa sản phẩm theo ID.
- **Bảo vệ Route & Đồng bộ Contract Auth (`src/components/layout/AdminShell.tsx`, `src/context/AdminContext.tsx`, `src/config/api.ts`):**
  - Gọi `POST /api/v1/auth/login` và `GET /api/v1/auth/me` khớp schema `roles` và `branch_ids: number[]`.
  - Tự động kiểm tra phiên qua `GET /api/v1/auth/me` khi tải lại trang hoặc khi người dùng nhập URL quản trị trực tiếp.
  - Tài khoản `CUSTOMER` bị chặn truy cập khu vực quản trị (hiển thị màn hình `403 Forbidden` kèm nút quay về `/shop`).
  - Xử lý tập trung phản hồi `401 Unauthorized` (xóa token, đưa về `/login` kèm thông báo) và `403 Forbidden`.

### 1.2. Quản lý sản phẩm, biến thể, hình ảnh & phân trang
- **Phân trang phía server & nạp biến thể thực:**
  - Kết nối trực tiếp `GET /api/v1/admin/products?page={page}&page_size={20|50|100}&category_id={id}` (hỗ trợ danh sách >100 sản phẩm, chuyển trang và thao tác sửa/ẩn ngay trên từng trang).
  - Tự động nạp chi tiết biến thể (`GET /api/v1/admin/products/{id}`) cho các sản phẩm trên trang hiện tại để hiển thị chính xác số lượng phân loại SKU, Màu sắc, Kích cỡ và khoảng giá.
- **Tải ảnh & quản lý ảnh bìa sản phẩm:**
  - Hỗ trợ tải tối đa 9 ảnh từ máy tính (JPG, PNG, WEBP, GIF, AVIF, tối đa 5MB) hoặc dán URL `http(s)://`, chọn ảnh bìa và xóa ảnh.
  - Endpoint `POST /local-upload` (`src/app/local-upload/route.ts`) kiểm tra quyền `ADMIN` trực tiếp phía server qua `GET /api/v1/auth/me` (trả `401`/`403` nếu không hợp lệ), lưu file runtime tại `frontend/uploads/` và phục vụ qua Route Handler động `GET /uploads/[filename]` (`src/app/uploads/[filename]/route.ts`) để không bị 404 khi chạy bản build (`next build && next start`).
  - **Tách biệt ảnh cấp sản phẩm và ảnh riêng của biến thể:** khi sửa tên, đổi ảnh bìa hoặc xóa ảnh bìa cuối (`images: []`), chỉ cập nhật/xóa ảnh cấp sản phẩm (`variant_id IS NULL`), giữ nguyên toàn bộ ảnh riêng của từng biến thể (`variant.images: null`).
- **Phân loại 2 cấp (Màu sắc × Kích cỡ):**
  - Tự động sinh bảng biến thể (Giá bán, Mã SKU), hỗ trợ áp dụng giá & tiền tố SKU đồng loạt.
  - **Phạm vi v1:** ẩn các trường tồn kho trên giao diện sản phẩm (chờ tích hợp phân hệ Kho ở giai đoạn tiếp theo).
- **Xác nhận từ Backend & giữ dữ liệu khi lỗi:**
  - Lấy danh mục từ `GET /api/v1/admin/categories`.
  - Tạo sản phẩm qua `POST /api/v1/admin/products`, sửa & ẩn/hiện qua `PUT /api/v1/admin/products/{id}`.
  - Chỉ thông báo thành công và đóng form sau khi Backend xác nhận `HTTP 200/201`; khi lỗi (`409` trùng SKU/slug, `422`, `403`), form giữ nguyên dữ liệu đã nhập để chỉnh sửa và gửi lại.
  - *Ghi chú v1:* ô lọc nhanh trên `/products` hiện lọc trên trang hiện tại; tìm kiếm SKU toàn cơ sở dữ liệu sẽ tích hợp sau khi Backend bổ sung API tìm kiếm.

---

## 2. Hướng dẫn cấu hình và chạy trên Local

### Bước 1: Cấu hình biến môi trường Frontend
Tạo file `frontend/.env.local` từ file mẫu `frontend/.env.example`:

```bash
cd frontend
cp .env.example .env.local
```

Nội dung `frontend/.env.local`:
```env
# Để trống để dùng Next.js Rewrites chuyển tiếp /api/* và /health -> BACKEND_INTERNAL_URL
# Hoặc chỉ định địa chỉ Backend trực tiếp khi triển khai 3 VM: NEXT_PUBLIC_API_BASE_URL=http://<ip-backend>:8012
NEXT_PUBLIC_API_BASE_URL=
BACKEND_INTERNAL_URL=http://127.0.0.1:8012
```

### Bước 2: Chạy Backend (`main`, đã gồm Issue #12) trên cổng `8012` và Seed dữ liệu mẫu
```bash
cd backend
pip install -r requirements.txt
alembic upgrade head
python -m scripts.seed_dev
python -m uvicorn app.main:app --host 0.0.0.0 --port 8012
```
- Kiểm tra Backend: `http://localhost:8012/health`
- Swagger API: `http://localhost:8012/docs`
- Tài khoản mẫu do `backend/scripts/seed_dev.py` tạo (mật khẩu đặt qua biến môi trường `SEED_*_PASSWORD`, tối thiểu 12 ký tự):
  - `dev-admin@example.test` (`ADMIN`)
  - `dev-manager-hanoi@example.test` (`BRANCH_MANAGER`)
  - `dev-warehouse@example.test` (`WAREHOUSE_STAFF`)
  - `dev-sales@example.test` (`SALES_STAFF`)
  - `dev-customer@example.test` (`CUSTOMER`)

### Bước 3: Chạy Frontend (Next.js)

**Chế độ phát triển (Development):**
```bash
cd frontend
npm ci
npm run dev
```

**Chế độ bản dựng (Production Build):**
```bash
cd frontend
npm ci
npm run build
npm run start
```
- Trang Quản trị (Admin): `http://localhost:3000/login` → `http://localhost:3000/products`
- Trang Khách hàng (Customer): `http://localhost:3000/shop` → `http://localhost:3000/shop/products`

---

## 3. Kết quả kiểm thử tích hợp thực tế (Issue #14 – v1)

> **Môi trường kiểm thử:** Next.js 15 (`localhost:3000`, `npm ci` + `next build` + `next start`) ↔ FastAPI Backend (`localhost:8012`, `main` / PR #23) ↔ PostgreSQL 18 (`retail_web`, migration `010` + `seed_dev.py`).

| STT | Kịch bản kiểm thử | Kết quả thực tế | Trạng thái |
| :---: | :--- | :--- | :---: |
| 1 | `npm ci --dry-run`, `npm run typecheck`, `npm run build` | Đồng bộ đầy đủ lockfile (`@img/sharp-*`), 0 lỗi TypeScript, build đủ toàn bộ route App Router (kể cả `/local-upload` và `/uploads/[filename]`) | **PASS** |
| 2 | Đăng nhập Admin (`POST /api/v1/auth/login` + `GET /api/v1/auth/me`), tải danh mục & sản phẩm | Trả `HTTP 200`, đọc đúng `roles` & `branch_ids`; bảng sản phẩm hiển thị đủ số phân loại SKU, Màu sắc và Kích cỡ từ `GET /admin/products/{id}` | **PASS** |
| 3 | Tạo sản phẩm kèm 2 biến thể (`POST /api/v1/admin/products`), tải ảnh từ máy và mở link ảnh trên bản `next start` | `POST /local-upload` kiểm tra quyền `ADMIN` (`401`/`403` nếu sai quyền); ảnh lưu và mở qua `GET /uploads/[filename]` trả `HTTP 200`; tạo SP trả `HTTP 201` | **PASS** |
| 4 | Sửa tên, đổi ảnh bìa & xóa ảnh bìa cuối của sản phẩm có 2 biến thể mang ảnh riêng (`PUT /api/v1/admin/products/{id}`) | Đổi/xóa ảnh bìa chỉ tác động ảnh cấp sản phẩm (`images: []`), ảnh riêng của cả 2 biến thể được giữ nguyên 100% | **PASS** |
| 5 | Ẩn sản phẩm (`is_active: false`) & đối chiếu trang Khách hàng / API công khai | `PUT` trả `HTTP 200` (`is_active: false`); API công khai `GET /api/v1/products/{id}` trả `HTTP 404` | **PASS** |
| 6 | Phân trang Admin với >100 sản phẩm (`105` sản phẩm, `page_size=100`) | Trang 1 trả 100 SP, Trang 2 trả 5 SP còn lại; sửa & ẩn sản phẩm ngay trên Trang 2 trả `HTTP 200` | **PASS** |
| 7 | Kiểm tra phân quyền (`401` thiếu token, `403` token `CUSTOMER`) và trùng SKU (`409`) | Thiếu token trả `401`, `CUSTOMER` bị chặn `403` ở cả giao diện, API sản phẩm và API upload; trùng SKU trả `409` và giữ nguyên form | **PASS** |

---

# Frontend Customer – RETAIL_WEB (Issue #13)

*(Bổ sung từ PR #22 và cập nhật đồng bộ với tích hợp PR #24 + API contract PR #28)*

**Phân hệ:** Giao diện khách hàng – Xác thực và Tra cứu sản phẩm (Customer Storefront)  
**Công nghệ:** React 19 + Next.js 15 (App Router) + TypeScript + Tailwind CSS v4  
**Người phụ trách:** Vũ Mạnh Hiếu  
**Backend phối hợp:** Dương Đức Tiến – `backend/issue-12-catalog-api`, `backend/catalog-search-variants` (PR #28)  
**Database phối hợp:** Phạm Đức Thắng  
**Frontend Admin phối hợp:** Phạm Ngọc Tài

---

## 1. Cấu trúc tính năng đã triển khai (Issue #13)

### 1.1. Nền tảng và cấu trúc ứng dụng
- Tích hợp cùng khu vực quản trị trên nền **Next.js 15 App Router**, React 19, TypeScript và Tailwind CSS v4.
- Tổ chức mã nguồn phân hệ Customer:
  - Route App Router: `src/app/shop/page.tsx`, `src/app/shop/products/page.tsx`, `src/app/shop/products/[id]/page.tsx`, `src/app/customer/login/page.tsx`, `src/app/customer/register/page.tsx`.
  - Màn hình & component: `src/views/customer/*`, `src/components/customer/*`, `src/styles/customer.css`.
  - Service & hook dữ liệu: `src/services/customerCatalog.ts`, `src/hooks/useCustomerCatalog.ts`.
- Chia sẻ chung `AdminContext` và API client (`src/config/api.ts`) để quản lý phiên đăng nhập JWT và phân biệt quyền `CUSTOMER` với tài khoản quản trị.

### 1.2. Xác thực khách hàng
- Trang đăng nhập khách hàng tại `/customer/login`.
- Trang đăng ký khách hàng tại `/customer/register`.
- Tích hợp với API xác thực dùng chung của Backend:
  - `POST /api/v1/auth/register` – đăng ký tài khoản khách hàng.
  - `POST /api/v1/auth/login` – đăng nhập và nhận JWT.
  - `GET /api/v1/auth/me` – xác minh phiên đăng nhập hiện tại.
- Khu vực cửa hàng công khai (`/shop`, `/shop/products`, `/shop/products/:id`) có thể truy cập mà không cần đăng nhập; tài khoản `CUSTOMER` bị chặn `403 Forbidden` khi truy cập các route quản trị (`/products*`).

### 1.3. Danh mục, tìm kiếm, sắp xếp, phân trang và chi tiết sản phẩm
- **Trang chủ cửa hàng (`/shop`):** hiển thị danh mục đang hoạt động và sản phẩm nổi bật (`GET /api/v1/products?page=1&page_size=8`).
- **Danh sách sản phẩm (`/shop/products`):**
  - Phân trang phía server theo API (`page`, `page_size=20`, tính `totalPages` từ `total` và `page_size`), đồng bộ URL `?page=...`, hỗ trợ nút **Trang trước / số trang / Trang sau** và tự động điều chỉnh nếu trang vượt quá tổng số trang thực tế.
  - Lọc danh mục theo `category_id` qua API.
  - Tìm kiếm toàn danh mục qua tham số `q` (tối đa 255 ký tự) theo tên sản phẩm, mô tả hoặc mã SKU của biến thể đang hoạt động.
  - Sắp xếp toàn danh mục qua tham số `sort` của Backend (`newest`, `price_asc`, `price_desc`); sản phẩm có `display_price: null` được xếp cuối ở cả hai chiều giá.
  - Tự động đưa `page` về `1` khi thay đổi từ khóa `q`, danh mục `category_id` hoặc thứ tự sắp xếp `sort`.
- **Hiển thị giá (`display_price`):**
  - Danh sách và thẻ sản phẩm dùng trực tiếp `display_price` từ Backend (giá thấp nhất trong các biến thể đang hoạt động).
  - Nếu `display_price` là `null` (không còn biến thể đang hoạt động), hiển thị **"Tạm ngừng bán"** và **không** dùng `base_price` thay thế.
- **Chi tiết sản phẩm (`/shop/products/:id`):**
  - Gọi `GET /api/v1/products/{product_id}` lấy đầy đủ thông tin sản phẩm, bộ sưu tập ảnh và các biến thể đang hoạt động.
  - Khi chọn biến thể, cập nhật SKU, màu sắc, kích thước, `price` của biến thể được chọn và ảnh tương ứng nếu có; nếu không có biến thể hoạt động và `display_price` là `null`, hiển thị **"Tạm ngừng bán"**.
  - **Xử lý 404 tức thời không cần F5:** không dùng fallback cache cũ khi API trả `404` (`PRODUCT_NOT_FOUND`); tự đồng bộ qua `BroadcastChannel`/`localStorage` khi Admin ẩn/cập nhật sản phẩm và tự re-fetch khi quay lại tab (`visibilitychange`, `focus`, `pageshow`), chuyển ngay sang màn hình **"Không tìm thấy sản phẩm"** mà không cần nhấn F5.

### 1.4. Kết nối API Catalog (Issue #12 & PR #28)

Các API công khai của Backend được sử dụng:

| Phương thức | Endpoint | Mục đích |
|---|---|---|
| `GET` | `/api/v1/categories` | Lấy danh sách danh mục đang hoạt động |
| `GET` | `/api/v1/products?page=1&page_size=20&category_id=&q=&sort=` | Lấy danh sách sản phẩm phân trang, lọc danh mục, tìm kiếm theo tên/SKU (`q`) và sắp xếp (`newest`, `price_asc`, `price_desc`) |
| `GET` | `/api/v1/products/{product_id}` | Lấy chi tiết sản phẩm, ảnh và các biến thể đang hoạt động (`404 PRODUCT_NOT_FOUND` nếu không tồn tại hoặc đã ẩn) |

Cấu trúc dữ liệu ánh xạ từ API sang frontend:
- **Sản phẩm:** `product_id`, `category_id`, `product_name`, `slug`, `description`, `base_price`, `display_price`, `is_active`, `thumbnail_url`, `variant_count`, `variants`.
- **Biến thể:** `variant_id`, `sku`, `color`, `size`, `price`, `is_active`, `images`.
- **Ảnh:** `image_id`, `image_url`, `is_primary`, `display_order`.
- **Phân trang:** `items`, `total`, `page`, `page_size`.

**Lưu ý về tồn kho:** Response Catalog hiện tại của Backend chưa cung cấp `on_hand_qty` và `reserved_qty` trong `VariantOut`, nên giao diện Customer v1 không suy diễn tồn kho giả định ở frontend.

---

## 2. Đường dẫn & Kiểm tra nhanh API cho Customer

Các đường dẫn chính bên Customer:

| Chức năng | Đường dẫn |
|---|---|
| Trang chủ cửa hàng | `http://localhost:3000/shop` |
| Danh sách sản phẩm | `http://localhost:3000/shop/products` |
| Chi tiết sản phẩm | `http://localhost:3000/shop/products/{id}` |
| Đăng nhập khách hàng | `http://localhost:3000/customer/login` |
| Đăng ký khách hàng | `http://localhost:3000/customer/register` |

Kiểm tra nhanh trực tiếp Backend (`8012`) và qua Next.js proxy (`3000`):

```powershell
# Gọi trực tiếp Backend
Invoke-RestMethod "http://127.0.0.1:8012/health"
Invoke-RestMethod "http://127.0.0.1:8012/api/v1/categories"
Invoke-RestMethod "http://127.0.0.1:8012/api/v1/products?page=1&page_size=20&sort=price_asc"
Invoke-RestMethod "http://127.0.0.1:8012/api/v1/products?q=AO-COTTON-DEN-M"

# Gọi qua Next.js rewrites proxy
Invoke-RestMethod "http://localhost:3000/health"
Invoke-RestMethod "http://localhost:3000/api/v1/categories"
Invoke-RestMethod "http://localhost:3000/api/v1/products?page=1&page_size=20&sort=price_desc"
```

---

## 3. Kết quả kiểm thử tích hợp thực tế (Issue #13)

| STT | Kịch bản kiểm thử | Kết quả kiểm thử | Trạng thái |
| :---: | :--- | :--- | :---: |
| 1 | Cài dependencies và kiểm tra build (`npm ci`, `npm run typecheck`, `npm run build`) | Dependencies cài đặt thành công; 0 lỗi TypeScript, build hoàn tất tất cả route | **PASS** |
| 2 | Kiểm tra Backend health (`GET /health`) & danh mục (`GET /api/v1/categories`) qua Next.js rewrites | Trả `HTTP 200`, hiển thị đúng danh mục đang hoạt động (không hiển thị danh mục ẩn) | **PASS** |
| 3 | Phân trang danh sách sản phẩm theo API (`GET /api/v1/products?page=&page_size=20`) | Trang 1 hiển thị 20 sản phẩm, chuyển trang gọi đúng `page` lên Backend và cập nhật tổng số trang theo `total`/`page_size` | **PASS** |
| 4 | Tìm kiếm theo tên và SKU (`q`) & sắp xếp toàn danh mục (`sort=price_asc`, `sort=price_desc`) | Gửi đúng tham số `q` và `sort` lên Backend, tự reset `page=1` khi đổi bộ lọc/sắp xếp, hiển thị đúng kết quả Backend trả về | **PASS** |
| 5 | Hiển thị `display_price` và trạng thái `display_price: null` | Hiển thị đúng `display_price` trên danh sách; khi `display_price` là `null` hiển thị **"Tạm ngừng bán"** và không fallback sang `base_price` | **PASS** |
| 6 | Mở chi tiết sản phẩm (`/shop/products/{id}`) và chọn biến thể | Hiển thị ảnh và biến thể; chọn biến thể cập nhật SKU, màu, kích thước, giá bán (`price`) và ảnh tương ứng | **PASS** |
| 7 | Admin ẩn sản phẩm khi Customer đang mở chi tiết sản phẩm | API công khai trả `404 PRODUCT_NOT_FOUND`; trang Customer tự chuyển sang **"Không tìm thấy sản phẩm"** ngay lập tức mà không cần F5 | **PASS** |
| 8 | Đăng ký, đăng nhập Customer và phân quyền truy cập | Đăng ký/đăng nhập thành công qua `/api/v1/auth/*`; tài khoản `CUSTOMER` vào `/products` bị chặn màn hình `403 Forbidden` | **PASS** |
