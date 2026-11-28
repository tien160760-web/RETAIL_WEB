# Frontend Customer – RETAIL_WEB (Issue #13)

**Phân hệ:** Giao diện khách hàng, xác thực khách hàng và tra cứu sản phẩm  
**Công nghệ:** React 19 + Next.js 16 (App Router) + TypeScript + Tailwind CSS v4  
**Người phụ trách:** Vũ Mạnh Hiếu  
**Thành viên phối hợp:**
- Dương Đức Tiến: Backend API, tích hợp và xử lý xung đột.
- Phạm Đức Thắng: Thiết kế PostgreSQL, migration và dữ liệu seed.
- Phạm Ngọc Tài: Nền tảng giao diện Admin và phối hợp tích hợp frontend.

---

## 1. Phạm vi Issue #13

Issue #13 phụ trách khu vực khách hàng (Customer), tập trung vào xác thực tài khoản và tra cứu danh mục sản phẩm. Frontend sử dụng chung nền tảng React với khu vực Admin, nhưng tách riêng giao diện và luồng truy cập Customer.

### 1.1. Các trang Customer

| Đường dẫn | Chức năng |
|---|---|
| `/` | Điều hướng về cửa hàng Customer |
| `/shop` | Trang chủ cửa hàng |
| `/shop/products` | Danh sách sản phẩm, tìm kiếm, lọc danh mục và sắp xếp |
| `/shop/products/:id` | Chi tiết sản phẩm, hình ảnh và lựa chọn biến thể |
| `/customer/login` | Đăng nhập khách hàng |
| `/customer/register` | Đăng ký tài khoản khách hàng |

### 1.2. Xác thực khách hàng

- Sử dụng API client dùng chung tại `src/config/api.ts`.
- Tích hợp luồng đăng ký, đăng nhập và xác minh phiên đăng nhập với Backend.
- Lưu JWT trong `sessionStorage` thông qua các hàm xác thực dùng chung.
- Gửi JWT bằng header `Authorization: Bearer <token>` đối với endpoint yêu cầu đăng nhập.
- Xử lý phản hồi `401 Unauthorized` và `403 Forbidden` tập trung.
- Khách chưa đăng nhập vẫn được truy cập trang cửa hàng và tra cứu sản phẩm công khai.
- Tài khoản `CUSTOMER` không được truy cập khu vực quản trị.

Các endpoint xác thực được Backend cung cấp:

| Method | Endpoint | Mục đích |
|---|---|---|
| POST | `/api/v1/auth/register` | Đăng ký tài khoản |
| POST | `/api/v1/auth/login` | Đăng nhập và nhận access token |
| GET | `/api/v1/auth/me` | Xác minh phiên và lấy hồ sơ hiện tại |
| PUT | `/api/v1/auth/me` | Cập nhật hồ sơ cá nhân nếu được hỗ trợ bởi Backend đang dùng |

### 1.3. Danh mục và sản phẩm

- Hiển thị sản phẩm công khai từ Backend, không yêu cầu đăng nhập.
- Tìm kiếm theo tên sản phẩm và SKU trên dữ liệu đã tải.
- Lọc sản phẩm theo danh mục.
- Sắp xếp theo giá tăng dần, giá giảm dần và tên sản phẩm.
- Mở trang chi tiết theo `product_id`.
- Hiển thị ảnh sản phẩm và ảnh theo biến thể khi Backend cung cấp.
- Cho phép chọn biến thể theo `variant_id`, SKU, màu sắc và kích thước.
- Khi chọn biến thể, cập nhật giá và hình ảnh tương ứng.
- Hiển thị trạng thái tải, lỗi API, không tìm thấy sản phẩm và trạng thái danh sách trống.

**Lưu ý về tồn kho:** API Catalog của Issue #12 hiện trả về `variant_id`, `sku`, `color`, `size`, `price`, `is_active` và `images`, nhưng schema `VariantOut` chưa trả về số lượng tồn kho. Vì vậy, Customer UI không được tự suy diễn biến thể là hết hàng khi thiếu trường stock; cần hiển thị trạng thái chưa có thông tin tồn kho cho đến khi Backend cung cấp endpoint hoặc trường dữ liệu tồn kho phù hợp.

---

## 2. Kiến trúc Frontend

### 2.1. Công nghệ

- React 19
- Next.js 16 – App Router
- TypeScript
- Tailwind CSS v4
- React Router DOM được giữ trong lớp tương thích trong giai đoạn chuyển đổi các màn hình hiện có.
- `lucide-react` cho icon và các thư viện UI đang được dùng trong frontend.

