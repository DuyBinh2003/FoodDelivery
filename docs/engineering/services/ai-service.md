# Trợ lý tìm món

[Nghiệp vụ](../../business/ai-assistant/README.md) · [Danh mục service](README.md)

| Khi cần kiểm tra | Đọc code | Đối chiếu |
| --- | --- | --- |
| Tiếp nhận câu hỏi và phản hồi | [Chat controller](../../../backend/apps/ai-service/src/modules/chat/chat.controller.ts) | [Chat service](../../../backend/apps/ai-service/src/modules/chat/services/chat.service.ts) · [Test](../../../backend/apps/ai-service/src/modules/chat/tests/chat.service.spec.ts) |
| Dữ liệu tra cứu | [Knowledge controller](../../../backend/apps/ai-service/src/modules/knowledge/knowledge.controller.ts) | [Module](../../../backend/apps/ai-service/src/modules/knowledge/knowledge.module.ts) |
| Xử lý bằng Python | [FastAPI](../../../ai-python/main.py) | [Cấu hình Python](../../../ai-python/README.md) |
| Hiển thị câu trả lời | [Client](../../../frontend/src/features/ai-chat/api/chatApi.ts) | [Test client](../../../frontend/src/features/ai-chat/tests/chatApi.spec.ts) · [Phạm vi runner](../testing/README.md) |

Khi đổi luồng trả lời, đối chiếu định tuyến và thời hạn chờ tại [gateway](../../../gateway/conf.d/routes.conf) với hai phía ứng dụng.
