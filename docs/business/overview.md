# Một đơn hàng đi qua những ai?

[Tra theo vai trò](README.md) · [Bản đồ tài liệu](../README.md)

Trước đơn đầu tiên, xem [tạo tài khoản và tham gia với vai trò đối tác](account/partners.md). [Đội vận hành](administration/README.md) tra cứu và xét duyệt hồ sơ.

Khách chọn món và xác nhận số tiền. Quán chuẩn bị món, tài xế nhận rồi giao cho khách. Khi có vấn đề, đội vận hành cần biết đơn đang ở bước nào và khoản tiền nào đã phát sinh.

```mermaid
flowchart TD
  A[Khách chọn món và địa chỉ] --> B[Kiểm tra ưu đãi và tổng tiền]
  B --> D[Khách bấm đặt đơn]
  D --> C{Tổng tiền còn đúng?}
  C -->|Không| X[Hiện giá mới và chờ khách quyết định]
  X -->|Khách đồng ý và bấm lại| D
  C -->|Có| E[Tạo đơn]
  E --> F[Quán tiếp nhận và chuẩn bị]
  F --> G[Tài xế xác nhận đã lấy món]
  G --> K{Khi giao có cần thu tiền mặt?}
  K -->|Không| H[Hoàn tất sau bàn giao]
  K -->|Có| L{Tài xế xác nhận đã thu đủ?}
  L -->|Có| H
  L -->|Chưa| M[Giữ đơn chưa hoàn tất và báo vận hành]
  H --> N[Khách xem lại đơn hoặc đánh giá]
  E -. Yêu cầu hủy .-> I[Kiểm tra trạng thái đơn và tiền]
  H -. Vấn đề sau giao .-> J[Tiếp nhận khiếu nại]
```

| Giai đoạn | Điều cần kiểm tra |
| --- | --- |
| [Chọn món](ordering/cart.md) | Đúng quán, món, lựa chọn và [địa chỉ](account/README.md) chưa? |
| [Xác nhận đơn](ordering/checkout.md) | Khách đã nhìn thấy số tiền mới nhất sau [ưu đãi](promotions/README.md) chưa? |
| [Nhà hàng](restaurant/README.md) | Quán đã tiếp nhận hay đã chuẩn bị xong? |
| [Giao hàng](delivery/README.md) | Tài xế đang đến quán hay đang giao cho khách? |
| [Thanh toán](payment/README.md) | Tài xế đã thu đủ tiền mặt nếu cần chưa? |
| [Sau khi giao](ordering/history.md) | Khách muốn đặt lại hay gửi đánh giá? Đối tác cần tra [thu nhập và rút tiền](payment/withdrawals.md) ở đâu? |
| [Hỗ trợ](customer-support/README.md) | Cần xem [yêu cầu hủy](ordering/cancellation.md), giao hàng hay [khoản tiền](payment/README.md)? |

## Dành cho dev

[Order Service](../engineering/services/order-service.md) · [Thay đổi trạng thái](../../backend/apps/order-service/src/modules/orders/usecases/update-order-status.usecase.ts) · [Test các mốc đơn hàng](../../backend/apps/order-service/src/modules/orders/tests/order-milestones.spec.ts)
