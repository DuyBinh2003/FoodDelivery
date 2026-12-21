# Cổng tài xế

[Giao hàng](../../../business/delivery/README.md) · [Thu nhập và rút tiền](../../../business/payment/withdrawals.md) · [Tích hợp màn hình](../README.md)

[Trang tài xế](../../../../frontend/src/app/driver/page.tsx) chuyển tới [dashboard](../../../../frontend/src/app/driver/dashboard/page.tsx). [DriverDashboard](../../../../frontend/src/features/driver/components/driver-dashboard/driver-dashboard.tsx) đọc hồ sơ, trạng thái duyệt và trạng thái trực tuyến. [Client](../../../../frontend/src/features/driver/api/driver-api.ts) gọi User để bật, tắt hoạt động và Order để đọc chuyến, tổng hợp và đánh giá.

## Nhận chuyến và bàn giao

1. Tài xế chọn chuyến từ danh sách khả dụng hoặc phản hồi [lời mời điều phối](order-routing-dispatch.md). Đối chiếu `driver_id` và `driver_claimed_at` ở [Order](../../services/order-service.md) trước khi kết luận đã gán.
2. [Thẻ chuyến](../../../../frontend/src/features/driver/components/driver-dashboard/driver-trip-card.tsx) ở `DELIVERING` mở [hộp tải bằng chứng](../../../../frontend/src/features/driver/components/driver-dashboard/proof-of-delivery-modal.tsx). Web tải ảnh trước, gửi `DELIVERED` cùng URL ảnh và tọa độ, rồi gọi callback hoàn thành. Khi không có GPS thật, modal có thể dùng tọa độ mặc định.
3. [Delivery](../../services/driver-service.md) hỗ trợ `PICKED_UP` và `DELIVERED`. Riêng modal trên gửi loại thứ hai. [Cập nhật trạng thái chuyến](../../../../backend/apps/order-service/src/modules/orders/usecases/update-driver-trip-status.usecase.ts) là lời gọi riêng, vì vậy có thể có ảnh khi đơn chưa hoàn tất. Xác minh cả [trạng thái COD](../../services/payment-service.md) khi cần kiểm tra thu tiền.

[Test giao diện bằng chứng](../../../../frontend/src/features/driver/tests/delivery-proof.test.ts) · [Test lưu bằng chứng](../../../../backend/apps/delivery-service/src/modules/dispatch/tests/delivery-proof.spec.ts) · [Bản đồ và GPS](realtime-gps-tracking.md)

## Đối chiếu số tiền trên dashboard

Ví dụ với tổng đơn 100.000đ, cước 15.000đ, hai API sau cho kết quả khác nhau.

| Nguồn | Cách tính trong code | Ví dụ |
| --- | --- | --- |
| [GET /orders/driver/summary](../../../../backend/apps/order-service/src/modules/orders/usecases/get-driver-summary.usecase.ts) | Cộng mọi chuyến khác `CANCELLED`. Mỗi chuyến tính 25.000đ cộng 10% tổng đơn làm tròn tới nghìn. | 35.000đ |
| [GET /orders/driver/trips](../../../../backend/apps/order-service/src/modules/orders/usecases/get-driver-trips.usecase.ts) | Tính riêng mỗi dòng từ cước trừ phí 10% cước làm tròn tới đồng. | 13.500đ |
| [POST /internal/ledger/settle-trip](../../../../backend/apps/payment-service/src/modules/ledger/usecases/settle-trip-commission.usecase.ts) | Ghi sổ phần phí chuyến khi Order gửi yêu cầu quyết toán. | Thu 1.500đ phí |

Khi tra số dư thực tế, xem [bút toán và khoản đang giữ](../../services/payment-service.md). Số hiển thị theo chuyến chưa chứng minh ví đã được ghi có.
