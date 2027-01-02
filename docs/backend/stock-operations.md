# UC11–12 · Bàn giao API cho Tài (#60)

Dùng Bearer token và tiền tố `/api/v1`. POST trả 201, GET và PATCH trả 200.
POST và PATCH trả cấu trúc như GET chi tiết. Các ví dụ rút gọn dùng dữ liệu giả,
mỗi kịch bản bắt đầu lại với biến thể 1 tại nguồn 2 có tồn 10, giữ 2, đích 1 chưa có hàng.

| API | Quyền tại chi nhánh hoạt động |
|---|---|
| GET /stock-transfers và GET /stock-transfers/{id} | Có ít nhất một quyền TRANSFER_* dưới đây tại nguồn hoặc đích |
| POST /stock-transfers | TRANSFER_CREATE nguồn |
| PATCH /stock-transfers/{id}/approve | TRANSFER_APPROVE nguồn |
| PATCH /stock-transfers/{id}/receive | TRANSFER_RECEIVE đích, ngoại lệ hoàn hàng ở dưới |
| GET /inventory-adjustments và GET /inventory-adjustments/{id} | INVENTORY_ADJUST_CREATE hoặc INVENTORY_ADJUST_APPROVE tại kho kiểm |
| POST /inventory-adjustments | INVENTORY_ADJUST_CREATE tại kho kiểm |
| PATCH /inventory-adjustments/{id}/approve | INVENTORY_ADJUST_APPROVE tại kho kiểm |

Theo phân quyền mặc định, nhân viên kho lập phiếu và nhận hàng, quản lý chi nhánh
có thêm quyền duyệt. ADMIN có các quyền này trên mọi kho hoạt động. Chỉ có
INVENTORY_VIEW thì xem UC10. Hai danh sách nhận branch_id, status, q (mã phiếu),
page và page_size (mặc định 1 và 20, tối đa 100), trả `{"items":[],"page":1,"page_size":20,"total":0}`.
Mỗi phiếu có 1–500 dòng, không lặp variant_id. Số lượng nguyên, không gửi ID người thao tác.
Dùng GET /procurement/branches để chọn nguồn được cấp quyền. Danh sách này không bao gồm mọi đích. Với kho đích ngoài phạm vi, nhập to_branch_id đã biết. Máy chủ xác minh đích khi tạo.

## Điều chuyển

1. POST /stock-transfers
   `{"from_branch_id":2,"to_branch_id":1,"items":[{"variant_id":1,"shipped_qty":5}]}`
   → `{"transfer_id":11,"status":"PENDING","items":[{"variant_id":1,"shipped_qty":5,"received_qty":0}]}`.
   UC10 nguồn có 10, giữ 7, khả dụng 3.
2. PATCH /stock-transfers/11/approve không có body → IN_TRANSIT.
   Nguồn còn 5, giữ 2, khả dụng 3.
3. PATCH /stock-transfers/11/receive
   `{"items":[{"variant_id":1,"received_qty":4}],"reason":"Thiếu 1"}`
   → `{"transfer_id":11,"status":"COMPLETED","note":"Nhận thiếu: Thiếu 1","items":[{"variant_id":1,"shipped_qty":5,"received_qty":4}]}`.
   Gửi đủ dòng kể cả nhận 0. Không nhận vượt lượng xuất. Khi thiếu bắt buộc
   nhập reason, hiển thị note và chênh lệch trên giao diện. Đích chỉ tăng 4.

Nếu đích ngừng hoạt động, người duyệt nguồn dùng approve với `{"action":"cancel"}`
khi PENDING để nhả giữ. Khi IN_TRANSIT chỉ sau khi nhận lại đủ hàng tại nguồn,
người có cả TRANSFER_APPROVE và TRANSFER_RECEIVE ở nguồn dùng receive với
`{"action":"return","items":[{"variant_id":1,"received_qty":5}]}`.
Cả hai trả CANCELLED. Nếu hoàn thiếu, xử lý theo [quy trình kho](../database/reservations.md).

