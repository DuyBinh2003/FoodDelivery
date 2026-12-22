# Order Service

[Xác nhận đơn](../../business/ordering/checkout.md) · [Lịch sử và đánh giá](../../business/ordering/history.md) · [Giao hàng](../../business/delivery/README.md) · [Danh mục dịch vụ](README.md)

Order Service ở cổng **4004** xử lý giỏ, đơn, ưu đãi, đánh giá và việc gán tài xế. [Delivery](driver-service.md) tìm tài xế và lưu bằng chứng. [Payment](payment-service.md) xử lý dòng tiền.

## 1. Từ giỏ tới thanh toán trên web hiện hành

```mermaid
sequenceDiagram
  autonumber
  participant C as Checkout
  participant O as Order
  participant U as User
  participant R as Redis
  participant Q as SQS
  participant P as Payment
  C->>O: Gửi đơn cùng giá từng dòng
  O->>O: Tính ưu đãi, kiểm tra trần điểm
  opt Dùng điểm và có kết nối User
    O->>U: Yêu cầu trừ điểm
  end
  opt Có mã cần giữ
    O->>O: Giữ mã
  end
  O->>R: Lưu đơn PENDING
  O->>Q: Phát ORDER_CREATED
  O-->>C: Mã đơn và số tiền
  C->>P: Xử lý ví, COD hoặc tạo URL cổng
```

Sơ đồ thể hiện nhánh thành công của [checkout](../../../frontend/src/app/checkout/page.tsx) và [tạo đơn](../../../backend/apps/order-service/src/modules/orders/usecases/create-order.usecase.ts).

- [Kiểm tra giỏ](../../../backend/apps/order-service/src/modules/orders/usecases/validate-cart.usecase.ts) đọc thực đơn để kiểm tra món. Khi tạo đơn, Order tính tiền món từ `quantity × unit_price` trong yêu cầu. Checkout và Order đều đặt cước 15.000đ trong mã. Checkout lấy `createdOrder.total_amount` để chuyển sang thanh toán, dùng tổng ở giao diện nếu thiếu. [DTO tạo đơn](../../../backend/apps/order-service/src/modules/orders/dto/create-order.dto.ts) chưa có trường tổng đã xác nhận để so lại trước khi trừ điểm và giữ mã.
- [Đánh giá ưu đãi](../../../backend/apps/order-service/src/modules/orders/usecases/evaluate-voucher-selection.usecase.ts) dùng cho bước xem trước. Khi tạo đơn, Order kiểm tra riêng điểm trên phần tiền món sau voucher. Điểm dương dưới 100 hoặc có giá trị vượt 50% phần còn lại bị từ chối. Nếu đã trừ điểm mà giữ mã thất bại, Order gọi hoàn điểm. Xem [test điểm](../../../backend/apps/order-service/src/modules/orders/tests/order-loyalty.spec.ts) và [test voucher](../../../backend/apps/order-service/src/modules/orders/tests/create-order-voucher.spec.ts).

## 2. Lịch sử, đặt lại và đánh giá

| Khi cần tra | Hành vi triển khai |
| --- | --- |
| [Lịch sử của khách](../../../backend/apps/order-service/src/modules/orders/usecases/get-order-history.usecase.ts) | Ghép đơn đang xử lý từ Redis với đơn trong PostgreSQL. Nếu trùng ID, giữ bản Redis. |
| [Đặt lại ở web](../../../frontend/src/features/orders/components/OrderHistoryList.tsx) | Chỉ hỏi thay giỏ khi khác quán. Web dựng lại dòng món từ giá và số lượng cũ, chưa khôi phục đủ tùy chọn. Giỏ bị thay trước khi kiểm tra và cả hai nhánh kết quả đều có thể mở checkout. |
| [Gửi đánh giá](../../../backend/apps/order-service/src/modules/orders/usecases/create-order-review.usecase.ts) | Hai URL cùng handler. Kiểm tra chủ đơn, `COMPLETED`, trùng đánh giá và ít nhất một điểm. [DTO](../../../backend/apps/order-service/src/modules/orders/dto/create-order-review.dto.ts) giới hạn 1–5. Lỗi đồng bộ điểm sang Restaurant hoặc Search có thể xảy ra sau khi đã lưu. Xem [test đánh giá](../../../backend/apps/order-service/src/modules/orders/tests/order-review-system.spec.ts). |

## 3. Nhận và kết thúc chuyến

[ClaimDriverTripUseCase](../../../backend/apps/order-service/src/modules/orders/usecases/claim-driver-trip.usecase.ts) kiểm tra tài xế với User. Trong [OrderRedisRepository](../../../backend/apps/order-service/src/modules/orders/repositories/order.redis.repository.ts), Lua gán tài xế khi đơn chưa có người nhận và đang `ACCEPTED` hoặc `READY_FOR_PICKUP`. Script đặt ngay `DELIVERING` và ghi mốc nhận. Vì vậy chỉ nhìn trạng thái này chưa thể xác nhận đã lấy món. Xem [đường đi của lời mời](../flows/driver/order-routing-dispatch.md) và [test nhận chuyến](../../../backend/apps/order-service/src/modules/orders/tests/driver-active-dispatch.spec.ts).

