# Payment Service

[Thanh toán](../../business/payment/README.md) · [Thu nhập và rút tiền](../../business/payment/withdrawals.md) · [Danh mục dịch vụ](README.md)

Payment Service ở cổng **4007** quản lý yêu cầu thanh toán, tài khoản ví, sổ cái và yêu cầu rút. Khi tra một đơn, tách kết quả [tạo đơn](order-service.md), bằng chứng thu tiền và bút toán. Một thao tác ghi thành công ở một nơi chưa đủ chứng minh các bước sau đã xong.

## Kiểm tra theo phương thức

| Điểm vào | Hành vi quan sát được trong code | Kiểm chứng |
| --- | --- | --- |
| [Checkout](../../../frontend/src/app/checkout/page.tsx) chọn COD | [ProcessPaymentUseCase](../../../backend/apps/payment-service/src/modules/ledger/usecases/process-payment.usecase.ts) ghi `PENDING_COD` với hạn 24 giờ, chưa ghi sổ. [Hoàn tất chuyến](../../../backend/apps/order-service/src/modules/orders/usecases/update-driver-trip-status.usecase.ts) không xác nhận thu đủ tiền. [Quán nhận đơn](../../../backend/apps/order-service/src/modules/orders/usecases/update-order-status.usecase.ts) có thể chốt mã COD riêng. | [Test khởi tạo thanh toán](../../../backend/apps/payment-service/src/modules/ledger/tests/process-payment.spec.ts) |
| Thanh toán ví | Cùng use case tra `idempotencyKey` trước khi xử lý, trả về intent cũ nếu trùng. Tính tiền dựa trên dữ liệu đơn nội bộ, dùng trường từ yêu cầu khi thiếu dữ liệu. Ghi sổ, thử chốt voucher, lưu `SUCCEEDED`. Lỗi gọi chốt mã có thể chỉ được ghi log. | [Test phân bổ tiền voucher](../../../backend/apps/payment-service/src/modules/ledger/tests/voucher-settlement.spec.ts) |
| [Nạp ví](../../../frontend/src/features/payment/components/quick-topup-modal.tsx) hoặc trả đơn qua VNPay, MoMo | [Gateway](../../../backend/apps/payment-service/src/modules/ledger/payment-gateway.controller.ts) tạo URL. [Webhook](../../../backend/apps/payment-service/src/modules/ledger/usecases/process-gateway-webhook.usecase.ts) kiểm tra chữ ký, chống xử lý lại giao dịch thành công. Nhánh ví gọi [TopupWalletUseCase](../../../backend/apps/payment-service/src/modules/ledger/usecases/topup-wallet.usecase.ts). Nhánh đơn thử chốt mã khi thành công hoặc nhả mã khi thất bại nếu xác định được đơn. | [Test webhook](../../../backend/apps/payment-service/src/modules/ledger/tests/payment-gateway-webhook.spec.ts) · [Test giao diện](../../../frontend/src/features/payment/tests/online-payment-gateway-ui.test.ts) |

[Trang quay về](../../../frontend/src/app/payment/return/page.tsx) đọc kết quả điều hướng. Khi đối chiếu tiền qua cổng, tra thêm mã tham chiếu và nhánh webhook. Nhánh chốt voucher theo đơn trong webhook không tự tạo bản ghi `t_payment_intent` như `POST /payment/process`.

## Rút tiền đối tác

[WithdrawModal](../../../frontend/src/features/payment/components/WithdrawModal.tsx) gửi yêu cầu, [trang chi trả](../../../frontend/src/app/%28admin%29/admin/payouts/page.tsx) dùng cho vận hành. [Withdrawal use cases](../../../backend/apps/payment-service/src/modules/ledger/usecases/withdrawal.usecase.ts) cập nhật `t_withdrawal_request` và số dư bằng transaction.

```mermaid
flowchart TD
  A[Yêu cầu rút] --> B{Từ 50.000đ và đủ khả dụng?}
  B -->|Không| X[Từ chối yêu cầu]
  B -->|Có| C[PENDING · chuyển khả dụng sang số dư giữ]
  C --> D{Kết quả xử lý}
  D -->|Duyệt| E[COMPLETED · giảm khoản giữ và ghi sổ]
  D -->|Từ chối| F[REJECTED · trả khoản giữ về khả dụng]
```

Cả hai thao tác xử lý nhận `PENDING` hoặc `PROCESSING`. Xử lý lại sau khi kết thúc trả 409. Duyệt lưu `bank_transaction_ref` do bên gọi cung cấp. Đối chiếu mã này với giao dịch ngân hàng khi xác minh chuyển tiền. Xem [test giữ và giải phóng số dư](../../../backend/apps/payment-service/src/modules/ledger/tests/withdrawal-two-phase-lock.spec.ts) và [test client](../../../frontend/src/features/payment/tests/withdrawal.test.ts).

## Dữ liệu và bút toán

[Entity trong schema_payment](../../../backend/apps/payment-service/src/modules/ledger/entities/) gồm tài khoản `m_wallet_account`, số dư `m_wallet_balance` với `available_balance` và `locked_balance`, giao dịch `t_ledger_transaction`, dòng sổ `t_ledger_entry`, yêu cầu `t_payment_intent`, khóa `t_idempotency_key`, yêu cầu rút `t_withdrawal_request` và `t_outbox`.

