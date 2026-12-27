# Dữ liệu cửa hàng

Đặt POSTGRES_PASSWORD trong môi trường shell rồi chạy `docker compose up -d --wait` từ gốc repo.
PostgreSQL 16 dùng 127.0.0.1, cổng RETAIL_POSTGRES_PORT (mặc định 5433), user retail_user.
Volume mới có retail_web_dev và retail_web_test. Script khởi tạo chỉ chạy lần đầu.

Từ backend, trỏ DATABASE_URL đến DB dev mới và RETAIL_TEST_DATABASE_URL đến DB test riêng
bằng driver postgresql+psycopg. Đặt SECRET_KEY và các biến SEED_ADMIN_PASSWORD,
SEED_MANAGER_PASSWORD, SEED_STAFF_PASSWORD, SEED_CUSTOMER_PASSWORD trong môi trường.

1. Chạy `python -m pip install -r requirements.txt pytest httpx`, rồi `python -m alembic upgrade head`.
2. Chạy `python -m scripts.seed_storefront --rbac-only` để tạo vai trò và quyền.
3. Chạy `python -m scripts.seed_storefront` hai lần. DB mới có 16 sản phẩm sau cả hai lần.
4. Chạy `python -m pytest -q tests`. CI kiểm tra khôi phục hai bản dump trên DB riêng.

Chỉ dùng cho phát triển. Không đưa dump hoặc thông tin đăng nhập vào Git.
