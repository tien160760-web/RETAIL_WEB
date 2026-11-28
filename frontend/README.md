# Frontend Admin – RETAIL_WEB (Issue #14)

**Phân hệ:** Giao diện Quản trị & Quản lý Sản phẩm (Admin Backoffice)  
**Người phụ trách:** Phạm Ngọc Tài  
**Người kiểm tra (Reviewer):** Vũ Mạnh Hiếu  
**Thành viên phối hợp:** Dương Đức Tiến, Phạm Đức Thắng  

---

## 1. Cấu trúc tính năng đã triển khai

### 1.1. Khu vực quản trị & Phân quyền (Mục 2.1)
- **Định tuyến quản trị (`src/App.tsx`)**:
  - `/login`: Trang đăng nhập quản trị & đăng ký tài khoản khách hàng (không dùng đăng nhập fallback bằng dữ liệu giả).
  - `/products`: Danh sách sản phẩm quản trị (lấy từ API thật; hiển thị rõ trạng thái đang tải, lỗi API kèm nút Thử lại, hoặc trạng thái trống khi chưa có dữ liệu).
  - `/products/new`: Mở trực tiếp form thêm sản phẩm mới.
  - `/products/:id/edit`: Mở trực tiếp form chỉnh sửa sản phẩm theo ID.
  - `/suppliers`: Quản lý nhà cung cấp (dành cho Quản lý chi nhánh & Admin).
  - `/staff`: Quản lý tài khoản và phân quyền nhân viên (chỉ dành riêng cho Admin).
- **Bảo vệ Route & Đồng bộ Contract Auth với `main` (`src/context/AdminContext.tsx`, `src/config/api.ts`)**:
  - Gọi `POST /api/v1/auth/login` (nhận `access_token`, `user_id`, `username`, `roles`, `branch_ids: number[]`) và `GET /api/v1/auth/me` (nhận đầy đủ `email`, `full_name`, `phone`, `is_active`, `roles`, `branch_ids: number[]`).
  - Tự động gọi `GET /api/v1/auth/me` khi tải lại trang hoặc khi người dùng nhập URL trực tiếp.
  - Tài khoản `CUSTOMER` bị chặn truy cập khu vực quản trị (hiển thị màn hình `403 Forbidden`).
  - Xử lý tập trung phản hồi `401 Unauthorized` (xóa token, đưa về `/login` kèm thông báo) và `403 Forbidden` (hiển thị cảnh báo quyền hạn).

### 1.2. Quản lý sản phẩm, biến thể và hình ảnh (Mục 2.2)
- **Tải nhiều hình ảnh**: Hỗ trợ tải tối đa 9 ảnh từ máy tính, dán URL hoặc chọn ảnh mẫu, đặt ảnh bìa.
- **Phân loại 2 cấp (Màu sắc × Kích cỡ)**: Tự động sinh bảng biến thể SKU, giá bán và tồn kho, hỗ trợ áp dụng giá/tồn/tiền tố SKU đồng loạt.
- **Nạp dữ liệu theo ID từ API**: Khi mở `/products/:id/edit`, gọi `GET /api/v1/admin/products/{id}` để nạp sản phẩm và danh sách biến thể hiện có.
- **Xác nhận lưu từ Backend & Giữ dữ liệu khi lỗi**:
  - Chỉ hiển thị thông báo thành công và đóng form sau khi Backend xác nhận `HTTP 200/201`.
  - Khi Backend trả lỗi (`409` trùng SKU, `422` dữ liệu không hợp lệ, `403` không đủ quyền), form giữ nguyên toàn bộ dữ liệu người dùng đang nhập để chỉnh sửa và gửi lại.

---

## 2. Hướng dẫn cấu hình và chạy trên Local

### Bước 1: Cấu hình biến môi trường Frontend
Tạo file `frontend/.env` từ file mẫu `frontend/.env.example`:

```bash
cd frontend
cp .env.example .env
```

