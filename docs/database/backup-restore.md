# Nâng cấp và phục hồi

Chạy từ backend với PostgreSQL client cùng phiên bản máy chủ. Cấu hình PGHOST, PGPORT, PGUSER, PGDATABASE bằng môi trường dịch vụ, xác thực qua kho bí mật. Đối chiếu DB đích của DATABASE_URL và libpq trước khi chạy. Dùng thư mục riêng từng cụm và DB, chỉ tài khoản sao lưu truy cập được. Giữ bản mã hóa ngoài máy chủ. Không commit dump hay file đối chiếu.

## Lịch hằng ngày

Mẫu crontab lúc 02:15 theo giờ máy chủ, thay đường dẫn và cấu hình môi trường trước khi cài. Theo dõi mã thoát và cảnh báo khi không có bản mới trong 24 giờ.

```cron
15 2 * * * cd /srv/retail/backend && /usr/bin/flock -n /var/lock/retail-backup .venv/bin/python scripts/ops/backup.py backup /backup/retail
* * * * * cd /srv/retail/backend && .venv/bin/python -m scripts.expire_orders
```

Tách tài khoản chạy hai lịch. Backup cần đọc đầy đủ DB, kể cả alembic_version. Script dùng pg_dump -Fc và snapshot chung cho bốn COUNT cùng SUM(total_amount), kiểm tra mục lục bằng pg_restore -l rồi giữ 14 cặp dump và JSON gần nhất. Kiểm tra mục lục chưa chứng minh khôi phục được. File .partial sau lỗi cần điều tra riêng.

## Nâng cấp từ 013 đến 017

1. Chọn cửa sổ bảo trì, tạm dừng ghi và job. Chạy python -m alembic current rồi python scripts/ops/backup.py backup /backup/retail. Ghi lại đường dẫn dump và thử restore trước khi nâng cấp.
2. Chạy psql -X -f scripts/ops/preflight.sql. Dừng khi có lỗi. Kiểm tra thời gian khóa trên bản sao vì 015 tạo index trong transaction.
3. Chạy python -m alembic upgrade head bằng migrator. Kiểm tra current là 017, áp dụng grants.sql như [hướng dẫn VM](runtime.md), chạy python scripts/ops/backup.py verify "$DUMP" với đường dẫn đã lưu. Kiểm tra báo cáo 7 trong reports.sql. Chỉ mở ghi lại sau khi đối chiếu.
4. Nếu lỗi, giữ nguyên bằng chứng và khôi phục trên máy tách biệt trước khi quyết định chuyển kết nối. Không stamp hoặc downgrade production.

## Diễn tập

Trên cụm cô lập đã có role tương ứng, tạo DB trống mới bằng createdb -T template0 retail_restore. Đặt PGDATABASE=retail_restore và kiểm tra lại host, sau đó chạy hai lệnh sau với cặp dump và JSON cùng tên.

```sh
pg_restore --exit-on-error --single-transaction -d retail_restore "$DUMP"
python scripts/ops/backup.py verify "$DUMP"
```

Ngày 25/12/2026, PostgreSQL 18.4 cục bộ. Đã thử 013 → 015 với demo nhỏ có biến thể ẩn và bộ lớn, preflight và verify đạt. Bản dump lớn trước nâng cấp được phục hồi sang DB trống bằng pg_restore --exit-on-error. Kết quả gốc, sau nâng cấp và sau restore đều là 15.000 orders, 45.000 order_items, 10.000 inventory_levels, 100.000 stock_movements, SUM(total_amount) 4.725.000,00. Đây là kết quả ở 015. Phép đối chiếu cần cả dump và JSON, không so từng dòng.

## WAL và PITR

Trên cụm thử đã bật archive_mode, chuyển WAL và xác nhận pg_stat_archiver ghi thành công một segment 16 MiB, không lỗi. Chưa diễn tập PITR. Trên VM cần wal_level=replica, archive_mode=on, archive_command hoặc archive_library lưu bền vững ngoài máy, từ chối ghi đè nội dung khác và báo lỗi khi sao chép thất bại. Theo dõi dung lượng pg_wal và failed_count. Giữ base backup vật lý bằng pg_basebackup và chuỗi WAL liên tục từ bản nền cũ nhất cần phục hồi. Dump logic không thay thế bản nền. Thử restore_command, recovery.signal và recovery_target_time trên máy cô lập, kiểm tra mốc dữ liệu trước khi promote. Xem [tài liệu PostgreSQL về PITR](https://www.postgresql.org/docs/18/continuous-archiving.html).
