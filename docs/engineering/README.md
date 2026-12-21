# Bản đồ kỹ thuật

Từ [nghiệp vụ](../README.md), chọn thành phần phụ trách rồi kiểm tra hợp đồng và test trước khi sửa.

| Tôi cần làm gì? | Bắt đầu từ đâu? |
| --- | --- |
| Hiểu một request đi qua hệ thống | [Kiến trúc](architecture/README.md) · [Quy tắc định tuyến](../../gateway/conf.d/routes.conf) |
| Xác định API, sự kiện, service sở hữu dữ liệu | [Danh mục dịch vụ](services/README.md) |
| Lần theo màn hình đến nơi xử lý | [Luồng tích hợp](flows/README.md) · [Next.js](frontend/README.md) |
| Kiểm tra ranh giới dữ liệu | [Chiến lược schema](database/database-schema-strategy.md) · [Migration](../../backend/migrations/) |
| Chọn bộ test và kiểm chứng | [Tra từ tên test về nghiệp vụ](testing/README.md) |
| Chạy hoặc chẩn đoán hệ thống | [Thiết lập](../operations/local-development.md) · [Sự cố](../operations/troubleshooting.md) |

**Ví dụ.** Từ [xác nhận đơn](../business/ordering/checkout.md), mở [hợp đồng Order](services/order-service.md), đối chiếu [DTO](../../backend/apps/order-service/src/modules/orders/dto/create-order.dto.ts) với [client](../../frontend/src/features/orders/api/order-api.ts), rồi đọc [test tạo đơn](../../backend/apps/order-service/src/modules/orders/tests/create-order-voucher.spec.ts).