- [Sổ cái](../../../backend/apps/payment-service/src/modules/ledger/tests/ledger-engine.spec.ts) cân tổng DEBIT và CREDIT. DEBIT tăng tài sản hoặc chi phí, CREDIT tăng nợ phải trả, vốn hoặc doanh thu.
- Nhánh ví tính phần cơ sở của quán bằng `round(subtotal × 0.8)`. Khi có trợ giá hoặc mã quán, trừ mã quán và chặn dưới ở 0. Trường hợp còn lại giới hạn theo tổng đơn. Chi phí marketing gồm phần sàn, đối tác và điểm. Phần sàn nhận được tính từ tổng thanh toán cộng trợ giá, trừ phần quán.
- [Phí chuyến](../../../backend/apps/payment-service/src/modules/ledger/usecases/settle-trip-commission.usecase.ts) dùng khóa `TRIP-COMMISSION-{orderId}`, ghi DEBIT ví tài xế và CREDIT doanh thu hoa hồng sàn. Đây là khoản thu phí. Tra [cách tính thu nhập hiển thị](../flows/driver/driver-portal.md) và [test phí chuyến](../../../backend/apps/payment-service/src/modules/ledger/tests/trip-commission-settlement.spec.ts) khi đối chiếu.
- [Đọc ví](../../../backend/apps/payment-service/src/modules/ledger/usecases/get-wallet-balance.usecase.ts) trả tối đa 20 bút toán gần đây và cờ `isDriverInactive` khi ví tài xế âm. Cờ này tự nó không thay đổi trạng thái online trong User.

## API tại service

Các controller dưới đây không khai báo `@UseGuards` cục bộ. Kiểm tra thêm [định tuyến](../../../gateway/conf.d/routes.conf) và cấu hình ứng dụng khi đánh giá đường vào thực tế. Mã phản hồi là mã HTTP của handler, kết quả nghiệp vụ qua cổng còn phụ thuộc nội dung phản hồi.

| Method | URL | Kiểm tra tại handler | Đầu vào | Đầu ra và HTTP |
| --- | --- | --- | --- | --- |
| POST | [/payment/process](../../../backend/apps/payment-service/src/modules/ledger/payment.controller.ts) | DTO | Đơn, khách, quán, tiền, phương thức, khóa | Intent, 201 |
| GET | `/payment/order/:orderId` | UUID | Đơn | Intent gần nhất cùng thông tin giao dịch hoặc rỗng, 200 |
| POST | `/payment/gateway/create-url` | DTO | Cổng, tiền, ví hoặc đơn, URL quay về | URL, QR và tham chiếu, 200 |
| GET, POST | `/payment/webhooks/vnpay` | Chữ ký IPN | Thông báo VNPay | Phản hồi cho cổng, 200 |
| POST | `/payment/webhooks/momo` | Chữ ký IPN | Thông báo MoMo | Phản hồi cho cổng, 200 |
| GET | `/payment/webhooks/vnpay-return` | Query | Kết quả từ cổng | Kết quả điều hướng, 200 |
| POST | `/payment/webhooks/simulate` | Môi trường | Dữ liệu thử | Kết quả mô phỏng, 200 hoặc 404 ở production |
| POST | [/wallets](../../../backend/apps/payment-service/src/modules/ledger/wallet.controller.ts), `/wallets/topup` | DTO | Thông tin tạo ví hoặc nạp tiền | Ví hoặc giao dịch, 201 |
| GET | `/wallets/:id`, `/wallets/owner/:ownerId` | Định danh | Ví hoặc chủ và loại chủ | Số dư và sao kê, 200 |
| POST | `/wallets/withdraw` | DTO và số dư | Ví, đối tác, tiền, tài khoản nhận | Yêu cầu, 201 hoặc 400, 404 |
| GET | `/wallets/withdrawals`, `/wallets/withdrawals/:id` | Bộ lọc hoặc ID | Phân trang, trạng thái hoặc mã yêu cầu | Danh sách hoặc chi tiết, 200 |
| PATCH | `/wallets/withdrawals/:id/approve`, `/wallets/withdrawals/:id/reject` | Trạng thái | Mã chuyển khoản hoặc lý do từ chối | Yêu cầu cập nhật, 200 hoặc 400, 404, 409 |
| POST, GET | [/ledger/transactions](../../../backend/apps/payment-service/src/modules/ledger/ledger.controller.ts), `/ledger/transactions/:code` | DTO hoặc mã | Bút toán hoặc mã giao dịch | Ghi sổ 201 hoặc tra cứu 200 |
| GET | [/internal/ledger/platform-summary](../../../backend/apps/payment-service/src/modules/ledger/ledger.internal.controller.ts) | Nội bộ | Phân trang | Tổng hợp ví sàn, 200 |
| POST | `/internal/ledger/settle-trip`, `/internal/ledger/dispute-refund` | Nội bộ | Dữ liệu chuyến hoặc khiếu nại | Kết quả phí hoặc hoàn tiền, 201 |