[Cập nhật chuyến](../../../backend/apps/order-service/src/modules/orders/usecases/update-driver-trip-status.usecase.ts) kiểm tra tài xế. Với đơn trong Redis khi hoàn tất, code ghi đơn và món xuống PostgreSQL, đặt thời hạn Redis còn 1.800 giây rồi phát sự kiện. Các lời gọi tính phí chuyến và cộng điểm chạy riêng. [Cập nhật đơn](../../../backend/apps/order-service/src/modules/orders/usecases/update-order-status.usecase.ts) còn có nhánh hủy, hoàn điểm và xử lý voucher. Xem [test các mốc](../../../backend/apps/order-service/src/modules/orders/tests/order-milestones.spec.ts).

## 4. API đơn và ưu đãi

Đối chiếu [OrdersController](../../../backend/apps/order-service/src/modules/orders/orders.controller.ts) và [VouchersController](../../../backend/apps/order-service/src/modules/orders/vouchers.controller.ts). Các URL dưới đây là đường dẫn tại service, qua [NGINX](../../../gateway/conf.d/routes.conf) thêm tiền tố `/api`.

| Endpoint | Method | Auth Guard | Mô tả | Request Body / Query | Mã phản hồi |
| :--- | :---: | :---: | :--- | :--- | :---: |
| `/orders/checkout-quote` | `POST` | `JwtAuthGuard` | Xem trước số tiền theo lựa chọn hiện hành | `CheckoutQuoteDto` | `200`, `400`, `401`, `422`, `503` |
| `/orders/validate-cart` | `POST` | Public | Kiểm tra và tính tổng tiền giỏ hàng | `ValidateCartDto` | `201`, `400` |
| `/orders` | `POST` | `JwtAuthGuard` | Lưu đơn vào Redis, phát sự kiện SQS và trả số tiền | `CreateOrderDto` | `201`, `400`, `401` |
| `/orders/history/me` | `GET` | `JwtAuthGuard` | Xem lịch sử đơn hàng (Hợp nhất đơn đang chạy từ Redis & quá khứ từ DB) | Không | `200`, `401` |
| `/orders/restaurant/:restaurantId` | `GET` | `JwtAuthGuard` | Lấy danh sách đơn của quán (In-flight từ Redis + lịch sử từ DB) | Param `restaurantId: UUID` | `200`, `401` |
| `/orders/:id` | `GET` | `JwtAuthGuard` | Tra cứu chi tiết đơn hàng (Tra cứu lai: Redis ➔ PostgreSQL) | Param `id: UUID` | `200`, `401`, `404` |
| `/orders/:id/events` | `GET (SSE)` | `JwtAuthGuard` | Luồng sự kiện Server-Sent Events (SSE) theo dõi trạng thái đơn hàng thời gian thực qua Redis Pub/Sub (`order:events:{id}`) | Param `id: UUID`, Query `?token=...` hoặc Cookie | `200 (text/event-stream)`, `401`, `403`, `404` |
| `/orders/:id/status` | `PATCH` | `JwtAuthGuard` | Cập nhật trạng thái chế biến (`COOKING`, `READY_FOR_PICKUP`) | `UpdateOrderStatusDto` | `200`, `400`, `401` |
| `/orders/driver/available` | `GET` | `JwtAuthGuard` | Lấy danh sách chuyến xe broadcast đang tìm tài xế (Chỉ phát tán cho tài xế `status === 'ONLINE'` & `verification_status === 'APPROVED'`, trả về `[]` nếu ngoại tuyến) | Không | `200`, `401` |
| `/orders/:id/driver-claim` | `POST` | `JwtAuthGuard` | Gán tài xế bằng Redis Lua | UUID đơn, tài xế lấy từ JWT | `201`, `401`, `403`, `404`, `409` |
| `/orders/driver/trips` | `GET` | `JwtAuthGuard` | Lấy danh sách cuốc xe của tài xế (Bao gồm mốc `claimed_at`, `completed_at`, và thời lượng cuốc `duration_minutes`) | Không | `200`, `401` |
| `/orders/driver/summary` | `GET` | `JwtAuthGuard` | Thống kê tổng số cuốc, doanh thu và điểm đánh giá | Không | `200`, `401` |
| `/orders/driver/reviews` | `GET` | `JwtAuthGuard` | Xem danh sách đánh giá tài xế nhận được | Không | `200`, `401` |
| `/orders/driver/trips/:id/status` | `PATCH` | `JwtAuthGuard` | Tài xế cập nhật trạng thái cuốc (Ghi DB khi `COMPLETED`) | `{ "status": "COMPLETED" }` | `200`, `400`, `401` |
| `/orders/:id/reviews` hoặc `/orders/:id/review` | `POST` | `JwtAuthGuard` | Gửi đánh giá cho đơn hàng đã hoàn tất | `CreateOrderReviewDto` | `201`, `400`, `401`, `404` |
| `/vouchers/wallet` | `GET` | `JwtAuthGuard` | Lấy ví voucher cá nhân của khách hàng (`AVAILABLE`, `RESERVED`, `USED`, `EXPIRED`) | Query `?status=...` | `200`, `401` |
| `/vouchers/feed` | `GET` | `OptionalJwtAuthGuard` | Danh sách mã Flash Sale đang mở bán kèm trạng thái `has_claimed` | Không | `200` |
| `/vouchers/:id/claim` | `POST` | `JwtAuthGuard` | Lưu mã vào ví qua Redis Lua atomic + Device Fingerprint check | Header `x-device-fingerprint` | `200`, `400`, `403`, `409` |
| `/vouchers/recommend-best-combo` | `POST` | `OptionalJwtAuthGuard` | Gợi ý combo 4 tầng giảm sâu nhất (`Merchant -> Platform -> Payment -> Loyalty -> FreeShip`) | `EvaluateVouchersDto` | `200` |
| `/vouchers/evaluate-selection` | `POST` | `OptionalJwtAuthGuard` | Đánh giá tổ hợp mã khách tự chọn / mã nhập tay kèm breakdown chính xác | `EvaluateVouchersDto` | `200` |
| `/vouchers/manage` | `GET` | `JwtAuthGuard` + `RolesGuard` (`ADMIN`, `RESTAURANT_OWNER`) | Liệt kê voucher phục vụ quản trị (tự lọc theo quán sở hữu nếu là Partner) | Query `restaurant_id`, `sponsor_type`, `campaign_id`, `is_active`, `search` | `200`, `403` |
| `/vouchers` | `POST` | `JwtAuthGuard` + `RolesGuard` (`ADMIN`, `RESTAURANT_OWNER`) | Tạo mới Voucher kèm danh sách `rules[]` (`m_voucher_rule`) | `CreateVoucherDto` | `201`, `400`, `403`, `409` |
| `/vouchers/:id` | `PATCH` / `DELETE` | `JwtAuthGuard` + `RolesGuard` (`ADMIN`, `RESTAURANT_OWNER`) | Cập nhật thông tin/rules/bật-tắt hoặc xóa mềm voucher (kiểm tra quyền sở hữu quán) | `UpdateVoucherDto` | `200`, `403`, `404` |
| `/vouchers/campaigns` | `GET` / `POST` | Public (`GET`) / `ADMIN` (`POST`) | Liệt kê hoặc khởi tạo Chiến dịch khuyến mãi (`PLATFORM`, `CO_FUNDED`, `PAYMENT_PARTNER`) | Payload Campaign | `200`, `201`, `403` |
| `/vouchers/campaigns/available-for-partner` | `GET` | `JwtAuthGuard` + `RolesGuard` (`ADMIN`, `RESTAURANT_OWNER`) | Lấy danh sách chiến dịch Co-funded đang mở kèm trạng thái đã tham gia & `merchant_budget_cap` | Query `?restaurant_id=...` | `200`, `403` |
| `/vouchers/campaigns/:id/burn-rate` | `GET` | `JwtAuthGuard` + `RolesGuard` (`ADMIN`) | Giám sát tốc độ đốt ngân sách chiến dịch theo thời gian thực | Param `id: UUID` | `200`, `403`, `404` |
| `/vouchers/campaigns/:id/emergency-kill` | `POST` | `JwtAuthGuard` + `RolesGuard` (`ADMIN`) | Ngắt mạch khẩn cấp toàn bộ voucher thuộc chiến dịch | Param `id: UUID` | `200`, `403`, `404` |
| `/vouchers/campaigns/:id/join` | `POST` | `JwtAuthGuard` + `RolesGuard` (`ADMIN`, `RESTAURANT_OWNER`) | Nhà hàng đăng ký tham gia chiến dịch Co-funded kèm trần `merchant_budget_cap` | `{ restaurant_id, merchant_budget_cap }` | `201`, `403`, `409` |
| `/vouchers/validate` | `POST` | `OptionalJwtAuthGuard` | Kiểm tra và tính toán số tiền giảm giá voucher trước khi đặt đơn | `ValidateVoucherDto` | `200`, `400`, `404` |
| `/vouchers/available` | `GET` | `OptionalJwtAuthGuard` | Lấy danh sách voucher hợp lệ cho giỏ hàng của quán (bao gồm `voucher_category`, `has_claimed`) | Query `?restaurant_id=...&subtotal=...&payment_method=...` | `200` |
| `/orders/upload` | `POST` | `JwtAuthGuard` | Tải ảnh chụp món ăn đánh giá lên LocalStack S3 (Bucket: `food-delivery-assets`, Folder: `reviews/`) | Multipart File (`file`), giới hạn 5MB (JPEG, PNG, WEBP) | `201`, `400`, `401` |
| `/orders/restaurants/:restaurantId/reviews` | `GET` | Public | Lấy danh sách đánh giá của nhà hàng kèm phân bổ số sao (1-5 sao) | Query `page`, `limit` | `200`, `400` |
| `/orders` | `GET` | `JwtAuthGuard` + `RolesGuard` (`ADMIN`) | Quản trị viên tra cứu danh sách đơn với bộ lọc & phân trang | `QueryOrdersDto` (`page`, `limit`, `status`,...) | `200`, `401`, `403` |

