# Cấu hình triển khai ba VM

Tách frontend, backend và PostgreSQL 16+ trên mạng riêng. Đây là mẫu chưa áp dụng lên VM. DBA thay DB_IP, API_IP, chứng thư và tên DB theo hạ tầng. Chỉ cho phép TCP 5432 từ API_IP/32 ở firewall và security group, mặc định từ chối nguồn khác. Duy trì kênh quản trị nội bộ. Không cấp thông tin kết nối DB cho frontend.

Ví dụ cho DB 8 GiB, 4 vCPU, điều chỉnh sau đo tải. Cài gói contrib tương ứng. Giữ các thư viện preload đang có. Bảo vệ khóa TLS cho tài khoản dịch vụ.

```conf
listen_addresses = 'DB_IP'
ssl = on
ssl_cert_file = '/etc/postgresql/tls/server.crt'
ssl_key_file = '/etc/postgresql/tls/server.key'
password_encryption = 'scram-sha-256'
shared_buffers = '2GB'
effective_cache_size = '6GB'
work_mem = '4MB'
max_connections = 80
shared_preload_libraries = 'pg_stat_statements'
log_min_duration_statement = 500
log_parameter_max_length = 0
```

HBA theo thứ tự dưới đây, thay các luật host rộng hơn. Giữ local peer cho DBA. Dùng sslmode=verify-full với CA tin cậy và DNS khớp SAN. Kiểm tra pg_hba_file_rules trước khi restart và thử từ cả hai VM. Hạn chế truy cập log, tránh câu SQL chứa dữ liệu trực tiếp.

```conf
local all postgres peer
hostssl retail retail_app,retail_migrator API_IP/32 scram-sha-256
host all all 0.0.0.0/0 reject
host all all ::/0 reject
```

Trên DB retail mới, DBA chạy psql -X -f scripts/ops/bootstrap.sql và cấp thông tin đăng nhập qua kho bí mật. Chạy Alembic bằng retail_migrator rồi psql -X -f scripts/ops/grants.sql bằng cùng role sau mỗi lần nâng cấp. DB có sẵn cần kiểm tra chủ sở hữu bảng trước. Backend chỉ dùng retail_app. Kiểm tra pg_stat_ssl, pg_stat_statements và quyền bằng has_schema_privilege, has_table_privilege.

Mỗi worker có DB_POOL_SIZE=5, DB_MAX_OVERFLOW=5, DB_POOL_RECYCLE=1800 giây và pre_ping. Bốn worker tối đa 40 kết nối, cộng riêng job và migration. Đo lại giới hạn khi tăng replica.

Tham khảo [HBA PostgreSQL](https://www.postgresql.org/docs/18/auth-pg-hba-conf.html).

DB_POOL_SIZE và DB_POOL_RECYCLE phải lớn hơn 0. DB_MAX_OVERFLOW phải từ 0 trở lên. Ứng dụng từ chối cấu hình không hợp lệ khi khởi động.
