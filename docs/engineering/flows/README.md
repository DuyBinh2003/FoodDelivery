# Tra từ màn hình đến code và test

[Bản đồ kỹ thuật](../README.md) · [Định tuyến NGINX](../../../gateway/conf.d/routes.conf) · [Dịch vụ và cổng](../services/README.md)

Chọn công việc để xem chính sách. Bấm đường dẫn màn hình để mở file Next.js. Cột cuối dẫn tới dịch vụ liên quan và một bộ test cho một phần của luồng. Kiểm tra [phạm vi chạy test](../testing/README.md) trước khi kết luận về cả hành trình.

## Khách hàng và tài khoản

| Công việc | Màn hình | Dịch vụ và test liên quan |
| --- | --- | --- |
| [Đăng nhập và duy trì phiên](../../business/account/partners.md) | [`/login`](../../../frontend/src/app/login/page.tsx) | [User](../services/user-service.md) · [Test](../../../backend/apps/user-service/src/modules/auth/tests/auth-refresh-token-rotation.spec.ts) |
| [Hồ sơ và địa chỉ](../../business/account/README.md) | [`/profile`](../../../frontend/src/app/profile/page.tsx) · [`/profile/addresses`](../../../frontend/src/app/profile/addresses/page.tsx) | [User](../services/user-service.md) · [Test](../../../backend/apps/user-service/src/modules/users/tests/user-address.spec.ts) |
| [Khám phá và tìm món](../../business/ordering/cart.md) | [`/`](../../../frontend/src/app/page.tsx) · [`/menu`](../../../frontend/src/app/menu/page.tsx) | [Restaurant](../services/restaurant-service.md) · [Search](../services/search-service.md) · [Test](../../../frontend/src/features/search/tests/menu-catalog.test.ts) |
| [Chọn món và phần thêm](../../business/ordering/cart.md) | [`/restaurant/[id]`](../../../frontend/src/app/restaurant/[id]/page.tsx) | [Restaurant](../services/restaurant-service.md) · [Test](../../../backend/apps/restaurant-service/src/modules/restaurants/tests/restaurant-menu-options.spec.ts) |
| [Xem mã và điểm](../../business/promotions/README.md) | [`/vouchers`](../../../frontend/src/app/vouchers/page.tsx) · [`/rewards`](../../../frontend/src/app/rewards/page.tsx) | [Order](../services/order-service.md) · [User](../services/user-service.md) · [Test](../../../backend/apps/user-service/src/modules/loyalty/tests/loyalty-engine.spec.ts) |
| [Tính tiền và đặt đơn](../../business/ordering/checkout.md) | [`/checkout`](../../../frontend/src/app/checkout/page.tsx) | [Order](../services/order-service.md) · [Payment](../services/payment-service.md) · [Test](../../../backend/apps/order-service/src/modules/orders/tests/create-order-voucher.spec.ts) |
| [Trở về sau thanh toán hoặc nạp ví](../../business/payment/README.md) | [`/payment/return`](../../../frontend/src/app/payment/return/page.tsx) | [Payment](../services/payment-service.md) · [Test](../../../frontend/src/features/payment/tests/online-payment-gateway-ui.test.ts) |
| [Theo dõi và phản ánh](../../business/customer-support/README.md) | [`/orders/[id]`](../../../frontend/src/app/orders/[id]/page.tsx) | [Order](../services/order-service.md) · [Delivery](../services/driver-service.md) · [Admin](../services/admin-service.md) · [Test](../../../frontend/src/features/orders/tests/dispute-resolution.test.ts) |
| [Đơn cũ và đánh giá](../../business/ordering/history.md) | [`/history`](../../../frontend/src/app/history/page.tsx) | [Order](../services/order-service.md) · [Test](../../../backend/apps/order-service/src/modules/orders/tests/order-review-system.spec.ts) |

Xem chi tiết [trang chủ](customer/homepage-revamp.md), [hộp chọn món](customer/restaurant-detail-and-product-modal.md), [giỏ hàng](customer/advanced-cart.md) và [sổ địa chỉ](customer/address-book.md). [Trợ lý tìm món](../../business/ai-assistant/README.md) mở trong [ChatWidget](../../../frontend/src/features/ai-chat/components/ChatWidget.tsx) và nhận câu trả lời từ [AI Service](../services/ai-service.md).

