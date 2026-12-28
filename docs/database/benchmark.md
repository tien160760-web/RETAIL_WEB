## Dữ liệu tổng hợp

Chỉ dùng DB trống có tên kết thúc _benchmark tại 013 trở lên. Từ backend chạy python -m scripts.seed_large_data rồi psql -v ON_ERROR_STOP=1 -f scripts/check_benchmark.sql trên cùng DB. Lần chạy mới dùng DB trống khác. Sổ kho mô phỏng số dư độc lập với lịch sử bán.

## Báo cáo

Chạy từ backend trên cùng DB bằng `psql -X -v ON_ERROR_STOP=1 -f ../docs/database/reports.sql`.
Có tám truy vấn. Truy vấn 7 đối chiếu tồn với sổ kho gồm số dư đầu kỳ, trả về 0 dòng nếu khớp.
Dùng `psql -X -v ON_ERROR_STOP=1 -f scripts/benchmark.sql` để xem kế hoạch thực thi tại máy thử.
Không dùng dữ liệu mô phỏng để dự đoán độ trễ thực tế.

### Danh mục thời trang tùy chọn

Chạy `python -m scripts.seed_large_data --fashion` trên DB trống có hậu tố `_benchmark` với cùng cấu hình như trên. Bỏ cờ này để tái hiện benchmark gốc. Chế độ thời trang dùng 500 sản phẩm trong 10 danh mục, giữ nguyên ID, SKU, trạng thái biến thể, tồn kho và giá lịch sử của các đơn benchmark. Giá bán hiện tại tính bằng VND, màu và kích cỡ chỉ để thử giao diện.

Tên thương hiệu và liên kết ảnh tham khảo [Myntra Data Analysis](https://github.com/gonamy/Myntra-Data-Analysis/blob/main/products.csv). Trình duyệt cần Internet để tải ảnh từ CDN Myntra. Repo chỉ lưu URL, không kèm quyền sử dụng ảnh thương mại.
