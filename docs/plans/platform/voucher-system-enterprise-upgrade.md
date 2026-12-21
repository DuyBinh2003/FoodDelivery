# Kế Hoạch Triển Khai: Nâng Cấp Toàn Diện Hệ Thống Quản Lý & Áp Dụng Voucher Doanh Nghiệp (Voucher System Enterprise Upgrade)

> **Mã công việc (Task Code):** `voucher-system-enterprise-upgrade`  
> **Trạng thái:** `[COMPLETED]`  
> **Tác giả:** `@planner` (Phối hợp phỏng vấn `/grill-me` cùng Người dùng)  
> **Tài liệu tham chiếu:** `docs/plans/platform/enterprise-voucher-management-engine.md`, `docs/engineering/services/order-service.md`, `docs/engineering/services/payment-service.md`, `docs/engineering/database/database-schema-strategy.md`
> **Kết quả Local CI Gate:** Backend Lint 0 warnings/errors, TypeScript 0 errors (`order-service`, `payment-service`, `frontend`), Backend Vitest 51/51 files (402/402 tests pass), Frontend Tests 88 suites (214/214 tests pass), Build thành công cả 8 Backend microservices và Frontend Next.js.

---

## 1. Bối Cảnh, Chẩn Đoán Hiện Trạng & Mục Tiêu Nâng Cấp

### 1.1. Chẩn đoán các điểm gãy hiện tại trong mã nguồn
Qua khảo sát thực tế codebase (`backend/` và `frontend/`), nền tảng Voucher hiện tại mới dừng ở mức khung rời rạc và chưa vận hành đúng end-to-end:
1. **`CreateOrderUseCase` bỏ qua Voucher**: Client gửi `voucher_id` / `voucher_code` và tự tính giảm giá trên UI, nhưng `backend/apps/order-service/src/modules/orders/usecases/create-order.usecase.ts` hoàn toàn không đánh giá voucher, không trừ tiền món/ship, không gọi `ReserveVouchersUseCase` và không hỗ trợ mảng `voucher_ids[]`.
2. **Đứt gãy Two-Phase Commit / Release**: `CommitVoucherReservationUseCase` và `ReleaseVoucherReservationUseCase` đã viết trong `order-service`, nhưng chưa được `payment-service` (webhook/WALLET) hay `UpdateOrderStatusUseCase` (chấp nhận đơn COD / hủy đơn) gọi kích hoạt; đồng thời thiếu cơ chế idempotent guard và kiểm tra trạng thái `LOCKED` trước khi commit/release.
3. **Lỗi tính toán giảm giá & Rule Engine chưa hoàn chỉnh**:
   - `ReserveVouchersUseCase` chưa tính giảm giá theo `%` và trần `max_discount_amount`.
   - `RecommendBestComboUseCase` đang hardcode `userOrderCount = 1`, chưa kiểm tra `MENU_CATEGORY`/`MENU_ITEM`, `GEO_FENCE`, `LOYALTY_TIER`, `CHURN_USER` và chưa kiểm tra `max_usage_per_user` thực tế trong DB.
   - `VoucherRepository.updateUserVoucherStatus` cập nhật hàng loạt theo `(user_id, voucher_id)` thay vì từng bản ghi `UserVoucher`.
4. **Lỗi Device Fingerprint & Optional Auth**:
   - `promotion-api.client.ts` hardcode `'web_client_fp'` cho mọi người dùng web khiến toàn bộ user dùng chung quota thiết bị (`5 claims/day`).
   - `VouchersController` không chạy Optional JWT Guard trên `GET /vouchers/feed` và `POST /vouchers/recommend-best-combo` nên `req.user` luôn `undefined`.
5. **Đối soát tài chính ở `payment-service` chưa phân tách nguồn tài trợ**: `ProcessPaymentUseCase` đang chia doanh thu cố định `subtotal * 0.80` và trừ trên `totalNum` thực thu, khiến quán bị thiệt khi khách dùng mã Sàn (Platform) và chưa bù ship đúng cho tài xế khi dùng Freeship.
6. **Lỗi Frontend Drawer & Thiếu Portal Quản Trị 2 Tác Nhân**:
   - `VoucherSelectionDrawer` lọc `comboResult.selected_vouchers` khi bấm xác nhận nên người dùng tự chọn mã khác hoặc nhập mã tay bị rơi mất lựa chọn; không hiển thị mã công khai của quán chưa claim; thiếu banner voucher trên `/restaurants/[id]`.
   - Chưa có giao diện quản lý cho **Admin** (`/admin/promotions`) và **Merchant/Partner** (`/partner/promotions`), cũng như thiếu API liệt kê/sửa/tạm dừng/xoá voucher kèm phân quyền Role & Restaurant Ownership.