### 2.2. Cấu trúc thư mục chính

```text
frontend/
├── src/
│   ├── app/
│   │   ├── layout.tsx
│   │   └── [[...path]]/
│   │       └── page.tsx
│   ├── components/
│   │   ├── customer/
│   │   ├── dashboard/
│   │   ├── layout/
│   │   └── ui/
│   ├── config/
│   │   └── api.ts
│   ├── context/
│   │   └── AdminContext.tsx
│   ├── hooks/
│   │   └── useCustomerCatalog.ts
│   ├── screens/
│   │   ├── customer/
│   │   └── ...
│   ├── services/
│   │   └── customerCatalog.ts
│   ├── styles/
│   │   └── customer.css
│   ├── types/
│   │   └── dashboard.ts
│   └── utils/
├── next.config.ts
├── postcss.config.mjs
├── next-env.d.ts
├── tsconfig.json
├── package.json
└── package-lock.json
```

**Ghi chú về định tuyến:** Next.js App Router là entry point và cung cấp root layout. Trong bản chuyển đổi hiện tại, `src/app/[[...path]]/page.tsx` tải ứng dụng React hiện có ở client; các route nghiệp vụ bên trong vẫn được xử lý bởi React Router trong `src/App.tsx`. Các màn hình cũ được đặt tại `src/screens/` thay vì `src/pages/` để Next.js không hiểu nhầm chúng là các route của Pages Router. Đây là lớp tương thích trong quá trình chuyển đổi; không mô tả các route React Router là các `page.tsx` App Router riêng biệt.

---

## 3. Tích hợp Backend Catalog – Issue #12

Frontend Customer sử dụng API public từ nhánh Backend `backend/issue-12-catalog-api`.

### 3.1. Endpoint Catalog

| Method | Endpoint | Mô tả |
|---|---|---|
| GET | `/api/v1/categories` | Lấy danh sách danh mục đang hoạt động |
| GET | `/api/v1/products?page=1&page_size=20` | Lấy danh sách sản phẩm phân trang |
| GET | `/api/v1/products/{product_id}` | Lấy chi tiết sản phẩm, hình ảnh và biến thể |

Có thể lọc theo danh mục bằng query parameter `category_id`:

```http
GET /api/v1/products?page=1&page_size=20&category_id=1
```

Các endpoint trên là public endpoint; không cần JWT.

### 3.2. Cấu trúc dữ liệu Backend

**Danh mục – `CategoryOut`:**

- `category_id`
- `parent_id`
- `category_name`
- `slug`
- `is_active`

**Danh sách sản phẩm – `ProductPage`:**

```json
{
  "items": [],
  "total": 0,
  "page": 1,
  "page_size": 20
}
```

Mỗi phần tử `items` có các trường:

- `product_id`
- `category_id`
- `product_name`
- `slug`
- `description`
- `base_price`
- `is_active`
- `thumbnail_url`

**Chi tiết sản phẩm – `ProductDetail`:**

Ngoài các trường tóm tắt sản phẩm, response có:

- `variants`: danh sách biến thể.
- `images`: danh sách hình ảnh cấp sản phẩm.

Mỗi biến thể `VariantOut` gồm:

- `variant_id`
- `sku`
- `color`
- `size`
- `price`
- `is_active`
- `images`

Mỗi ảnh `ImageOut` gồm `image_id`, `image_url`, `is_primary` và `display_order`.

Frontend chuẩn hóa các tên trường từ Backend sang kiểu dùng chung `CatalogProduct` và `ProductVariantItem`. Không được giả định response danh sách là một mảng trực tiếp: API trả về đối tượng phân trang có `items`.

### 3.3. Quy tắc hiển thị dữ liệu

- Chỉ hiển thị sản phẩm công khai do Backend trả về.
- Không tự hiển thị sản phẩm bị ẩn hoặc danh mục không hoạt động.
- Dùng `product_id` làm định danh sản phẩm và `variant_id` làm định danh biến thể.
- Không dùng SKU hoặc tên sản phẩm thay cho ID khi gọi API chi tiết.
- API hiện chưa cung cấp số lượng tồn trong `VariantOut`; không hiển thị số lượng tồn giả.
- Không coi dữ liệu mock là dữ liệu Backend. Khi API lỗi, giao diện phải hiển thị trạng thái lỗi rõ ràng.

---

## 4. Cấu hình và chạy trên Local

### 4.1. Yêu cầu môi trường

