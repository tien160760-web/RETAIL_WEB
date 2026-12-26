# Kế hoạch và thứ tự tích hợp Backend, PostgreSQL

Mốc develop 62bc8341. Mỗi nhánh kế thừa nhánh trước. Review diff với nhánh ngay phía trên trong bảng. Khi merge lần lượt vào develop, giữ lịch sử commit để nhánh sau không lặp lại thay đổi của nhánh trước.

| Thứ tự | Nhánh | Phạm vi và kiểm thử | Commit test |
|---|---|---|---|
| 1 | db/retail-integrity-reporting | Migration 014–017, giá biến thể, thành tiền PO, chỉ mục, dữ liệu lớn, báo cáo và đối soát | 5186ae0 |
| 2 | backend/procurement-suppliers | UC07, trùng mã đồng thời, cập nhật thất bại không thay trạng thái | aa7c6f1 |
| 3 | backend/procurement-orders | UC08, bộ chọn chi nhánh, sửa nháp, xác nhận và hủy | 14fba3f |
| 4 | backend/procurement-receiving | UC09, kế thừa PR #33, khóa gửi lại, rollback, cạnh tranh và seed demo | c58b567 |
| 5 | backend/branch-inventory | UC10, phân trang theo quyền, ngày Việt Nam, đối chiếu OpenAPI với contract | ed1d4a8 |
| 6 | backend/stock-reservations-transfers | Giữ hàng, hết hạn, điều chuyển, nhận thiếu và rollback | 265ac9b |
| 7 | db/retail-operations | Pool, phân quyền PostgreSQL, preflight, backup và khôi phục | c69cef2 |

## Cách kiểm chứng

Từ backend, cài requirements-test.txt và cấu hình DB PostgreSQL thử riêng qua RETAIL_TEST_DATABASE_URL. Xem [hướng dẫn DB](README.md) trước khi chạy. Chạy python -m unittest discover -s tests cho toàn bộ unittest, chạy riêng python -m pytest tests/test_customer_addresses.py tests/test_staff_management.py cho hai module pytest trên develop. Kiểm tra số test bị bỏ qua trước khi kết luận.

Các bài test từ lần triển khai trước được giữ lại cùng tính năng tương ứng. Khi chia lại nhánh, mỗi nhóm kiểm thử được chạy trên nền thiếu tính năng, sau đó chạy lại trên phần triển khai. Lỗi import khi module chưa tồn tại chỉ xác nhận thiếu module. Các hành vi nghiệp vụ được kiểm chứng khi module đã có.

## Tài liệu

- [API và quyền](../backend/api-contract.md)
- [Quy tắc dữ liệu](../business-rules.md)
- [Benchmark](benchmark.md) và [8 truy vấn](reports.sql)
- [Vận hành PostgreSQL](runtime.md) và [sao lưu, khôi phục](backup-restore.md)
- [Biên bản kiểm thử](procurement-verification.md)

Triển khai VM, chứng thư, firewall, lịch hệ thống và diễn tập PITR trên hạ tầng đích vẫn là phần vận hành riêng.
