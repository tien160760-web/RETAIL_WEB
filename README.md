# RETAIL_WEB — Website bán hàng đa chi nhánh

Đồ án 26 use case, gồm giao diện Customer & Admin (Next.js), FastAPI và PostgreSQL 16+. Nhánh `candidate/retail-v3-clean` là ứng viên tích hợp để kiểm thử, chưa thay thế bản phát hành chính thức. Môi trường cloud cô lập đã kiểm thử được ba luồng; triển khai 3 VM, cấu hình TLS và kết quả pentest cuối còn phải nghiệm thu riêng.

## Khởi động với dữ liệu thật (không seed dữ liệu giả)

1. Tạo PostgreSQL 16+ và database trống dành cho RETAIL_WEB. Có thể dùng `docker compose up -d` cho phát triển trên máy riêng (chỉ bind cổng loopback); cấu hình mật khẩu DB qua kho bí mật/biến môi trường, không ghi vào Git. Với DB đang chạy, sao lưu và kiểm tra quyền trước migration. Xem [vận hành database](docs/database/runtime.md) để tách tài khoản migrator và runtime.
2. Từ `backend`, cài Python 3.12 và tạo môi trường ảo. Cài `pip install -r requirements.txt`, cấu hình `DATABASE_URL`, `SECRET_KEY` ngẫu nhiên riêng tối thiểu 32 byte, hết hạn token, và origin giao diện. Xem `.env.example`. Chỉ chạy migration bằng role được cấp hợp lệ:

   ```bash
   python -m alembic upgrade head
   ```

3. Trên database mới chưa có tài khoản, trước khi mở API, tạo 5 vai trò và **một quản trị viên thật** do người vận hành chỉ định. Lệnh yêu cầu nhập mật khẩu kín, không tạo sản phẩm, tồn kho, nhân viên, đơn hàng hay khách hàng giả. Không chạy trên DB đã có người dùng khác; chạy lại cùng quản trị viên không đổi mật khẩu/quyền.

   ```bash
   python -m scripts.bootstrap_admin --apply --username owner-admin --email '<email quản trị thực>' --full-name '<họ tên>'
   ```

   Thay thông tin ví dụ bằng định danh thật. Không đưa mật khẩu vào shell arguments, repository hoặc ảnh chụp. Khởi tạo chi nhánh, nhân viên, mã hàng và số dư kho theo nghiệp vụ thực; không tự tạo số dư giả. Lệnh bootstrap mới cần kiểm thử PostgreSQL ở vòng nghiệm thu tiếp theo.

4. Nếu dùng danh mục sản phẩm tham khảo cho đồ án, chỉ nhập [catalog Safeway 2.000 sản phẩm, 2.000 SKU và 6.000 URL ảnh](docs/database/open-prices-catalog.md). Giá quan sát tại Mỹ được giữ theo USD và quy đổi VND tham khảo; không tạo tồn kho, giá vốn hoặc giao dịch giả. Chạy dry-run trước khi áp dụng.

   ```bash
   python -m scripts.import_open_prices_catalog
   python -m scripts.import_open_prices_catalog --apply
   ```

   10 sản phẩm điện tử từ CellphoneS trước đây đã loại khỏi danh mục mặc định. [Manifest và giấy phép cũ](docs/database/real-catalog.md) chỉ lưu để đối chiếu nguồn/ảnh; không chạy importer cũ trong setup hoặc CI mặc định. Importer hiện tại không xóa hay ghi đè dữ liệu đã có. Nếu database cũ từng nhập danh mục điện tử, cần sao lưu, đối chiếu đúng slug/SKU và các khóa ngoại giao dịch trước khi xử lý riêng, không xóa hàng loạt.

5. Chạy API trên máy backend (dùng địa chỉ mạng riêng phù hợp khi triển khai 3 VM):

   ```bash
   python -m uvicorn app.main:app --host 127.0.0.1 --port 8012
   ```

   Cấu hình `PRODUCTION=true` khi triển khai HTTPS, `CORS_ORIGINS=[]` nếu dùng reverse proxy cùng origin, hoặc danh sách HTTPS origins cụ thể. Không dùng key mẫu, không công khai PostgreSQL hoặc OpenAPI production. Xem [checklist an toàn](docs/security/pentest-checklist.md) và giới hạn xác minh thực tế.

6. Chạy frontend:

   ```bash
   cd frontend
   npm ci
   npm run typecheck
   npm run build
   npm run start
   ```

   `NEXT_PUBLIC_API_BASE_URL=` và `BACKEND_INTERNAL_URL=http://127.0.0.1:8012` dùng cùng origin trên máy phát triển; triển khai riêng VM phải đặt địa chỉ backend riêng trước khi build và cấu hình reverse proxy. Truy cập `/shop` (Customer), `/login` (Admin), `/health` (kiểm tra sơ bộ). Khi triển khai HTTPS, đặt `RETAIL_FRONTEND_PRODUCTION=true` và `FRONTEND_PUBLIC_ORIGIN` đúng origin HTTPS để không lấy địa chỉ lưu ảnh từ Host. Chỉ kiểm tra OpenAPI trong mạng nội bộ/test. Không mở backend/DB ra Internet trực tiếp.

