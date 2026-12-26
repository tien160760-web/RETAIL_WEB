# Quy tắc dữ liệu

View 011 ghi nhận đơn COMPLETED và PAID theo ngày tạo tại Việt Nam. Doanh thu bằng tổng thanh toán trừ vận chuyển. Giá vốn cộng từng dòng trước khi nối. Đơn chuyển sang REFUNDED không còn đủ điều kiện. View chưa phân bổ khoản hoàn từng phần theo ngày hoàn.

012 xử lý CHECK, chính sách xóa và updated_at. FK NO ACTION không trì hoãn cũng chặn xóa bản ghi đang được tham chiếu. 013 giới hạn địa chỉ mặc định. Chưa khôi phục audit_logs vì chưa có chính sách lưu giữ và lọc thông tin cá nhân. Khi triển khai cần lưu người thực hiện, đối tượng, thời điểm và phần thay đổi được phép cho giá, quyền, hủy, hoàn, duyệt kiểm kê trong cùng giao dịch, hạn chế sửa/xóa log.

014 kiểm tra giá thấp nhất kể cả biến thể ẩn tại commit, bỏ qua sản phẩm chưa có biến thể. Import phải đồng bộ giá trong cùng giao dịch. Nhập kho yêu cầu PO_RECEIVE, tài khoản và chi nhánh hoạt động, nhân viên cần quyền tại chi nhánh. Seed ma trận trước khi dùng.
