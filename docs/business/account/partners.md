# Tạo tài khoản và đăng ký đối tác

[Hành trình đơn hàng](../overview.md) · [Tra theo vai trò](../README.md)

Khách tự đăng ký bằng email và mật khẩu. Sau khi đăng nhập, khách có thể nộp hồ sơ đối tác. Cùng một tài khoản có thể đặt món, làm tài xế và sở hữu **tối đa một quán**.

## Từ hồ sơ đến hoạt động

```mermaid
flowchart TD
  A[Khách đã đăng nhập] --> B{Muốn làm gì?}
  B -->|Đặt món| C[Chọn quán và món]
  B -->|Mở quán hoặc làm tài xế| D[Nộp hồ sơ tương ứng]
  D --> E{Kết quả xét duyệt}
  E -->|Từ chối| F[Chưa cấp quyền theo hồ sơ này]
  E -->|Duyệt tài xế| G[Được làm tài xế]
  E -->|Duyệt mở quán| H{Quán đã được kích hoạt?}
  H -->|Chưa| I[Vận hành xử lý trên hồ sơ đã duyệt]
  I --> H
  H -->|Rồi| J[Chủ quán quản lý bán hàng]
```

**Đã duyệt nhưng chưa thấy quán.** Chủ quán đang chờ kích hoạt. [Vận hành](../administration/README.md) kiểm tra việc cấp quán cho đúng chủ và giữ kết quả duyệt. Chủ quán không phải nộp lại hồ sơ. Khi quán hoạt động, chủ quán bắt đầu [quản lý thực đơn và giờ bán](../restaurant/README.md).

**Ví dụ nghiệm thu.** Một tài xế đã có quán vẫn có thể [đặt đồ ăn](../ordering/README.md). Nếu người này muốn mở thêm quán, tài khoản đó không được cấp quán thứ hai. Khách chưa đăng nhập phải đăng nhập trước khi nộp hồ sơ.

## Dành cho dev

[User Service](../../engineering/services/user-service.md) · [Mở quán](../../engineering/flows/partner/restaurant-registration-flow.md) · [Đăng ký tài xế](../../engineering/flows/driver/driver-registration-flow.md) · [Tạo tài khoản](../../../backend/apps/user-service/src/modules/auth/usecases/register.usecase.ts) · [Nộp hồ sơ](../../../backend/apps/user-service/src/modules/users/usecases/submit-registration.usecase.ts) · [Xét duyệt](../../../backend/apps/user-service/src/modules/users/users.internal.controller.ts) · [Test liên quan về phiên đăng nhập](../../../backend/apps/user-service/src/modules/auth/tests/auth-refresh-token-rotation.spec.ts)
