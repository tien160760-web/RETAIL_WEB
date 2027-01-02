# UC25 · #64 · Alembic 015 · đối chiếu ngày 31/12/2026

Bộ đo gốc dùng develop ab9aaf2. Kết quả chạy lại seed trên develop 7afdddf ở dưới. Chưa nghiệm thu V3. OpenAPI gốc không có /reports. Xem bốn GET trong /openapi.json (tag Reports) từ app.main:app. Dùng Bearer token. ADMIN cần REPORT_VIEW_ALL, xem lịch sử doanh thu/đơn/sản phẩm của mọi chi nhánh kể cả đã ngừng hoạt động (bỏ branch_id hoặc lọc riêng). Báo cáo tồn hiện tại chỉ xét chi nhánh hoạt động. BRANCH_MANAGER cần REPORT_VIEW_BRANCH và đúng một chi nhánh đang hoạt động, mặc định dùng chi nhánh đó. Sai chi nhánh hoặc chi nhánh ngừng hoạt động đối với manager/tồn kho trả 403; admin chọn ID không tồn tại trả 404, thiếu xác thực trả 401. Tham số lạ, ID không dương, ngày thiếu/đảo trả 422. Mảng rỗng khi không có nhóm phù hợp.

## Bàn giao Tài

Cùng dữ liệu seed_large_data, yêu cầu và kết quả TestClient thực tế dưới đây (manager được gán chi nhánh 1 trong giao dịch kiểm thử).

```http
GET /api/v1/reports/revenue?branch_id=1&date_from=2026-01-01&date_to=2026-01-01

[{"branch_id":1,"branch_name":"Branch 1","report_date":"2026-01-01","net_revenue":"1570.00","refunds_paid":"0.00"}]

GET /api/v1/reports/orders?branch_id=1&date_from=2026-01-01&date_to=2026-01-01

[{"branch_id":1,"branch_name":"Branch 1","report_date":"2026-01-01","total_orders":5,"average_order_value":"314.00"}]

GET /api/v1/reports/products?branch_id=1&date_from=2026-01-01&date_to=2026-01-01&ranking=best&limit=1

[{"branch_id":1,"branch_name":"Branch 1","product_id":66,"product_name":"Product 66","units_sold":2}]

GET /api/v1/reports/inventory?branch_id=1&variant_id=1

[{"branch_id":1,"branch_name":"Branch 1","variant_id":1,"sku":"SKU-1","product_name":"Product 1","on_hand_qty":10,"reserved_qty":0,"available_qty":10,"stock_status":"IN_STOCK"}]
```

| Nhóm | Công thức đang dùng |
|---|---|
| Doanh thu | vw_branch_daily_sales_report, ngày created_at theo Asia/Ho_Chi_Minh, gồm hai đầu. Đơn có dòng hàng, COMPLETED và PAID. total_amount − shipping_fee đã trừ giảm giá. Trừ tổng refunds COMPLETED theo order_id tối đa bằng tiền hàng từng đơn, quy về ngày gốc. Không nối payments. |
| Đơn | Bỏ đơn hoàn hết tiền hàng, kể cả khi còn PAID. Bỏ REFUNDED và REFUND_PENDING theo view. Đơn hoàn một phần còn PAID tính một lần. Bình quân = doanh thu / số đơn, làm tròn 2 chữ số. Khi gộp ngày lấy tổng doanh thu chia tổng đơn. |
| Sản phẩm | Tổng số lượng đặt trừ received_qty trên từng dòng hàng thuộc phiếu trả COMPLETED (đã nhận thực tế, kể cả hàng hỏng và hoàn tiền đang chờ/thất bại). Gom các phiếu theo order_item_id trước khi nối, giới hạn lượng còn lại không âm; không trừ số yêu cầu, số nhập lại kho hoặc phiếu chưa hoàn tất/từ chối. best giảm dần có bán, slow tăng dần gồm cả hàng có tồn chưa bán. Phá hòa theo product_id, limit 1–100 mặc định 10 mỗi chi nhánh. |
| Tồn | vw_branch_inventory_status hiện tại, không nhận ngày. Khả dụng = thực tế − giữ. variant_id tùy chọn, offset từ 0, limit mặc định 100 tối đa 500. |