## Kiểm kê

POST /inventory-adjustments
`{"branch_id":2,"reason":"Kiểm kê cuối ngày","items":[{"variant_id":1,"actual_qty":8}]}`
→ `{"adjustment_id":12,"status":"PENDING_APPROVAL","items":[{"variant_id":1,"system_qty":10,"actual_qty":8,"diff_qty":-2}]}`.
Máy chủ lấy tồn thực tế trên hệ thống từ dòng UC10 đã có. Chưa thay đổi kho khi lập phiếu.

PATCH /inventory-adjustments/12/approve dùng một trong hai body

- `{"decision":"APPROVED"}` → APPROVED. Tồn 8, giữ 2. Chỉ ghi ADJUSTMENT cho dòng lệch khác 0.
- `{"decision":"REJECTED","reason":"Cần đếm lại"}` → REJECTED. Tồn giữ nguyên.
  Hiển thị reason gồm lý do lập và phần lý do quyết định. approved_by và approved_at
  là người và thời điểm ra quyết định cho cả hai trạng thái.

Đọc error.code. Với 409 STALE_STOCK (tồn on_hand_qty khác lúc lập) hoặc RESERVED_STOCK
(số đếm thấp hơn lượng giữ hiện tại), tải lại UC10, kiểm đếm lại và từ chối phiếu cũ
trước khi lập lại. Với TRANSFER_STATE hoặc ADJUSTMENT_STATE, tải lại chi tiết,
không tự gửi lại. 403 khi thiếu quyền, 404 khi chi tiết ngoài phạm vi, 422 khi sai kiểu
hoặc thiếu trường. MISSING_REASON khi nhận thiếu trả 400.

## Đối chiếu PostgreSQL

Chạy từ backend với DATABASE_URL và RETAIL_TEST_DATABASE_URL trỏ tới PostgreSQL
kiểm thử riêng, SECRET_KEY chỉ dùng cho test, đã cài requirements-test.txt.

```sh
python -m pytest -q tests/test_stock_operations.py tests/test_transfers.py tests/test_checkout.py tests/test_v2_inventory.py
```

```sql
SELECT movement_type, qty_change, balance_after FROM stock_movements ORDER BY movement_id;
```

Trong schema riêng của test_delivery, kết quả là TRANSFER_OUT / -5 / 5 và
TRANSFER_IN / +4 / 4. Trong test_decisions chỉ có ADJUSTMENT / -2 / 8.
Có thể truy vấn GET /inventory/movements theo branch_id và variant_id rồi đối chiếu
reference_type (stock_transfers hoặc inventory_adjustments) và reference_id.

### Ngừng hoạt động chi nhánh

PATCH /branches/{id} với `{"is_active":false}`:

- `409 BRANCH_HAS_PENDING_TRANSFERS`: kho nguồn còn phiếu `PENDING`. Có thể
  tắt kho đích khi phiếu chưa xuất; khi đó hủy phiếu tại nguồn để giải phóng tồn giữ.
- `409 BRANCH_HAS_IN_TRANSIT_TRANSFERS`: kho nguồn hoặc đích còn phiếu
  `IN_TRANSIT`. Cần nhận hàng hoặc hoàn hàng hợp lệ về nguồn trước khi tắt.
- `409 BRANCH_HAS_PENDING_ADJUSTMENTS`: chi nhánh còn phiếu kiểm kê
  `PENDING_APPROVAL`. Cần duyệt hoặc từ chối phiếu trước khi tắt.

Các phiếu ở trạng thái kết thúc không chặn. Toàn bộ PATCH bị hủy nếu có
nghiệp vụ dở dang; tồn kho, lượng giữ và lịch sử không đổi. Khóa chi nhánh
đồng bộ kiểm tra với thao tác tạo, xuất, nhận và duyệt phiếu. Với dữ liệu cũ
đã tắt chi nhánh khi còn phiếu chờ, ADMIN cần kích hoạt lại chi nhánh cần
thao tác trước khi xử lý. Không sửa tay lượng giữ.