### 1.2. Các Quyết Định Kiến Trúc Đã Thống Nhất Qua `/grill-me`
1. **Kiến trúc Module trong `order-service`**: Giữ bộ máy Promotion/Voucher bên trong `order-service`, tổ chức lại thành sub-domain/facade sạch sẽ (không tách microservice mới để tránh độ trễ mạng và giữ ổn định NGINX/Docker topology hiện tại).
2. **Phạm vi đầy đủ 3 Tác nhân (Full 3-Actor)**: Customer + Merchant Portal + Admin Portal.
3. **Server-Authoritative Stacking & Loyalty**: Client gửi `voucher_ids[]` (và/hoặc `voucher_codes[]`); `CreateOrderUseCase` thẩm định và tính toán toàn quyền theo thứ tự chuẩn:
   `Merchant Discount -> Platform Discount -> Payment Discount -> Loyalty Points (trên phần tiền món còn lại) -> Free Shipping (trên phí giao hàng)`.
4. **Two-Phase Reservation & Fault-Based Refund**:
   - Tạo đơn: `RESERVED` (TTL 15 phút trên Redis + `t_voucher_reservation`).
   - Thanh toán thành công (WALLET / VNPay / MoMo webhook) hoặc Quán xác nhận đơn COD (`ACCEPTED`): `COMMIT` -> `USED`.
   - Hủy đơn khi `PENDING` hoặc thanh toán thất bại/timeout: `RELEASE` -> hoàn lại `AVAILABLE`.
   - Khách bùng đơn sau khi quán đã nhận/nấu (`COOKING` trở đi): Không hoàn voucher cho khách (trừ trường hợp lỗi từ Quán/Tài xế khi Admin/CS can thiệp).
5. **Financial Settlement chuẩn theo nguồn tài trợ**: Đồng bộ breakdown giảm giá (`platform_discount`, `merchant_discount`, `partner_discount`, `shipping_discount`, `co_funded_split`) từ `order-service` sang `payment-service` để ghi sổ cái kép chính xác (Quán nhận đủ phần món khi dùng mã Sàn; Quán chịu đúng phần mã Quán/Co-funded; Tài xế nhận đủ 100% phí ship khi dùng Freeship).
6. **Strategy-Pattern Rule Engine & Anti-Abuse**: Hỗ trợ đầy đủ `USER_SEGMENT` (`FIRST_ORDER` thật từ DB, `LOYALTY_TIER`, `CHURN_USER`), `PAYMENT_METHOD`, `MENU_CATEGORY`/`MENU_ITEM`, `GEO_FENCE`, Khung giờ vàng, `max_usage_per_user`, `merchant_budget_cap` + Device Fingerprint duy nhất trên trình duyệt, Rate Limit, Idempotency Key.
7. **Trải nghiệm Khách hàng chuẩn ShopeeFood/GrabFood**: Checkout Drawer hiển thị cả Voucher Ví + Voucher công khai áp dụng được cho quán (4 nhóm rõ ràng), nhập mã tay tự động chọn & đánh giá lại thực tế theo giỏ chọn, Banner "Lưu mã của quán" tại `/restaurants/[id]`.
8. **Portal Admin & Merchant đầy đủ**: `/admin/promotions` (Campaign + Voucher CRUD, Rule Builder, Burn-Rate realtime, Emergency Kill Switch, Co-funded participants) và `/partner/promotions` (Voucher quán CRUD, đăng ký Co-funded kèm `merchant_budget_cap`).
9. **Migration DB & Seed Data**: Bổ sung migration mở rộng bảng `t_order` & chuẩn hóa dữ liệu voucher/campaign mẫu trong `seeding`.

---

## 2. Kiến Trúc Kỹ Thuật & Sơ Đồ Luồng (Architecture & Sequence Flows)

### 2.1. Sơ Đồ Luồng Đặt Hàng, Giữ Chỗ Hai Pha & Đối Soát Sổ Cái

