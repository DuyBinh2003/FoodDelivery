# Tìm tài xế và xác nhận nhận chuyến

[Giao hàng](../../../business/delivery/README.md) · [Delivery Service](../../services/driver-service.md) · [Cổng tài xế](driver-portal.md) · [Issue #29](https://github.com/DuyBinh2003/FoodDelivery/issues/29) · [PR #66](https://github.com/DuyBinh2003/FoodDelivery/pull/66)

```mermaid
sequenceDiagram
  autonumber
  participant O as Order
  participant Q as SNS và SQS
  participant D as Delivery
  participant R as Redis Geo
  participant T as Cổng tài xế
  O->>Q: ORDER_READY_FOR_PICKUP
  Q->>D: driver-dispatch-queue
  D->>R: Tìm ứng viên trong 5 km
  alt Không có ứng viên
    D->>D: Trả dispatched false
  else Có ứng viên
    D->>T: driver:trip_offer
    alt Từ chối hoặc hết giờ
      D->>R: Chọn người tiếp theo nếu còn
    else Chấp nhận
      T->>D: driver:accept_trip
      D->>R: Kiểm tra và cập nhật phiên mời
      D->>O: Gửi yêu cầu driver-claim
    end
  end
```

[Order](../../services/order-service.md) có thể phát cùng tên sự kiện ở hai mốc bếp. [DriversConsumer](../../../../backend/apps/delivery-service/src/modules/drivers/drivers.consumer.ts) cũng nhận `ORDER_ACCEPTED`. Khi thiếu tọa độ quán trong thông điệp, [DispatchService](../../../../backend/apps/delivery-service/src/modules/dispatch/dispatch.service.ts) sử dụng tọa độ mặc định. Lời mời cũng có giá trị dự phòng cho quãng đường, cước và thu nhập.

## Truy vết khi chuyến không khớp

- [useDriverDispatch](../../../../frontend/src/features/driver/hooks/useDriverDispatch.ts) gửi `driver:join`, nhận `driver:trip_offer` hoặc `driver:trip_cancelled`. Khi online, hook gửi vị trí mỗi 10 giây, có thể lấy tọa độ mặc định. [Redis Geo](../../../../backend/apps/delivery-service/src/modules/dispatch/repositories/driver-geo.redis.repository.ts) tìm theo khoảng cách tăng dần trên `drivers:geo`. Đây là dữ liệu ứng viên, tách khỏi [tọa độ theo đơn](realtime-gps-tracking.md).
- Phiên `dispatch:order:<orderId>` lưu ứng viên hiện tại. Bộ đếm mặc định 15 giây và dữ liệu đơn phục vụ mời tiếp nằm trong bộ nhớ tiến trình. `driver:reject_trip` hoặc hết giờ có thể chuyển sang người kế tiếp. Client có đường REST khi socket mất kết nối.
- Khi nhận lời, Delivery kiểm tra phiên `OFFERED` và ứng viên, ghi `ACCEPTED` rồi gọi [driver-claim](../../../../backend/apps/order-service/src/modules/orders/orders.controller.ts). Lời gọi nội bộ này gửi `driverId` trong body, trong khi Order lấy người nhận từ JWT. Delivery không kiểm tra `response.ok` trước khi xóa phiên và trả thành công. Luôn đối chiếu bản ghi đơn. [Nhận trực tiếp từ danh sách](../../../../frontend/src/features/driver/api/driver-api.ts) gọi thẳng Order.

[Test điều phối](../../../../backend/apps/delivery-service/src/modules/dispatch/tests/order-dispatch.spec.ts) · [Test client](../../../../frontend/src/features/driver/tests/driver-dispatch.test.ts) · [Test nhận chuyến tại Order](../../../../backend/apps/order-service/src/modules/orders/tests/driver-active-dispatch.spec.ts)