- Node.js phiên bản đáp ứng yêu cầu của Next.js 16.
- npm.
- Python 3.11 cho Backend hiện tại.
- PostgreSQL 16+ (môi trường kiểm thử nhóm đang sử dụng PostgreSQL 18).

### 4.2. Cấu hình Frontend

Tại thư mục `frontend`, tạo `.env.local` từ `.env.example` nếu chưa có:

```powershell
Copy-Item .env.example .env.local
```

Với cấu hình local hiện tại, để `NEXT_PUBLIC_API_BASE_URL` trống để trình duyệt gọi đường dẫn `/api/...` cùng origin Next.js; Next.js rewrites sẽ chuyển tiếp request đến Backend.

Ví dụ:

```env
NEXT_PUBLIC_API_BASE_URL=
```

Trong `next.config.ts`, đích proxy local hiện được cấu hình là `http://127.0.0.1:8012`. Nếu Backend chạy ở host hoặc port khác, cần cập nhật rewrites tương ứng và khởi động lại Next.js.

Không commit `.env.local` hoặc bất kỳ file `.env` nào có thông tin bí mật.

### 4.3. Cài dependencies và chạy Next.js

```powershell
cd frontend
npm ci
npm run dev
```

Frontend local:

- Website: `http://localhost:3000`
- Customer: `http://localhost:3000/shop`
- Danh sách: `http://localhost:3000/shop/products`
- Swagger Backend: `http://127.0.0.1:8012/docs`

Build production:

```powershell
npm run build
npm start
```

### 4.4. Chuẩn bị và chạy Backend để tích hợp

Backend Catalog cần được lấy từ branch `backend/issue-12-catalog-api`. Khi kiểm thử tách biệt với branch Frontend, có thể dùng Git worktree riêng.

Tại thư mục `backend` của worktree Backend:

```powershell
py -3.11 -m venv .venv
.\.venv\Scripts\Activate.ps1
python -m pip install --upgrade pip
pip install -r requirements.txt
```

Tạo file `backend/.env` từ `.env.example`, sau đó cấu hình database test và secret local:

```env
DATABASE_URL=postgresql+psycopg://<username>:<password>@localhost:5432/<test_database>
SECRET_KEY=<local-development-secret>
ACCESS_TOKEN_EXPIRE_MINUTES=1440
```

Không dùng database production hoặc database dùng chung để chạy thử migration/seed nếu chưa được nhóm cho phép. Sau khi xác nhận đúng database test:

```powershell
alembic upgrade 010
alembic current
python scripts/seed_dev.py
```

`seed_dev.py` yêu cầu mật khẩu phát triển cho các nhóm tài khoản qua biến môi trường `SEED_ADMIN_PASSWORD`, `SEED_MANAGER_PASSWORD`, `SEED_STAFF_PASSWORD`, `SEED_CUSTOMER_PASSWORD`; nếu chưa đặt, script sẽ hỏi tương tác. Mỗi mật khẩu phải dài từ 12 đến 72 byte UTF-8. Không ghi mật khẩu seed vào README hoặc commit lên Git.

Khởi chạy Backend ở cổng `8012`:

```powershell
python -m uvicorn app.main:app --reload --port 8012
```

Kiểm tra:

- Health: `http://127.0.0.1:8012/health`
- Swagger: `http://127.0.0.1:8012/docs`

---

## 5. Kiểm thử tích hợp

### 5.1. Các bước kiểm thử API trực tiếp

Kiểm tra health:

```powershell
Invoke-RestMethod "http://127.0.0.1:8012/health"
```

Kiểm tra danh mục:

```powershell
$categories = Invoke-RestMethod "http://127.0.0.1:8012/api/v1/categories"
$categories | Format-Table category_id, category_name, is_active
```

Kiểm tra danh sách sản phẩm:

```powershell
$products = Invoke-RestMethod "http://127.0.0.1:8012/api/v1/products?page=1&page_size=100"
$products.items | Format-Table product_id, product_name, base_price
```

Kiểm tra chi tiết và biến thể:

```powershell
$productId = $products.items[0].product_id
$detail = Invoke-RestMethod "http://127.0.0.1:8012/api/v1/products/$productId"
$detail.variants | Format-Table variant_id, sku, color, size, price, is_active
```

### 5.2. Kiểm thử qua Next.js rewrites

Khi Next.js chạy ở cổng `3000` và Backend chạy ở `8012`:

```powershell
Invoke-RestMethod "http://localhost:3000/health"
Invoke-RestMethod "http://localhost:3000/api/v1/categories"
Invoke-RestMethod "http://localhost:3000/api/v1/products?page=1&page_size=100"
```

