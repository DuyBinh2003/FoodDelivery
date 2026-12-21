# Tra cứu và xử lý công việc vận hành

[Hành trình đơn hàng](../overview.md) · [Tra theo vai trò](../README.md)

Quản trị viên dùng báo cáo để khoanh vùng, sau đó tra đúng tài khoản, quán, đơn hoặc giao dịch trước khi kết luận.

| Tình huống | Cách xử lý | Kết quả cần xác định |
| --- | --- | --- |
| Số đơn thay đổi | So sánh báo cáo theo kỳ, tra danh sách đơn và lọc theo trạng thái. | Quán và [bước xử lý](../ordering/order-lifecycle.md) liên quan. |
| Đối tác chờ xét duyệt | Đối chiếu người nộp, loại hồ sơ và thông tin đăng ký. Ghi nhận quyết định duyệt hoặc từ chối. | [Kết quả hồ sơ và khả năng hoạt động](../account/partners.md). |
| Khách báo sai phí | Kiểm tra thời điểm đặt, mức phí và [ưu đãi](../promotions/vouchers.md). | Mức phí áp dụng khi [xác nhận đơn](../ordering/checkout.md). |
| Tài xế báo thiếu tiền | Tra chuyến, trạng thái giao và khoản đã thu. | Phân biệt [tiền thu hộ](../payment/README.md) và [thu nhập chuyến](../payment/withdrawals.md). |
| Đối tác hỏi về tiền rút | Tra yêu cầu rút và mã giao dịch chuyển tiền. | [Khoản đang giữ, đã chuyển hoặc đã trả lại](../payment/withdrawals.md). |
| Khách phản ánh giao sai | Tra đơn và bằng chứng bàn giao. | Thông tin để [xử lý khiếu nại](../customer-support/README.md). |

**Ví dụ nghiệm thu.** Chủ quán đã được duyệt nhưng chưa thấy quán. Vận hành phải tìm được hồ sơ đã duyệt và kiểm tra tiếp việc kích hoạt trước khi kết luận quán có thể bán hàng.

## Dành cho dev

[Admin Service](../../engineering/services/admin-service.md) · [Cổng quản trị](../../engineering/flows/admin/admin-portal.md) · [Tra cứu và xét duyệt](../../../backend/apps/admin-service/src/modules/admin/admin.controller.ts) · [Test báo cáo và ví](../../../backend/apps/admin-service/src/modules/admin/tests/admin-analytics-and-wallet.spec.ts) · [Test cấu hình](../../../backend/apps/admin-service/src/modules/admin/tests/admin-system-configs.spec.ts)
