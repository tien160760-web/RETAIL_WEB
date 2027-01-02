# RETAIL_WEB · Kiểm thử ứng viên V3 ngày 02/01/2027

Các mã đầu vào trong heads. Bản tích hợp trước sửa UC25 là 96e98dd054d528efa6b1e0cbc3bfbad2ed0e9822, tree fa6ad5efe5789ff2e6596679ca8aa7c2cfc05bdc. Ghép cả #69 và #70 vì gốc chung 96b04177 chưa mang bản sửa thanh toán. Chỉ xử lý xung đột import ở backend/app/main.py và mô tả ở docs/database/reservations.md. Không thay đổi nhánh nguồn hoặc V2. Không có AGENTS.md trong bản này.

PASS áp dụng cho các ca được nêu, không chứng nhận mọi hoán vị. Dùng PostgreSQL 16.2 cô lập, FastAPI, Next production, Chromium. DB nghiệp vụ dùng sales_fixture, có sẵn 1 sản phẩm giữ tại A. DB seed và DB phục hồi độc lập. Bảy ngày là fixture, không quyết định chính sách. Thanh toán mô phỏng.

|UC|Kết quả|Phạm vi|
|---|---|---|
|01|PASS|Đăng ký và trùng tài khoản qua API|
|02|PASS|Đăng nhập khách trên Chromium, quyền admin, nhân viên, khách. Chưa kiểm hết vòng đời phiên|
|03|PASS|Sổ địa chỉ mobile, test địa chỉ mặc định và quyền|
|04|PASS|Trang nhân viên, backend phân quyền|
|05|PASS|Danh mục, API hiển thị và sản phẩm bị ẩn|
|06|PASS|Trang sản phẩm, danh mục, bộ test quản lý sản phẩm|
|07|PASS|Trang nhà cung cấp và test API|
|08|PASS|Tạo, xác nhận PO thứ 2 qua JWT, lỗi quyền và race qua pytest|
|09|PASS|Hai POST cùng key một lần nhập một phần. PO mẫu số 1 nhập đủ qua UI. Ledger +1, +3, +2|
|10|PASS|Giao diện tồn, API và Q7|
|11|PASS|Chromium lập, duyệt xuất A 2, B nhận 1 kèm lý do thiếu 1. Ledger -2/+1|
|12|PASS|Chromium kiểm kê A 6 lên 7, duyệt ghi +1|
|13|PASS|API thêm 3, UI giỏ, backend đồng thời, phân lập chủ sở hữu|
|14|PASS|Customer chọn B, mã SAVE50, checkout COD 550000, giữ 3|
|15|PASS|COD 550000, online callback/expiry/retry qua pytest|
|16|PASS|Khách xem tiến trình, khách khác 404 detail/tracking/payments, không thấy SKU|
|17|PASS|Nhân viên xác nhận và chuẩn bị qua API. Admin bị chặn UI bán hàng đúng vai trò|
|18|PASS|Bàn giao -3 giải phóng 3 giữ, giao thành công, kiểm thử giao lại qua pytest|
|19|PASS|Bộ test hủy, giữ tồn, coupon và callback|
|20|PASS|Trang coupon và test API quản lý, trùng mã|
|21|PASS|Checkout UI 600000 giảm 50000, mã mơ hồ bị chặn theo pytest|
|22|PASS|Mobile gửi đánh giá, HTTP 201, thấy đánh giá cá nhân|
|23|PASS|Customer chọn 1 trong 3, gửi ảnh PNG, API REQUESTED|
|24|PASS|Admin duyệt, nhận, restock 1, hoàn 183333.33. Hai retry đồng thời cùng refund_id=1, chỉ một bản ghi|
|25|PASS sau sửa|Bốn API và UI. Ngày đặt dịch lùi 1 ngày bằng fixture sau giao để tách ngày chi. 01/01 net 366666.67, 02/01 chi 183333.33, net 0. Ranking ghi 3 đơn vị bán gộp, chưa khẳng định quy tắc trừ hàng trả. Admin làm tròn 366667, API giữ 2 chữ số|
|26|PASS|Trang chi nhánh, kiểm thử chặn tắt khi có đơn bán, nhập hoặc phiếu xuất chờ|

## Kiểm tra chéo

