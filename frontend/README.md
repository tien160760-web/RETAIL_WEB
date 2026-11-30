# Frontend Admin – RETAIL_WEB (Issue #14)

**Phân hệ:** Giao diện Quản trị & Quản lý Sản phẩm (Admin Backoffice)  
**Công nghệ:** React 19 + Next.js (App Router) + TypeScript + Tailwind CSS v4  
**Người phụ trách:** Phạm Ngọc Tài  
**Người kiểm tra (Reviewer):** Vũ Mạnh Hiếu  
**Thành viên phối hợp:** Dương Đức Tiến, Phạm Đức Thắng  

---

## 1. Cấu trúc tính năng đã triển khai

### 1.1. Khu vực quản trị & Phân quyền (Mục 2.1)
- **Định tuyến quản trị Next.js App Router (`src/app/`)**:
  - `/login` (`src/app/login/page.tsx`): Trang đăng nhập quản trị & đăng ký tài khoản khách hàng (không dùng đăng nhập fallback bằng dữ liệu giả).
  - `/products` (`src/app/products/page.tsx`): Danh sách sản phẩm quản trị (lấy từ API thật; hiển thị rõ trạng thái đang tải, lỗi API kèm nút Thử lại, hoặc trạng thái trống khi chưa có dữ liệu).
  - `/products/new` (`src/app/products/new/page.tsx`): Mở trực tiếp form thêm sản phẩm mới.
  - `/products/[id]/edit` (`src/app/products/[id]/edit/page.tsx`): Mở trực tiếp form chỉnh sửa sản phẩm theo ID.
- **Bảo vệ Route & Đồng bộ Contract Auth với `main` (`src/components/layout/AdminShell.tsx`, `src/context/AdminContext.tsx`, `src/config/api.ts`)**:
  - Gọi `POST /api/v1/auth/login` (nhận `access_token`, `user_id`, `username`, `roles`, `branch_ids: number[]`) và `GET /api/v1/auth/me` (nhận đầy đủ `email`, `full_name`, `phone`, `is_active`, `roles`, `branch_ids: number[]`).
  - Tự động gọi `GET /api/v1/auth/me` khi tải lại trang hoặc khi người dùng nhập URL trực tiếp.
  - Tài khoản `CUSTOMER` bị chặn truy cập khu vực quản trị (hiển thị màn hình `403 Forbidden`).
  - Xử lý tập trung phản hồi `401 Unauthorized` (xóa token, đưa về `/login` kèm thông báo) và `403 Forbidden` (hiển thị cảnh báo quyền hạn).

### 1.2. Quản lý sản phẩm, biến thể và hình ảnh (Mục 2.2)
- **Tải nhiều hình ảnh**: Hỗ trợ tải tối đa 9 ảnh từ máy tính, dán URL hoặc chọn ảnh mẫu, đặt ảnh bìa.
- **Phân loại 2 cấp (Màu sắc × Kích cỡ)**: Tự động sinh bảng biến thể SKU, giá bán và tồn kho, hỗ trợ áp dụng giá/tồn/tiền tố SKU đồng loạt.
- **Tạo danh mục bất đồng bộ chờ ID thật**: Chỉ cho phép dùng danh mục vừa tạo sau khi `POST /api/v1/categories` trả về ID thật từ Backend.
- **Nạp dữ liệu theo ID từ API**: Khi mở `/products/[id]/edit`, gọi `GET /api/v1/admin/products/{id}` để nạp sản phẩm và danh sách biến thể hiện có.
- **Xác nhận lưu từ Backend & Giữ dữ liệu khi lỗi**:
  - Chỉ hiển thị thông báo thành công và đóng form sau khi Backend xác nhận `HTTP 200/201`.
  - Khi Backend trả lỗi (`409` trùng SKU, `422` dữ liệu không hợp lệ, `403` không đủ quyền), form giữ nguyên toàn bộ dữ liệu người dùng đang nhập để chỉnh sửa và gửi lại.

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
# Để trống để dùng Next.js Rewrites tự động chuyển tiếp /api/* và /health -> BACKEND_INTERNAL_URL
# Hoặc chỉ định rõ địa chỉ Backend khi triển khai 3 VM, ví dụ: NEXT_PUBLIC_API_BASE_URL=http://192.168.1.20:8012
NEXT_PUBLIC_API_BASE_URL=
BACKEND_INTERNAL_URL=http://127.0.0.1:8012
```

### Bước 2: Chạy Backend (nhánh `backend/issue-12-catalog-api`) trên cổng `8012` và Seed dữ liệu mẫu (DB đã migrate tới `010`)
```bash
cd backend
pip install -r requirements.txt
alembic upgrade head
python -m scripts.seed_dev
python -m uvicorn app.main:app --host 0.0.0.0 --port 8012
```
- Kiểm tra Backend đang chạy tại: `http://localhost:8012/health`
- Xem tài liệu Swagger API tại: `http://localhost:8012/docs`
- Các endpoint Catalog đã nối đồng bộ với Issue #12:
  - `GET /api/v1/admin/categories` (hoặc `GET /api/v1/categories`)
  - `GET /api/v1/admin/products?page=1&page_size=100`
  - `GET /api/v1/admin/products/{product_id}`
  - `POST /api/v1/admin/products` (tạo sản phẩm kèm biến thể, `slug`, `category_id`, `images` dạng `http(s)://`)
  - `PUT /api/v1/admin/products/{product_id}` (sửa sản phẩm/biến thể và ẩn/hiện sản phẩm qua `is_active: false/true`)