Dữ liệu qua proxy phải khớp với response khi gọi trực tiếp Backend.

### 5.3. Kịch bản giao diện Customer

| STT | Kịch bản | Kết quả mong đợi |
|---:|---|---|
| 1 | Mở `/shop` khi chưa đăng nhập | Truy cập được trang cửa hàng |
| 2 | Mở `/shop/products` | Hiển thị sản phẩm công khai từ API |
| 3 | Lọc theo danh mục | Danh sách chỉ còn sản phẩm thuộc danh mục được chọn |
| 4 | Tìm kiếm theo tên/SKU | Hiển thị kết quả phù hợp |
| 5 | Mở chi tiết sản phẩm | Hiển thị đúng tên, mô tả, giá và ảnh |
| 6 | Chọn biến thể | SKU, màu, size, giá và ảnh thay đổi theo biến thể |
| 7 | Sản phẩm không tồn tại hoặc bị ẩn | Hiển thị trạng thái không tìm thấy |
| 8 | Backend ngừng hoạt động | Hiển thị thông báo lỗi, không giả lập API thành công bằng dữ liệu mock |
| 9 | Đăng ký/đăng nhập Customer | Gửi request đến Backend và xử lý kết quả xác thực |
| 10 | Customer truy cập trang Admin | Bị từ chối theo phân quyền |

### 5.4. Kết quả kiểm thử hiện tại

Cập nhật bảng này sau mỗi lần kiểm thử thực tế. Không đánh dấu PASS nếu chưa chạy và quan sát kết quả tương ứng.

| Hạng mục | Kết quả đã ghi nhận | Trạng thái |
|---|---|---|
| Cài dependencies Frontend (`npm ci`) | Cài đặt thành công; lần kiểm tra ghi nhận không có vulnerability | PASS |
| Next.js production build | `next build` hoàn thành; TypeScript và static page generation thành công | PASS |
| Backend health tại cổng `8012` | `/health` trả `status: ok` | PASS |
| Catalog API – gọi trực tiếp Backend | `GET /api/v1/categories` và `GET /api/v1/products` trả HTTP 500 tại lần kiểm thử gần nhất | BLOCKED |
| Catalog API – qua Next.js proxy | `/health` proxy hoạt động; categories và products trả HTTP 500 do Backend | BLOCKED |
| PostgreSQL test DB, migration `001–010` và seed | Chưa xác nhận hoàn tất trong môi trường worktree Issue #12 | PENDING |
| Kiểm thử Customer với dữ liệu PostgreSQL thật | Chưa hoàn tất vì Catalog API đang trả HTTP 500 | PENDING |

**Nguyên nhân HTTP 500 cần được xác định từ traceback của Uvicorn và trạng thái kết nối/migration database.** Không coi lỗi này là lỗi proxy Frontend vì API gọi trực tiếp tại `127.0.0.1:8012` cũng trả HTTP 500.

---

## 6. Git và quy tắc đóng góp

Branch làm việc của Issue #13:

```text
frontend/issue-13-customer-auth-products
```

Chỉ đưa mã nguồn và cấu hình Frontend thuộc phạm vi Issue #13 lên branch này. Không đưa các nội dung sau vào commit:

- `backend/.env`, `frontend/.env.local` hoặc file bí mật khác.
- `node_modules/`, `.next/`, `dist/`, `out/`.
- Virtual environment Python (`.venv/`).
- Database dump hoặc dữ liệu seed cục bộ.
- Backend worktree hoặc code thuộc branch của thành viên khác.

Kiểm tra trước khi commit:

```powershell
git status --short --branch
git add frontend
git diff --cached --check
git diff --cached --stat
```

Commit sau khi build và kiểm thử đạt yêu cầu:

```powershell
git commit -m "feat(customer): integrate catalog API and variant selection (#13)"
git push -u origin frontend/issue-13-customer-auth-products
```

Pull Request title:

```text
Issue #13: Xây dựng giao diện khách hàng, xác thực và tích hợp API danh mục sản phẩm bằng Next.js
```

---

## 7. Ghi chú sử dụng AI

Các công cụ AI có thể được sử dụng để hỗ trợ phát triển, phân tích lỗi và viết tài liệu theo quy định của học phần. Thành viên chịu trách nhiệm phải hiểu, kiểm tra và tự xác nhận các thay đổi trước khi commit. Những phần được hỗ trợ bởi AI cần được khai báo trong `AI_USAGE.md` hoặc tài liệu báo cáo theo yêu cầu của giảng viên.
