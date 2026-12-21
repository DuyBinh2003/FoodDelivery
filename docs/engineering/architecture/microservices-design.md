# Microservices Architecture Design

## 1. Kiến Trúc Tổng Thể

Dự án áp dụng mô hình **Microservices** sử dụng **NestJS Monorepo (Workspaces)**. Thay vì quản lý nhiều repository rải rác, toàn bộ backend được đặt chung trong thư mục `backend/` chia thành các ứng dụng (`apps/`) và thư viện dùng chung (`libs/`).

### Tại sao chọn NestJS Monorepo?
- **Chia sẻ code dễ dàng**: Các định nghĩa về DTOs, Event Contracts (SNS/SQS), Filters, Guards được đặt trong `libs/` và mọi service đều dùng chung được.
- **Quản lý Dependency thống nhất**: Chỉ có 1 file `package.json` và `node_modules` ở thư mục gốc `backend/`. Giảm thiểu xung đột version thư viện.
- **Tiện lợi khi Development**: Có thể chạy đồng thời nhiều service bằng công cụ của Nest CLI mà không cần mở chục terminal.

## 2. Định Nghĩa Các Service (Domain Boundaries)

Xem [danh mục dịch vụ, cổng và module](../services/README.md) và [chiến lược schema](../database/database-schema-strategy.md). Dịch vụ điều phối dùng `schema_delivery`. [Hồ sơ tài xế](../../../backend/apps/user-service/src/modules/users/entities/driver-profile.entity.ts) thuộc `schema_user`.

[NGINX](../../../gateway/conf.d/routes.conf) định tuyến theo tiền tố `/api/`. Ví dụ, `/api/orders` được chuyển thành `/orders` tại Order Service.

## 3. Quy Tắc Giao Tiếp (Inter-Service Communication)

Để các service giữ tính độc lập, chúng ta áp dụng 2 hình thức giao tiếp:

### A. Giao tiếp Đồng bộ (Synchronous - Internal HTTP)
- Dùng cho các tác vụ **cần kết quả ngay** (ví dụ: Validate đơn hàng, Lấy thông tin tổng hợp).
- **Quy tắc**: Các service gọi nhau thông qua `HttpService` của NestJS. Endpoint nội bộ thường có prefix `/internal/...` và **không cần Auth JWT** (vì chạy trong mạng nội bộ Docker).
- *Ví dụ:* Order Service gọi Internal API của Restaurant Service để tính toán lại tổng tiền giỏ hàng xem giá món ăn có thay đổi không.

### B. Giao tiếp Bất đồng bộ (Asynchronous - Event-Driven)
- Dùng cho các tác vụ **không cần kết quả ngay**, giúp decoupling hệ thống. Sử dụng **Amazon SNS & SQS** (LocalStack).
- **Quy tắc**: Publisher phát ra event (Publish), Consumer lắng nghe (Consume) và xử lý theo logic riêng. Nếu Consumer chết, message vẫn nằm trong Queue chờ xử lý.
- *Ví dụ:* User Service phát event `RegistrationCreated` -> Admin Service lắng nghe để cập nhật Dashboard realtime.

## 4. Tương Lai Mở Rộng
- **Notification Service**: Chuyên gửi Push Noti, SMS, Email dựa vào việc lắng nghe SQS Queue.
- **Payment Service**: Tích hợp cổng thanh toán (Stripe/VNPay).
- **Deployment**: Triển khai lên AWS ECS Fargate, dùng ALB thay cho NGINX. AWS SNS/SQS thật thay cho LocalStack.
