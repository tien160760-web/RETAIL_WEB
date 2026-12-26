# Kiểm thử nhập hàng v2 · 26/12/2026

Nền develop 62bc8341. Xem [thứ tự 7 nhánh và commit test](plan.md). Mỗi nhánh dùng nguyên cây frontend của develop. API bộ chọn là GET /api/v1/procurement/branches. GET /api/v1/branches dành cho #38.

## Đợt chia nhánh Backend và PostgreSQL

| Nhóm | Trước khi đưa mã vào nhánh | Sau triển khai |
|---|---|---|
| Schema và báo cáo | 013 chưa có DRAFT, kiểm giá ẩn, head 017 và bộ báo cáo | 4 đạt |
| NCC | HTTP 404 khi tạo | 2 đạt |
| Đơn nhập | Chưa có route và bộ chọn chi nhánh | 4 đạt |
| Nhận và seed | Thiếu service và API, seed chưa có PO | 16 đạt |
| Tồn kho | Thiếu 3 GET, contract chỉ có 13 thao tác | 4 đạt |
| Đặt và chuyển kho | Chưa import được hai module | 4 đạt |
| Vận hành | Mã cũ chấp nhận cấu hình pool sai và truy cập DB trước khi phát hiện thiếu dump | 5 đạt |

Tổng kiểm tra trên nhánh cuối gồm 80 unittest đạt và 180 pytest của #37 đạt với 2 cảnh báo. Các kết quả theo nhóm là lượt chạy riêng, không cộng thêm vào tổng này. Thử pg_dump và pg_restore trên DB tạm revision 017, bốn số đếm và tổng tiền đơn bán khớp. Đối chiếu thêm tổng PO 35, tồn 16 và tổng biến động 16.

## Kết quả đã ghi nhận ở đợt kiểm tra trước

| Kiểm tra | Kết quả cục bộ |
|---|---|
| PostgreSQL 18.4 trống và 012 → 013 → 016 | Đạt. Restore 013 riêng rồi upgrade vẫn có 1 PO, 2 dòng, tổng 35, tồn 16, tổng biến động 16. Alembic check không phát hiện sai khác. |
| Nâng cấp 015 → 017 và 016 → 017 | Cả hai đạt trên DB thử có dữ liệu, alembic check sạch. Tổng tiền 35, tồn 16 được giữ nguyên. |
| Dữ liệu 012 trùng địa chỉ mặc định | Preflight dừng, không xóa hai bản ghi lỗi. |
| UC03 của #37 tại 5f3ec056 | 50 pytest đạt tại 013. 50 đạt trên worktree thử có thêm migration 016 và fixture đổi revision đích. Module đã được tích hợp qua develop. |
| Ghép thử với backend/issue-38-branch-catalog-management tại 9ae2628b | OpenAPI có hai GET riêng. 2 test contract và phân quyền bộ chọn đạt. 41 test chọn lọc về RBAC, tìm kiếm và danh sách chi nhánh đạt. Không merge nhánh #38 vào code bàn giao. |
| EXPLAIN ANALYZE trên seed lớn scripts/seed_large_data.py | Dữ liệu 100.000 biến động. Lọc chi nhánh 2, biến thể 1, lấy 20 biến động mới nhất dùng ix_stock_movements_variant_id (0,047 ms). Lấy 20 dòng tồn theo biến thể chi nhánh 2 dùng ix_inventory_levels_branch_variant (0,021 ms). Mẫu cục bộ, chưa cần index mới cho hai truy vấn này. |

Frontend do nhóm giao diện phụ trách. Khi gọi POST nhận hàng, cần giữ nguyên Idempotency-Key cho cùng đợt. Chưa triển khai trên production.
