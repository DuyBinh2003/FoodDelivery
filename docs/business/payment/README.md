# Theo dõi tiền của một đơn

[Hành trình đơn hàng](../overview.md) · [Tra theo vai trò](../README.md)

Ba câu hỏi thường dễ nhầm với nhau.

| Câu hỏi | Nội dung tra cứu |
| --- | --- |
| Khách đồng ý trả bao nhiêu? | [Tổng tiền lúc xác nhận đơn](../ordering/checkout.md), gồm các khoản giảm và phí giao. |
| Khách đã trả chưa? | Phương thức thanh toán và kết quả thu tiền của đơn. Có mã đơn chưa đủ để khẳng định đã thu tiền. |
| Các bên được nhận bao nhiêu? | Quyết toán cho nhà hàng, tài xế và nền tảng. |

Nếu khách báo đã trả nhưng đơn bị hủy, kiểm tra riêng [kết quả hủy và hoàn tiền](../ordering/cancellation.md).

## Khi nào quán nhận đơn?

Với tiền mặt, đơn đặt thành công chuyển ngay cho quán và vẫn chờ thu khi giao. Với ví, MoMo hoặc VNPay, chỉ khách thấy đơn chờ thanh toán. Quán nhận đơn sau khi hệ thống xác minh đã thu đủ. Mở hoặc đóng cửa sổ thanh toán chưa xác định được kết quả.

Giá, mã và điểm được giữ **15 phút từ lúc tạo đơn**. Nếu đã xác nhận giao dịch thất bại, khách được thử lại cùng phương thức trên đơn đó trong thời gian còn lại. Ví dụ, mở lại đơn ở phút 12 thì còn 3 phút. Muốn đổi phương thức, xem [cách giữ giỏ và xác nhận lại](../ordering/checkout.md).

| Tình huống | Cách xử lý |
| --- | --- |
| Hết hạn và đã xác nhận chưa thu tiền | Hủy đơn, trả điểm và nhả mã. |
| Hết hạn nhưng chưa rõ đã thu tiền hay chưa | Chuyển vận hành đối soát ngay, đồng thời tiếp tục kiểm tra tự động. Giữ ưu đãi và chặn đặt trùng. Khách vẫn đặt được giỏ khác. |
| Trả đúng hạn, cổng báo trễ trong 5 phút tiếp theo | Kiểm tra lại quán và món. Nếu còn phục vụ được thì chuyển đơn theo giá đã chốt. |
| Đã qua phút 20 mới xác minh được khách trả đúng hạn | Vận hành hỏi khách trước. Nếu khách đồng ý, kiểm tra lại quán và món rồi mới chuyển. Nếu khách từ chối hoặc không trả lời trong 10 phút từ lần liên hệ đầu tiên được ghi nhận, hủy và xử lý hoàn tiền. |
| Trả quá hạn, quán không thể phục vụ hoặc đơn đã hủy mới phát hiện đã thu | Không chuyển quán. Hủy nếu đơn còn mở và xử lý hoàn tiền. |

Dùng thời điểm trả tiền do cổng xác nhận để xét đúng hạn. Khi hủy, trả điểm và nhả mã đúng một lần. Với khoản đã thu, vận hành ghi nhận khoản cần hoàn về nguồn thanh toán ban đầu. Chỉ báo khách đã hoàn sau khi xác minh và ghi mã giao dịch hoàn. Lưu người xử lý, thời gian và phản hồi của khách khi đối soát.

## Khi một đơn có nhiều lần thanh toán

Vận hành đối chiếu từng lần thử trên cổng chính thức. Bằng chứng thu tiền gồm mã tham chiếu của lần thử, mã giao dịch thu, số tiền và giờ trả theo cổng. Ảnh chụp do khách gửi giúp tìm giao dịch. Nếu cổng chưa tìm thấy giao dịch, lần thử vẫn chờ đối soát.

| Bằng chứng đã xác minh | Xử lý |
| --- | --- |
| Một lần thu đúng số tiền và đúng hạn, lần khác chưa rõ | Có thể chuyển quán và chốt ưu đãi một lần theo điều kiện thời gian và khả năng phục vụ. Tiếp tục tra lần còn lại. |
| Đơn đã chuyển quán, phát hiện khoản thu thêm | Giữ đơn và ưu đãi. Hoàn toàn bộ khoản thu thêm về nguồn ban đầu. Mỗi mã giao dịch thu thừa chỉ có một yêu cầu hoàn. |
| Đơn hết hạn, mọi lần thử đã kết thúc, không có khoản thu đúng số tiền | Hủy đơn, trả điểm và nhả mã. Hoàn toàn bộ từng khoản thu sai. Nếu còn một lần chưa rõ, giữ đơn chờ. |