### Xem trước số tiền

`POST /orders/checkout-quote` yêu cầu JWT. [Controller](../../../backend/apps/order-service/src/modules/orders/checkout-quote.controller.ts) lấy khách từ phiên đăng nhập. [DTO](../../../backend/apps/order-service/src/modules/orders/dto/checkout-quote.dto.ts) nhận `restaurant_id`, `delivery_address`, `payment_method` và ít nhất một dòng `items`. Mỗi dòng có `menu_item_id`, `quantity` và có thể có `selected_modifiers` gồm các cặp `group_id`, `choice_id`. Có thể gửi `voucher_ids`, `points_to_use` và cặp `delivery_lat`, `delivery_lng`. Mã giới hạn bán kính cần tọa độ. Gửi giá, phí hay danh tính khách trong body sẽ bị từ chối.

[Use case](../../../backend/apps/order-service/src/modules/orders/usecases/checkout-quote.usecase.ts) dùng [các nguồn chỉ đọc](../../../backend/apps/order-service/src/modules/orders/services/checkout-sources.service.ts) với thời hạn 3 giây mỗi lần gọi. [Restaurant](restaurant-service.md) cung cấp cả tên danh mục để kiểm tra mã theo nhóm món. Với mã cho khách mới hoặc quay lại, [Order](../../../backend/apps/order-service/src/modules/orders/repositories/order.read.repository.ts) chỉ lấy thời điểm của đơn gần nhất chưa bị hủy trong cơ sở dữ liệu. Cấu hình `RESTAURANT_SERVICE_URL`, `ADMIN_SERVICE_URL`, `USER_SERVICE_URL` trỏ thẳng tới service tương ứng.

