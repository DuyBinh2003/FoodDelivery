# Chạy FoodDelivery trên máy phát triển

[Bản đồ tài liệu](../README.md) · [Xử lý sự cố](troubleshooting.md) · [Kiểm thử](../engineering/testing/README.md)

Dùng Docker Compose và Node.js 24 với npm. Các lệnh dưới đây chạy trong PowerShell từ gốc repo. Dùng cơ sở dữ liệu dev riêng.

## 1. Chuẩn bị cấu hình

Tạo file còn thiếu từ mẫu. Các lệnh này giữ nguyên cấu hình đã có.

```powershell
if (!(Test-Path .env)) { Copy-Item .env.example .env }
if (!(Test-Path backend/.env)) { Copy-Item .env.example backend/.env }
if (!(Test-Path ai-python/.env)) { Copy-Item ai-python/.env.example ai-python/.env }
```

- [Compose](../../docker-compose.yml) đọc cả ba file. Repo dùng [mẫu chung](../../.env.example) cho môi trường gốc và backend. Đối chiếu tài khoản PostgreSQL, tên database, mật khẩu trong `DATABASE_URL`, cấu hình JWT và biến LocalStack. Mặc định Compose kết nối PostgreSQL bằng tài khoản `postgres` và database `food_delivery`.
- Điền thông tin nhà cung cấp AI theo [hướng dẫn Python](../../ai-python/README.md). Không đưa khóa thật vào Git hay log chia sẻ.
- Lệnh migration chạy trên máy host cần `DATABASE_URL` trỏ đúng database dev qua cổng 5432. Cấu hình chạy trong container dùng tên dịch vụ Docker.

## 2. Khởi tạo lần đầu

```powershell
docker compose config --quiet
docker compose up -d db redis elasticsearch localstack
docker compose ps
npm --prefix backend ci
npm --prefix backend run migrate:all
```

Chờ PostgreSQL sẵn sàng trước migration. Nếu cần dữ liệu thử trên database dev mới, khi hạ tầng đã sẵn sàng chạy `npm --prefix backend run seed:all`. Không cần reset database để khởi động lại.

## 3. Chạy ứng dụng

```powershell
docker compose up -d --build
docker compose ps
```

Mở [FoodDelivery qua gateway](http://localhost:8080). Cổng 3000 chỉ phục vụ Next.js. Với lỗi gọi API, đối chiếu [cổng các dịch vụ](../engineering/services/README.md) và [đường đi của request](../engineering/architecture/frontend-backend-connection.md).

## 4. Làm việc với từng ứng dụng

Khi chạy trên máy host, tránh khởi động thêm container chiếm cùng cổng. Với frontend, chuẩn bị [cấu hình mẫu](../../frontend/.env.example) cho `frontend/.env.local`. Kiểm tra URL gateway trước khi chạy.

| Tác vụ | Lệnh từ gốc repo |
| --- | --- |
| Cài frontend và chạy Next.js | `npm --prefix frontend ci` rồi `npm --prefix frontend run dev` |
| Chạy riêng Order Service | `npm --prefix backend run start:order` |
| Chạy các dịch vụ NestJS | `npm --prefix backend run start:all` |
| Dừng stack và giữ dữ liệu | `docker compose stop` |