## Đối tác

| Công việc | Màn hình | Dịch vụ và test liên quan |
| --- | --- | --- |
| [Chọn loại hồ sơ và nộp đăng ký](../../business/account/partners.md) | [`/register`](../../../frontend/src/app/register/page.tsx) · [`/register/restaurant`](../../../frontend/src/app/register/restaurant/page.tsx) · [`/register/driver`](../../../frontend/src/app/register/driver/page.tsx) | [User](../services/user-service.md) · [Admin](../services/admin-service.md) · [Test](../../../backend/apps/user-service/src/modules/auth/tests/auth-refresh-token-rotation.spec.ts) |
| [Quản lý quán và bếp](../../business/restaurant/README.md) | [`/partner/restaurant`](../../../frontend/src/app/partner/restaurant/page.tsx) | [Restaurant](../services/restaurant-service.md) · [Order](../services/order-service.md) · [Test](../../../backend/apps/restaurant-service/src/modules/restaurants/tests/operating-hours.spec.ts) |
| [Ưu đãi của quán](../../business/promotions/vouchers.md) | [`/partner/promotions`](../../../frontend/src/app/partner/promotions/page.tsx) | [Order](../services/order-service.md) · [Test](../../../backend/apps/order-service/src/modules/orders/tests/enterprise-voucher-engine.spec.ts) |
| [Nhận chuyến và giao hàng](../../business/delivery/README.md) | [`/driver`](../../../frontend/src/app/driver/page.tsx) · [`/driver/dashboard`](../../../frontend/src/app/driver/dashboard/page.tsx) | [Delivery](../services/driver-service.md) · [Order](../services/order-service.md) · [Test](../../../frontend/src/features/driver/tests/driver-dispatch.test.ts) |

`/register` cho chọn loại đối tác. Test phiên ở trên chỉ kiểm tra việc làm mới phiên. Lần theo [hồ sơ mở quán](partner/restaurant-registration-flow.md) hoặc [hồ sơ tài xế](driver/driver-registration-flow.md) để kiểm tra xét duyệt. Sau khi kích hoạt, xem [cổng quán](partner/merchant-partner-portal.md) và [cổng tài xế](driver/driver-portal.md). `/driver` chuyển tới `/driver/dashboard`.

## Quản trị

| Công việc | Màn hình | Dịch vụ và test liên quan |
| --- | --- | --- |
| [Báo cáo và ví nền tảng](../../business/administration/README.md) | [`/admin/dashboard`](../../../frontend/src/app/%28admin%29/admin/dashboard/page.tsx) · [`/admin/wallet`](../../../frontend/src/app/%28admin%29/admin/wallet/page.tsx) | [Admin](../services/admin-service.md) · [Payment](../services/payment-service.md) · [Test](../../../backend/apps/admin-service/src/modules/admin/tests/admin-analytics-and-wallet.spec.ts) |
| [Tra tài khoản, quán và hồ sơ](../../business/account/partners.md) | [`/admin/users`](../../../frontend/src/app/%28admin%29/admin/users/page.tsx) · [`/admin/restaurants`](../../../frontend/src/app/%28admin%29/admin/restaurants/page.tsx) · [`/admin/approvals`](../../../frontend/src/app/%28admin%29/admin/approvals/page.tsx) | [Admin](../services/admin-service.md) · [User](../services/user-service.md) · [Restaurant](../services/restaurant-service.md) · [Xét duyệt](../../../backend/apps/user-service/src/modules/users/users.internal.controller.ts) |
| [Tra đơn và xử lý tranh chấp](../../business/customer-support/README.md) | [`/admin/orders`](../../../frontend/src/app/%28admin%29/admin/orders/page.tsx) · [`/admin/disputes`](../../../frontend/src/app/%28admin%29/admin/disputes/page.tsx) | [Admin](../services/admin-service.md) · [Order](../services/order-service.md) · [Test](../../../backend/apps/admin-service/src/modules/admin/tests/dispute-resolution.spec.ts) |
| [Xét yêu cầu rút tiền](../../business/payment/withdrawals.md) | [`/admin/payouts`](../../../frontend/src/app/%28admin%29/admin/payouts/page.tsx) | [Client Admin](../../../frontend/src/features/admin/api/admin-api.ts) · [Payment](../services/payment-service.md) · [Test](../../../backend/apps/payment-service/src/modules/ledger/tests/withdrawal-two-phase-lock.spec.ts) |
| [Chiến dịch ưu đãi](../../business/promotions/vouchers.md) | [`/admin/promotions`](../../../frontend/src/app/%28admin%29/admin/promotions/page.tsx) | [Order](../services/order-service.md) · [Test](../../../backend/apps/order-service/src/modules/orders/tests/enterprise-voucher-engine.spec.ts) |
| [Lưu cấu hình](../../business/administration/README.md) | [`/admin/settings`](../../../frontend/src/app/%28admin%29/admin/settings/page.tsx) | [Admin](../services/admin-service.md) · [Test](../../../backend/apps/admin-service/src/modules/admin/tests/admin-system-configs.spec.ts) |