Nội dung `frontend/.env`:
```env
# Để trống để dùng Vite Proxy tự động chuyển tiếp /api -> http://127.0.0.1:8000
# Hoặc chỉ định rõ địa chỉ Backend, ví dụ: VITE_API_BASE_URL=http://localhost:8000
VITE_API_BASE_URL=
```

### Bước 2: Chạy Backend (nhánh `main`) và Seed dữ liệu mẫu
```bash
cd backend
pip install -r requirements.txt
alembic upgrade head
python -m scripts.seed_dev
python -m uvicorn app.main:app --host 0.0.0.0 --port 8000
```
- Kiểm tra Backend đang chạy tại: `http://localhost:8000/health`
- Xem tài liệu Swagger API tại: `http://localhost:8000/docs`
- Tài khoản mẫu do `backend/scripts/seed_dev.py` tạo (mật khẩu cấu hình qua biến môi trường `SEED_*_PASSWORD`):
  - `dev-admin@example.test` (`ADMIN`)
  - `dev-manager-hanoi@example.test` (`BRANCH_MANAGER`)
  - `dev-warehouse@example.test` (`WAREHOUSE_STAFF`)
  - `dev-sales@example.test` (`SALES_STAFF`)
  - `dev-customer@example.test` (`CUSTOMER`)

### Bước 3: Chạy Frontend Admin (Vite + React)
```bash
cd frontend
npm install
npm run dev
```
- Truy cập giao diện quản trị tại: `http://localhost:5173/`

---

## 3. Trạng thái kiểm thử & Tích hợp (Mục 2.3 – Issue #14)

> **Lưu ý về phạm vi Backend trên nhánh `main` hiện tại:**  
> Tại thời điểm mở PR này, nhánh `main` mới có router xác thực `backend/app/api/v1/endpoints/auth.py` (`/api/v1/auth/register`, `/api/v1/auth/login`, `/api/v1/auth/me`) và migration/seed dữ liệu sản phẩm; **chưa có router API sản phẩm & danh mục (thuộc Issue #12)**.  
> PR này chỉ chứa mã nguồn `frontend/` (không đưa router backend tạm vào để tránh xung đột với Issue #12). Vì vậy trạng thái kiểm thử được tách rõ như sau:

| STT | Hạng mục kiểm thử | Ghi chú thực tế | Trạng thái |
| :---: | :--- | :--- | :---: |
| 1 | Build TypeScript + Vite (`npm run build`), Route Guards, xử lý `401`/`403`, chặn vai trò `CUSTOMER`, đồng bộ schema Auth (`branch_ids`) | Đã kiểm tra build sạch 0 lỗi; đồng bộ đầy đủ field `branch_ids: number[]` và gọi `/auth/me` khớp `backend/app/api/v1/endpoints/auth.py` trên `main` | **ĐÃ KIỂM TRA (Frontend + Auth Contract)** |
| 2 | Đăng nhập Admin, tạo sản phẩm mới kèm 2 biến thể (`POST /products`) và tải lại danh sách (`GET /admin/products`) | Frontend đã gọi API thật và chờ xác nhận từ Backend; cần chạy test End-to-End ngay sau khi Issue #12 merge router sản phẩm | **CHỜ TÍCH HỢP (Issue #12)** |
| 3 | Mở form sửa theo ID (`/products/:id/edit` → `GET /admin/products/{id}`), cập nhật tên, giá và lưu (`PUT /products/{id}`) | Đã có sẵn luồng gọi API và hiển thị lỗi/loading khi API chưa sẵn sàng | **CHỜ TÍCH HỢP (Issue #12)** |
| 4 | Đối chiếu hiển thị công khai vs ẩn trên API Customer (`GET /products`, `GET /products/{id}`) | Phụ thuộc router sản phẩm công khai (Issue #12) và giao diện khách hàng (Issue #13) | **CHỜ TÍCH HỢP (Issue #12 & #13)** |
| 5 | Xử lý lỗi `409 Conflict` khi trùng mã SKU và giữ nguyên dữ liệu form | Frontend đã xử lý giữ form khi nhận lỗi từ Backend; cần verify trực tiếp trên API thật của Issue #12 | **CHỜ TÍCH HỢP (Issue #12)** |