```mermaid
sequenceDiagram
    autonumber
    actor Customer as Khách Hàng
    participant FE as Next.js Checkout
    participant OrderSvc as Order Service (CreateOrder + VoucherEngine)
    participant Redis as Redis (Reservation TTL 15m)
    participant OrderDB as PostgreSQL (schema_order)
    participant PaySvc as Payment Service (Double-Entry Ledger)

    Customer->>FE: Chọn Combo Voucher (hoặc Best Combo) + Điểm Loyalty
    FE->>OrderSvc: POST /api/vouchers/evaluate-selection (selected_voucher_ids, manual_codes, items, lat, lng, payment_method)
    OrderSvc-->>FE: Trả breakdown chuẩn từng tầng & tổng thanh toán

    Customer->>FE: Bấm Đặt Hàng (POST /api/orders)
    FE->>OrderSvc: CreateOrderDto (voucher_ids[], voucher_codes[], points_to_use, items)
    OrderSvc->>OrderSvc: Strategy Rule Engine validate & tính discount theo thứ tự:<br/>Merchant -> Platform -> Payment -> Loyalty -> FreeShip
    OrderSvc->>Redis: Lua Lock reservation:{orderId} (TTL = 15m)
    OrderSvc->>OrderDB: INSERT t_voucher_reservation (LOCKED) + UPDATE t_user_voucher (RESERVED)
    OrderSvc-->>FE: Trả Order (total_amount, voucher_breakdown chính xác từ Server)

    alt Thanh toán WALLET hoặc Gateway (VNPay/MoMo) thành công
        FE->>PaySvc: ProcessPayment / Gateway Webhook IPN (kèm voucher_breakdown)
        PaySvc->>PaySvc: Ghi Sổ cái kép theo Sponsor:<br/>Platform chịu mã Sàn/Ship, Merchant chịu mã Quán/Co-funded
        PaySvc->>OrderSvc: POST /vouchers/internal/commit (order_id, customer_id, restaurant_id)
        OrderSvc->>OrderDB: Atomic used_quantity++, Update Campaign/Merchant Spent, Status = USED/COMMITTED
    else Thanh toán COD được Quán xác nhận (ACCEPTED)
        OrderSvc->>OrderSvc: UpdateOrderStatusUseCase (COD & ACCEPTED) -> Commit Reservation
    else Hủy đơn PENDING hoặc Payment Timeout/Failed
        OrderSvc->>OrderSvc: ReleaseVoucherReservationUseCase -> Mở khóa Redis + Hoàn AVAILABLE vào ví
    end
```

### 2.2. Kiến Trúc Strategy-Pattern Rule Engine

```mermaid
flowchart LR
    Ctx["RuleEvaluationContext<br/>(userId, orderCount, loyaltyTier, daysSinceLastOrder,<br/>paymentMethod, restaurantId, items, deliveryLat, deliveryLng, subtotal)"] --> Engine["VoucherRuleEvaluatorService"]
    Engine --> R1["UserSegmentStrategy<br/>(FIRST_ORDER, LOYALTY_TIER, CHURN_USER)"]
    Engine --> R2["PaymentMethodStrategy<br/>(ALLOWED / EXCLUDED methods)"]
    Engine --> R3["MenuTargetStrategy<br/>(MENU_CATEGORY / MENU_ITEM)"]
    Engine --> R4["GeoFenceStrategy<br/>(Haversine radius / city / district)"]
    Engine --> R5["CoreLimitsStrategy<br/>(KillSwitch, ValidWindow, GoldenHours, MinOrder, MaxUsagePerUser, BudgetCap)"]
    R1 & R2 & R3 & R4 & R5 --> Out["Eligible (with calculated discount) / Ineligible (with clear Vietnamese reason)"]
```

---

## 3. Thiết Kế Cơ Sở Dữ Liệu & Migration (`schema_order` & `schema_payment`)

### 3.1. Migration mới: `backend/migrations/order-service/1792100000000_upgrade-voucher-order-settlement.js`
1. **Mở rộng bảng `schema_order.t_order`**:
   - `food_discount` (`numeric(15,2)`, default `0`): Tổng tiền giảm trực tiếp vào tiền món từ các voucher món ăn.
   - `shipping_discount` (`numeric(15,2)`, default `0`): Tổng tiền giảm phí giao hàng từ voucher FreeShip.
   - `platform_voucher_discount` (`numeric(15,2)`, default `0`): Phần sàn tài trợ (gồm Platform + Platform Co-funded + FreeShip).
   - `merchant_voucher_discount` (`numeric(15,2)`, default `0`): Phần quán tài trợ (gồm Merchant + Merchant Co-funded).
   - `partner_voucher_discount` (`numeric(15,2)`, default `0`): Phần đối tác thanh toán tài trợ.
   - `applied_vouchers` (`jsonb`, default `'[]'`): Danh sách snapshot các voucher đã áp (`[{ voucher_id, code, name, category, sponsor_type, discount_amount, platform_funded, merchant_funded, partner_funded }]`).