Đối chiếu riêng [đường dẫn chi trả của Admin](../services/admin-service.md) và API rút tiền của Payment trước khi kiểm thử xuyên suốt. Xem [cổng quản trị](admin/admin-portal.md) để đối chiếu nơi lấy dữ liệu. Khi kiểm tra phí giao, lần tiếp tới [tạo đơn](../../../backend/apps/order-service/src/modules/orders/usecases/create-order.usecase.ts). Kết quả lưu cấu hình chỉ xác minh bước ghi tại Admin.

## Luồng không có trang riêng

| Tín hiệu cần tìm | Điểm nhận và xử lý |
| --- | --- |
| Hồ sơ mới và kết quả xét duyệt | [Consumer đăng ký](../../../backend/apps/admin-service/src/modules/admin/consumers/registration.sqs.consumer.ts) đọc sự kiện và phát `new_registration` tới phòng của [Admin Gateway](../../../backend/apps/admin-service/src/modules/admin/gateways/admin.gateway.ts). [User Gateway](../../../backend/apps/user-service/src/modules/users/gateways/user.gateway.ts) gửi cập nhật theo phòng người dùng. |
| Đơn vào hàng đợi | [Consumer đơn](../../../backend/apps/order-service/src/modules/orders/consumers/order-ingestion.consumer.ts) ghi nhận đơn đang chờ. Kiểm tra riêng thao tác chấp nhận đơn của quán trong [luồng bất đồng bộ](../architecture/async-order-processing-flow.md). |
| Mời tài xế và theo dõi | [Consumer tài xế](../../../backend/apps/delivery-service/src/modules/drivers/drivers.consumer.ts) xử lý sự kiện quán nhận đơn hoặc món sẵn sàng. [Tracking Gateway](../../../backend/apps/delivery-service/src/modules/tracking/tracking.gateway.ts) xử lý lời mời và vị trí. Xem [điều phối](driver/order-routing-dispatch.md) · [GPS](driver/realtime-gps-tracking.md). |
| Đường đi và trạng thái web | Next.js phục vụ [GET /api/routing](../../../frontend/src/app/api/routing/route.ts) và [GET /api/health](../../../frontend/src/app/api/health/route.ts). Kiểm tra `is_fallback` khi OSRM lỗi và đối chiếu [test đường đi](../../../frontend/src/features/orders/tests/street-routing.test.ts). |
| Kết quả giao dịch | [Controller cổng thanh toán](../../../backend/apps/payment-service/src/modules/ledger/payment-gateway.controller.ts) và [xử lý webhook](../../../backend/apps/payment-service/src/modules/ledger/usecases/process-gateway-webhook.usecase.ts) xử lý thông báo giao dịch. Đối chiếu [test webhook](../../../backend/apps/payment-service/src/modules/ledger/tests/payment-gateway-webhook.spec.ts) trước khi diễn giải kết quả trên trang trả về. |
