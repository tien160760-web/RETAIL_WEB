# Giữ tồn và điều chuyển

Các service nhận Session mới và ID từ người dùng đã xác thực. Chưa có route HTTP.
`place_order` giữ tồn cho đơn chờ thanh toán. Chạy `python -m scripts.expire_orders`
từ backend để hủy tối đa 500 đơn chưa thanh toán quá 20 phút và hoàn lượng giữ.
Luồng thanh toán khi tích hợp phải khóa cùng dòng đơn và kiểm tra lại trạng thái.

`request_transfer` giữ tồn ở nguồn. `ship_transfer` trừ tồn và ghi TRANSFER_OUT.
`receive_transfer` ghi TRANSFER_IN theo thực nhận tại đích, nhận thiếu cần lý do.
Dùng RETAIL_TEST_DATABASE_URL riêng và chạy
`python -m pytest tests/test_checkout.py tests/test_transfers.py`.