2. **Mở rộng `schema_order.t_voucher_reservation` & `schema_order.t_voucher_usage`**:
   - Thêm `user_voucher_id` (`uuid`, nullable) vào `t_voucher_reservation` để khóa/nhả/commit chính xác từng bản ghi ví thay vì update toàn bộ `(user_id, voucher_id)`.
   - Thêm `restaurant_id` (`uuid`, nullable) vào `t_voucher_usage` để truy vấn lịch sử & báo cáo theo nhà hàng nhanh hơn.
3. **Mở rộng `schema_order.m_voucher`**:
   - Thêm `applicable_item_ids` / `applicable_categories` (hoặc chuẩn hóa lưu qua `m_voucher_rule` với `MENU_CATEGORY` / `MENU_ITEM` — giữ bảng gọn gàng dùng `m_voucher_rule` là Single Source of Truth cho targeting rules!).
   - Thêm index tối ưu: `(sponsor_type, restaurant_id, is_active)` trên `m_voucher` và `(order_id, status)` trên `t_voucher_reservation`.

### 3.2. Cập nhật `backend/libs/common/src/seeding/`
- Bổ sung seed Campaign (`MEGA1111` Platform, `COFUND_LUNCH` Co-funded 70/30, `PARTNER_MOMO` Payment) và bộ Voucher mẫu đa tầng (`FOODSAN30K`, `FREESHIP15K`, `QUANNGON20K`, `MOMOGIAM25K`, `NEWUSER50K` kèm `m_voucher_rule`) cùng `m_merchant_campaign_budget` để môi trường local test được ngay cả 4 tầng gộp mã, Co-funded cap và Rule Engine.

---

## 4. Kế Hoạch Triển Khai Backend

### 4.1. `order-service`: Voucher Engine & Rule Engine (`backend/apps/order-service/src/modules/orders/`)
1. **Guards & Auth**:
   - Tạo/cấu hình `OptionalJwtAuthGuard` dùng cho `GET /vouchers/feed`, `POST /vouchers/recommend-best-combo`, `POST /vouchers/evaluate-selection`, `GET /vouchers/available` để lấy đúng `req.user.userId` nếu khách đã đăng nhập mà vẫn cho khách vãng lai xem feed công khai.
   - Gắn chặt `@UseGuards(JwtAuthGuard, RolesGuard)` + `@Roles(UserRole.ADMIN, UserRole.RESTAURANT_OWNER)` cho tạo/sửa/xem quản trị voucher; kiểm tra quyền sở hữu nhà hàng (`restaurant_id`) khi `RESTAURANT_OWNER` thao tác.
2. **Strategy-Pattern Rule Engine (`services/voucher-rule-evaluator.service.ts`)**:
   - Tạo dịch vụ dùng chung cho `ValidateVoucherUseCase`, `RecommendBestComboUseCase`, `EvaluateVoucherSelectionUseCase`, và `CreateOrderUseCase`:
     - Truy vấn thật số đơn đã hoàn thành/đang hoạt động của user từ `OrderReadRepository` (`countCustomerOrders`) cho `FIRST_ORDER` & `CHURN_USER` (ngày đặt đơn gần nhất > N ngày).
     - Lấy hạng thành viên (`loyalty_tier`: `BRONZE`/`SILVER`/`GOLD`/`PLATINUM`) từ `user-service` internal API (có fallback an toàn + log warning).
     - Kiểm tra `PAYMENT_METHOD` (`allowed_methods` / `excluded_methods`).
     - Kiểm tra `MENU_CATEGORY` / `MENU_ITEM` dựa trên `items[]` trong giỏ hàng (áp dụng giảm giá trên đúng tổng tiền các món hợp lệ nếu rule giới hạn món/danh mục).
     - Kiểm tra `GEO_FENCE` dựa trên khoảng cách Haversine (`delivery_lat`, `delivery_lng` so với tọa độ tâm / `max_radius_km` hoặc danh sách quận/thành phố).
     - Kiểm tra `max_usage_per_user` (đếm `VoucherUsage` + `VoucherReservation LOCKED`), `campaign.emergency_killed`, `campaign.current_spent_amount < campaign.total_budget_amount`, và `MerchantCampaignBudget` (`current_spent_amount < merchant_budget_cap`).
