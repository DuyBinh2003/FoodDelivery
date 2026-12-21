# Payment Service (Core Payment & Ledger System)

[Tra cứu nghiệp vụ](../../business/payment/README.md) · [Danh mục dịch vụ](README.md)

Payment Service là dịch vụ cốt lõi quản lý dòng tiền, số dư ví người dùng (Customer), đối tác (Driver, Restaurant), và doanh thu nền tảng (Platform). Hệ thống hoạt động theo nguyên tắc kế toán kép (**Double-Entry Bookkeeping**) và **Append-Only Ledger**.

## 1. Cấu trúc Database (`schema_payment`)
- **`m_wallet_account`**: Danh mục tài khoản ví (Master) phân loại theo `ASSET`, `LIABILITY`, `EQUITY`, `REVENUE`, `EXPENSE`.
- **`m_wallet_balance`**: Bảng snapshot số dư khả dụng (`available_balance`), số dư đóng băng (`locked_balance`) với `version` để kiểm soát concurrency.
- **`t_ledger_transaction`**: Nhật ký giao dịch sổ cái (Journal Header) chứa mã giao dịch, tham chiếu (`reference_type`, `reference_id`), và `idempotency_key`.
- **`t_ledger_entry`**: Dòng bút toán chi tiết (Append-Only Lines). Mỗi dòng ghi nhận `DEBIT` hoặc `CREDIT` với số dư sau giao dịch (`balance_after`).
- **`t_payment_intent`**: Ý định thanh toán cho đơn hàng (State machine quản lý trạng thái thanh toán).
- **`t_idempotency_key`**: Bảng lưu trữ và quản lý tính lũy đẳng chống duplicate charges.
- **`t_outbox`**: Transactional Outbox đảm bảo tính nhất quán giữa cơ sở dữ liệu và hàng đợi tin nhắn SNS/SQS.

## 2. Nguyên tắc Kế toán kép & Dòng tiền
- **Ràng buộc bất biến**: Mỗi giao dịch phải có ít nhất 2 bút toán và `Total DEBIT == Total CREDIT`.
- **Phương trình kế toán**:
  - `ASSET` / `EXPENSE`: DEBIT làm tăng số dư (+), CREDIT làm giảm số dư (-).
  - `LIABILITY` / `EQUITY` / `REVENUE`: CREDIT làm tăng số dư (+), DEBIT làm giảm số dư (-).
- **Chính sách Số dư âm (Negative Balance)**:
  - **Khách hàng (Customer)**: Tuyệt đối không được phép âm ví (`available_balance >= 0`). Nếu không đủ tiền hệ thống lập tức ném ngoại lệ `BadRequestException`.
  - **Tài xế (Driver)**: Đối với các đơn COD (tiền mặt), tài xế được phép âm ví ký quỹ tạm thời. Khi `available_balance < 0`, hệ thống gắn cờ cảnh báo `isDriverInactive = true` và chuyển tài xế sang trạng thái `INACTIVE` (không nhận thêm cuốc xe mới) cho đến khi nạp tiền bổ sung vào ví (Top-up).

## 3. API Endpoints

### 1. Khởi tạo Ví (`POST /wallets`)
- **Mô tả**: Tạo tài khoản ví mới cho khách hàng, tài xế hoặc nhà hàng.
- **Body**:
  - `ownerId`: UUID của chủ sở hữu
  - `ownerType`: `CUSTOMER` | `DRIVER` | `RESTAURANT` | `PLATFORM`
  - `accountCategory`: `ASSET` | `LIABILITY` | `EQUITY` | `REVENUE` | `EXPENSE`
  - `accountCode`: Mã định danh tài khoản duy nhất (VD: `WALLET_CUSTOMER_UUID`)
  - `currency`: Mặc định `VND`

### 2. Xem Số dư & Sao kê gần nhất (`GET /wallets/:id`)
- **Mô tả**: Tra cứu số dư khả dụng, số dư đóng băng và 20 bút toán gần nhất của ví.
- **Trả về**:
  - `wallet`: Thông tin tài khoản
  - `balance`: Số dư chi tiết
  - `recentEntries`: Danh sách các dòng bút toán
  - `isDriverInactive`: Boolean (chỉ định tài xế bị tạm khóa do âm ví)

### 3. Nạp tiền vào Ví (`POST /wallets/topup`)
- **Mô tả**: Nạp tiền vào ví trả trước của khách hoặc ví ký quỹ của tài xế.
- **Bút toán tự động**:
  - DEBIT `SYS_ASSET_GATEWAY_*` (Tài sản tiền mặt/ngân hàng của nền tảng tăng)
  - CREDIT `m_wallet_account` người nhận (Nợ phải trả của nền tảng tăng)
