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
| `fe_admin` | Đơn bán hàng & giao hàng *(v3.0.0)* | `http://localhost:3000/orders` |
| `fe_admin` | Quản lý mã giảm giá *(v3.0.0)* | `http://localhost:3000/coupons` |
| `fe_admin` | Điều chuyển kho liên chi nhánh *(v3.0.0)* | `http://localhost:3000/stock-transfers` |
| `fe_admin` | Kiểm kê & điều chỉnh tồn kho *(v3.0.0)* | `http://localhost:3000/inventory-adjustments` |
| `fe_admin` | Xử lý trả hàng & hoàn tiền *(v3.0.0)* | `http://localhost:3000/returns` |
| `fe_admin` | Báo cáo & thống kê kinh doanh *(v3.0.0)* | `http://localhost:3000/reports` |
| `fe_customer` | Trang chủ cửa hàng | `http://localhost:3000/shop` |
| `fe_customer` | Danh sách sản phẩm | `http://localhost:3000/shop/products` |
| `fe_customer` | Chi tiết sản phẩm | `http://localhost:3000/shop/products/{id}` |
| `fe_customer` | Đăng nhập khách hàng | `http://localhost:3000/customer/login` |
| `fe_customer` | Đăng ký khách hàng | `http://localhost:3000/customer/register` |
| `fe_customer` | Thông tin cá nhân khách hàng | `http://localhost:3000/customer/account` |
| `fe_customer` | Sổ địa chỉ nhận hàng (UC03) | `http://localhost:3000/customer/addresses` |
| `fe_customer` | Giỏ hàng *(v3.0.0 – UC13)* | `http://localhost:3000/shop/cart` |
| `fe_customer` | Đặt hàng & thanh toán *(v3.0.0 – UC14, UC15, UC21)* | `http://localhost:3000/shop/checkout` |
| `fe_customer` | Lịch sử đơn hàng *(v3.0.0 – UC16)* | `http://localhost:3000/customer/orders` |
| `fe_customer` | Chi tiết, theo dõi, hủy, đánh giá & trả hàng *(v3.0.0)* | `http://localhost:3000/customer/orders/{id}` |
| `fe_customer` | Đánh giá của tôi *(v3.0.0 – UC22)* | `http://localhost:3000/customer/reviews` |
| `fe_customer` | Trả hàng & hoàn tiền *(v3.0.0 – UC23, UC24)* | `http://localhost:3000/customer/returns` |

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

### 2.4. `fe_admin` v3.0.0 (Issue #63)