3. **Định giá & Stacking (`services/voucher-calculator.service.ts`)**:
   - Chuẩn hóa tính chiết khấu cho cả `PERCENTAGE` (kèm `max_discount_amount`), `FIXED_AMOUNT`, và `FREE_SHIPPING`.
   - Áp dụng đúng thứ tự:
     1. `MERCHANT_DISCOUNT` trên `subtotal`
     2. `PLATFORM_DISCOUNT` trên `remainingSubtotal`
     3. `PAYMENT_DISCOUNT` trên `remainingSubtotal`
     4. `Loyalty Points` trên `remainingSubtotal` (trần 50% phần món còn lại hoặc theo chính sách hiện hành)
     5. `FREE_SHIPPING` trên `deliveryFee`
   - Tính phân bổ tài trợ cho từng voucher (`platform_funded`, `merchant_funded`, `partner_funded`), bao gồm chia tỷ lệ `CO_FUNDED` làm tròn VND không lệch 1 đồng.
4. **Endpoints & Use Cases mới / nâng cấp**:
   - `POST /vouchers/evaluate-selection`: Đánh giá danh sách `voucher_ids[]` + `voucher_codes[]` khách hàng tự chọn (trả về danh sách hợp lệ kèm số tiền giảm từng tầng, các mã bị loại kèm lý do, và tổng tiền cuối cùng).
   - `GET /vouchers/manage` (Admin / Restaurant Owner): Liệt kê voucher kèm filter (`sponsor_type`, `restaurant_id`, `campaign_id`, `is_active`, search code/name) + thống kê `used_quantity`, `claimed_quantity`.
   - `PATCH /vouchers/:id` & `PATCH /vouchers/:id/status` & `DELETE /vouchers/:id`: Sửa thông tin, bật/tắt (`is_active`), cập nhật Rules (`m_voucher_rule`), xóa mềm.
   - `GET /vouchers/campaigns/available-for-partner`: Liệt kê các chiến dịch `CO_FUNDED` đang mở kèm trạng thái đã tham gia & `merchant_budget_cap` / `current_spent_amount` của quán.
   - Nâng cấp `CreateVoucherDto` & `CreateVoucherUseCase` hỗ trợ `campaign_id`, `voucher_category`, `distribution_type`, `max_claims_per_user`, `rules[]` (`RuleType`, `operator`, `rule_payload`, `error_message`).
   - Nâng cấp `ReserveVouchersUseCase`, `CommitVoucherReservationUseCase`, `ReleaseVoucherReservationUseCase`:
     - Idempotent (bỏ qua nếu đã `COMMITTED` / `RELEASED`, chỉ xử lý các reservation `LOCKED`).
     - Cập nhật `current_spent_amount` cho cả chiến dịch `PLATFORM` / `PAYMENT` / `CO_FUNDED` (và tự động đánh dấu hoặc chặn khi chạm trần ngân sách).
     - Sửa `ClaimVoucherUseCase` & `PromotionRedisRepository` xử lý đúng `user_voucher_id` khi reserve/commit/release; dùng Redis `SET EX` hợp lý cho TTL reservation và cleanup khi hết hạn (`expireStaleReservations` cron/on-demand sweep khi đếm khóa).
5. **Tích hợp vào Luồng Đơn Hàng (`CreateOrderUseCase`, `UpdateOrderStatusUseCase`, `Order`)**:
   - Mở rộng `CreateOrderDto` nhận `voucher_ids?: string[]`, `voucher_codes?: string[]`, giữ backward compatibility cho `voucher_id` / `voucher_code`.
   - Trong `CreateOrderUseCase`:
     - Đánh giá toàn bộ voucher được chọn cùng `items`, `delivery_lat`, `delivery_lng`, `payment_method`, `points_to_use`.
     - Tính `food_discount`, `shipping_discount`, `voucher_discount`, `platform_voucher_discount`, `merchant_voucher_discount`, `partner_voucher_discount`, `applied_vouchers`, `total_amount`.
     - Gọi `ReserveVouchersUseCase` để khóa `RESERVED` trong 15 phút (nếu lỗi giữ chỗ -> ném `ConflictException` / `BadRequestException`, đồng thời hoàn điểm Loyalty nếu đã burn trước đó — hoặc burn Loyalty sau khi reserve voucher thành công!).
   - Trong `UpdateOrderStatusUseCase`:
     - Khi đơn `COD` chuyển sang `ACCEPTED` (nhà hàng nhận đơn): Tự động gọi `CommitVoucherReservationUseCase`.
     - Khi đơn chuyển sang `CANCELLED` từ `PENDING` (hoặc chưa nấu): Tự động gọi `ReleaseVoucherReservationUseCase` (chỉ nhả khi chưa `COMMITTED` hoặc do lỗi quán/tài xế khi Admin/dispute chỉ định `refund_voucher: true`).

