# Kiểm chứng thay đổi

[Bản đồ kỹ thuật](../README.md) · [Quy chuẩn kiểm thử](../../../.agents/skills/testing-policy/SKILL.md)

Từ thư mục ứng dụng bị tác động, chạy lần lượt bốn lệnh. Kiểm tra số bộ thực sự được chạy, không chỉ mã thoát.

```sh
npm run lint
npx tsc --noEmit
npm test
npm run build
```

| Ứng dụng | Bộ thực thi | Đối chiếu |
| --- | --- | --- |
| [Backend](../../../backend/package.json) | [Vitest](../../../backend/vitest.config.ts) | [CI backend](../../../.github/workflows/ci-backend.yml) |
| [Frontend](../../../frontend/package.json) | Node chọn `src/**/*.test.ts` và `src/**/*.test.tsx` | [CI frontend](../../../.github/workflows/ci-frontend.yml) chỉ chạy lint và build |

Các file Vitest [chatApi](../../../frontend/src/features/ai-chat/tests/chatApi.spec.ts) và [useChatStore](../../../frontend/src/features/ai-chat/tests/useChatStore.spec.ts) nằm ngoài mẫu chọn của Node. Không dùng kết quả đó để kết luận hai bộ này đã đạt.

## Kiểm tra alias theo service

[TypeScript ở gốc backend](../../../backend/tsconfig.json) chỉ khai báo alias chung. Mỗi service có cấu hình riêng cho `@/*`. Khi thấy lỗi phân giải module, chạy thêm từ `backend/`, ví dụ `npx tsc --noEmit -p apps/order-service/tsconfig.json`. Báo riêng kết quả của từng cấu hình và của lệnh ở gốc.

## Lần theo một quy tắc

1. Đọc [dùng điểm sau voucher](../../business/promotions/loyalty.md) và [hợp đồng tạo đơn](../services/order-service.md).
2. Đối chiếu [test đổi điểm](../../../backend/apps/order-service/src/modules/orders/tests/order-loyalty.spec.ts) và [test áp mã](../../../backend/apps/order-service/src/modules/orders/tests/create-order-voucher.spec.ts) với code thực thi.
3. Xác minh ba nhánh thành công, giá trị biên và từ chối. Ghi kết quả và phần chưa kiểm chứng trong issue.

Trong header test mới, dùng đường dẫn từ gốc repo tới bài hiện hành kèm tên mục, ví dụ `@trace docs/business/promotions/loyalty.md`. Khi di chuyển bài, kiểm tra cả liên kết Markdown và đường dẫn trong chú thích.

## Từ tên test về tài liệu hiện hành

Tìm tên file trong bảng sau khi bỏ đuôi `.spec.ts` hoặc `.test.ts`. Mở cột đầu để tra quy tắc, sau đó xem mục **Dành cho dev** hoặc [tra theo màn hình](../flows/README.md). Nếu header cũ dẫn tới kế hoạch, dùng nó để tìm bối cảnh lịch sử.

Các liên kết chỉ ra phạm vi của từng bộ test. Ví dụ, test xoay vòng token kiểm tra phiên đăng nhập. Khi xét duyệt hồ sơ, vẫn cần kiểm tra riêng trường hợp đã duyệt nhưng chưa tạo được quán. Tương tự, test phí chuyến chỉ xác minh bút toán liên quan, chưa đủ để kết luận màn hình tổng hợp đúng.

