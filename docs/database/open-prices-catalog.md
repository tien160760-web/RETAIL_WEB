# Catalog thật quy mô lớn (2.000 sản phẩm)

Bổ sung 2.000 mã vạch duy nhất trong 11 nhóm hàng, lấy **giá quan sát của Safeway tại Mỹ** từ [Open Prices](https://huggingface.co/datasets/openfoodfacts/open-prices), ảnh từ [Open Food Facts](https://openfoodfacts.github.io/openfoodfacts-server/api/aws-images-dataset/). Dữ liệu nguồn ODbL 1.0, ảnh CC BY-SA 4.0; xem [attribution và giấy phép](../../backend/data/open_prices_catalog/LICENSE.md), [metadata nguồn](../../backend/data/open_prices_catalog/metadata.json). Đây là danh mục tham khảo mặc định duy nhất; 10 sản phẩm điện tử cũ không nhập trong setup/CI. Importer không xóa hay ghi đè dữ liệu hiện có. Manifest cũ chỉ lưu để đối chiếu giấy phép.

Tiêu chí: bản ghi giá đơn vị USD tại Safeway, US, không trùng mã vạch/ID giá, tên và nhóm có nghĩa, có ảnh front trong snapshot giá và ít nhất hai ảnh gốc khác ID trong chỉ mục AWS. Chọn xen kẽ các nhóm, giữ quan sát gần nhất cho mỗi mã vạch; không tưởng tượng biến thể. 2.000 sản phẩm, 2.000 SKU và 6.000 URL ảnh (front + 2 ảnh chụp gốc; có thể là mặt thông tin/bao bì, không bảo đảm đều là góc mặt trước). Các ảnh tải từ máy chủ nguồn và phụ thuộc kết nối mạng; không đưa hàng nghìn file nhị phân vào Git. Có thể tải/cache ảnh chính thức vào storage riêng theo [hướng dẫn tải ảnh số lượng lớn](https://openfoodfacts.github.io/openfoodfacts-server/api/how-to-download-images/) sau khi xác định origin triển khai.

Giá tham khảo VND = giá USD quan sát × 25.959, làm tròn đồng gần nhất theo số liệu [U.S. Treasury ngày 30/09/2026](https://fiscaldata.treasury.gov/datasets/treasury-reporting-rates-exchange/); giữ nguyên giá USD và ngày quan sát trong snapshot. Không coi là giá hiện tại ở Việt Nam. Không tạo khách hàng, tồn kho, nhà cung cấp, đơn hàng, hoặc giá vốn giả.

Tại thư mục backend:
```bash
python -m scripts.import_open_prices_catalog
python -m scripts.import_open_prices_catalog --apply
```
Dry-run không kết nối DB. Chỉ apply vào DB đã migrate được phép ghi. Một transaction atomic, bulk insert, khóa đồng thời cùng importer cũ; bỏ qua slug tồn tại, dừng nếu SKU mới xung đột, không sửa giá hoặc ảnh operator. Chạy lại không tăng dòng. SKU có tiền tố OFF- và mã vạch.

Tái tạo từ snapshot giá parquet và index ảnh gzip nguồn chính thức đã ghi SHA256 trong metadata (cần pyarrow/pandas ở môi trường chuẩn bị, không cần ở runtime):
```bash
python -m scripts.build_open_prices_snapshot --prices /path/prices.parquet --image-index /path/data_keys.gz --out /path/output
```
Các nguồn cập nhật định kỳ, không nhầm một snapshot mới với bản đã khóa SHA. Để tái tạo bit-for-bit, dùng đúng hai file nguồn đã hash và script này.

## Đối chiếu tiêu chí Big Data

[Phạm vi dự án](../project-scope.md) yêu cầu ít nhất 3 bảng nghiệp vụ ≥10.000 dòng, trong đó ít nhất một bảng ≥100.000 dòng. 2.000 sản phẩm thật là **catalog**, chưa tự tạo khối lượng nghiệp vụ. Giữ bộ benchmark synthetic riêng, DB có hậu tố `_benchmark`: 500 sản phẩm fixture, 1.000 biến thể, 10.000 dòng tồn kho, 15.000 đơn, 45.000 chi tiết và 100.000 biến động kho. Chúng chỉ chứng minh truy vấn, hiệu năng và tính toàn vẹn, tuyệt đối không nhập vào DB catalog thật hay báo cáo là doanh thu thực. Xem [benchmark](benchmark.md). CI kiểm tra cả hai DB tách biệt, chạy Q7 và EXPLAIN.
