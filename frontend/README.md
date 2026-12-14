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
| 2 | Đăng nhập Admin (`POST /api/v1/auth/login` + `GET /api/v1/auth/me`), tải danh mục, bộ lọc trạng thái (`is_active`) & tìm kiếm `q` | Trả `HTTP 200`, đọc đúng `roles` & `branch_ids`; dùng `variants`/`variant_count` từ API danh sách, lọc **Tất cả / Đang bán / Tạm ẩn** và đếm thống kê trên toàn bộ danh mục | **PASS** |
| 3 | Tạo sản phẩm kèm 2 biến thể (`POST /api/v1/admin/products`), tải ảnh từ máy và mở link ảnh trên bản `next start` | `POST /local-upload` kiểm tra quyền `ADMIN` (`401`/`403` nếu sai quyền); ảnh lưu và mở qua `GET /uploads/[filename]` trả `HTTP 200`; tạo SP trả `HTTP 201` | **PASS** |
| 4 | Sửa tên, đổi ảnh bìa & xóa ảnh bìa cuối của sản phẩm có 2 biến thể mang ảnh riêng (`PUT /api/v1/admin/products/{id}`) | Đổi/xóa ảnh bìa chỉ tác động ảnh cấp sản phẩm (`images: []`), ảnh riêng của cả 2 biến thể được giữ nguyên 100% | **PASS** |
| 5 | Ẩn sản phẩm (`is_active: false`) & đối chiếu trang Khách hàng / API công khai | `PUT` trả `HTTP 200` (`is_active: false`); API công khai `GET /api/v1/products/{id}` trả `HTTP 404` | **PASS** |
| 6 | Phân trang Admin với >100 sản phẩm (`105` sản phẩm, `page_size=100`) | Trang 1 trả 100 SP, Trang 2 trả 5 SP còn lại; sửa & ẩn sản phẩm ngay trên Trang 2 trả `HTTP 200` | **PASS** |
| 7 | Kiểm tra phân quyền (`401` thiếu token, `403` token `CUSTOMER`) và trùng SKU (`409`) | Thiếu token trả `401`, `CUSTOMER` bị chặn `403` ở cả giao diện, API sản phẩm và API upload; trùng SKU trả `409` và giữ nguyên form | **PASS** |
