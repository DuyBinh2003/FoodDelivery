# Delivery Service

[Giao hàng](../../business/delivery/README.md) · [Cổng tài xế](../flows/driver/driver-portal.md) · [Danh mục dịch vụ](README.md)

`delivery-service` ở cổng **4005** tìm tài xế, tiếp nhận phản hồi, theo dõi vị trí và lưu bằng chứng. [Order Service](order-service.md) sở hữu trạng thái đơn và tài xế được gán. [User Service](user-service.md) sở hữu hồ sơ tài xế.

## Chọn luồng cần kiểm tra

| Tác vụ | Điểm vào | Dữ liệu |
| --- | --- | --- |
| [Điều phối](../flows/driver/order-routing-dispatch.md) | [DriversConsumer](../../../backend/apps/delivery-service/src/modules/drivers/drivers.consumer.ts) đọc SQS, [DispatchService](../../../backend/apps/delivery-service/src/modules/dispatch/dispatch.service.ts) chọn ứng viên. | [Redis Geo](../../../backend/apps/delivery-service/src/modules/dispatch/repositories/driver-geo.redis.repository.ts) lưu vị trí tài xế và phiên mời. |
| [Theo dõi](../flows/driver/realtime-gps-tracking.md) | [TrackingService](../../../backend/apps/delivery-service/src/modules/tracking/tracking.service.ts) tính quãng đường và ETA. | [Redis](../../../backend/apps/delivery-service/src/modules/tracking/repositories/driver-location.redis.repository.ts) lưu tọa độ theo đơn và tài xế. |
| [Bàn giao](../flows/driver/driver-portal.md) | [DispatchController](../../../backend/apps/delivery-service/src/modules/dispatch/dispatch.controller.ts) tách bước tải ảnh và ghi bằng chứng. | S3 lưu ảnh. [t_delivery_proof](../../../backend/apps/delivery-service/src/modules/dispatch/entities/delivery-proof.entity.ts) lưu đơn, tài xế, loại, URL, tọa độ, ghi chú và thời điểm. |

## API

Đường dẫn dưới đây tại service. [DispatchController](../../../backend/apps/delivery-service/src/modules/dispatch/dispatch.controller.ts) và [TrackingController](../../../backend/apps/delivery-service/src/modules/tracking/tracking.controller.ts) không khai báo guard cục bộ. Cột kiểm tra mô tả dữ liệu đầu vào tại controller. Mã HTTP thành công dùng mặc định NestJS trừ hai POST của Tracking đặt 200.

| Method | URL | Kiểm tra | Dữ liệu vào | Kết quả và HTTP |
| --- | --- | --- | --- | --- |
| POST | `/delivery/driver/location` | DTO | `driver_id`, lat, lng | Cập nhật vị trí ứng viên, 201 |
| POST | `/delivery/driver/status` | DTO | Tài xế, trạng thái, tọa độ khi bật | Trạng thái, 201 |
| POST | `/delivery/dispatch/manual` | DTO | Dữ liệu đơn | Có phát lời mời hay không và số ứng viên, 201 |
| POST | `/delivery/orders/:orderId/accept` | UUID và DTO | Đơn, tài xế | Kết quả nhận lời mời, 201 hoặc 400 |
| POST | `/delivery/orders/:orderId/reject` | UUID và DTO | Đơn, tài xế, lý do nếu có | Ứng viên kế tiếp hoặc đã hết, 201 |
| POST | `/delivery/orders/:orderId/proof/upload` | UUID và tệp | Multipart `file` | URL ảnh, 201 hoặc 400 |
| POST | `/delivery/orders/:orderId/proof` | UUID và [DTO](../../../backend/apps/delivery-service/src/modules/dispatch/dto/create-delivery-proof.dto.ts) | Tài xế, loại, URL, tọa độ, ghi chú | Bằng chứng, 201 |
| GET | `/delivery/orders/:orderId/proof` | UUID | Đơn | Danh sách bằng chứng, 200 |
| GET | `/delivery/orders/:orderId/location` | ID | Đơn | Vị trí gần nhất, 200 hoặc 404 |
| POST | `/delivery/orders/:orderId/location` | DTO | Đơn, tài xế, tọa độ | Vị trí cập nhật, 200 |
| POST | `/delivery/estimate-distance` | DTO | Điểm đầu và cuối | Khoảng cách và thời gian dự kiến, 200 |

[TrackingGateway](../../../backend/apps/delivery-service/src/modules/tracking/tracking.gateway.ts) dùng Socket.IO, namespace `/delivery`, path `/ws/delivery/socket.io`. Room `driver_<driverId>` nhận lời mời. Room `order_<orderId>` nhận vị trí và sự kiện `delivery_proof_uploaded` khi ghi bằng chứng.

[Test điều phối](../../../backend/apps/delivery-service/src/modules/dispatch/tests/order-dispatch.spec.ts) · [Test định vị](../../../backend/apps/delivery-service/src/modules/tracking/tests/driver-tracking.spec.ts) · [Test bằng chứng](../../../backend/apps/delivery-service/src/modules/dispatch/tests/delivery-proof.spec.ts)