```mermaid
sequenceDiagram
  participant C as Client
  participant O as Order
  participant R as Restaurant
  participant A as Admin
  participant U as User
  C->>O: Lựa chọn và số điểm muốn dùng
  par Kiểm tra thực đơn
    O->>R: Giờ bán, sau đó lấy thực đơn khi quán mở
  and Lấy phí
    O->>A: Phí giao hiện hành
  end
  O->>O: Tính tiền từng dòng theo mã món và tùy chọn
  opt Cần số dư hoặc mã có điều kiện hạng
    O->>U: Đọc điểm và hạng một lần
  end
  O->>O: Kiểm tra đúng các mã đã chọn và tính điểm
  O-->>C: Chi tiết báo giá hoặc lý do chưa thể tính
```

- **200** trả `items` theo thứ tự yêu cầu, `unit_price` gồm tùy chọn, `line_total` gồm số lượng. Từ `subtotal` trừ `food_discount_amount` và `points_discount` được `final_subtotal`. Từ `delivery_fee` trừ `shipping_discount_amount` được `final_delivery_fee`. Cộng hai khoản cuối được `total_amount` theo đồng. Đối chiếu `selected_vouchers`, `points_requested`, `points_used` và `points_adjustment` (null nếu không đổi).
- **400** cho đầu vào sai, **401** khi chưa xác thực. **422** cho quán đóng, món, tùy chọn, mã không còn hợp lệ hoặc tổng vượt giới hạn. Đọc `errorCode` và `errors[0]`. Với lỗi dòng, `item_index` bắt đầu từ 0 và đi kèm `menu_item_id`. Với lỗi mã, dùng `voucher_id`.
- **503** khi chưa xác minh được dữ liệu. Phân biệt `RESTAURANT_UNAVAILABLE`, `MENU_UNAVAILABLE`, `FEE_UNAVAILABLE`, `LOYALTY_UNAVAILABLE` và `VOUCHER_CHECK_FAILED`. Không dùng số tiền cũ thay thế.
- Phản hồi có `Cache-Control: no-store` khi thành công. Không tạo đơn, mở ví, trừ điểm hay giữ mã. [Trang checkout](../../../frontend/src/app/checkout/page.tsx) và `POST /orders` hiện vẫn đi theo luồng riêng ở mục 1.

Kiểm tra [giá và tùy chọn](../../../backend/apps/order-service/src/modules/orders/tests/checkout-menu.spec.ts), [ưu đãi và lỗi nguồn](../../../backend/apps/order-service/src/modules/orders/tests/checkout-quote.spec.ts), [JWT, DTO và lỗi HTTP](../../../backend/apps/order-service/src/modules/orders/tests/checkout-quote-http.spec.ts), [phí Admin](admin-service.md) và [điểm User](user-service.md).