**Phụ trách:** Phạm Ngọc Tài (Reviewer: Vũ Mạnh Hiếu)  
**Phối hợp Backend/DB:** Dương Đức Tiến (Issue #58, #59), Phạm Đức Thắng (Issue #60, #61, #64)

#### Phân quyền theo màn hình

| Đường dẫn | Chức năng | Vai trò truy cập | Phạm vi dữ liệu |
|---|---|---|---|
| `/orders` | Xử lý đơn bán, giao hàng và hủy đơn (UC17–UC19) | `SALES_STAFF` | Theo chi nhánh được phân công |
| `/coupons` | Quản lý mã giảm giá (UC20) | `ADMIN` | Toàn hệ thống |
| `/stock-transfers` | Điều chuyển kho liên chi nhánh (UC11) | `ADMIN`, `BRANCH_MANAGER`, `WAREHOUSE_STAFF` | Theo chi nhánh nguồn/đích được phân công |
| `/inventory-adjustments` | Kiểm kê và điều chỉnh tồn kho (UC12) | `ADMIN`, `BRANCH_MANAGER`, `WAREHOUSE_STAFF` | Kho lập phiếu; Quản lý/Admin duyệt hoặc từ chối |
| `/returns` | Xử lý trả hàng và hoàn tiền (UC24, UC19) | `SALES_STAFF` | Theo chi nhánh được phân công |
| `/reports` | Báo cáo doanh thu, đơn hàng, sản phẩm và tồn kho (UC25) | `ADMIN`, `BRANCH_MANAGER` | Admin lọc toàn hệ thống; Quản lý theo chi nhánh được gán |

#### Các API tích hợp (`src/services/adminV3Api.ts`)

| Nhóm chức năng | Issue | Endpoint |
|---|---|---|
| Đơn bán & vận đơn (UC17–UC19) | #58 | `GET /api/v1/staff/orders`, `GET /api/v1/staff/orders/{id}`, `PATCH /api/v1/staff/orders/{id}/confirm`, `PATCH /api/v1/staff/orders/{id}/prepare`, `POST /api/v1/staff/orders/{id}/cancel`, `POST /api/v1/shipments`, `PATCH /api/v1/shipments/{id}` |
| Mã giảm giá (UC20) | #59 | `GET/POST /api/v1/admin/coupons`, `GET/PATCH /api/v1/admin/coupons/{id}` |
| Điều chuyển & kiểm kê (UC11–UC12) | #60 | `GET/POST /api/v1/stock-transfers`, `GET /api/v1/stock-transfers/{id}`, `PATCH /api/v1/stock-transfers/{id}/approve`, `PATCH /api/v1/stock-transfers/{id}/receive`, `GET/POST /api/v1/inventory-adjustments`, `GET /api/v1/inventory-adjustments/{id}`, `PATCH /api/v1/inventory-adjustments/{id}/approve` |
| Trả hàng & hoàn tiền (UC24, UC19) | #61 | `GET /api/v1/staff/returns`, `PATCH /api/v1/staff/returns/{id}/review`, `PATCH /api/v1/staff/returns/{id}/receive`, `POST /api/v1/staff/returns/{id}/refund` |
| Báo cáo thống kê (UC25) | #64 | `GET /api/v1/reports/revenue`, `GET /api/v1/reports/orders`, `GET /api/v1/reports/products`, `GET /api/v1/reports/inventory` |

---

## 3. `fe_customer` – Phân hệ Khách hàng (Issue #13 & Issue #40 – v2.0.0)

*(Bao gồm tính năng v1.0.0 từ Issue #13 / PR #22 / PR #24 / PR #28 và nâng cấp v2.0.0 theo Issue #40)*

**Phân hệ:** Giao diện khách hàng – Tài khoản, Sổ địa chỉ nhận hàng (UC03) và Tra cứu sản phẩm  
**Người phụ trách:** Vũ Mạnh Hiếu *(Reviewer: Phạm Ngọc Tài)*

### 3.1. Cấu trúc tính năng đã triển khai

#### Nền tảng & Tổ chức mã nguồn
- Tích hợp cùng khu vực quản trị trên nền **Next.js 15 App Router**, React 19, TypeScript và Tailwind CSS v4.
- Tổ chức mã nguồn phân hệ Customer:
  - Route App Router: `src/app/shop/page.tsx`, `src/app/shop/products/page.tsx`, `src/app/shop/products/[id]/page.tsx`, `src/app/customer/login/page.tsx`, `src/app/customer/register/page.tsx`, `src/app/customer/account/page.tsx`, `src/app/customer/addresses/page.tsx`.
  - Màn hình & component: `src/views/customer/*`, `src/components/customer/*` (gồm `CustomerAccountShell.tsx`), `src/styles/customer.css`.
  - Service & hook dữ liệu: `src/services/customerCatalog.ts`, `src/services/customerAccount.ts`, `src/hooks/useCustomerCatalog.ts`.
- Dùng chung `AdminContext` (thêm helper `syncCurrentUserProfile`) và API client (`src/config/api.ts`) để quản lý phiên đăng nhập JWT và phân biệt quyền `CUSTOMER` với tài khoản quản trị.

#### Xác thực & Hồ sơ cá nhân khách hàng (Issue #40 – Mục 2.1)
- Trang đăng nhập `/customer/login` và đăng ký `/customer/register`:
  - Kiểm tra dữ liệu đầu vào trước khi gửi request (họ tên, số điện thoại hợp lệ, mật khẩu 8 ký tự–72 byte UTF-8, xác nhận mật khẩu).
  - Hỗ trợ chuyển hướng an toàn theo `?from=...` và thông báo hết phiên khi có `?expired=1`.
  - Chặn gửi trùng request khi đang xử lý (`disabled={submitting}`).
- Trang thông tin cá nhân `/customer/account`:
  - Đọc thông tin mới nhất từ `GET /api/v1/auth/me` (hiển thị tên đăng nhập, email chỉ đọc, trạng thái hoạt động, ngày tham gia).
  - Cập nhật họ tên & số điện thoại qua `PUT /api/v1/auth/me`, validate phía client, hiển thị rõ thành công/thất bại và đồng bộ ngay tên hiển thị trên header.
  - Khi nhận `401` (hết phiên), tự đăng xuất và chuyển về `/customer/login?expired=1`.

#### Quản lý địa chỉ nhận hàng – UC03 (Issue #40 – Mục 2.2)
- Trang sổ địa chỉ `/customer/addresses`, tích hợp bộ API thuộc **Issue #37**:
  - `GET /api/v1/auth/me/addresses`
  - `POST /api/v1/auth/me/addresses`
  - `PUT /api/v1/auth/me/addresses/{address_id}`
  - `DELETE /api/v1/auth/me/addresses/{address_id}`
- Hỗ trợ đầy đủ: danh sách địa chỉ (nhấn mạnh badge **Mặc định**), thêm địa chỉ mới (tự chọn mặc định cho địa chỉ đầu tiên), chỉnh sửa, đặt làm mặc định, xóa có modal xác nhận (cảnh báo khi xóa địa chỉ mặc định), trạng thái empty/loading/error kèm nút **Thử lại**, kiểm tra thông tin người nhận/SĐT/địa chỉ, ngăn thao tác trùng khi đang xử lý và tự đồng bộ lại danh sách sau mỗi thao tác thành công.
- *Đồng bộ hợp đồng API & kiểm thử chéo:* Đã đồng bộ `develop` mới nhất gồm **Issue #37** (`PR #45`, `62bc834`) và **Issue #38** (`PR #47`, `55eb7b4` — `PublicProductSummary` trả `base_price = display_price`). Phân hệ Customer:
  - Validate `recipient_phone` theo regex `^(?:0|\+84)[1-9][0-9]{8}$`, khóa checkbox mặc định cho địa chỉ đầu tiên/đang mặc định (tránh lỗi `400 DEFAULT_ADDRESS_REQUIRED`), phân trang phía server (`page`, `page_size=20`, đồng bộ URL `?page=...`, tự điều chỉnh khi xóa trang cuối và tự chuyển về trang 1 khi đặt mặc định), cập nhật mặc định bằng `{ is_default: true }`.
  - Chặn truy cập `/customer/addresses` chỉ dành cho `CUSTOMER` (tài khoản nội bộ ẩn link sidebar, hiện màn phân quyền thay vì gọi API gây `403`, và login `?from=/customer/addresses` tự chuyển về `/products`).
  - Tự đồng bộ lại danh sách địa chỉ (`loadAddresses()`) nếu thao tác sửa / xóa / đặt mặc định gặp `404` (`ADDRESS_NOT_FOUND`).
  - Gửi `phone: null` (không gửi chuỗi rỗng `""`) khi xóa trống SĐT ở `PUT /api/v1/auth/me` để tránh lưu `""` vào DB; khi Backend chưa hỗ trợ xóa SĐT đã lưu, giao diện hiển thị thông báo rõ cho người dùng.

#### Danh mục, tìm kiếm, sắp xếp, phân trang và chi tiết sản phẩm (Mục 2.3 & 2.4)
- **Trang chủ cửa hàng (`/shop`):** hiển thị danh mục đang hoạt động và sản phẩm nổi bật (`GET /api/v1/products?page=1&page_size=8`).
- **Danh sách sản phẩm (`/shop/products`):**
  - Phân trang phía server theo API (`page`, `page_size=20`, tính `totalPages` từ `total` và `page_size`), đồng bộ URL `?page=...`, nút **Trang trước / số trang / Trang sau** và tự động điều chỉnh khi trang vượt quá `totalPages`.
  - Lọc danh mục theo `category_id`, tìm kiếm `q` (có nút xóa nhanh `×`, tối đa 255 ký tự) theo tên sản phẩm/mô tả/SKU hoạt động, sắp xếp `sort` (`newest`, `price_asc`, `price_desc`; sản phẩm `display_price: null` xếp cuối).
  - Tự đưa `page` về `1` khi đổi từ khóa, danh mục hoặc sắp xếp.
  - Hiển thị `display_price`; khi `null` hiển thị **"Tạm ngừng bán"** (không dùng `base_price` thay thế).
  - *Lưu ý bộ lọc khoảng giá:* API công khai `/api/v1/products` hiện chưa hỗ trợ tham số lọc khoảng giá (`min_price`/`max_price`).
- **Chi tiết sản phẩm (`/shop/products/:id`):**
  - Gọi `GET /api/v1/products/{product_id}` lấy đầy đủ thông tin, album ảnh và các biến thể đang hoạt động.
  - **Chọn biến thể 2 cấp Màu sắc × Kích thước:** tự động khớp biến thể theo `(color, size)`, cập nhật SKU, `price` và ảnh đại diện. Đánh dấu trực quan các tổ hợp không tồn tại; nếu người dùng chọn tổ hợp không tồn tại/ngừng bán, hiển thị cảnh báo rõ ràng kèm nút 1-click chuyển về biến thể hợp lệ gần nhất.
  - **Tồn kho (tùy theo API):** hiển thị **"Còn hàng (N sản phẩm)"** hoặc **"Tạm hết hàng"** khi Backend trả trường tồn kho; không suy diễn số tồn giả định khi API chưa cung cấp.
  - **Xử lý 404 không cần F5 & phân biệt lỗi API (`404` vs `503`/mất mạng):** `404` (`PRODUCT_NOT_FOUND`) xóa ngay dữ liệu cũ và chuyển sang **"Không tìm thấy sản phẩm"**; lỗi `503`/`5xx`/mất mạng hiển thị màn hình lỗi API kèm nút **Thử lại** trên cả danh sách và chi tiết.

#### Responsive & Trải nghiệm người dùng (Mục 2.5)
- Hoàn thiện responsive trên desktop (`1280px`), tablet (`768px`) và mobile (`390px`): giữ thanh điều hướng cuộn ngang trên mobile, nút icon vào `/customer/account` ở header khi thu nhỏ màn hình, và chuyển sidebar tài khoản sang dải tab gọn trên tablet/mobile.

#### Danh sách API đã tích hợp (`fe_customer`)

| Phương thức | Endpoint | Mục đích |
|---|---|---|
| `POST` | `/api/v1/auth/register` | Đăng ký tài khoản khách hàng |
| `POST` | `/api/v1/auth/login` | Đăng nhập và nhận JWT |
| `GET` | `/api/v1/auth/me` | Lấy hồ sơ khách hàng hiện tại |
| `PUT` | `/api/v1/auth/me` | Cập nhật họ tên & số điện thoại |
| `GET` | `/api/v1/auth/me/addresses?page=1&page_size=20` | Lấy danh sách địa chỉ nhận hàng có phân trang (Issue #37) |
| `POST` | `/api/v1/auth/me/addresses` | Thêm địa chỉ nhận hàng mới (Issue #37) |
| `PUT` | `/api/v1/auth/me/addresses/{address_id}` | Sửa địa chỉ / đặt làm mặc định (Issue #37) |
| `DELETE` | `/api/v1/auth/me/addresses/{address_id}` | Xóa địa chỉ nhận hàng (Issue #37) |
| `GET` | `/api/v1/categories` | Lấy danh sách danh mục đang hoạt động |
| `GET` | `/api/v1/products?page=1&page_size=20&category_id=&q=&sort=` | Danh sách sản phẩm phân trang, lọc danh mục, tìm kiếm `q`, sắp xếp `sort` |
| `GET` | `/api/v1/products/{product_id}` | Chi tiết sản phẩm, ảnh và biến thể đang hoạt động |
| `GET/POST/DELETE` | `/api/v1/cart`, `/api/v1/cart/items` | Xem giỏ, thêm biến thể, xóa toàn bộ giỏ (UC13 – PR #69) |
| `PATCH/DELETE` | `/api/v1/cart/items/{id}` | Cập nhật số lượng / xóa dòng giỏ hàng (UC13 – PR #69) |
| `GET` | `/api/v1/customer/branches` | Lấy danh sách chi nhánh đang phục vụ (UC14 – PR #69) |
| `GET/POST` | `/api/v1/coupons/available`, `/api/v1/coupons/validate` | Danh sách mã khả dụng & kiểm tra mã trên giỏ hàng (UC21 – PR #70) |
| `POST` | `/api/v1/orders/checkout-preview`, `/api/v1/orders` | Xem trước báo giá/tồn kho & đặt đơn có `Idempotency-Key` (UC14 – PR #69) |
| `GET` | `/api/v1/orders`, `/api/v1/orders/{id}`, `/api/v1/orders/{id}/tracking` | Lịch sử phân trang, chi tiết & tiến trình đơn hàng (UC16 – PR #69) |
| `GET/POST` | `/api/v1/orders/{id}/payments`, `/api/v1/payments/callback` | Lịch sử thanh toán, khởi tạo & mô phỏng thanh toán online (UC15 – PR #69) |
| `POST` | `/api/v1/orders/{id}/cancel` | Khách hàng hủy đơn hợp lệ kèm lý do (UC19 – PR #69) |
| `GET/POST` | `/api/v1/products/{id}/reviews`, `/api/v1/users/me/reviews` | Đánh giá công khai sản phẩm, gửi đánh giá & lịch sử đánh giá cá nhân (UC22 – PR #70) |
| `GET/POST` | `/api/v1/returns`, `/api/v1/returns/{id}` | Danh sách hoàn/trả (`offset`), chi tiết kèm ảnh base64 & tạo yêu cầu trả (UC23–24 – PR #68) |

> **Cấu hình mẫu VM1 (Nginx Reverse Proxy):** xem [docs/frontend/vm1-nginx.conf.example](../docs/frontend/vm1-nginx.conf.example) (đã đặt `client_max_body_size 10m;` để hỗ trợ tối đa 3 ảnh minh chứng trả hàng base64).

### 3.2. Kết quả kiểm thử tích hợp thực tế (`fe_customer` – Issue #13 & Issue #40)

> **Môi trường kiểm thử:** Next.js 15 (`localhost:3000`, `next build` + `next start`) ↔ **FastAPI Backend thật** (`localhost:8012`, `develop` gồm PR `#45` & PR `#47`) ↔ **PostgreSQL 16 thật** (Docker `retail_web_postgres`, cổng `5433`, migration `001`→`013` + `scripts/seed_storefront.py`).

| STT | Kịch bản kiểm thử | Kết quả kiểm thử | Trạng thái |
| :---: | :--- | :--- | :---: |
| 1 | `npm run typecheck`, `npm run build` | 0 lỗi TypeScript; build đủ 13/13 route App Router (gồm `/customer/account` và `/customer/addresses`) | **PASS** |
| 2 | Đăng ký, đăng nhập, chuyển hướng `?from=`, hết phiên (`401`) & đăng xuất | `admin` login từ `/customer/login?from=%2Fcustomer%2Faddresses` tự chuyển `/products`; `khachhang01` chuyển đúng `/customer/account`; `401` tự chuyển `/customer/login?expired=1` | **PASS** |
| 3 | Xem & cập nhật hồ sơ cá nhân (`GET/PUT /api/v1/auth/me`) | Không còn vòng lặp `GET /api/v1/auth/me`; cập nhật tên & SĐT lưu bền vững trên PostgreSQL sau F5; xóa trống SĐT gửi `phone: null` (DB không lưu chuỗi rỗng `""`) và hiện thông báo rõ Backend chưa hỗ trợ xóa SĐT đã lưu | **PASS** |
| 4 | Quản lý sổ địa chỉ (thêm, sửa, đặt mặc định, xóa xác nhận, phân trang API, phân quyền `CUSTOMER`, `404` resync) | Eyebrow `SỔ ĐỊA CHỈ`; empty state; validate SĐT `0xxxxxxxxx`/`+84xxxxxxxxx`; khóa checkbox mặc định; phân trang `page`/`page_size=20` theo URL `?page=...` (tự về trang 1 khi đặt mặc định, tự điều chỉnh khi vượt `totalPages` hoặc xóa hết trang cuối); `admin` vào `/customer/addresses` hiện màn phân quyền và `0` request `403`; xóa ở tab 2 → tab 1 gặp `404` tự đóng modal, báo lỗi & `loadAddresses()` đồng bộ lại | **PASS** |
| 5 | Phân trang API, lọc danh mục, tìm kiếm `q`, sắp xếp `price_asc`/`price_desc` & `display_price` | 15/16 SP đang bán (1 SP ẩn ID `3` ở Admin); `q=iPhone` (3 SP) + nút xóa nhanh `×` (15 SP); lọc danh mục `"Điện thoại"` (6 SP); `sort=price_asc` (`890.000 ₫` đầu) / `price_desc` (`27.990.000 ₫` đầu); phân biệt `200` rỗng, `404` và `503` | **PASS** |
| 6 | Chi tiết sản phẩm, chọn biến thể Màu × Size, tổ hợp không tồn tại & tồn kho | `/shop/products/1` (`Apple iPhone 13 Pro`) đổi biến thể khớp đúng SKU/giá (`IP13P-256-BL` `15.490.000 ₫` ↔ `IP13P-512-SL` `17.990.000 ₫`); `/shop/products/999999` trả `404` sạch. *Lưu ý:* API `GET /api/v1/products/{id}` ở PR `#47` chưa trả trường `stock`, nên trên Backend thật phần tồn kho được ẩn (không hiển thị badge giả định) | **PASS** |
| 7 | Admin ẩn sản phẩm / hồi quy `fe_admin` | Admin `/products` tải đủ 16 SP (`15` đang bán, `1` ẩn, `45` SKU, `4` danh mục); SP ẩn không xuất hiện trên storefront; chi tiết SP trả `404` tự chuyển **"Không tìm thấy sản phẩm"** | **PASS** |
| 8 | Responsive desktop/tablet/mobile & không có lỗi Console | Đã kiểm thử `1280px`, tablet `768×1024` và mobile `390×844`: `0` tràn ngang (`scrollWidth <= clientWidth`), nút **Tiếp tục mua sắm** cách đều `22px`, **0 Console/page error** ngoài các call `404` cố ý test | **PASS** |

### 3.3. Kết quả kiểm thử v3.0.0 (`fe_customer` – Issue #62: UC13–UC16, UC19, UC21–UC24)

> **Môi trường kiểm thử chéo thực tế (cập nhật 02/01/2027):**
> - **Customer v3:** Next.js 15 (`localhost:3000`, `next build` `25/25` route + `next start`, nhánh `feat/frontend-customer-issue-62`)
> - **Admin/Staff v3:** Next.js 15 (`localhost:3001`, `next build` `26/26` route + `next start`, nhánh `origin/fe-admin-v3` – PR #75 của Phạm Ngọc Tài)
> - **Backend v3 thật:** FastAPI (`localhost:8012`, `RETURN_WINDOW_DAYS=7`, `Pillow 13.0.0`), dựng trong worktree tạm từ tổ hợp `origin/backend/issue-59-coupon-product-review` (**PR #70**) + `origin/backend/issue-58-cart-order-payment` (**PR #69**) + `origin/backend/issue-61-returns-and-refunds` (**PR #68**) — merge sạch **0 conflict**
> - **Database thật:** PostgreSQL 16 (Docker `retail_web_postgres`, cổng `5433`, Alembic migration `001`→`015` + `scripts/seed_storefront.py` + 2 mã thật `SALE10` & `EXPIRED10`)

| STT | Kịch bản kiểm thử | Kết quả kiểm thử thực tế | Trạng thái |
| :---: | :--- | :--- | :---: |
| 1 | `npm run typecheck`, `npm run build` & tương thích nhánh `fe-admin-v3` | `fe_customer` build **25/25** route, `fe-admin-v3` build **26/26** route; `git merge-tree` giữa `feat/frontend-customer-issue-62` với `origin/develop` và `origin/fe-admin-v3` đều **0 conflict** | **PASS** |
| 2 | Hành trình COD thật → Giao xong qua **UI Tài (`fe-admin-v3`)** → Đánh giá → Trả hàng 1 phần kèm PNG → Duyệt/Nhận/Hoàn tiền qua **UI Tài** | `khachhang01` thêm `IPX-64-SL` (`Apple iPhone X`, `product_id: 2`) qty `2` → tăng qty `3` (`13.470.000 ₫`); `Chi nhánh Cầu Giấy` còn `14`; mã `EXPIRED10` trả `409 Conflict` (`"Mã giảm giá đã hết hạn"`); mã `SALE10` giảm trần `−200.000 ₫` còn `13.270.000 ₫`; tạo đơn thật `order_id: 1` (`ON-9f1fa45bf1ddafdf74498f65e2367c-2d50776ee63021f7`, `COD – chưa thu tiền`). `banhang.hanoi` xử lý toàn trình trên `http://localhost:3001/orders` (`confirm` → `prepare` → `POST /shipments` `GHN` / `GHN-DEMO-001` → `HANDED_TO_CARRIER` → `IN_TRANSIT` → `DELIVERED` thu COD). Khách gửi đánh giá 5 sao (`review_id: 1`, `201 Created`) hiện trên `/customer/reviews` & `/shop/products/2`; gửi trả `1/3` máy kèm `return_evidence.png` (`return_id: 1`, `RT-2df4a4b8af86564ba2d03ac96c1e0a70`, `201 Created`). Nhân viên duyệt/nhận (`restock_qty: 1`)/hoàn tiền trên `http://localhost:3001/returns` — ảnh JPEG base64 từ Pillow hiển thị rõ ở **cả 2 phía**, hoàn tiền **`4.423.333,33 ₫`** (`refund_id: 1`, `MOCK-91337d35718645d08bbf8e307055b7ec`) | **PASS** |
| 3 | Thanh toán online mô phỏng `FAILED` → thử lại `SUCCESS` → hủy `REFUND_PENDING` → hoàn tiền hủy đơn | Tạo đơn `order_id: 2` (`ON-75aa334f2150cb435802b26819a1e2-28206098819a0faf`, `4.490.000 ₫`, `ONLINE_PAYMENT`): `SIM-62ddcdc25f894d77a565fa50a2fcf14f` thất bại → thử lại sinh `SIM-aaa78ef5dd7e41fbba9337c658fda8ff` trên **cùng đơn** thành công (`PAID`, `Chờ xác nhận`) → hủy đơn chuyển `CANCELLED` / `REFUND_PENDING` & hiện ở mục **Hoàn tiền đơn đã hủy** tại `/customer/returns` → xử lý hoàn tiền hủy qua API `POST /api/v1/staff/returns/2/refund?cancelled=true` (`refund_id: 2`, `4.490.000,00 ₫`, DB `payment_status = REFUNDED`) | **PASS** |
| 4 | Đổi tài khoản, phân quyền `ADMIN` & hồi quy `fe_admin` | Đổi `khachhang01` → `khachhang02`: badge giỏ `0`, `0` đơn/đánh giá/phiếu trả rò rỉ. `ADMIN` vào 5 route mới đều hiện màn phân quyền và **`0` request `403`**; `/products` tải bình thường (`16` SP, `45` SKU, `4` danh mục) | **PASS** |
| 5 | Đối chiếu trực tiếp PostgreSQL 16 & Responsive mobile `390×844` | Đã kiểm chứng trực tiếp các bảng `orders` (2), `payments` (3), `shipments` (1), `product_reviews` (1), `returns` (1), `refunds` (2) khớp đúng trạng thái & số tiền. Trên `390×844`: `/shop/cart`, `/shop/checkout`, `/customer/orders`, `/customer/returns` không tràn ngang (0 lỗi HTTP `4xx/5xx` ngoài `409` test mã hết hạn). *Ghi chú nhỏ (không chặn):* Customer hiển thị hoàn tiền 2 số lẻ (`4.423.333,33 ₫`) khớp đúng Decimal của Backend trong khi Admin làm tròn nguyên (`4.423.333 ₫`); đã thêm `suppressHydrationWarning` cho năm footer tại `CustomerLayout.tsx` để tránh lệch hydration khi build sang năm mới | **PASS** |

*Ghi chú: Trước đó bản dựng cũng đã vượt qua toàn bộ kiểm thử mock contract `PR #68/#69/#70` (ngày 31/12/2026) trước khi xác nhận lại trên stack thật nêu trên.*
