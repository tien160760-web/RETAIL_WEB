# RETAIL_WEB – Frontend (`fe_admin` & `fe_customer`)

**Công nghệ chung:** React 19 + Next.js 15 (App Router) + TypeScript + Tailwind CSS v4  
**Phân công phụ trách:**
- **`fe_admin` (Issue #14 – Quản trị sản phẩm):** Phạm Ngọc Tài *(Reviewer: Vũ Mạnh Hiếu)*
- **`fe_customer` (Issue #13 – Cửa hàng khách hàng):** Vũ Mạnh Hiếu
- **Thành viên phối hợp:** Dương Đức Tiến *(Backend – Issue #12, PR #28, PR #31)*, Phạm Đức Thắng *(Database)*

---

## 1. Hướng dẫn cấu hình và chạy trên Local (Dùng chung)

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

### Bước 2: Chạy Backend trên cổng `8012` và Seed dữ liệu mẫu
```bash
cd backend
pip install -r requirements.txt
alembic upgrade head
python -m scripts.seed_dev
python -m uvicorn app.main:app --host 0.0.0.0 --port 8012
```
- Kiểm tra Backend: `http://localhost:8012/health`
- Swagger API: `http://localhost:8012/docs`
- Tài khoản mẫu do `backend/scripts/seed_dev.py` tạo (mật khẩu đặt qua biến môi trường `SEED_*_PASSWORD`, tối thiểu 12 ký tự; không đưa mật khẩu seed vào README hoặc Git):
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

### Đường dẫn chính & Kiểm tra nhanh API/Proxy

| Phân hệ | Chức năng | Đường dẫn |
|---|---|---|
| `fe_admin` | Đăng nhập quản trị | `http://localhost:3000/login` |
| `fe_admin` | Danh sách sản phẩm quản trị | `http://localhost:3000/products` |
| `fe_admin` | Thêm sản phẩm mới | `http://localhost:3000/products/new` |
| `fe_admin` | Chỉnh sửa sản phẩm theo ID | `http://localhost:3000/products/{id}/edit` |
| `fe_admin` | Quản lý danh mục sản phẩm *(v2.0.0)* | `http://localhost:3000/categories` |
| `fe_admin` | Quản lý nhân viên & phân quyền *(v2.0.0)* | `http://localhost:3000/staff` |
| `fe_admin` | Quản lý chi nhánh *(v2.0.0)* | `http://localhost:3000/branches` |
| `fe_admin` | Quản lý nhà cung cấp *(v2.0.0)* | `http://localhost:3000/suppliers` |
| `fe_admin` | Quản lý đơn nhập hàng *(v2.0.0)* | `http://localhost:3000/purchase-orders` |
| `fe_admin` | Nhận hàng & nhập kho *(v2.0.0)* | `http://localhost:3000/purchase-receipts` |
| `fe_admin` | Tồn kho & lịch sử biến động *(v2.0.0)* | `http://localhost:3000/inventory` |
| `fe_customer` | Trang chủ cửa hàng | `http://localhost:3000/shop` |
| `fe_customer` | Danh sách sản phẩm | `http://localhost:3000/shop/products` |
| `fe_customer` | Chi tiết sản phẩm | `http://localhost:3000/shop/products/{id}` |
| `fe_customer` | Đăng nhập khách hàng | `http://localhost:3000/customer/login` |
| `fe_customer` | Đăng ký khách hàng | `http://localhost:3000/customer/register` |

Kiểm tra nhanh trực tiếp Backend (`8012`) và qua Next.js rewrites proxy (`3000`):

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

## 2. `fe_admin` – Phân hệ Quản trị (Issue #14 – v1)

**Phân hệ:** Giao diện Quản trị & Quản lý Sản phẩm (Admin Backoffice)  
**Người phụ trách:** Phạm Ngọc Tài  
**Người kiểm tra (Reviewer):** Vũ Mạnh Hiếu

### 2.1. Phạm vi tính năng đã triển khai (v1)

#### Khu vực quản trị & Phân quyền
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

#### Quản lý sản phẩm, biến thể, hình ảnh & phân trang
- **Phân trang phía server, bộ lọc trạng thái, hiển thị biến thể & tìm kiếm toàn danh mục (PR #28, PR #31):**
  - Kết nối trực tiếp `GET /api/v1/admin/products?page={page}&page_size={20|50|100}&category_id={id}&q={query}&is_active={true|false}` (hỗ trợ danh sách >100 sản phẩm, lọc **Tất cả / Đang bán / Tạm ẩn** và thống kê tổng số sản phẩm trên toàn bộ danh mục).
  - Dùng trực tiếp `variants` và `variant_count` từ API danh sách để hiển thị số phân loại SKU, Màu sắc, Kích cỡ và khoảng giá (không gọi N+1 request chi tiết từng sản phẩm).
  - Tìm kiếm theo tên sản phẩm hoặc mã SKU trên toàn bộ danh mục qua tham số `q` (debounce 300ms).
  - Giữ nguyên giá trị `null` cho `description`, `color`, `size` khi người dùng không nhập lúc chỉnh sửa sản phẩm; tự động đồng bộ lại danh sách theo bộ lọc & từ khóa hiện tại sau khi sửa hoặc đổi trạng thái.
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

### 2.2. Kết quả kiểm thử tích hợp thực tế (`fe_admin` – Issue #14)

> **Môi trường kiểm thử:** Next.js 15 (`localhost:3000`, `npm ci` + `next build` + `next start`) ↔ FastAPI Backend (`localhost:8012`, `main` / PR #23, PR #28 & PR #31) ↔ PostgreSQL 18 (`retail_web`, migration `010` + `seed_dev.py`).

| STT | Kịch bản kiểm thử | Kết quả thực tế | Trạng thái |
| :---: | :--- | :--- | :---: |
| 1 | `npm ci --dry-run`, `npm run typecheck`, `npm run build` | Đồng bộ đầy đủ lockfile (`@img/sharp-*`), 0 lỗi TypeScript, build đủ toàn bộ route App Router (kể cả `/local-upload` và `/uploads/[filename]`) | **PASS** |
| 2 | Đăng nhập Admin (`POST /api/v1/auth/login` + `GET /api/v1/auth/me`), tải danh mục, bộ lọc trạng thái (`is_active`) & tìm kiếm `q` | Trả `HTTP 200`, đọc đúng `roles` & `branch_ids`; dùng `variants`/`variant_count` từ API danh sách, lọc **Tất cả / Đang bán / Tạm ẩn** và đếm thống kê trên toàn bộ danh mục | **PASS** |
| 3 | Tạo sản phẩm kèm 2 biến thể (`POST /api/v1/admin/products`), tải ảnh từ máy và mở link ảnh trên bản `next start` | `POST /local-upload` kiểm tra quyền `ADMIN` (`401`/`403` nếu sai quyền); ảnh lưu và mở qua `GET /uploads/[filename]` trả `HTTP 200`; tạo SP trả `HTTP 201` | **PASS** |
| 4 | Sửa tên, đổi ảnh bìa & xóa ảnh bìa cuối của sản phẩm có 2 biến thể mang ảnh riêng (`PUT /api/v1/admin/products/{id}`) | Đổi/xóa ảnh bìa chỉ tác động ảnh cấp sản phẩm (`images: []`), ảnh riêng của cả 2 biến thể được giữ nguyên 100% | **PASS** |
| 5 | Ẩn sản phẩm (`is_active: false`) & đối chiếu trang Khách hàng / API công khai | `PUT` trả `HTTP 200` (`is_active: false`); API công khai `GET /api/v1/products/{id}` trả `HTTP 404` | **PASS** |
| 6 | Phân trang Admin với >100 sản phẩm (`105` sản phẩm, `page_size=100`) | Trang 1 trả 100 SP, Trang 2 trả 5 SP còn lại; sửa & ẩn sản phẩm ngay trên Trang 2 trả `HTTP 200` | **PASS** |
| 7 | Kiểm tra phân quyền (`401` thiếu token, `403` token `CUSTOMER`) và trùng SKU (`409`) | Thiếu token trả `401`, `CUSTOMER` bị chặn `403` ở cả giao diện, API sản phẩm và API upload; trùng SKU trả `409` và giữ nguyên form | **PASS** |

### 2.3. `fe_admin` v2.0.0 (Issue #41)

**Phụ trách:** Phạm Ngọc Tài (Reviewer: Vũ Mạnh Hiếu)  
**Phối hợp Backend/DB:** Dương Đức Tiến (Issue #37, #38), Phạm Đức Thắng (Issue #39)

#### Phân quyền theo màn hình

| Đường dẫn | Chức năng | Vai trò truy cập | Phạm vi dữ liệu |
|---|---|---|---|
| `/staff` | Nhân viên và phân quyền (UC04) | `ADMIN` | Toàn hệ thống |
| `/branches` | Quản lý chi nhánh (UC26) | `ADMIN` | Toàn hệ thống |
| `/categories` | Quản lý danh mục (UC06) | `ADMIN` | Toàn hệ thống |
| `/suppliers` | Quản lý nhà cung cấp (UC07) | `ADMIN`, `BRANCH_MANAGER` | Toàn danh sách NCC |
| `/purchase-orders` | Quản lý đơn nhập hàng (UC08) | `ADMIN`, `BRANCH_MANAGER`, `WAREHOUSE_STAFF` | Admin xem tất cả; Quản lý và Kho theo chi nhánh được gán |
| `/purchase-receipts` | Nhận hàng và nhập kho (UC09) | `ADMIN`, `BRANCH_MANAGER`, `WAREHOUSE_STAFF` | Theo chi nhánh được gán |
| `/inventory` | Tồn kho và lịch sử biến động (UC10) | `ADMIN`, `BRANCH_MANAGER`, `WAREHOUSE_STAFF`, `SALES_STAFF` | Admin lọc tất cả; Quản lý, Kho và Bán hàng khóa theo chi nhánh được gán |

#### Các API tích hợp (`src/services/adminV2Api.ts`)

| Nhóm chức năng | Issue | Endpoint |
|---|---|---|
| Nhân viên (UC04) | #37 | `GET/POST /api/v1/staff`, `PATCH /api/v1/staff/{user_id}`, `PUT /api/v1/staff/{user_id}/access` |
| Chi nhánh (UC26) | #38 | `GET/POST /api/v1/branches`, `GET/PATCH /api/v1/branches/{branch_id}` (Admin); `GET /api/v1/procurement/branches` (chọn chi nhánh cho Quản lý/Kho) |
| Danh mục (UC06) | #12, #38 | `GET/POST /api/v1/admin/categories`, `PATCH /api/v1/admin/categories/{category_id}` |
| Nhà cung cấp (UC07) | #39 | `GET/POST /api/v1/suppliers`, `GET/PATCH /api/v1/suppliers/{supplier_id}` |
| Đơn nhập hàng (UC08) | #39 | `GET/POST /api/v1/purchase-orders`, `GET/PATCH /api/v1/purchase-orders/{po_id}`, `POST /api/v1/purchase-orders/{po_id}/confirm`, `POST /api/v1/purchase-orders/{po_id}/cancel` |
| Phiếu nhận hàng (UC09) | #39, PR #33 | `GET /api/v1/purchase-receipts`, `GET /api/v1/purchase-receipts/{receipt_id}`, `POST /api/v1/purchase-orders/{po_id}/receipts` (kèm header `Idempotency-Key`) |
| Tồn kho | #39 | `GET /api/v1/inventory`, `GET /api/v1/inventory/variants/{variant_id}`, `GET /api/v1/inventory/movements` |

#### Trạng thái kiểm thử v2.0.0

- [x] `npm run typecheck` và `npm run build` pass cho toàn bộ route v1 và v2.
- [x] Kiểm tra ẩn/hiện Sidebar theo vai trò, thông tin tài khoản trên Topbar, chặn truy cập URL trái quyền (`403`) và chuyển hướng khi hết phiên (`401`).
- [x] Kiểm tra các trạng thái loading, empty, error và validate đầu vào trên 7 màn hình mới.
- [x] Kiểm tra tải danh mục từ `GET /api/v1/admin/categories` và tìm biến thể theo SKU từ `/api/v1/products`.
- [x] Đã kiểm thử CRUD nhân viên, chi nhánh và danh mục với Backend thật (#37, #38) + PostgreSQL.
- [x] Đã kiểm thử toàn luồng nhà cung cấp -> đơn nhập hàng -> nhận hàng (kèm `Idempotency-Key` và retry) -> tồn kho và lịch sử biến động với Backend thật (#39) + PostgreSQL.

---

## 3. `fe_customer` – Phân hệ Khách hàng (Issue #13)

*(Bổ sung từ PR #22 và cập nhật đồng bộ với tích hợp PR #24 + API contract PR #28)*

**Phân hệ:** Giao diện khách hàng – Xác thực và Tra cứu sản phẩm (Customer Storefront)  
**Người phụ trách:** Vũ Mạnh Hiếu

### 3.1. Cấu trúc tính năng đã triển khai (Issue #13)

#### Nền tảng & Tổ chức mã nguồn
- Tích hợp cùng khu vực quản trị trên nền **Next.js 15 App Router**, React 19, TypeScript và Tailwind CSS v4.
- Tổ chức mã nguồn phân hệ Customer:
  - Route App Router: `src/app/shop/page.tsx`, `src/app/shop/products/page.tsx`, `src/app/shop/products/[id]/page.tsx`, `src/app/customer/login/page.tsx`, `src/app/customer/register/page.tsx`.
  - Màn hình & component: `src/views/customer/*`, `src/components/customer/*`, `src/styles/customer.css`.
  - Service & hook dữ liệu: `src/services/customerCatalog.ts`, `src/hooks/useCustomerCatalog.ts`.
- Dùng chung `AdminContext` và API client (`src/config/api.ts`) để quản lý phiên đăng nhập JWT và phân biệt quyền `CUSTOMER` với tài khoản quản trị.

#### Xác thực khách hàng
- Trang đăng nhập khách hàng tại `/customer/login` và đăng ký tại `/customer/register`.
- Tích hợp với API xác thực dùng chung của Backend:
  - `POST /api/v1/auth/register` – đăng ký tài khoản khách hàng.
  - `POST /api/v1/auth/login` – đăng nhập và nhận JWT.
  - `GET /api/v1/auth/me` – xác minh phiên đăng nhập hiện tại.
- Khu vực cửa hàng công khai (`/shop`, `/shop/products`, `/shop/products/:id`) truy cập tự do không cần đăng nhập; tài khoản `CUSTOMER` bị chặn `403 Forbidden` khi vào route quản trị (`/products*`).

#### Danh mục, tìm kiếm, sắp xếp, phân trang và chi tiết sản phẩm
- **Trang chủ cửa hàng (`/shop`):** hiển thị danh mục đang hoạt động và sản phẩm nổi bật (`GET /api/v1/products?page=1&page_size=8`).
- **Danh sách sản phẩm (`/shop/products`):**
  - Phân trang phía server theo API (`page`, `page_size=20`, tính `totalPages` từ `total` và `page_size`), đồng bộ URL `?page=...`, hỗ trợ nút **Trang trước / số trang / Trang sau** và tự động điều chỉnh nếu trang vượt quá tổng số trang thực tế.
  - Lọc danh mục theo `category_id` qua API.
  - Tìm kiếm toàn danh mục qua tham số `q` (tối đa 255 ký tự) theo tên sản phẩm, mô tả hoặc mã SKU của biến thể đang hoạt động.
  - Sắp xếp toàn danh mục qua tham số `sort` của Backend (`newest`, `price_asc`, `price_desc`); sản phẩm có `display_price: null` được xếp cuối ở cả hai chiều giá.
  - Tự động đưa `page` về `1` khi thay đổi từ khóa `q`, danh mục `category_id` hoặc thứ tự sắp xếp `sort`.
- **Hiển thị giá (`display_price`):**
  - Danh sách và thẻ sản phẩm dùng trực tiếp `display_price` từ Backend (giá thấp nhất trong các biến thể đang hoạt động).
  - Khi `display_price` là `null` (không còn biến thể đang hoạt động), hiển thị **"Tạm ngừng bán"** và **không** dùng `base_price` thay thế.
- **Chi tiết sản phẩm (`/shop/products/:id`):**
  - Gọi `GET /api/v1/products/{product_id}` lấy đầy đủ thông tin sản phẩm, bộ sưu tập ảnh và các biến thể đang hoạt động.
  - Khi chọn biến thể, cập nhật SKU, màu sắc, kích thước, `price` của biến thể được chọn và ảnh tương ứng nếu có; nếu không có biến thể hoạt động và `display_price` là `null`, hiển thị **"Tạm ngừng bán"**.
  - **Xử lý 404 tức thời không cần F5 & phân biệt lỗi kết nối API (404 vs 503/5xx/mất mạng):**
    - Khi API trả `404` (`PRODUCT_NOT_FOUND`), xóa ngay dữ liệu cũ và hiển thị màn hình **"Không tìm thấy sản phẩm"** (tự đồng bộ qua `BroadcastChannel`/`localStorage` khi Admin ẩn sản phẩm và re-fetch khi quay lại tab `visibilitychange`, `focus`, `pageshow` mà không cần F5).
    - Khi mất kết nối mạng hoặc API trả `503` / `5xx`, cả trang danh sách lẫn trang chi tiết hiển thị trạng thái **lỗi kết nối API** kèm mã lỗi và nút **Thử lại** — không nhầm lẫn sang "Không tìm thấy sản phẩm" hay "0 sản phẩm".

#### Kết nối API Catalog (Issue #12 & PR #28)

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

### 3.2. Kết quả kiểm thử tích hợp thực tế (`fe_customer` – Issue #13)

| STT | Kịch bản kiểm thử | Kết quả kiểm thử | Trạng thái |
| :---: | :--- | :--- | :---: |
| 1 | Cài dependencies và kiểm tra build (`npm ci`, `npm run typecheck`, `npm run build`) | Dependencies cài đặt thành công; 0 lỗi TypeScript, build hoàn tất tất cả route | **PASS** |
| 2 | Kiểm tra Backend health (`GET /health`) & danh mục (`GET /api/v1/categories`) qua Next.js rewrites | Trả `HTTP 200`, hiển thị đúng danh mục đang hoạt động (không hiển thị danh mục ẩn) | **PASS** |
| 3 | Phân trang danh sách sản phẩm theo API (`GET /api/v1/products?page=&page_size=20`) | Trang 1 hiển thị 20 sản phẩm, chuyển trang gọi đúng `page` lên Backend và cập nhật tổng số trang theo `total`/`page_size` | **PASS** |
| 4 | Tìm kiếm theo tên và SKU (`q`) & sắp xếp toàn danh mục (`sort=price_asc`, `sort=price_desc`) | Gửi đúng tham số `q` và `sort` lên Backend, tự reset `page=1` khi đổi bộ lọc/sắp xếp, hiển thị đúng kết quả Backend trả về | **PASS** |
| 5 | Hiển thị `display_price` và trạng thái `display_price: null` | Hiển thị đúng `display_price` trên danh sách; khi `display_price` là `null` hiển thị **"Tạm ngừng bán"** và không fallback sang `base_price` | **PASS** |
| 6 | Mở chi tiết sản phẩm (`/shop/products/{id}`) và chọn biến thể | Hiển thị ảnh và biến thể; chọn biến thể cập nhật SKU, màu, kích thước, giá bán (`price`) và ảnh tương ứng | **PASS** |
| 7 | Admin ẩn sản phẩm khi Customer đang mở chi tiết sản phẩm (`404`) & lỗi kết nối API (`503` / mất mạng) | Trả `404` tự chuyển sang **"Không tìm thấy sản phẩm"** không cần F5; trả `503` / mất kết nối hiển thị trạng thái lỗi API kèm nút **Thử lại** trên cả danh sách và chi tiết | **PASS** |
| 8 | Đăng ký, đăng nhập Customer và phân quyền truy cập | Đăng ký/đăng nhập thành công qua `/api/v1/auth/*`; tài khoản `CUSTOMER` vào `/products` bị chặn màn hình `403 Forbidden` | **PASS** |