### Xác nhận và tra cứu lần đặt

[ConfirmCheckoutUseCase](../../../backend/apps/order-service/src/modules/orders/usecases/confirm-checkout.usecase.ts) là thành phần nội bộ cho [xác nhận đơn](../../business/ordering/checkout.md). Chưa có route công khai nối vào thành phần này. `POST /orders` và `POST /orders/checkout-quote` vẫn giữ hợp đồng hiện tại.

1. `preview(customerId, selection)` kiểm tra [đầu vào](../../../backend/apps/order-service/src/modules/orders/dto/confirm-checkout.dto.ts) rồi gọi bộ báo giá. Lưu lại `selection` và `confirmation` trả về để gửi khi khách xác nhận. Nếu 5.000 điểm được hạ còn 4.000, lần xác nhận chỉ yêu cầu tối đa 4.000. Danh tính khách phải lấy từ phiên đã xác thực.
2. `execute(customerId, {request_id, selection, confirmation})` nhận một UUID cho mỗi lần bấm xác nhận mới. Khi mất phản hồi, gửi lại đúng yêu cầu cũ. Dùng cùng mã cho nội dung khác trả lỗi 409. Client không gửi giá. [Khóa xác nhận](../../../backend/apps/order-service/src/modules/orders/services/checkout-confirmation.ts) giúp phát hiện chênh lệch, không cấp quyền và không giữ giá.
3. `lookup(customerId, requestId)` chỉ đọc theo chủ sở hữu. Kết quả null cho biết chưa tìm thấy bản ghi của khách. Không suy ra đơn đã thất bại khi yêu cầu ban đầu còn trên đường đến máy chủ.

```mermaid
flowchart TD
    A[Nhận xác nhận] --> B{Đã có kết quả cho mã này hoặc lần giao đang mở?}
    B -->|Có| C[Trả kết quả đã lưu]
    B -->|Chưa| D[Ghi hoặc tìm lại lựa chọn gốc]
    D --> E[Tính lại bằng dữ liệu hiện hành]
    E --> F{Đối chiếu từng khoản và lựa chọn}
    F -->|Khớp| G[READY]
    F -->|Thay đổi| H[RECONFIRM]
    F -->|Không đủ điều kiện hoặc lỗi nguồn| I[REJECTED]
```

| [Kết quả](../../../backend/apps/order-service/src/modules/orders/services/checkout-attempt.ts) | Cách xử lý |
| --- | --- |
| `result = null` | Đã lưu lựa chọn, chưa chốt kết quả. Gửi lại cùng yêu cầu để tiếp tục nếu lần tính bị ngắt. |
| `READY` | Có mã đơn và giá đã kiểm tra. Giữ nhận diện lần giao đang mở. Chưa trừ điểm, giữ voucher, thu tiền, ghi vào lịch sử đơn hay phát sự kiện tới quán. |
| `RECONFIRM` | Trả báo giá mới. Khách xác nhận lại với mã yêu cầu mới. |
| `REJECTED` | Lưu lỗi nghiệp vụ 422 hoặc lỗi nguồn báo giá 503. Sau khi sửa hoặc thử kiểm tra lại, dùng mã mới. |

[Kho lưu trữ](../../../backend/apps/order-service/src/modules/orders/repositories/checkout-attempt.repository.ts) dùng hai giao dịch ngắn khóa theo khách. Giao dịch đầu gắn mã yêu cầu vào lần đặt. Giao dịch sau chỉ ghi khi chưa có kết quả và trả kết quả thắng nếu nhiều yêu cầu cùng hoàn tất. Đọc nguồn giá ở giữa, ngoài khóa. Lỗi lưu trữ `CHECKOUT_STORAGE_UNAVAILABLE` cần tra cứu lại bằng mã cũ. Khi hai thiết bị gửi cùng nội dung giao, mỗi mã đều dẫn về lựa chọn đầu tiên, kể cả khi phương thức trả tiền khác nhau.

### Phiên thanh toán và chuyển quán

[CheckoutSessionUseCase](../../../backend/apps/order-service/src/modules/orders/usecases/checkout-session.usecase.ts) là điểm vào nội bộ. Web và `POST /orders` chưa gọi luồng này. `start(customerId, command)` chỉ mở phiên khi bước xác nhận trả `READY`. [Kho phiên](../../../backend/apps/order-service/src/modules/orders/repositories/checkout-session.repository.ts) lấy đúng lựa chọn, báo giá và mã đơn đã lưu. Một lần đặt chỉ có một phiên, kể cả khi hai thiết bị gửi mã yêu cầu khác nhau. Hạn tính từ lúc ghi `READY`, không tính từ lần gọi Payment.

