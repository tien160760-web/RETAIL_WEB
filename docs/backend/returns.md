# UC23–24 và hoàn đơn hủy UC19 (#61)

Dùng Bearer token và JSON dưới `/api/v1`. Cài lại requirements.txt để có Pillow. Không cần migration. Chạy seed quyền hiện có để SALES_STAFF có RETURN_PROCESS và gán đúng một chi nhánh đang hoạt động.

## Điều kiện đề xuất cần Tiến xác nhận

- Truyền biến môi trường tiến trình `RETURN_WINDOW_DAYS` (số nguyên dương, đơn vị 24 giờ). Không có giá trị mặc định. Nếu thiếu hoặc sai, danh sách trả `window_days: null`, giao diện khóa tạo phiếu, POST trả 503 RETURN_POLICY_UNSET.
- Đơn COMPLETED có shipment DELIVERED, tính từ delivered_at đến hết hạn, nhận tại branch_id của đơn. Tạm áp dụng mọi dòng. Trừ số lượng yêu cầu REQUESTED và APPROVED cùng số đã nhận COMPLETED. REJECTED giải phóng số lượng.
- Phân bổ subtotal_amount trừ discount_amount theo line_total tăng dần theo order_item_id. Làm tròn lũy kế HALF_UP đến 0.01 theo dòng rồi theo lượng đã nhận, kể cả hàng hỏng. Không hoàn phí vận chuyển khi trả hàng. Hủy hoàn cả phí trong giới hạn đã thu.
- UC19 giữ đơn CANCELLED và payment SUCCESS. Trần là giá trị nhỏ hơn giữa tổng SUCCESS và total_amount, trừ các refund COMPLETED. Hoàn đủ chuyển payment_status sang REFUNDED. UC25 chỉ cộng refunds COMPLETED theo refunded_at (timestamptz, ghi UTC), gồm cả return_id null, tránh nhân số tiền khi nối dòng hàng.

## Tích hợp

1. POST `/returns` gửi `{"order_id":1,"request_id":"0123456789abcdef0123456789abcdef","reason":"Sai kích cỡ","items":[{"order_item_id":1,"requested_qty":2}],"evidence_images":[]}`. Dùng lại request_id tùy chọn 32 ký tự hex thường cho cùng lần gửi. Đổi dữ liệu với cùng mã trả 409. Thiếu mã thì mỗi POST là yêu cầu mới. Phản hồi 201 rút gọn `{"return_id":1,"status":"REQUESTED","refund":null}`.
2. GET `/returns` và GET `/staff/returns?status=REQUESTED` trả `{"items":[],"cancellations":[],"window_days":null}` khi chưa cấu hình và chưa có dữ liệu. Mỗi mảng tối đa 20 kết quả, dùng offset=20,40,… cho cả hai. status chỉ lọc phiếu nhân viên.
3. GET `/returns/1` cho chủ đơn và GET `/staff/returns?return_id=1` cho nhân viên trả chi tiết kèm ảnh. Mỗi ảnh gửi dạng base64 thuần PNG/JPEG tĩnh, tối đa 3 ảnh, 2 MiB và 8 triệu pixel mỗi ảnh. Đặt giới hạn thân JSON ở proxy (ví dụ 9 MiB). Máy chủ giải mã, bỏ metadata, thu nhỏ tối đa 1600 px, lưu JPEG base64 trong returns.evidence_images cùng giao dịch. Khi hiển thị thêm tiền tố `data:image/jpeg;base64,`. Không có URL công khai. Danh sách ẩn ảnh. Sai chủ hoặc chi nhánh trả 404 khi truy cập trực tiếp.
4. PATCH `/staff/returns/1/review` gửi `{"status":"APPROVED"}` hoặc `{"status":"REJECTED","rejection_reason":"Không đúng sản phẩm"}`.
5. PATCH `/staff/returns/1/receive` gửi đủ dòng `{"items":[{"order_item_id":1,"received_qty":2,"restock_qty":1}]}`. Phiếu thành COMPLETED. Dòng MIXED có damaged_qty=1 và chỉ tăng tồn 1 qua RETURN_RESTOCK. Dòng không nhận ghi cả hai số bằng 0. Phải nhận ít nhất một sản phẩm. Gửi lại trả 409.
6. POST `/staff/returns/1/refund` gửi `{"simulate_failure":true}` để thử FAILED, gửi lại `{}` để hoàn mô phỏng trên cùng bản ghi. Đơn 3 sản phẩm giá 10 giảm tổng 1, nhận 2 trả kết quả rút gọn `{"return_id":1,"status":"COMPLETED","amount":"19.33"}`. Không gọi cổng thanh toán. Gửi lại sau thành công trả kết quả cũ.
7. Với cancellations dùng POST `/staff/returns/1/refund?cancelled=true` và `{}`, 1 là order_id. Cả hai giao diện xem cancellations[].refund, null nếu chưa có bản ghi. Không tạo phiếu hay biến động kho.

## Ngừng hoạt động chi nhánh

- PATCH `/branches/{id}` chuyển `is_active` từ true sang false trả 409 `BRANCH_HAS_UNSETTLED_RETURNS` nếu còn phiếu REQUESTED/APPROVED, phiếu COMPLETED có tiền phải hoàn nhưng chưa có refund COMPLETED (gồm FAILED/PENDING), hoặc đơn hủy đã thu tiền đang chờ hoàn. Toàn bộ PATCH được rollback.
- Phiếu REJECTED, phiếu đã hoàn thành và hoàn đủ tiền, phiếu hoàn giá trị 0, đơn hủy chưa thu tiền hoặc đã hoàn tiền không chặn. Chi nhánh khác không bị ảnh hưởng.
- Kiểm tra dưới khóa chi nhánh; không khóa lại đơn/phiếu để tránh đảo thứ tự khóa với giao dịch trả hàng. Trường hợp dữ liệu cũ đã có chi nhánh ngừng hoạt động vẫn chặn thao tác nhân viên.

## Kiểm thử

Từ backend, cấu hình DATABASE_URL và RETAIL_TEST_DATABASE_URL trỏ PostgreSQL thử nghiệm riêng, đặt SECRET_KEY thử nghiệm. Cài requirements-test.txt và chạy `python -m pytest -q tests/test_returns.py tests/test_checkout.py tests/test_stock_locking.py`. StockFixture tạo schema riêng bằng Alembic. Xem 7 thao tác trong /openapi.json của app.main:app.