### 4.2. `payment-service`: Đối Soát Tài Chính & Kích Hoạt Commit/Release (`backend/apps/payment-service/`)
1. **Mở rộng `ProcessPaymentDto` & `ProcessPaymentUseCase`**:
   - Nhận thêm thông tin tùy chọn từ order/checkout: `subtotal`, `deliveryFee`, `platformVoucherDiscount`, `merchantVoucherDiscount`, `partnerVoucherDiscount`, `shippingDiscount`, `pointsDiscount` (hoặc truy vấn nội bộ `order-service` `/orders/internal/:orderId` để lấy breakdown xác thực từ Server — tránh tin cậy client!).
   - Tính hạch toán chuẩn Double-Entry Ledger:
     - Quán nhận: `round(subtotal * 0.80) - merchantVoucherDiscount` (không bị trừ khi khách dùng mã Sàn!).
     - Tài khoản Marketing Expense (`SYS_EXPENSE_MARKETING_PROMOTION`): Ghi nhận phần tài trợ của Sàn (`platformVoucherDiscount`).
     - Thanh toán `WALLET` thành công -> gọi internal `POST /vouchers/internal/commit` sang `order-service` (best-effort kèm retry/log lỗi rõ ràng nếu mạng chập chờn).
2. **Gateway Webhook (`ProcessGatewayWebhookUseCase`)**:
   - Khi VNPay / MoMo webhook báo thành công (`00` / `resultCode === 0`) cho thanh toán đơn hàng: gọi `POST /vouchers/internal/commit` với `order_id`.
   - Khi webhook báo thất bại hoặc hết hạn thanh toán: gọi `POST /vouchers/internal/release` để nhả voucher ngay cho khách.
3. **Dispute / Fault-based Settlement (`dispute-refund.usecase.ts` / `admin-service`)**:
   - Khi Admin xử lý khiếu nại lỗi từ Quán/Tài xế -> hỗ trợ cờ `revertVoucher` gọi `POST /vouchers/internal/revert` hoàn lại voucher cho khách.

---

## 5. Kế Hoạch Triển Khai Frontend (`frontend/src/`)

### 5.1. Khách Hàng (Customer)
1. **Browser Device Fingerprint (`frontend/src/features/promotions/utils/device-fingerprint.ts`)**:
   - Sinh và lưu UUID/hash duy nhất cho từng trình duyệt (`localStorage`), loại bỏ hoàn toàn chuỗi cứng `'web_client_fp'` đang gây chạm giới hạn 5 lượt cho toàn bộ user web.
2. **Nâng cấp `VoucherSelectionDrawer` & `promotion-api.client.ts` & `checkout/page.tsx`**:
   - Gọi `GET /vouchers/available` + `GET /vouchers/wallet?status=AVAILABLE` + `POST /vouchers/recommend-best-combo` để hiển thị đầy đủ cả mã trong ví lẫn mã công khai hợp lệ của quán/sàn, chia 4 Accordion/Nhóm rõ ràng (`Freeship`, `Ưu đãi Quán`, `Ưu đãi Sàn`, `Thanh toán`).
   - Khi người dùng toggle bất kỳ mã nào hoặc nhập mã thủ công (`PROMO_CODE` / mã bất kỳ): gọi `POST /vouchers/evaluate-selection` để Server trả về danh sách voucher đang áp dụng thực tế và số tiền giảm chính xác (sửa triệt để lỗi rơi mất mã tự chọn).
   - Khi bấm Đặt Hàng (`handlePlaceOrder`): Gửi `voucher_ids` + `voucher_codes` lên `POST /orders`, sử dụng `createdOrder.total_amount` trả về từ Server để tạo thanh toán `payment-service` (đảm bảo đồng bộ tuyệt đối giữa Order và Payment).
   - Hiển thị chi tiết breakdown giảm giá (Mã Quán, Mã Sàn, Freeship, Điểm Loyalty) trên trang Checkout và trang chi tiết đơn `/orders/[id]`.
3. **Banner Voucher trên Trang Chi Tiết Quán (`/restaurants/[id]`)**:
   - Thêm component `RestaurantVoucherStrip` hiển thị các voucher công khai/collectible của nhà hàng ngay dưới header quán, cho phép khách bấm "Lưu mã" tức thì với hiệu ứng phản hồi mượt mà.
