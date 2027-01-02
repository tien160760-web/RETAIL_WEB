# Danh mục minh họa cho cửa hàng demo

Chạy tùy chọn trên DB PostgreSQL thử riêng có tên kết thúc bằng `_demo`. Lệnh bổ sung hoạt động sau `seed_storefront`. Không chạy trên DB thật, không áp dụng cho seed benchmark hoặc seed_dev. Không cần migration mới.

## Chuẩn bị

1. Dùng cùng commit cho giao diện, API và script. Chạy [frontend](../../frontend/README.md) với Next.js trên VM1. Khi build, đặt BACKEND_INTERNAL_URL về origin FastAPI của VM2 nếu dùng proxy. Cho phép trình duyệt truy cập cả /shop và /demo-gallery trên VM1.
2. Trên VM2 hoặc máy chạy migration, cấu hình DATABASE_URL đến DB demo, SECRET_KEY và bốn mật khẩu seed theo hướng dẫn dự án. Đối chiếu đúng DB trước khi ghi. Nếu DB đã có dữ liệu, sao lưu trước và chỉ chạy bước bổ sung khi đã có seed cửa hàng.
3. Từ backend, với DB mới, chạy các lệnh sau. Thay origin ví dụ bằng địa chỉ **giao diện mà trình duyệt truy cập được** trước lần đầu chạy. Không dùng localhost khi trình duyệt ở máy khác.

```sh
python -m alembic upgrade head
python -m scripts.seed_storefront
python -m scripts.seed_demo_gallery --origin http://localhost:3000
```

Lệnh cuối không tạo hoặc đổi tài khoản, mật khẩu hay phân quyền. Chỉ thay URL ảnh mẫu duy nhất có tên, slug, URL CDN, vị trí và cờ ảnh chính đúng dữ liệu gốc. Giữ ID ảnh chính. Bỏ qua bộ ảnh tùy chỉnh và sản phẩm bổ sung đã tồn tại theo slug, kể cả khi người dùng đã đổi giá, ảnh hoặc tồn. Không dùng chạy lại seed để di chuyển origin. Khi chuyển máy, giữ nguyên tên miền hoặc cập nhật URL qua quản trị trên bản sao thử. Gặp xung đột SKU thì toàn bộ giao dịch bổ sung rollback.

## Kiểm tra

- Chạy lại lệnh bổ sung. DB demo sạch sau hai lần có 24 sản phẩm (23 công khai), 61 SKU, 72 ảnh, 183 dòng tồn tại ba chi nhánh, 156 bút toán đầu kỳ. Tổng sổ và tổng tồn đều là 1.718, giữ 0. Truy vấn 7 trong [reports.sql](reports.sql) trả 0 dòng. Kiểm tra ảnh và tồn bằng SQL dưới đây, kỳ vọng cả hai rỗng.
- GET /api/v1/products?page_size=100 trả 23 mục. GET /api/v1/products/{id} trả 3 ảnh mỗi sản phẩm công khai. GET /api/v1/inventory?page_size=100 với token admin trả total 183. Xem /shop/products, mở Đèn bàn Mint và bấm lần lượt ba ảnh nhỏ. Ảnh chính phải chuyển theo và tải được cả khi không có Internet bên ngoài.
- Chạy `python -m pytest -q tests/test_storefront_seed.py` với RETAIL_TEST_DATABASE_URL trỏ vào PostgreSQL thử riêng. Test tạo schema riêng, kiểm tra giữ ảnh sửa tay, tên, số giữ, mật khẩu và lịch sử kho.
- Đã thử trên PostgreSQL 16.2, revision 015 và Chromium với Next.js production, FastAPI app.main:app. Đã kiểm tra giải mã 72 ảnh và đổi 3 ảnh Mint cả trước và sau khôi phục DB cục bộ. Chưa xác minh trên ba VM.

```sql
SELECT p.slug FROM products p LEFT JOIN product_images i USING(product_id)
GROUP BY p.slug HAVING count(i.image_id) <> 3 OR count(DISTINCT i.image_url) <> 3
OR count(*) FILTER (WHERE i.is_primary) <> 1;

SELECT v.sku FROM product_variants v LEFT JOIN inventory_levels l USING(variant_id)
GROUP BY v.sku HAVING count(DISTINCT l.branch_id) <> 3;
```

## Lưu trữ và phục hồi

Ảnh minh họa SVG 720×720 tự vẽ cho bản demo, không phải ảnh chụp của nhà sản xuất. [Mã vẽ của Next.js](../../frontend/src/app/demo-gallery/%5Basset%5D/route.ts) chỉ nhận các mã đã khai báo, không tải tài nguyên ngoài. Các góc minh họa ở cấp sản phẩm, không gán ảnh vào SKU. Lệnh không thay đổi cơ chế tải ảnh của quản trị viên.

VM3 lưu URL trong product_images. Sao lưu DB bằng [quy trình hiện có](backup-restore.md), giữ cùng Git SHA, cấu hình origin và bản build Next.js của VM1. Khôi phục vào DB trống riêng, kết nối lại VM2 và phục vụ đúng bản Next.js tại origin cũ. Không seed lại khi kiểm tra phục hồi. So sánh số dòng, sổ kho, thử mở ảnh trực tiếp tại /demo-gallery/MINT-0.svg và đổi ảnh trên trang chi tiết. Ảnh do người dùng tải lên ngoài bộ này vẫn phải sao lưu riêng theo cơ chế lưu trữ thực tế.
