## Dữ liệu tổng hợp

Chỉ dùng DB trống có tên kết thúc _benchmark tại 013 trở lên. Từ backend chạy python -m scripts.seed_large_data rồi psql -v ON_ERROR_STOP=1 -f scripts/check_benchmark.sql trên cùng DB. Lần chạy mới dùng DB trống khác. Sổ kho mô phỏng số dư độc lập với lịch sử bán.

## Đo trên PostgreSQL 18.4, dữ liệu tổng hợp

ANALYZE, chạy scripts/benchmark.sql hai lượt mỗi revision, lưu lượt hai vào benchmark-014.txt và benchmark-015.txt. Tra chứng từ trên 100.000 biến động chuyển Seq Scan sang Index Scan (8,764 → 0,104 ms, shared hit 1235 → 4). Đơn mở chuyển Seq Scan sang Index Only Scan (1,909 → 0,281 ms, hit 252 → 3). Shared read bằng 0 ở cả hai. Đây là mẫu cache nóng, không dự đoán độ trễ production. Đã so pg_constraint với cột đầu pg_index. Một số FK như refunds.order_id và purchase_receipt_items.po_item_id chưa có index riêng. Chờ số liệu tải trước khi tăng chi phí ghi cho các FK này hoặc GIN pg_trgm trên tên/SKU.
