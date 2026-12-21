# Đối chiếu khiếu nại của khách

[Hành trình đơn hàng](../overview.md) · [Tra theo vai trò](../README.md)

Bắt đầu từ mã đơn và điều khách phản ánh. Chọn thông tin cần đối chiếu theo tình huống.

| Phản ánh | Đối chiếu |
| --- | --- |
| Sai hoặc thiếu món | [Món và phần chọn thêm](../ordering/cart.md) trên đơn với nội dung khách nhận. |
| Đơn báo hoàn tất nhưng chưa nhận | [Mốc giao hàng](../delivery/README.md), địa chỉ trên đơn và bằng chứng bàn giao nếu có. |
| Hủy đơn mà chưa nhận tiền | [Kết quả hủy](../ordering/cancellation.md), [khoản đã thu](../payment/README.md) và tình trạng hoàn. |

Khi trả lời, tách thông tin đã xác minh khỏi phần đang cần kiểm tra.

## Dành cho dev

[Admin Service](../../engineering/services/admin-service.md) · [Màn hình vận hành](../../engineering/flows/admin/admin-portal.md) · [Tiếp nhận khiếu nại](../../../backend/apps/admin-service/src/modules/admin/dispute.controller.ts) · [Test xử lý tranh chấp](../../../backend/apps/admin-service/src/modules/admin/tests/dispute-resolution.spec.ts)
