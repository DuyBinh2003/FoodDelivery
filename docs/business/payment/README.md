# Theo dõi tiền của một đơn

[Hành trình đơn hàng](../overview.md) · [Tra theo vai trò](../README.md)

Ba câu hỏi thường dễ nhầm với nhau.

| Câu hỏi | Nội dung tra cứu |
| --- | --- |
| Khách đồng ý trả bao nhiêu? | [Tổng tiền lúc xác nhận đơn](../ordering/checkout.md), gồm các khoản giảm và phí giao. |
| Khách đã trả chưa? | Phương thức thanh toán và kết quả thu tiền của đơn. Có mã đơn chưa đủ để khẳng định đã thu tiền. |
| Các bên được nhận bao nhiêu? | Quyết toán cho nhà hàng, tài xế và nền tảng. |

Nếu khách báo đã trả nhưng đơn bị hủy, kiểm tra riêng [kết quả hủy và hoàn tiền](../ordering/cancellation.md).

## Thu tiền mặt khi giao hàng (COD)

1. Tài xế đối chiếu tổng phải trả trên đơn với người nhận khi bàn giao.
2. Khi thu đủ, tài xế xác nhận đã thu, sau đó mới [hoàn tất chuyến](../delivery/README.md).
3. Nếu thu thiếu hoặc chưa thu được, giữ đơn chưa hoàn tất và báo [vận hành](../administration/README.md).

Ví dụ, đơn cần thu 100.000đ nhưng khách mới trả 90.000đ. Tài xế chưa thể xác nhận thu đủ. Khoản thu hộ cũng cần được đối chiếu riêng với [thu nhập chuyến và tiền rút](withdrawals.md).

## Dành cho dev

[Payment Service](../../engineering/services/payment-service.md) · [Xử lý thanh toán](../../../backend/apps/payment-service/src/modules/ledger/payment.controller.ts) · [Test thanh toán](../../../backend/apps/payment-service/src/modules/ledger/tests/process-payment.spec.ts) · [Test sổ cái](../../../backend/apps/payment-service/src/modules/ledger/tests/ledger-engine.spec.ts)
