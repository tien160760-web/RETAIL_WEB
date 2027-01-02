# Giữ tồn và điều chuyển

Các service nhận Session mới và ID từ người dùng đã xác thực. Xem [API UC11–12](../backend/stock-operations.md) cho điều chuyển và kiểm kê.
`place_order` giữ tồn cho đơn chờ thanh toán. Chạy `python -m scripts.expire_orders`
từ backend để hủy tối đa 500 đơn chưa thanh toán quá 20 phút và hoàn lượng giữ.
Luồng thanh toán khi tích hợp phải khóa cùng dòng đơn và kiểm tra lại trạng thái.

`request_transfer` giữ tồn ở nguồn. `ship_transfer` trừ tồn và ghi TRANSFER_OUT.
`receive_transfer` ghi TRANSFER_IN theo thực nhận tại đích, nhận thiếu cần lý do.
Dùng RETAIL_TEST_DATABASE_URL riêng và chạy
`python -m pytest tests/test_checkout.py tests/test_transfers.py`.

Mỗi thao tác khóa chia sẻ hai chi nhánh theo ID đến khi commit. Nếu đích
ngừng hoạt động, không xuất hoặc nhận tại đích. Gọi
`cancel_for_inactive_target(db, actor, transfer_id)` với TRANSFER_APPROVE
ở nguồn để hủy PENDING và nhả giữ. Với IN_TRANSIT chỉ gọi sau khi kiểm đếm
đủ hàng trả về nguồn, truyền thêm `returned={variant_id: số_lượng_thực_nhận}`.
Cần thêm TRANSFER_RECEIVE ở nguồn. Ghi TRANSFER_IN ở nguồn và CANCELLED,
không ghi nhận hàng tại đích. Nếu thiếu hàng, kích hoạt lại đích để xử lý
theo luồng nhận lệch. Việc tắt chi nhánh không tự động dịch chuyển tồn.