Hệ thống tra lúc hết hạn ở phút 15 và mỗi phút đến hết phút 20. Sau đó tra mỗi 5 phút đến hết giờ đầu tính từ khi tạo đơn, rồi mỗi 30 phút khi ca còn mở. Admin có thể yêu cầu kiểm tra ngay. Các yêu cầu đồng thời dùng chung lượt tra. Nếu cổng yêu cầu đợi lâu hơn, áp dụng thời gian đợi của cổng. Chỉ tự chuyển quán khi đã kiểm tra đủ điều kiện chậm nhất ở phút 20.

### Bàn giao và liên hệ khách

Mỗi ca có một Admin phụ trách. Khi bàn giao, lưu người tiếp nhận, thời gian và lý do. Hạn chờ khách là 10 phút từ lần liên hệ thực tế đầu tiên được ghi nhận, kể cả cuộc gọi không bắt máy. Ghi giờ, kênh và kết quả liên hệ. Nhận ca, bàn giao hoặc nhắn thêm đều giữ nguyên hạn.

Ghi riêng giờ khách phản hồi và giờ Admin nhập. Nếu phản hồi đúng hạn và đơn còn mở, kiểm tra lại quán và món trước khi chuyển. Nếu đơn đã hủy, giữ kết quả hủy, tiếp tục hoàn tiền và báo khách. Khi bằng chứng thay đổi trong lúc Admin thao tác, chặn quyết định cũ, chỉ rõ thay đổi và giữ nội dung đang soạn.

### Hoàn tiền và đính chính

Trước khi thao tác trên cổng, ghi nhận đã bắt đầu xử lý yêu cầu hoàn. Khi mất kết nối, Admin tiếp quản phải tra cứu giao dịch gốc và tham chiếu hoàn trên cổng. Đã hoàn thì lưu mã giao dịch hoàn và báo khách. Chưa rõ thì tiếp tục chờ. Chỉ thử lại trên cùng yêu cầu khi cổng xác nhận lần trước đã kết thúc mà chưa chuyển tiền.

Admin phụ trách được đính chính bằng chứng. Lưu bản gốc, lý do, người sửa và giờ sửa. Nếu không còn bằng chứng hợp lệ, đưa ca về chờ đối soát. Nếu đã giao cho quán hoặc đã hoàn tiền, ghi nhận sự cố để vận hành xử lý hậu quả.

## Thu tiền mặt khi giao hàng (COD)

1. Tài xế đối chiếu tổng phải trả trên đơn với người nhận khi bàn giao.
2. Khi thu đủ, tài xế xác nhận đã thu, sau đó mới [hoàn tất chuyến](../delivery/README.md).
3. Nếu thu thiếu hoặc chưa thu được, giữ đơn chưa hoàn tất và báo [vận hành](../administration/README.md).

Ví dụ, đơn cần thu 100.000đ nhưng khách mới trả 90.000đ. Tài xế chưa thể xác nhận thu đủ. Khoản thu hộ cũng cần được đối chiếu riêng với [thu nhập chuyến và tiền rút](withdrawals.md).

## Dành cho dev

[Phiên đặt và bàn giao](../../../backend/apps/order-service/src/modules/orders/usecases/checkout-session.usecase.ts) · [Thu tiền](../../../backend/apps/payment-service/src/modules/ledger/usecases/checkout-payment.usecase.ts) · [Test giao dịch](../../../backend/apps/payment-service/src/modules/ledger/tests/checkout-payment.e2e-spec.ts)

[Payment Service](../../engineering/services/payment-service.md) · [Xử lý thanh toán](../../../backend/apps/payment-service/src/modules/ledger/payment.controller.ts) · [Test thanh toán](../../../backend/apps/payment-service/src/modules/ledger/tests/process-payment.spec.ts) · [Test sổ cái](../../../backend/apps/payment-service/src/modules/ledger/tests/ledger-engine.spec.ts)