- python -m pytest -q --junitxml=tests.xml đạt 961 tests, 563 subtests. Một cảnh báo Starlette TestClient. OpenAPI sinh 96 operation ID riêng biệt.
- alembic upgrade head đến 015, python -m scripts.seed_dev, python -m scripts.seed_storefront, chạy lại cả ba trên cùng DB. pg_dump -Fc và pg_restore -e trên DB mới. Mỗi lượt 143 dòng, 1406 tồn, 0 giữ và Q7 rỗng.
- Q7 sau E2E rỗng. B thực 11 giữ 0. A variant 1 thực 7 giữ 1 như fixture ban đầu về số giữ, variant 2 thực 2 giữ 0. Q7 chỉ kiểm tồn thực, giữ kiểm riêng.
- 390×844 trang trả, chi tiết đơn, địa chỉ, reports không tràn chiều ngang. Desktop 1440×920.
- UC25 lỗi nghiêm trọng frontend/src/views/ReportsPage.tsx. Trì hoãn cả bốn response Quận 1, chọn Cầu Giấy, thả Quận 1 sau. Trước sửa nhãn Cầu Giấy nhưng doanh thu 220000 thành 110000, đơn 2 thành 1, sản phẩm 6 thành 3, tồn 20 thành 10. Lỗi 409 cũ xóa cả 4 bảng. Nếu truy vấn mới chờ, 4 trạng thái loading kết thúc sớm. Dùng hai bộ đếm độc lập và bỏ kết quả lỗi, thành công, loading đã cũ. Fixture Playwright kiểm soát thứ tự response.
- BLOCKED chưa thử 3 VM, máy thực, mạng công khai, tải đa người dùng kéo dài, cổng thanh toán thật, chạy lịch tự động, toàn bộ thiết bị hoặc quyết định chính sách đổi trả. Không có URL preview riêng bền vững. Đã loại nhánh ảnh và trình chạy seed theo yêu cầu mới nhất.

## Bàn giao bản sạch

SHA 33991c72b31bcaf0326d91318b15d5f68d4bceaf, tree 4953cb6a84fa8193eade83b0fb7c733ebfcb2e28. Chỉ sửa frontend UC25 và thêm test sau lượt backend. Backend không đổi. Production build + typecheck thành công, 9/9 node tests đạt sau sửa. File fixed ghi kết quả chặn phản hồi cũ. Test trước đó dùng fixture tạm, không phải dữ liệu kinh doanh. Đã bỏ launcher seed, không ghép 89929463. Schema trống đã chạy upgrade hai lần, health 200 và 95 API, 7 yêu cầu riêng tư không xác thực đều 401. Không có dữ liệu thật, chưa nghiệm thu triển khai. Không có chứng nhận pentest.

Danh sách api.tsv đếm method + path, không tính /health, docs, route nội bộ Next. 37 thao tác Thắng gồm 17 UC07–10, 9 UC11–12, 7 UC23–24 và 4 UC25. Trong 17 có 15 thiết kế và hai GET mở rộng purchase-receipts/{receipt_id}, procurement/branches theo docs/backend/api-contract.md. Có thêm customer/branches so với 21 mục issue #58. Không suy ra từng mục trong 93 đã khớp chỉ từ tổng 95.

## Khôi phục từ gói tăng dần trên Linux

Gói chỉ chứa commit tích hợp, sửa lỗi và test mới. Cần các commit gốc trong heads từ repo. Không ghi vào checkout đang làm việc.

    git clone -n https://github.com/tien160760-web/RETAIL_WEB.git clean-v3
    cd clean-v3
    git fetch origin refs/pull/{67,68,69,70,74,75}/head feat/frontend-customer-issue-62
    git bundle verify ../candidate.bundle
    git fetch ../candidate.bundle refs/heads/candidate/retail-v3-clean
    git switch --detach 33991c72b31bcaf0326d91318b15d5f68d4bceaf

Backend dùng Python 3.12. Thiết lập DATABASE_URL PostgreSQL và SECRET_KEY ngẫu nhiên từ kho bí mật. Không đặt RETURN_WINDOW_DAYS khi chưa có quyết định. Với DB trống đã được cấp riêng, từ backend chạy pip install -r requirements.txt và alembic upgrade head. Với DB có dữ liệu, kiểm tra bản sao, quyền, backup và phê duyệt trước migration. Không chạy seed. Cần quản trị viên và phân quyền được cấp hợp lệ. Chạy python -m uvicorn app.main:app --host 127.0.0.1 --port 8012. Từ frontend chạy npm ci && npm run typecheck && npm run build && npm start -- -H 127.0.0.1. Next dùng proxy mặc định tới 8012. Chỉ mở /shop và /login trong mạng riêng. Không mở trực tiếp ra Internet. Không đưa file chứng cứ vào webroot.
