# Lưu trữ nguồn danh mục điện tử trước đây

**Đã ngừng dùng:** 10 sản phẩm điện tử không nằm trong danh mục mặc định, không chạy lệnh importer này trong setup hoặc CI hiện tại. Dữ liệu và ảnh giữ lại để truy xuất nguồn, giấy phép và tái tạo bản lưu trữ độc lập khi thật sự cần. Danh mục hiện tại là [Open Prices](open-prices-catalog.md).

Đây là dữ liệu về sản phẩm thật, không phải dữ liệu kinh doanh thật của CellphoneS. Tên, phiên bản và giá tham khảo là thông tin niêm yết công khai được ghi nhận 02/01/2027. Không sao chép mô tả tiếp thị, không giả mạo đại lý. Mỗi ảnh là ảnh chụp Wikimedia Commons, có tác giả và giấy phép tái sử dụng rõ ràng, được lưu thành file local để không phụ thuộc CDN. Màu máy trong ảnh chỉ minh họa đúng model; không suy đoán màu/dung lượng từ ảnh; phụ kiện xuất hiện trong ảnh không xác nhận đi kèm sản phẩm. Xem manifest `backend/data/real_catalog.json` và trang công khai `/catalog-real/attribution.html`.

Chỉ để tái tạo lịch sử trên DB thử tách biệt đã migrate, từ thư mục backend (không chạy trên DB hiện tại):
```bash
python -m scripts.import_real_catalog        # kiểm tra manifest và SHA; không kết nối DB
python -m scripts.import_real_catalog --apply --origin https://frontend.example.org
```
Thay origin bằng địa chỉ Next.js thật mà người dùng truy cập; origin giúp trường URL ảnh phù hợp API quản trị. Chỉ apply khi được phép ghi vào DB đã chọn và đã sao lưu. Lần import sau không sửa giá, ảnh hoặc metadata của sản phẩm đã có; bỏ qua slug trùng và dừng khi SKU xung đột. Không tạo tồn kho, stock movement, khách hàng, đơn hàng, nhà cung cấp hay chi phí giả. Cột cost_price có default 0 bắt buộc theo schema: 0 chỉ là chưa có dữ liệu giá vốn, không sử dụng như giá vốn thật; cung cấp giá vốn và tồn thực trước khi kích hoạt bán hàng thực tế. Đơn hàng thử dùng DB test và fixture riêng. Giá tham khảo không đồng nghĩa giá của cửa hàng thực.

Ảnh thuộc giấy phép trên từng file; giữ trang attribution và manifest khi bàn giao, cùng Git SHA và frontend build để phục hồi URL ảnh.