```mermaid
flowchart TD
  A[READY] --> B[Giữ voucher và điểm]
  B -->|Thiếu lượt hoặc điểm| C[Nhả ưu đãi và đóng lần đặt]
  B -->|Đủ| D[Payment]
  D -->|Chưa rõ| E[Chờ và tra lại]
  E -->|Hết hạn hoặc bằng chứng mâu thuẫn| F[REVIEW]
  E -->|Có kết quả| D
  D -->|Thất bại xác định| G[Chờ khách chọn]
  G -->|Thử lại đúng hạn| D
  G -->|Khách hủy hoặc hết hạn| H[Xác nhận hủy tại Payment]
  H -->|Chưa thu và đã hủy| C
  D -->|COD chờ thu hoặc trả trước đã thu đúng hạn| I[Chốt điểm và voucher]
  I --> J[Ghi Redis rồi phát ORDER_CREATED]
```

- `resume(customerId, requestId)` tra theo chủ đơn, tiếp tục bước bị ngắt hoặc hỏi trạng thái một lần. `retry` và `cancel` nhận thêm UUID của giao dịch thất bại để một lần bấm cũ không tác động giao dịch mới. Mỗi lần thử hợp lệ có UUID thanh toán riêng. Lặp lại cùng thao tác dùng lại UUID đã lưu.
- [Voucher](../../../backend/apps/order-service/src/modules/orders/services/checkout-vouchers.service.ts) giữ lượt và phân bổ tài trợ trong giao dịch Order. `CHECKOUT_HELD` dùng `reserved_until = infinity` để tác vụ dọn giữ chỗ cũ không tự nhả mã khi thanh toán chưa rõ. Thời hạn của phiên quyết định khi nào cần đối soát. Hai luồng giữ mã khóa cùng voucher và chiến dịch. Mức đồng tài trợ được tính riêng theo quán. Khoản giữ cũ thiếu mã quán được tính thận trọng vào phần có thể phải trả của quán đang xét. Xem [test tranh lượt và ngân sách](../../../backend/apps/order-service/src/modules/orders/tests/checkout-vouchers.e2e-spec.ts). [User](user-service.md) xử lý điểm khi số điểm đã xác nhận lớn hơn 0.
- [Client nội bộ](../../../backend/apps/order-service/src/modules/orders/services/checkout-remote.service.ts) gọi [Payment](payment-service.md) và User ngoài giao dịch Order. Cấu hình `PAYMENT_SERVICE_URL`, `USER_SERVICE_URL` và cùng `CHECKOUT_INTERNAL_TOKEN` khác rỗng trên ba service. [Guard](../../../backend/libs/common/src/checkout/checkout-internal.guard.ts) kiểm tra header `x-checkout-token`. Không đưa token ra trình duyệt. Lỗi mạng hoặc biên nhận sai trả 503 khi còn hạn, không tự đổi ưu đãi hay phương thức.
- Mỗi lần chuyển bước kiểm tra phiên bản dưới khóa dòng. Khi chốt mã thành công, Order lưu [nội dung chuyển quán](../../../backend/apps/order-service/src/modules/orders/services/checkout-session.ts) trong cùng giao dịch. `HANDOFF` dùng Redis `SET NX`, `NOTIFYING` chỉ gửi SQS, `SENT` đóng lần đặt. Khi mất phản hồi SQS, sự kiện có thể lặp. Consumer cần xử lý theo mã đơn. `CANCELLED` cũng đóng lần đặt. Kết quả xác nhận ban đầu vẫn tra cứu được.
- `REVIEW` giữ nguyên bằng chứng và chặn tự chuyển đơn hoặc nhả ưu đãi. Phiên chưa có lịch tự quét, giao diện đối soát hay quy trình hoàn tiền. Đọc [quy tắc khi đến hạn](../../business/payment/README.md) và [test phục hồi](../../../backend/apps/order-service/src/modules/orders/tests/checkout-session.e2e-spec.ts).

### Lời gọi nội bộ

[OrdersInternalController](../../../backend/apps/order-service/src/modules/orders/orders.internal.controller.ts) và các handler nội bộ ở [VouchersController](../../../backend/apps/order-service/src/modules/orders/vouchers.controller.ts) không khai báo guard cục bộ. Các đường dẫn trong bảng là URL ở service. Mã 200 là phản hồi thành công của các handler này.

