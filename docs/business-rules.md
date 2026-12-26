# Quy tắc dữ liệu

View 011 ghi nhận đơn COMPLETED và PAID theo ngày tạo tại Việt Nam. Doanh thu bằng tổng thanh toán trừ vận chuyển. Giá vốn cộng từng dòng trước khi nối. Đơn chuyển sang REFUNDED không còn đủ điều kiện. View chưa phân bổ khoản hoàn từng phần theo ngày hoàn.

012 xử lý CHECK, chính sách xóa và updated_at. FK NO ACTION không trì hoãn cũng chặn xóa bản ghi đang được tham chiếu. 013 giới hạn địa chỉ mặc định. Chưa khôi phục audit_logs vì chưa có chính sách lưu giữ và lọc thông tin cá nhân. Khi triển khai cần lưu người thực hiện, đối tượng, thời điểm và phần thay đổi được phép cho giá, quyền, hủy, hoàn, duyệt kiểm kê trong cùng giao dịch, hạn chế sửa/xóa log.

014 kiểm tra giá thấp nhất kể cả biến thể ẩn tại commit, bỏ qua sản phẩm chưa có biến thể. Import phải đồng bộ giá trong cùng giao dịch. Nhập kho yêu cầu PO_RECEIVE, tài khoản và chi nhánh hoạt động, nhân viên cần quyền tại chi nhánh. Seed ma trận trước khi dùng.

## Đặt hàng

Gọi place_order trên session mới với ID khách đã xác thực. Giữ kho theo variant_id tăng dần. Lập lịch chạy python -m scripts.expire_orders mỗi phút từ backend với cấu hình ứng dụng. Mỗi lượt tối đa 500 đơn chưa thanh toán từ 20 phút. Luồng ghi thanh toán phải khóa đơn trước, kiểm tra lại trạng thái và từ chối đơn đã hủy.

## Điều chuyển

request_transfer giữ hàng tại nguồn. ship_transfer yêu cầu TRANSFER_APPROVE ở nguồn, ghi giảm tồn và giải phóng lượng giữ. receive_transfer yêu cầu TRANSFER_RECEIVE ở đích, khai đủ dòng, chỉ ghi tăng lượng thực nhận, bắt buộc lý do khi thiếu. Mỗi bước dùng một transaction riêng.
