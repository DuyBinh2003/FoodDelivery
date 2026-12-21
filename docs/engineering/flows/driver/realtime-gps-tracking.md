# Định vị tài xế trên bản đồ đơn

[Giao hàng](../../../business/delivery/README.md) · [Delivery Service](../../services/driver-service.md) · [Điều phối](order-routing-dispatch.md)

[OrderVisualRoute](../../../../frontend/src/features/orders/components/order-tracker/components/order-visual-route.tsx) bật [useDriverTracking](../../../../frontend/src/features/orders/hooks/useDriverTracking.ts) khi đơn ở `READY_FOR_PICKUP` hoặc `DELIVERING`. Luồng socket này độc lập với cập nhật trạng thái đơn qua SSE của [Order](../../services/order-service.md).

```mermaid
sequenceDiagram
  autonumber
  participant W as Web theo dõi
  participant G as TrackingGateway
  participant R as Redis
  W->>G: order:track với orderId
  G->>R: Đọc tọa độ theo đơn
  opt Đã có vị trí
    G-->>W: driver:location_current
  end
  W->>G: driver:update_location khi chạy mô phỏng
  G->>R: Lưu theo đơn và tài xế
  G-->>W: driver:location_updated trong room đơn
```

- [TrackingGateway](../../../../backend/apps/delivery-service/src/modules/tracking/tracking.gateway.ts) nhận cập nhật, [TrackingService](../../../../backend/apps/delivery-service/src/modules/tracking/tracking.service.ts) tính `remaining_km` theo Haversine và `eta_minutes` với tốc độ 25 km/h nếu có tọa độ đích. Thiếu đích thì hai trường này có thể là `null`. [Tuyến đường phố](../../../../frontend/src/features/orders/hooks/useStreetRouting.ts) là nguồn dữ liệu riêng.
- [Kho Redis](../../../../backend/apps/delivery-service/src/modules/tracking/repositories/driver-location.redis.repository.ts) giữ `driver:location:order:<orderId>` và `driver:location:driver:<driverId>` mặc định một giờ. GET vị trí đơn có thể trả 404 khi chưa có dữ liệu hoặc đã hết hạn.
- [Bản đồ](../../../../frontend/src/features/orders/components/order-tracker/components/order-tracking-map.tsx) có tọa độ mặc định. [Bộ mô phỏng](../../../../frontend/src/features/orders/components/order-tracker/components/driver-gps-simulator.tsx) có thể phát cập nhật khi đang giao. Khi kiểm tra sự cố, cần phân biệt kết nối socket, dữ liệu mô phỏng và tọa độ thiết bị.

[Test vị trí](../../../../backend/apps/delivery-service/src/modules/tracking/tests/driver-tracking.spec.ts) · [Test bản đồ](../../../../frontend/src/features/orders/tests/driver-tracking-map.test.ts) · [Test định tuyến](../../../../frontend/src/features/orders/tests/street-routing.test.ts)