| Method | URL | Đầu vào | Kết quả |
| --- | --- | --- | --- |
| GET | `/internal/orders/customer/:customerId` | UUID khách, `limit` từ 1 tới 20 | Lịch sử rút gọn |
| GET | `/internal/orders/metrics` | Không | Số đơn và GMV |
| GET | `/internal/orders/analytics-timeseries` | `range` là `7d`, `30d` hoặc `all` | Báo cáo theo thời gian |
| GET | `/internal/orders/admin-list` | Phân trang, trạng thái và từ khóa | Danh sách cho quản trị |
| GET | `/internal/orders/:id` | UUID đơn | Chi tiết đơn |
| PATCH | `/internal/orders/:id/status` | Đơn và trạng thái | Đơn cập nhật |
| PATCH | `/internal/orders/:id/force-cancel` | Đơn, có thể kèm lý do | Thực thi hủy dưới danh nghĩa vận hành |
| POST | `/vouchers/internal/reserve` | Đơn, khách, danh sách mã, tiền món và cước | Kết quả giữ mã |
| POST | `/vouchers/internal/commit`, `/vouchers/internal/release` | Đơn, khách, có thể kèm quán khi chốt | Kết quả chốt hoặc nhả mã |
| POST | `/vouchers/internal/apply` | Mã, đơn, khách, quán và tiền | Kết quả áp dụng |
| POST | `/vouchers/internal/revert` | Đơn | Kết quả hoàn tác |

## 5. Sự kiện và nơi kiểm tra

| Kênh | Lúc ghi hoặc phát | Bên đọc |
| --- | --- | --- |
| Redis `order:inflight:{id}` | Lưu đơn mới với thời hạn mặc định 24 giờ trước khi phát `ORDER_CREATED`. | [Kho đơn đang xử lý](../../../backend/apps/order-service/src/modules/orders/repositories/order.redis.repository.ts) |
| SQS | Tạo đơn phát `ORDER_CREATED`. Luồng cập nhật phát `ORDER_STATUS_CHANGED`. | [OrderIngestionConsumer](../../../backend/apps/order-service/src/modules/orders/consumers/order-ingestion.consumer.ts) đọc và ghi log, không ghi đơn vào PostgreSQL. |
| SNS | [UpdateOrderStatusUseCase](../../../backend/apps/order-service/src/modules/orders/usecases/update-order-status.usecase.ts) phát `ORDER_READY_FOR_PICKUP` cho cả `ACCEPTED` và `READY_FOR_PICKUP` ở nhánh Redis. | [DriversConsumer](../../../backend/apps/delivery-service/src/modules/drivers/drivers.consumer.ts) đọc qua SQS. Tên sự kiện chưa đủ để xác định quán đã chuẩn bị xong. |
| Redis Pub/Sub `order:events:{id}` | Phát dữ liệu đơn khi trạng thái cập nhật. | [OrderEventsService](../../../backend/apps/order-service/src/modules/orders/services/order-events.service.ts) phục vụ SSE. |

## 6. Dữ liệu trong `schema_order`

| Bảng trong [migration Order](../../../backend/migrations/order-service/1788925717898_order-service-tables.js) | Dữ liệu và ràng buộc |
| --- | --- |
| `t_checkout_attempt` | `id` và `customer_id` kiểu UUID. `selection` và `result` kiểu JSONB. `confirmation` và `delivery_key` kiểu varchar(64). Duy nhất theo khách và nội dung giao khi `closed_at` còn null và chưa xóa. Mã đơn trong kết quả READY là duy nhất. |
| `t_checkout_request` | UUID duy nhất theo cặp `customer_id, request_id`. `request_key` kiểu varchar(64) nhận diện nội dung. Khóa ngoại `customer_id, attempt_id` chỉ trỏ tới lần đặt của chính khách đó. |
| `t_checkout_session` | Mỗi `attempt_id` và `order_id` là duy nhất. Lưu hạn, trạng thái, phiên bản, mã thanh toán, biên nhận, phân bổ voucher và nội dung chuyển quán. |

Các bản ghi từ chối và yêu cầu xác nhận lại đóng ngay, vẫn tra cứu được. Tách dữ liệu này khỏi `t_order` để lần xác nhận chưa chuyển quán không làm mất ưu đãi đơn đầu tiên. Xem [kiểm thử phục hồi và tranh chấp](../testing/README.md).

**Database dev đã chạy migration.** Các migration khởi tạo đã ghi nhận sẽ không tự chạy lại. Dùng database dev mới để kiểm tra đủ cả ba schema. Với dữ liệu cần giữ, sao lưu và đối chiếu phần còn thiếu trước khi áp dụng trong giao dịch. Kiểm tra ba bảng trên cùng các chỉ mục, ba cột `checkout_campaign_id`, `checkout_restaurant_id` và `checkout_merchant_funded` trong [giữ voucher](../../../backend/migrations/order-service/1789500000000_enterprise-voucher-engine.js), [bảng giữ điểm](../../../backend/migrations/user-service/1788925716803_user-service-tables.js) và [bảng cùng chỉ mục thanh toán](../../../backend/migrations/payment-service/1789400000000_payment-service-tables.js). Không chạy lại nguyên file khởi tạo trên database đã có bảng.

Cơ sở dữ liệu của Order Service hoàn toàn độc lập, lưu trữ tại schema PostgreSQL `schema_order`. Mọi liên kết ra thực thể ngoài (User, Restaurant, Driver, Menu Item) đều là **Logical References** bằng UUID.

