# Theo dõi vòng đời đơn

[Hành trình đơn hàng](../overview.md) · [Tra theo vai trò](../README.md)

Dựa vào bước gần nhất để xác định ai cần hành động tiếp theo.

| Bước | Ai đang xử lý? | Câu hỏi cần trả lời |
| --- | --- | --- |
| Chờ tiếp nhận | [Nhà hàng](../restaurant/README.md) | Quán đã nhận đơn chưa? |
| Đã nhận, đang chế biến | Nhà hàng | Món đã sẵn sàng để lấy chưa? |
| Sẵn sàng bàn giao | Quán và [tài xế](../delivery/README.md) | Tài xế đã nhận món chưa? |
| Đang giao | Tài xế | Đã giao cho người nhận chưa? |
| Hoàn tất | Khách và đội hỗ trợ | Có cần [kiểm tra sự cố](../customer-support/README.md) không? |

**Trường hợp dễ nhầm.** Quán báo món sẵn sàng chưa có nghĩa là tài xế đã lấy món. Khi có [yêu cầu hủy](cancellation.md), cần xác định đúng mốc hiện tại.

## Dành cho dev

[Order Service](../../engineering/services/order-service.md) · [Trạng thái đơn](../../../backend/apps/order-service/src/modules/orders/entities/order.entity.ts) · [Cập nhật trạng thái](../../../backend/apps/order-service/src/modules/orders/usecases/update-order-status.usecase.ts) · [Test các mốc](../../../backend/apps/order-service/src/modules/orders/tests/order-milestones.spec.ts)