**Lưu ý:** các script `seed_dev`, `seed_storefront`, `seed_large_data` chỉ dùng để tái tạo fixture trên database thử độc lập, không chạy trên database dữ liệu thật. Không dùng fixture làm minh chứng doanh thu thật.

## Phạm vi API và phân công

Trên bản ứng viên kiểm thử ngày 02/01/2027, OpenAPI ghi **95 phương thức + đường dẫn `/api/v1`**, không tính `/health`. Tài liệu kế hoạch #66 nêu 93 mục; đối chiếu từng mục gộp/đổi/thêm khi nộp, không suy ra tất cả chỉ dựa vào số lượng. Phạm Đức Thắng được giao 35 API theo thiết kế, 37 API thực tế do có thêm GET chi tiết phiếu nhập và GET chi nhánh cho nghiệp vụ nhập kho.

| Thành viên | Nhiệm vụ |
|---|---|
| Dương Đức Tiến | Backend, hợp đồng API, tích hợp và phát hành |
| Phạm Đức Thắng | CSDL, nhà cung cấp, nhập hàng, tồn kho, điều chuyển, kiểm kê, trả hàng/hoàn tiền, báo cáo, RBAC/seed/migration/evidence |
| Vũ Mạnh Hiếu | Customer frontend, giỏ hàng, checkout, đơn hàng và hậu mãi |
| Phạm Ngọc Tài | Admin frontend, báo cáo, kiểm thử/triển khai 3 VM |

- [Phạm vi và 26 UC](docs/project-scope.md)
- [API contract](docs/backend/api-contract.md), [đơn hàng](docs/backend/orders.md), [coupon/đánh giá](docs/backend/coupons-reviews.md), [điều chuyển/kiểm kê](docs/backend/stock-operations.md), [trả hàng/hoàn tiền](docs/backend/returns.md)
- [Hướng dẫn frontend](frontend/README.md), [mẫu proxy VM1](docs/frontend/vm1-nginx.conf.example)
- [ERD/schema](docs/database/README.md), [8 truy vấn](docs/database/reports.sql), [benchmark](docs/database/benchmark.md), [sao lưu/khôi phục](docs/database/backup-restore.md), [UC25](docs/database/uc25/README.md)

## Kiểm thử và nghiệm thu

Danh sách [95 API đã xác minh](docs/integration/api-v3-validated.tsv) và [báo cáo ứng viên cloud](docs/integration/cloud-candidate-2027-01-02.md).

Dùng database thử riêng, không dùng DSN sản xuất. Từ `backend`, cài dependencies kiểm thử trong `requirements-test.txt`, đặt `RETAIL_TEST_DATABASE_URL` đến PostgreSQL thử, cấu hình secret riêng, chạy `python -m pytest -q`. Từ `frontend`, chạy typecheck/build và các test có trong thư mục `tests` theo hướng dẫn. Không public dữ liệu khách hàng, dump, secret hoặc mật khẩu.

| Bằng chứng ứng viên trước patch bảo mật/catalog | Kết quả |
|---|---|
| Backend/PostgreSQL cloud cô lập | 961 test + 563 subtest đạt |
| Frontend production/typecheck | 9/9 test đạt |
| Đối chiếu ledger Q7 | 0 dòng chênh lệch trên fixture |
| UC25 | 3 ca phản hồi cũ được sửa, test lại đạt |
| Ba luồng nhập/bán/điều chuyển | Đã chạy trên dữ liệu thử cô lập |

Bản thay đổi Dot sau đó: 31 unit backend đạt, 1 test PostgreSQL bootstrap bỏ qua khi không có DB; 2 unit ảnh/origin frontend đạt. Chạy CI ứng viên để kiểm lại các test kết nối DB. Bằng chứng trước đó chỉ gắn với tree `4953cb6a84fa8193eade83b0fb7c733ebfcb2e28`, không phải đảm bảo phiên bản mới sau các patch cũng đã đạt toàn bộ. Cần chạy lại trên commit cuối, xác nhận chính sách trả hàng và báo cáo, `OPENING_BALANCE`/giữ tồn, tác vụ hết hạn đơn và dữ liệu khôi phục, đồng thời kiểm thử trên 3 VM thật. Bảng checklist pentest ghi kết quả bằng chứng từng mục, không đánh dấu đạt khi chưa kiểm tra.