Theo hợp đồng #61 941daa5, refunds_paid là tổng COMPLETED theo ngày refunded_at giờ Việt Nam, gồm hủy đã thu có return_id null và cả phí giao khi hủy. Không trừ lại khoản này khỏi net_revenue. Ngày chỉ chi hoàn có thể có doanh thu 0 và không có dòng ở orders. Thử 20 + 30 + 310 + 310 vào 17:00 UTC ngày 30/11 cho ra 670.00 ngày 01/12 và doanh thu 0.00. Trần hoàn min(tổng SUCCESS, total_amount) trừ các lần hoàn thành do #61 kiểm tra lúc ghi. Báo cáo dùng PAID như view 011, kể cả dữ liệu benchmark không có payments. Cần kiểm thử liên nhánh với #61 và thanh toán V3, xếp hạng lượng bán thực tế đã trừ hàng nhận trả (Tiến yêu cầu tại review #74 ngày 02/01). Schema 015 không có phân tách phí trong refunds. Nếu trạng thái thay đổi cần điều chỉnh cả view và điều kiện bán trước khi nghiệm thu. Truy vấn 2/4/5 trong reports.sql chưa điều chỉnh hoàn tiền như API. Giữ nguyên tám truy vấn bài tập. Đối chiếu riêng bằng [reconcile.sql](reconcile.sql) và [products.sql](products.sql), dùng cùng tham số SQLAlchemy với API tại một chi nhánh, kể cả lịch sử của chi nhánh đã tắt (ADMIN). scripts.check_reports so sánh từng dòng doanh thu, hoàn, số đơn và bình quân với SQL tính từ bảng gốc, không dùng view. Có kỳ rỗng, nhiều dòng, nhiều giao dịch, hoàn một phần, hoàn hết, đơn hủy, ngày chỉ chi hoàn và mốc đổi ngày. So sánh cả best/slow trước và sau hoàn, cùng tồn thực tế/giữ/khả dụng với inventory_levels. Kiểm thử PostgreSQL mới trong tests/test_reports.py gồm nhiều lần trả một dòng, hàng hỏng, hoàn thất bại, trả hết một dòng, quyền đọc khi ngừng chi nhánh và giữ nguyên lịch sử tổng hợp.

Trên develop chưa có màn báo cáo để thử. Tài dùng cùng bộ lọc trên để kiểm tra màn doanh thu và tồn, đối chiếu 1570.00 và 10, rồi kiểm tra đơn, sản phẩm và 403 khi chọn chi nhánh 2. Không dùng tài khoản benchmark để đăng nhập trực tiếp vì seed khóa chúng. Cần fixture đăng nhập riêng trên môi trường tích hợp.

## Chạy lại từ backend

Dùng PostgreSQL thử riêng. Trỏ DATABASE_URL (postgresql+psycopg), PGHOST, PGPORT, PGUSER và PGDATABASE vào cùng DB trống đuôi _benchmark. Đặt SECRET_KEY cục bộ, cài requirements-test.txt, dùng Python 3.12. Không chạy trên DB dùng chung.

```bash
export PGTZ=Asia/Ho_Chi_Minh
d=../docs/database/uc25
alembic upgrade 013
python -m scripts.seed_large_data
psql -X -v ON_ERROR_STOP=1 -f scripts/check_benchmark.sql
psql -XAt -v ON_ERROR_STOP=1 -f "$d/counts.sql" > before.txt
alembic upgrade head
psql -XAt -v ON_ERROR_STOP=1 -f "$d/counts.sql" > after.txt
diff before.txt after.txt
python -m scripts.seed_storefront --rbac-only
psql -X -v ON_ERROR_STOP=1 -c ANALYZE
python -m scripts.check_reports
RETAIL_TEST_DATABASE_URL="$DATABASE_URL" python -m pytest -q tests/test_branch_daily_sales_report_view.py tests/test_purchase_receipt_transaction.py
psql -X -v ON_ERROR_STOP=1 -f ../docs/database/reports.sql
psql -XAt -v ON_ERROR_STOP=1 -f "$d/plans.sql"
psql -XAt -v ON_ERROR_STOP=1 -f "$d/counts.sql" > original.txt
pg_dump -Fc -f local.dump
createdb restored64
pg_restore -e -d restored64 local.dump
PGDATABASE=restored64 psql -XAt -v ON_ERROR_STOP=1 -f "$d/counts.sql" > restored.txt
diff original.txt restored.txt
```

Giữ dump và bản sao tệp ngoài Git. Nếu migration lỗi dừng ghi, kiểm tra alembic current, khôi phục bản trước nâng cấp vào DB mới và so sánh trước khi chuyển. Dựng mới bằng alembic upgrade head trên DB trống khác rồi python -m scripts.seed_storefront (nhập mật khẩu tạm). Chạy truy vấn 7 riêng trên mỗi DB. Mốc lịch sử trước #56 tại develop ab9aaf2 có **108** dòng lệch. DB trống khác cùng 015 dùng seed worktree #56 tại 14c5aded0d1033d5cbcc8938a634fac0b59e2c77 có **0**. #56 đã được gộp trên develop tại 0faf956.

