# RETAIL_WEB

Ứng dụng bán lẻ đa chi nhánh với PostgreSQL, FastAPI và Next.js.

## Dựng Data v1.0 trên máy local

Cài Git, Python 3.11+ và khởi động Docker Desktop. Từ thư mục gốc:

```powershell
docker compose up -d --wait
if (!(Test-Path backend/.env)) { Copy-Item backend/.env.example backend/.env }
Set-Location backend
python -m pip install -r requirements.txt
python -m alembic upgrade head
python -m scripts.seed_storefront
$env:RETAIL_TEST_DATABASE_URL = 'postgresql+psycopg://retail_user:retail_dev_password@127.0.0.1:5433/retail_web_test'
python -m unittest discover -s tests -v
```

Chỉ sao chép cấu hình mẫu khi tạo `backend/.env` lần đầu. Đặt `SECRET_KEY` riêng cho môi trường của bạn. Docker khởi tạo PostgreSQL 16 tại `127.0.0.1:5433` với hai database `retail_web_dev` và `retail_web_test`. Seeder yêu cầu mật khẩu đăng nhập mẫu qua biến môi trường hoặc lời nhắc nhập ẩn. Dùng database phát triển mới nếu trước đó đã chạy `seed_dev.py` và muốn storefront chỉ có danh mục Data v1.0.

Để chạy ứng dụng, dùng `python -m uvicorn app.main:app --port 8012` từ `backend`, rồi chạy `npm ci` và `npm run dev` từ `frontend`. Xem thêm [hướng dẫn frontend](frontend/README.md).

## Khôi phục hoặc đặt lại dữ liệu

Workflow **Backend DB & Test CI** xuất hai bản dump và thử khôi phục mỗi bản vào database trắng. Nếu dùng dump, hãy khôi phục vào `retail_web_dev` mới tạo trước khi chạy migration hoặc seed. Xem [lệnh xuất và khôi phục Data v1.0](docs/database/README.md#xuất-và-khôi-phục-data-v10).

Để xóa toàn bộ dữ liệu local của Compose và dựng lại hai database, chạy từ thư mục gốc:

```powershell
docker compose down -v; if ($LASTEXITCODE -eq 0) { docker compose up -d --wait }
```

Sau khi reset, chạy lại migration và seed hoặc khôi phục từ dump. Khi cập nhật mã hằng ngày, chạy `git pull` và `python -m alembic upgrade head`.