4. **Nâng cấp `/vouchers` (Kho Voucher)**:
   - Bổ sung bộ lọc theo loại (`Tất cả`, `Giảm món`, `Freeship`, `Quán`, `Thanh toán`), hiển thị trạng thái `RESERVED` (đang giữ chỗ chờ thanh toán), tiến độ % đã lưu, khung giờ vàng và điều kiện tóm tắt.

### 5.2. Đối Tác Nhà Hàng (Merchant Portal: `/partner/promotions`)
- Tạo trang `/partner/promotions` (và nút điều hướng từ `/partner/restaurant`):
  - **Tab 1 - Voucher của Quán**: Bảng danh sách voucher (`GET /vouchers/manage`), nút Bật/Tắt nhanh, Sửa, Xoá mềm, Modal Tạo/Sửa voucher cho quán (chọn loại giảm `%` hoặc tiền mặt, trần giảm, đơn tối thiểu, khung giờ vàng, số lượng, lượt/khách, rule điều kiện).
  - **Tab 2 - Chiến dịch Đồng Tài Trợ (Co-Funded)**: Danh sách chiến dịch từ Sàn (`GET /vouchers/campaigns/available-for-partner`), hiển thị tỷ lệ chia sẻ (vd: Sàn 70% - Quán 30%), tiến độ `merchant_budget_cap` đã dùng, và Modal đăng ký tham gia với trần ngân sách bảo vệ quán.

### 5.3. Quản Trị Viên (Admin Portal: `/admin/promotions`)
- Thêm mục **Khuyến mãi & Voucher** vào `ADMIN_NAV` trong `frontend/src/app/(admin)/admin/layout.tsx`.
- Xây dựng `/admin/promotions`:
  - **Quản lý Chiến dịch (Campaigns)**: Bảng danh sách chiến dịch, progress bar ngân sách, Modal tạo Campaign mới (`PLATFORM`, `CO_FUNDED`, `PAYMENT_PARTNER` + tỷ lệ chia sẻ), Panel chi tiết **Burn-Rate Monitoring** (auto-refresh 10s, VND/phút, dự báo phút còn lại), và **Emergency Kill Switch Dialog** (yêu cầu nhập `CONFIRM_KILL` để ngắt mạch tức thời).
  - **Quản lý Voucher Toàn Sàn**: Bảng danh sách toàn bộ voucher, lọc theo nguồn tài trợ / chiến dịch / trạng thái, Modal Tạo/Sửa Voucher kèm **Rule Builder UI** trực quan (thêm/xóa rule `USER_SEGMENT`, `PAYMENT_METHOD`, `MENU_CATEGORY`, `GEO_FENCE` + thông báo lỗi tùy chỉnh).

---

## 6. Kịch Bản Kiểm Thử 3 Nhánh (Vitest Test Suite)

### 6.1. Backend Tests
- File chính:
  - `backend/apps/order-service/src/modules/orders/tests/enterprise-voucher-engine.spec.ts` (mở rộng toàn diện)
  - `backend/apps/order-service/src/modules/orders/tests/create-order-voucher.spec.ts` (mới - test tích hợp `CreateOrderUseCase` & `UpdateOrderStatusUseCase`)
  - `backend/apps/payment-service/src/modules/ledger/tests/voucher-settlement.spec.ts` (mới - test phân bổ Sổ cái kép theo nguồn tài trợ & webhook commit/release)
- **Nhánh 1 - Happy Path**:
  - `HP-01`: `CreateOrderUseCase` áp dụng combo 4 tầng + Loyalty Points theo đúng thứ tự `Merchant -> Platform -> Payment -> Loyalty -> FreeShip`, lưu đúng breakdown vào `InflightOrderData` và khóa `RESERVED` 15 phút.
  - `HP-02`: Rule Engine đánh giá thành công `FIRST_ORDER` (khi `orderCount === 0`), `LOYALTY_TIER`, `MENU_CATEGORY`, `GEO_FENCE` (trong bán kính), và `PAYMENT_METHOD`.
  - `HP-03`: `CommitVoucherReservationUseCase` thực thi idempotent khi nhận tín hiệu thanh toán thành công, cập nhật `used_quantity`, `current_spent_amount` (cả `PLATFORM` và `CO_FUNDED`), `merchant_budget_cap` và trạng thái ví `USED`.
  - `HP-04`: `UpdateOrderStatusUseCase` tự động commit khi đơn COD được `ACCEPTED`, và tự động release trả voucher về `AVAILABLE` khi hủy đơn `PENDING`.
  - `HP-05`: `ProcessPaymentUseCase` hạch toán đúng Sổ cái kép: quán giữ đủ 80% subtotal khi dùng mã Sàn, bị khấu trừ đúng phần mã Quán/Co-funded.