### Kiểm tra lại sau #56

Worktree develop `7afdddf2fa34265d63499dbf3997e471b1dc208d`, PostgreSQL 16.2 riêng, alembic current = 015 (head). Chạy trên DB demo mới, dùng cùng mật khẩu tạm cho hai lần và đối chiếu sau mỗi lần. Không chạy seed cũ của nhánh #64 để tái tạo kết quả này.

```bash
set -eo pipefail
alembic upgrade head
for run in 1 2; do
  python -m scripts.seed_storefront
  psql -X -v ON_ERROR_STOP=1 -c 'SELECT count(*), sum(on_hand_qty), sum(reserved_qty) FROM inventory_levels' -c 'SELECT count(*), sum(qty_change) FROM stock_movements'
  sed -n '/^-- 7[.]/,/^-- 8[.]/p' ../docs/database/reports.sql | psql -X -v ON_ERROR_STOP=1
done
```

| Lần | Dòng tồn | Thực tế | Giữ | Dòng sổ | Tổng biến động | Truy vấn 7 |
|---|---:|---:|---:|---:|---:|---:|
| 1 | 135 | 1350 | 0 | 108 | 1350 | 0 |
| 2 | 135 | 1350 | 0 | 108 | 1350 | 0 |

108 hiện là số bút toán đầu kỳ. Không có chênh lệch và không sinh thêm bút toán ở lần hai.

## Kết quả

PostgreSQL 16.2 Linux x86_64 cục bộ. Seed dùng generate_series với mốc cố định, đơn mỗi 30 phút từ 01/01 00:30 đến 09/11 12:00 năm 2026 giờ VN. Sổ đầu kỳ mô phỏng riêng năm 2025. Xem counts.txt sau seed RBAC cho từng bảng. 15.000 đơn, 45.000 dòng, 10.000 tồn và 100.000 biến động. Tổng đơn 4.725.000, doanh thu view 4.632.000, tổng sổ = tồn 100.000, giữ 0.

| reports.sql · Thắng phụ trách đối chiếu | Đầu vào và cách dùng | Số dòng |
|---|---|---|
| 1 | 50 đơn gần nhất, lateral lấy vận đơn, thanh toán cuối cho tra cứu | 150 |
| 2 | Theo tháng doanh thu dương, GROUP BY/HAVING cho UC25 | 110 |
| 3 | EXISTS tồn, NOT EXISTS bán 30 ngày theo now(), rà hàng chậm, thay đổi theo ngày chạy | 1000 |
| 4 | CTE doanh thu và tồn độc lập theo chi nhánh, rà tổng quan | 10 |
| 5 | rank theo biến thể, ba hạng có đồng hạng, rà bán chạy | 743 |
| 6 | Danh mục 1, chi nhánh 1, giá 50–200, LIMIT 20 OFFSET 0, tra cứu catalog | 20 |
| 7 | FULL JOIN tổng sổ với tồn, kiểm tra benchmark | 0 |
| 8 | Khả dụng dưới hoặc bằng ngưỡng và NCC gần nhất, hỗ trợ nhập | 0 |

ERD và khóa xem [schema.dbml](../schema.dbml), [ERD](../ERD.png). scripts/check_reports.py chạy JWT thật, thay get_db bằng session thử và rollback. Fixture hợp lệ có đơn 3 dòng, nhiều lần thanh toán, hoàn 20+30, bỏ hoàn lỗi/chờ, hoàn hết, hủy, giảm 10 và phí 15. Còn 570 cho 2 đơn, bình quân 285. Dời một đơn tới 17:00 UTC còn 250. Sáu phép sửa sai bị PostgreSQL từ chối với 23514.

| Bảng / PK | FK liên quan | Trường kiểm tra sai |
|---|---|---|
| orders / order_id | branch_id → branches | total_amount sai công thức |
| order_items / order_item_id | order_id → orders | quantity âm |
| payments / payment_id | order_id → orders | amount bằng 0 |
| refunds / refund_id | order_id → orders | amount âm |
| inventory_levels / inventory_id | variant_id → product_variants | reserved_qty âm |
| product_variants / variant_id | product_id → products | price âm |