- Tài khoản mẫu do `backend/scripts/seed_dev.py` tạo (mật khẩu cấu hình qua biến môi trường `SEED_*_PASSWORD`):
  - `dev-admin@example.test` (`ADMIN`)
  - `dev-manager-hanoi@example.test` (`BRANCH_MANAGER`)
  - `dev-warehouse@example.test` (`WAREHOUSE_STAFF`)
  - `dev-sales@example.test` (`SALES_STAFF`)
  - `dev-customer@example.test` (`CUSTOMER`)

### Bước 3: Chạy Frontend Admin (React + Next.js)
```bash
cd frontend
npm install
npm run dev
```
- Truy cập giao diện quản trị tại: `http://localhost:3000/`

---

## 3. Kết quả kiểm thử tích hợp thực tế (Mục 2.3 – Issue #14)

> **Môi trường kiểm thử thực tế:**
> - **Frontend Admin:** Next.js 15 + React 19 (nhánh `frontend/issue-14-admin-products`, cổng `3000`, Next.js rewrites `/api/*` → `http://127.0.0.1:8012`)
> - **Backend API:** FastAPI nhánh `backend/issue-12-catalog-api` (commit `4fe6d8e`, cổng `8012`, Swagger `http://localhost:8012/docs`)
> - **Database:** PostgreSQL 18 (`retail_web`), đã chạy `alembic upgrade head` tới bản **`010`** và seed bằng `python -m scripts.seed_dev`

| STT | Kịch bản kiểm thử | Kết quả thực tế | Trạng thái |
| :---: | :--- | :--- | :---: |
| 1 | Kiểm tra TypeScript & Production Build (`npm run typecheck`, `npm run build`) | 0 lỗi TypeScript; `next build` sinh đủ 7/7 route App Router | **PASS** |
| 2 | Admin đăng nhập (`POST /api/v1/auth/login` + `GET /api/v1/auth/me`), tải danh mục & sản phẩm | Trả `HTTP 200`, đồng bộ đúng `roles` và `branch_ids: number[]`; `GET /admin/categories` (3 danh mục) và `GET /admin/products` trả `HTTP 200` | **PASS** |
| 3 | Tạo sản phẩm mới kèm 2 biến thể (`POST /api/v1/admin/products`) và đối chiếu công khai (`GET /api/v1/products/{id}`) | Trả `HTTP 201` (ID tự tăng, 2 biến thể), tải lại trang thấy đúng dữ liệu từ PostgreSQL; API công khai trả `HTTP 200` | **PASS** |
| 4 | Sửa thông tin & ẩn sản phẩm (`PUT /api/v1/admin/products/{id}`, `is_active: false`) và kiểm tra API công khai | Trả `HTTP 200` (`is_active: false`); API công khai `GET /api/v1/products/{id}` trả `HTTP 404` | **PASS** |
| 5 | Kiểm tra phân quyền: thiếu token (`401`) và dùng token `CUSTOMER` (`dev-customer@example.test`) truy cập trang quản trị / gửi yêu cầu đọc-ghi | Thiếu token trả `HTTP 401`; `CUSTOMER` bị chặn màn hình `403` và cả `GET`/`POST /api/v1/admin/products` đều trả `HTTP 403 Forbidden` | **PASS** |
| 6 | Nhập mã SKU trùng lặp (`POST /api/v1/admin/products`) | Backend trả `HTTP 409 Conflict` (`SKU_ALREADY_EXISTS`); Form hiển thị lỗi và giữ nguyên dữ liệu đang nhập để sửa và gửi lại | **PASS** |