- **Body**:
  - `walletAccountId`: UUID của ví nhận tiền
  - `amount`: Số tiền nạp (VND)
  - `paymentMethod`: `VNPAY` | `MOMO` | `STRIPE` | `MOCK`
  - `referenceId`: Mã giao dịch nạp tiền
  - `idempotencyKey`: UUIDv4 chống nạp trùng lặp

### 5. Cổng Thanh toán & Webhook An toàn (`/payment/webhooks/*`)
- **Tích hợp cổng**: VNPay (HMAC-SHA512) và MoMo (HMAC-SHA256).
- **Cơ chế xác thực chữ ký (Constant-Time)**: Sử dụng `crypto.timingSafeEqual` để triệt tiêu hoàn toàn lỗ hổng Side-Channel Timing Attack.
- **Môi trường Production**: Endpoint `/payment/webhooks/simulate` bị vô hiệu hóa hoàn toàn trên môi trường production và bị Nginx API Gateway chặn 403.
- **Fail-Fast Secrets**: Bắt buộc cung cấp `VNPAY_HASH_SECRET` và `MOMO_SECRET_KEY`, nghiêm cấm fallback về khóa sandbox trong production.
  - `idempotencyKey`: Khóa lũy đẳng
  - `entries`: Mảng các bút toán (`walletAccountId`, `entryType`, `amount`)
- **Validation**: Tự động chặn nếu `sum(DEBIT) != sum(CREDIT)` hoặc amount <= 0.

### 5. Tạo Link Thanh Toán & QR Pay Cổng Trực Tuyến (`POST /payment/gateway/create-url`)
- **Mô tả**: Sinh URL thanh toán có chữ ký HMAC (SHA-512 cho VNPay, SHA-256 cho MoMo) kèm payload QR Pay.
- **Body**:
  - `amount`: Số tiền thanh toán/nạp ví (tối thiểu 1.000 VND)
  - `paymentMethod`: `VNPAY` | `MOMO`
  - `walletAccountId`: UUID của ví nạp tiền
  - `orderId`: (Tùy chọn) Mã đơn hàng nếu thanh toán đơn trực tiếp
  - `returnUrl`: URL chuyển hướng sau khi thanh toán
- **Trả về**:
  - `paymentUrl`: Đường dẫn chuyển hướng người dùng
  - `qrPayload`: Dữ liệu quét mã QR Pay
  - `transactionRef`: Mã tham chiếu giao dịch

### 6. Webhook IPN Listener (`POST /payment/webhooks/vnpay`, `POST /payment/webhooks/momo`)
- **Mô tả**: Tiếp nhận thông báo tức thời từ VNPay/MoMo, xác thực chữ ký HMAC chống giả mạo, kiểm tra tính lũy đẳng (Idempotency) qua `t_idempotency_key` và hạch toán số dư ví.
- **Cơ chế Idempotency**:
  - Khóa `idempotency_key` dạng `{GATEWAY}_{TXN_REF}`.
  - Nếu đã xử lý thành công, trả về ngay kết quả thành công cho Gateway mà không nạp trùng tiền.

### 7. Đối Soát Tài Chính Voucher Theo Nguồn Tài Trợ (`ProcessPaymentUseCase` & Webhook Lifecycle)
- **Truy xuất Breakdown Xác Thực**: Khi xử lý thanh toán đơn hàng (`WALLET`), `ProcessPaymentUseCase` đồng bộ snapshot từ `order-service` (`GET /internal/orders/:orderId`) để lấy `platform_voucher_discount`, `merchant_voucher_discount`, `partner_voucher_discount`, và `points_discount`.
- **Hạch toán Kế toán kép chuẩn**:
  - **Mã Sàn / Đối tác / Loyalty (`platform_voucher_discount + partner_voucher_discount + points_discount`)**: Ghi nhận `DEBIT` vào tài khoản `SYS_EXPENSE_MARKETING_PROMOTION` (`EXPENSE`). Nhà hàng vẫn nhận đủ **80% của `subtotal` gốc**, không bị khấu trừ oan.
  - **Mã Quán / Đồng tài trợ (`merchant_voucher_discount`)**: Khấu trừ trực tiếp vào phần chia của nhà hàng (`round(subtotal * 0.80) - merchant_voucher_discount`).
  - **Freeship**: Tài xế luôn nhận đủ 100% phí giao hàng (trừ 10% hoa hồng cuốc xe chuẩn tại `SettleTripCommissionUseCase`).
- **Two-Phase Commit / Release**:
  - Thanh toán `WALLET` hoặc Gateway Webhook (`VNPay` / `MoMo`) thành công: tự động gọi `POST /vouchers/internal/commit` sang `order-service`.
  - Gateway Webhook báo lỗi thanh toán: tự động gọi `POST /vouchers/internal/release` để hoàn lại voucher về ví khách hàng.