| Chủ đề | Backend | Frontend |
| --- | --- | --- |
| [Tài khoản và phiên](../../business/account/partners.md) | [auth-refresh-token-rotation](../../../backend/apps/user-service/src/modules/auth/tests/auth-refresh-token-rotation.spec.ts) | — |
| [Thông tin nhận hàng](../../business/account/README.md) | [user-address](../../../backend/apps/user-service/src/modules/users/tests/user-address.spec.ts) · [user-avatar-upload](../../../backend/apps/user-service/src/modules/users/tests/user-avatar-upload.spec.ts) | — |
| [Thực đơn và giờ bán](../../business/restaurant/README.md) | [operating-hours](../../../backend/apps/restaurant-service/src/modules/restaurants/tests/operating-hours.spec.ts) · [restaurant-media-upload](../../../backend/apps/restaurant-service/src/modules/restaurants/tests/restaurant-media-upload.spec.ts) · [restaurant-menu-options](../../../backend/apps/restaurant-service/src/modules/restaurants/tests/restaurant-menu-options.spec.ts) · [restaurant-tags-and-options](../../../backend/apps/restaurant-service/src/modules/restaurants/tests/restaurant-tags-and-options.spec.ts) | [operating-hours](../../../frontend/src/features/restaurant/tests/operating-hours.test.ts) · [restaurant-menu](../../../frontend/src/features/restaurant/tests/restaurant-menu.test.ts) |
| [Khám phá và tìm kiếm](../../business/ordering/cart.md) | [restaurant-discovery-feed](../../../backend/apps/restaurant-service/src/modules/restaurants/tests/restaurant-discovery-feed.spec.ts) · [cqrs-projection](../../../backend/apps/search-service/src/modules/search/tests/cqrs-projection.spec.ts) · [menu-pagination-and-dish-projection](../../../backend/apps/search-service/src/modules/search/tests/menu-pagination-and-dish-projection.spec.ts) · [smart-search](../../../backend/apps/search-service/src/modules/search/tests/smart-search.spec.ts) | [home-feed](../../../frontend/src/features/home/tests/home-feed.test.ts) · [circuit-breaker-degradation](../../../frontend/src/features/search/tests/circuit-breaker-degradation.test.ts) · [menu-catalog](../../../frontend/src/features/search/tests/menu-catalog.test.ts) · [search-bar-loading](../../../frontend/src/features/search/tests/search-bar-loading.test.ts) · [search-history](../../../frontend/src/features/search/tests/search-history.test.ts) |
| [Giá và tạo đơn](../../business/ordering/checkout.md) | [order-distance-calculation](../../../backend/apps/order-service/src/modules/orders/tests/order-distance-calculation.spec.ts) · [order-pricing-breakdown](../../../backend/apps/order-service/src/modules/orders/tests/order-pricing-breakdown.spec.ts) | — |
| [Voucher](../../business/promotions/vouchers.md) | [create-order-voucher](../../../backend/apps/order-service/src/modules/orders/tests/create-order-voucher.spec.ts) · [enterprise-voucher-engine](../../../backend/apps/order-service/src/modules/orders/tests/enterprise-voucher-engine.spec.ts) · [voucher-engine](../../../backend/apps/order-service/src/modules/orders/tests/voucher-engine.spec.ts) · [voucher-settlement](../../../backend/apps/payment-service/src/modules/ledger/tests/voucher-settlement.spec.ts) | [voucher-checkout](../../../frontend/src/features/promotions/tests/voucher-checkout.test.ts) |
| [Điểm](../../business/promotions/loyalty.md) | [order-loyalty](../../../backend/apps/order-service/src/modules/orders/tests/order-loyalty.spec.ts) · [loyalty-engine](../../../backend/apps/user-service/src/modules/loyalty/tests/loyalty-engine.spec.ts) | [loyalty-checkout](../../../frontend/src/features/loyalty/tests/loyalty-checkout.test.ts) |
| [Trạng thái và quyền truy cập](../../business/ordering/order-lifecycle.md) | [order-milestones](../../../backend/apps/order-service/src/modules/orders/tests/order-milestones.spec.ts) · [order-security-authorization](../../../backend/apps/order-service/src/modules/orders/tests/order-security-authorization.spec.ts) | — |
| [Đánh giá và hình ảnh](../../business/ordering/history.md) | [order-media-upload](../../../backend/apps/order-service/src/modules/orders/tests/order-media-upload.spec.ts) · [order-review-system](../../../backend/apps/order-service/src/modules/orders/tests/order-review-system.spec.ts) | [order-review](../../../frontend/src/features/orders/tests/order-review.test.ts) |
| [Điều phối và giao món](../../business/delivery/README.md) | [delivery-proof](../../../backend/apps/delivery-service/src/modules/dispatch/tests/delivery-proof.spec.ts) · [order-dispatch](../../../backend/apps/delivery-service/src/modules/dispatch/tests/order-dispatch.spec.ts) · [driver-tracking](../../../backend/apps/delivery-service/src/modules/tracking/tests/driver-tracking.spec.ts) · [driver-active-dispatch](../../../backend/apps/order-service/src/modules/orders/tests/driver-active-dispatch.spec.ts) | [delivery-proof](../../../frontend/src/features/driver/tests/delivery-proof.test.ts) · [driver-dispatch](../../../frontend/src/features/driver/tests/driver-dispatch.test.ts) · [driver-tracking-map](../../../frontend/src/features/orders/tests/driver-tracking-map.test.ts) · [socket-smart-reconnection](../../../frontend/src/features/orders/tests/socket-smart-reconnection.test.ts) · [street-routing](../../../frontend/src/features/orders/tests/street-routing.test.ts) |
| [Thanh toán](../../business/payment/README.md) | [ledger-engine](../../../backend/apps/payment-service/src/modules/ledger/tests/ledger-engine.spec.ts) · [payment-gateway-webhook](../../../backend/apps/payment-service/src/modules/ledger/tests/payment-gateway-webhook.spec.ts) · [payment-security-hardening](../../../backend/apps/payment-service/src/modules/ledger/tests/payment-security-hardening.spec.ts) · [process-payment](../../../backend/apps/payment-service/src/modules/ledger/tests/process-payment.spec.ts) | [online-payment-gateway-ui](../../../frontend/src/features/payment/tests/online-payment-gateway-ui.test.ts) |
| [Phí chuyến và rút tiền](../../business/payment/withdrawals.md) | [order-pricing-breakdown](../../../backend/apps/order-service/src/modules/orders/tests/order-pricing-breakdown.spec.ts) · [trip-commission-settlement](../../../backend/apps/payment-service/src/modules/ledger/tests/trip-commission-settlement.spec.ts) · [withdrawal-two-phase-lock](../../../backend/apps/payment-service/src/modules/ledger/tests/withdrawal-two-phase-lock.spec.ts) | [withdrawal](../../../frontend/src/features/payment/tests/withdrawal.test.ts) |
| [Báo cáo và cấu hình](../../business/administration/README.md) | [admin-analytics-and-wallet](../../../backend/apps/admin-service/src/modules/admin/tests/admin-analytics-and-wallet.spec.ts) · [admin-system-configs](../../../backend/apps/admin-service/src/modules/admin/tests/admin-system-configs.spec.ts) | — |
| [Khiếu nại](../../business/customer-support/README.md) | [dispute-resolution](../../../backend/apps/admin-service/src/modules/admin/tests/dispute-resolution.spec.ts) | [dispute-resolution](../../../frontend/src/features/orders/tests/dispute-resolution.test.ts) |
| [Trợ lý](../../business/ai-assistant/README.md) | [chat.service](../../../backend/apps/ai-service/src/modules/chat/tests/chat.service.spec.ts) · [langgraph-client.service](../../../backend/apps/ai-service/src/modules/chat/tests/langgraph-client.service.spec.ts) · [rate-limit.service](../../../backend/apps/ai-service/src/modules/chat/tests/rate-limit.service.spec.ts) · [session.service](../../../backend/apps/ai-service/src/modules/chat/tests/session.service.spec.ts) · [knowledge.service](../../../backend/apps/ai-service/src/modules/knowledge/tests/knowledge.service.spec.ts) | [chatApi](../../../frontend/src/features/ai-chat/tests/chatApi.spec.ts) · [useChatStore](../../../frontend/src/features/ai-chat/tests/useChatStore.spec.ts) |
| [Hạ tầng và kết nối](../architecture/frontend-backend-connection.md) | [redis-io.adapter](../../../backend/libs/common/src/adapters/tests/redis-io.adapter.spec.ts) · [service-bootstrap](../../../backend/libs/common/src/bootstrap/tests/service-bootstrap.spec.ts) · [http-exception.filter](../../../backend/libs/common/src/filters/tests/http-exception.filter.spec.ts) · [tracing.interceptor](../../../backend/libs/common/src/interceptors/tests/tracing.interceptor.spec.ts) · [metrics.service](../../../backend/libs/common/src/metrics/tests/metrics.service.spec.ts) · [circuit-breaker](../../../backend/libs/common/src/resilience/circuit-breaker.spec.ts) | [api-client-trace-id](../../../frontend/src/lib/tests/api-client-trace-id.test.ts) · [api-gateway-routing](../../../frontend/src/lib/tests/api-gateway-routing.test.ts) |
| [Dữ liệu và lưu trữ](../database/database-schema-strategy.md) | [seed-generator](../../../backend/libs/common/src/seeding/tests/seed-generator.spec.ts) · [storage.service](../../../backend/libs/common/src/storage/tests/storage.service.spec.ts) | — |
| [Giao diện và ngôn ngữ](../frontend/README.md) | — | [ui-refactor-v2](../../../frontend/src/features/home/tests/ui-refactor-v2.test.ts) · [theme-i18n](../../../frontend/src/lib/tests/theme-i18n.test.ts) |
