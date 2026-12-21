# Từ đơn chờ đến chuyến giao

[Kiến trúc](README.md) · [Vòng đời đơn cho BA](../../business/ordering/order-lifecycle.md) · [Order Service](../services/order-service.md) · [Delivery Service](../services/driver-service.md)

Order giữ đơn đang xử lý trong Redis. Hàng đợi tiếp nhận đơn mới và kênh mời tài xế có mục đích khác nhau. Đọc tin tạo đơn thành công chỉ cho biết consumer đã nhận tin.

```mermaid
sequenceDiagram
  autonumber
  participant C as Khách
  participant O as Order
  participant R as Redis
  participant Q as Hàng đợi đơn
  participant K as Quán
  participant D as Delivery
  participant T as Tài xế
  C->>O: Đặt đơn
  O->>R: Lưu PENDING
  O->>Q: ORDER_CREATED
  O-->>C: Mã đơn và tổng tiền
  K->>O: Cập nhật trạng thái đơn
  opt Đơn trong Redis chuyển sang ACCEPTED hoặc READY_FOR_PICKUP
    O->>D: ORDER_READY_FOR_PICKUP qua SNS và SQS
    D-->>T: Mời nhận chuyến
  end
  T->>O: Yêu cầu nhận qua luồng claim
  O->>R: Kiểm tra và gán tài xế nguyên tử
  alt Nhận thành công
    R-->>O: Đơn có driver_id và DELIVERING
    O->>Q: ORDER_STATUS_CHANGED
    O-->>T: Thông tin chuyến
  else Đã có tài xế hoặc trạng thái không cho nhận
    O-->>T: Xung đột
  end
```

## Kiểm tra theo từng điểm chuyển giao

1. **Tạo đơn.** [CreateOrder](../../../backend/apps/order-service/src/modules/orders/usecases/create-order.usecase.ts) ghi Redis trước khi phát tin SQS. Khi điều tra, đối chiếu hai thao tác bằng mã đơn. [Consumer tiếp nhận](../../../backend/apps/order-service/src/modules/orders/consumers/order-ingestion.consumer.ts) đọc, ghi log rồi trả tin cho thư viện xử lý. Quyết định nhận đơn thuộc [bếp](../flows/partner/merchant-partner-portal.md).
2. **Mời tài xế.** [UpdateOrderStatus](../../../backend/apps/order-service/src/modules/orders/usecases/update-order-status.usecase.ts) dùng cùng tên sự kiện cho hai mốc trong sơ đồ. Đối chiếu trạng thái thực tế trước khi suy ra món đã sẵn sàng. [DriversConsumer](../../../backend/apps/delivery-service/src/modules/drivers/drivers.consumer.ts) nhận sự kiện để [điều phối](../flows/driver/order-routing-dispatch.md).
3. **Hai người cùng nhận.** [Lua trong OrderRedisRepository](../../../backend/apps/order-service/src/modules/orders/repositories/order.redis.repository.ts) kiểm tra trạng thái và người đã được gán trong cùng thao tác. [ClaimDriverTrip](../../../backend/apps/order-service/src/modules/orders/usecases/claim-driver-trip.usecase.ts) trả 404 khi thiếu đơn, 409 khi xung đột. Sự kiện thành công ghi trạng thái trước là `READY_FOR_PICKUP` kể cả khi nhận từ `ACCEPTED`. Tách dữ liệu gán chuyến khỏi [bằng chứng lấy món](../services/driver-service.md).
4. **Kết thúc.** Với đơn còn trong Redis, [cập nhật chuyến](../../../backend/apps/order-service/src/modules/orders/usecases/update-driver-trip-status.usecase.ts) lưu đơn hoàn tất vào cơ sở dữ liệu rồi đặt thời gian hết hạn cho bản Redis. Khi tra cứu, đối chiếu [lịch sử đơn](../../../backend/apps/order-service/src/modules/orders/usecases/get-order-history.usecase.ts) và [giao dịch](../services/payment-service.md) độc lập.

[Test trạng thái](../../../backend/apps/order-service/src/modules/orders/tests/order-milestones.spec.ts) · [Test nhận chuyến](../../../backend/apps/order-service/src/modules/orders/tests/driver-active-dispatch.spec.ts) · [Test điều phối](../../../backend/apps/delivery-service/src/modules/dispatch/tests/order-dispatch.spec.ts) · [Test bằng chứng](../../../backend/apps/delivery-service/src/modules/dispatch/tests/delivery-proof.spec.ts)