- **Nhánh 2 - Edge Cases**:
  - `EC-01`: Giảm giá phần trăm vượt `max_discount_amount` hoặc tổng giảm vượt `subtotal` -> clamp chuẩn về `max_discount_amount` và sàn `0 VND` (không âm tiền đơn).
  - `EC-02`: `EvaluateSelection` khi khách tự chọn mã có chiết khấu thấp hơn Best Combo -> giữ đúng mã khách chọn và tính tiền chính xác, không bị ghi đè.
  - `EC-03`: Gọi `Commit` hoặc `Release` 2 lần liên tiếp (webhook retry) -> Idempotent, không trừ `used_quantity` hoặc hoàn ví 2 lần.
  - `EC-04`: Co-funded chia tỷ lệ lẻ (33.33% / 66.67%) -> làm tròn VND khớp tổng `discount_amount` không lệch 1 đồng.
  - `EC-05`: Race condition khi claim voucher cuối cùng qua Redis Lua Script và khi `merchant_budget_cap` chạm trần đúng đơn hiện tại.
- **Nhánh 3 - Error / Rejection Flow**:
  - `ERR-01`: Xung đột cùng nhóm (`VOUCHER_CATEGORY_CONFLICT`) khi cố tình gửi 2 mã cùng category lên `CreateOrderUseCase` hoặc `ReserveVouchersUseCase`.
  - `ERR-02`: Chiến dịch bị `emergency_killed = true` hoặc vượt `total_budget_amount` / `merchant_budget_cap` -> từ chối áp dụng và báo lý do rõ ràng.
  - `ERR-03`: Vi phạm Rule Engine (`FIRST_ORDER` với khách đã có đơn, sai `PAYMENT_METHOD`, ngoài `GEO_FENCE`, không có món thuộc `MENU_CATEGORY`, vượt `max_usage_per_user`) -> từ chối kèm thông báo lỗi tường minh.
  - `ERR-04`: Khách hủy đơn khi đơn đã ở trạng thái `COOKING`/`DELIVERING` -> từ chối hủy hoặc không hoàn trả voucher.
  - `ERR-05`: `RESTAURANT_OWNER` cố tạo/sửa/xoá voucher của nhà hàng khác -> ném `ForbiddenException`.

### 6.2. Frontend Tests
- File: `frontend/src/features/promotions/tests/voucher-checkout.test.ts` (cập nhật & mở rộng):
  - **Happy Path**: Chọn thủ công 1 voucher không thuộc Best Combo vẫn giữ nguyên lựa chọn khi bấm xác nhận; nhập mã thủ công tự động áp dụng và gọi `evaluate-selection`; tạo device fingerprint duy nhất không hardcode `'web_client_fp'`.
  - **Edge Cases**: Thay đổi phương thức thanh toán ở Checkout tự động đánh giá lại các voucher `PAYMENT_METHOD` không còn tương thích; giỏ hàng trống hoặc chưa đạt `min_order_amount` hiển thị rõ số tiền cần mua thêm.
  - **Error Flow**: API trả lỗi 400/403/409 khi claim hoặc áp mã hiển thị lỗi tường minh (không nuốt lỗi).

---

## 7. Cổng Kiểm Soát Chất Lượng & Đồng Bộ Tài Liệu (Local CI Gate & Docs Sync)

1. Sau khi triển khai code và test, bắt buộc chạy vượt qua 100% Local CI Gate:
   - `npm run lint` (Backend `oxlint` & Frontend `eslint`: 0 warnings/errors)
   - `npx tsc --noEmit` (0 errors)
   - `npm test` (100% pass toàn bộ unit tests Vitest)
   - `npm run build` (Biên dịch thành công cả Backend & Frontend)
2. Cập nhật đồng bộ tài liệu chính thức sau nghiệm thu (`documentation-policy`):
   - `docs/engineering/services/order-service.md` (cập nhật toàn bộ API Voucher/Campaign mới, Order voucher breakdown schema, Rule Engine).
   - `docs/engineering/services/payment-service.md` (cập nhật hạch toán voucher theo nguồn tài trợ & webhook commit/release).
   - `docs/business/ordering/`, `docs/business/restaurant/`, `docs/business/customer-support/` (tài liệu hóa luồng 3 tác nhân).
   - Cập nhật trạng thái plan trong `docs/plans/README.md` sang `[COMPLETED]`.