```mermaid
erDiagram
    t_order ||--o{ t_order_item : "has many"
    t_order ||--o| t_order_review : "has one"

    t_order {
        uuid id PK
        uuid customer_id "Logical FK -> schema_user.m_user"
        uuid restaurant_id "Logical FK -> schema_restaurant.m_restaurant"
        uuid driver_id "ID người dùng nhận chuyến"
        numeric total_amount "numeric(15,2)"
        varchar status "PENDING, ACCEPTED, COOKING, READY_FOR_PICKUP, DELIVERING, COMPLETED, CANCELLED"
        text delivery_address
        numeric delivery_lat "numeric(10,8) Tọa độ vĩ độ điểm giao hàng"
        numeric delivery_lng "numeric(11,8) Tọa độ kinh độ điểm giao hàng"
        varchar recipient_name "varchar(255) Tên người nhận snapshot"
        varchar recipient_phone "varchar(50) SĐT người nhận snapshot"
        text note
        timestamptz estimated_delivery_time
        varchar payment_method "Mặc định CASH"
        timestamptz cooking_at "Thời điểm bắt đầu nấu"
        timestamptz ready_at "Thời điểm nấu xong"
        timestamptz driver_claimed_at "Thời điểm tài xế nhận cuốc"
        timestamptz completed_at "Thời điểm giao hàng thành công"
        timestamptz cancelled_at "Thời điểm hủy đơn"
        timestamptz created_at
        timestamptz updated_at
        boolean is_deleted
    }

    t_order_item {
        uuid id PK
        uuid order_id FK "FK -> t_order.id (ON DELETE RESTRICT)"
        uuid menu_item_id "Logical FK -> schema_restaurant.m_menu_item"
        integer quantity
        numeric unit_price "numeric(15,2)"
        timestamptz created_at
        timestamptz updated_at
        boolean is_deleted
    }

    t_order_review {
        uuid id PK
        uuid order_id FK "FK -> t_order.id (UNIQUE)"
        integer restaurant_rating "1-5"
        integer driver_rating "1-5"
        integer food_rating "1-5"
        text comment
        text_array image_urls
        timestamptz created_at
        timestamptz updated_at
        boolean is_deleted
    }
```

### Các trường cần đối chiếu

1. **`t_order`**:
   - `id`: Khóa chính UUIDv4 mặc định sinh bởi `uuid_generate_v4()`.
   - `customer_id`, `restaurant_id`: Bắt buộc (`NOT NULL`).
   - `driver_id`: Nullable (được gán khi tài xế nhận cuốc hoặc hệ thống điều phối).
   - `status`: Mặc định `'PENDING'`.
   - `note`: Ghi chú thêm từ khách hàng (Nullable).
   - `payment_method`: Phương thức thanh toán (`CASH`, `COD`, `WALLET`, `VNPAY`, `MOMO`).
   - **Voucher & Loyalty Breakdown**:
     - `food_discount`, `shipping_discount`, `voucher_discount`, `points_used`, `points_discount`
     - `platform_voucher_discount`, `merchant_voucher_discount`, `partner_voucher_discount` (phân bổ nguồn tài trợ)
     - `applied_vouchers` (`jsonb`): Snapshot chi tiết từng tầng voucher đã áp dụng (`Merchant -> Platform -> Payment -> Loyalty -> FreeShip`).
   - **Mốc thời gian theo từng Actor (Role-based Milestones)**:
     - `cooking_at`: Bếp bắt đầu chế biến món ăn.
     - `ready_at`: Bếp nấu xong, phát tín hiệu tìm tài xế.
     - `driver_claimed_at`: Tài xế nhận cuốc (Dùng làm mốc tính thời lượng cuốc xe `duration_minutes`).
     - `completed_at`: Tài xế giao thành công cho khách hàng.
     - `cancelled_at`: Thời điểm hủy đơn nếu có.
2. **`t_order_item`**:
   - `order_id`: Khóa ngoại tham chiếu `t_order(id)` với hành vi `ON DELETE RESTRICT` để bảo vệ toàn vẹn lịch sử giao dịch.
   - `quantity` và `unit_price`: Bắt buộc, giá lưu tại thời điểm đặt đơn.
3. **`t_order_review`**:
   - Ràng buộc `UNIQUE(order_id)` đảm bảo mỗi đơn hàng chỉ được tạo một review duy nhất.
   - `image_urls`: Kiểu dữ liệu `text[]` (PostgreSQL native array) lưu danh sách URL bằng chứng/hình ảnh.

---

## 7. Chạy và kiểm chứng

Xem [thiết lập cục bộ](../../operations/local-development.md), [cấu hình Compose](../../../docker-compose.yml) và [phạm vi kiểm thử](../testing/README.md). Từ `backend/` có thể kiểm tra kiểu riêng bằng `npx tsc --noEmit -p apps/order-service/tsconfig.json`.
