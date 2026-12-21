# Đối chiếu thu nhập và rút tiền đối tác

[Hành trình đơn hàng](../overview.md) · [Tra theo vai trò](../README.md)

Tài xế kiểm tra từng chuyến đã giao. Chủ quán xem [báo cáo doanh thu](../restaurant/README.md). Khi muốn rút tiền, cả hai cần kiểm tra số tiền còn có thể sử dụng trong ví.

## Thu nhập tài xế

Chỉ cộng chuyến **đã hoàn tất**. Tài xế hưởng cước giao sau khi trừ phí nền tảng bằng 10% cước giao. Chuyến đang giao và chuyến đã hủy đều không được tính vào tổng thu nhập.

Ví dụ, đơn có tổng phải trả 100.000đ và cước giao 15.000đ. Phí nền tảng là 1.500đ. Thu nhập của chuyến là **13.500đ**, dù khách trả trực tuyến hay tài xế [thu hộ tiền mặt](README.md).

## Rút tiền về ngân hàng

Đối tác yêu cầu rút từ **50.000đ** trong phạm vi số dư khả dụng. Ví giữ ngay khoản yêu cầu để tránh chi hai lần. [Vận hành](../administration/README.md) đối chiếu kết quả chuyển khoản trước khi kết thúc yêu cầu.

| Diễn biến với ví có 120.000đ | Khả dụng | Đang giữ |
| --- | ---: | ---: |
| Yêu cầu rút 100.000đ đang chờ xử lý | 20.000đ | 100.000đ |
| Nếu xác nhận đã chuyển và có mã giao dịch | 20.000đ | 0đ |
| Nếu từ chối yêu cầu ban đầu | 120.000đ | 0đ |

Hai dòng cuối là hai kết quả khác nhau của cùng yêu cầu. Khi chưa xác nhận đã chuyển kèm mã giao dịch, chưa được ghi nhận hoàn tất.

## Dành cho dev

[Payment Service](../../engineering/services/payment-service.md) · [Chi tiết chuyến](../../../backend/apps/order-service/src/modules/orders/usecases/get-driver-trips.usecase.ts) · [Tổng hợp](../../../backend/apps/order-service/src/modules/orders/usecases/get-driver-summary.usecase.ts) · [Rút tiền](../../../backend/apps/payment-service/src/modules/ledger/usecases/withdrawal.usecase.ts) · [Test thu nhập từng chuyến](../../../backend/apps/order-service/src/modules/orders/tests/order-pricing-breakdown.spec.ts) · [Test phí chuyến](../../../backend/apps/payment-service/src/modules/ledger/tests/trip-commission-settlement.spec.ts) · [Test giữ tiền](../../../backend/apps/payment-service/src/modules/ledger/tests/withdrawal-two-phase-lock.spec.ts)