5 test view đạt. Receipt transaction chạy 11 test và 12 subtest đạt. Trigger P0001 sau khi có phiếu, hai dòng và tồn 10/5 làm rollback về snapshot ban đầu (tồn 7, giữ 2). Hai kết nối nhận cùng dòng PO 12, mỗi bên 3 trên 3 còn lại. Bên chờ khóa nhận RECEIPT_QUANTITY_EXCEEDED, chỉ một phiếu, một dòng, tồn và biến động +3.

[SQL](plans.sql) và [12 kế hoạch](plans.txt) dùng hai index có sẵn. Bỏ index trong giao dịch rồi rollback, không ép planner. Trung vị 3 lần theo ms, tra reference 50100 từ 104.040 xuống 0.050 (ix_movement_reference), 10 đơn mới của khách 42 từ 4.277 xuống 0.057 (idx_orders_customer_created). Cả hai đổi Seq Scan sang Index Scan. Có lần quét sổ 677.667 ms, cache và tải máy khác nhau, không suy rộng ra production.


Đã chạy DB mới tới 015 và nâng 013 có seed lớn qua 014 tới 015. Hai bản counts.sql trước/sau nâng cấp khớp. pg_dump -Fc và pg_restore -e vào restored64 cho kết quả counts.sql trùng counts.txt sau RBAC. Bản sao thư mục minh chứng kiểm tra bằng tar -df. Chưa thử cùng Tài, chưa kiểm chứng schema sau khi tích hợp V3.

## Phục hồi ảnh qua API trong môi trường cô lập

Thử riêng #61 `941daa5bea84de9d995d3db5ea447da8379a8a68` với fixture Returns.test_flow của tests/test_returns.py trên PostgreSQL 16.2. Bản này lưu JPEG base64 trong returns.evidence_images. Ảnh nằm trong bản sao DB. Nếu phiên bản cuối chuyển sang kho tệp ngoài, phải sao lưu cả kho tại cùng mốc và đối chiếu lại tham chiếu.

1. Dùng DB thử trống và schema riêng do StockFixture tạo. Chạy setUpClass, setUp và test_flow với ảnh PNG tổng hợp 2×2. Trước khi fixture dọn schema, đọc GET /api/v1/returns/1 và GET /api/v1/staff/returns?return_id=1 qua TestClient. Giữ dữ liệu JPEG đã giải mã trong bộ nhớ.
2. Chạy pg_dump -Fc -n "$SCHEMA" -f "$DUMP" và pg_restore -e -1 -d "$DB_MOI" "$DUMP" trên DB mới. Giữ search_path của fixture, chuyển engine của session thử sang DB mới, kiểm tra current_database() và gọi lại hai API. Không chạy lại setUp vì sẽ tạo lại dữ liệu.
3. Kết quả trước và sau đều HTTP 200 cho chủ đơn và nhân viên đúng chi nhánh, 404 cho khách khác và nhân viên khác chi nhánh. Pillow mở được JPEG 2×2, 631 byte trùng từng byte. Sau phục hồi có 2 khoản hoàn tổng 29.00 và tổng biến động +1. Dọn fixture sau kiểm tra. Chưa thử qua trình duyệt hoặc VM thật.

## Diễn tập VM3 ngày 02/01/2027 · #64, #65, #66 · chưa chạy

Kết quả trên chỉ thuộc PostgreSQL cô lập. Thắng phụ trách PostgreSQL và lưu trữ bền vững VM3, phối hợp Tài về mạng và phục hồi, kiểm tra chéo bản phát hành của Tiến. Để trống 08:00 ngày 01/01 cho đăng ký học phần.

- [ ] Ghi Git SHA cuối đã thử, alembic heads/current, phiên bản PostgreSQL, pg_dump, pg_restore và thời điểm. Kiểm tra ứng dụng kết nối được, chỉ nguồn được phép truy cập DB và kho tệp.
- [ ] Sau khi #56 được gộp, chỉ seed DB demo trống, chạy truy vấn 7 và lưu số chênh lệch thực tế, kỳ vọng 0. Không dùng seed benchmark trên VM3.
- [ ] Sao lưu DB và tệp đính kèm cùng mốc. Khôi phục vào môi trường thử riêng, đối chiếu counts.sql, tổng tiền hoàn, doanh thu, số dư từng chi nhánh và biến thể theo truy vấn 7 trước và sau.
- [ ] Mở lại đúng ảnh minh chứng qua ứng dụng bằng vai trò được phép, kiểm tra vai trò ngoài phạm vi bị từ chối. Khởi động lại môi trường thử, xác nhận dữ liệu và ảnh còn truy cập được. Ghi kết quả đã ẩn thông tin nhạy cảm.
