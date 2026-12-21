# Trợ lý tìm món

[Nghiệp vụ](../../business/ai-assistant/README.md) · [Danh mục service](README.md)

| Khi cần kiểm tra | Đọc code | Đối chiếu |
| --- | --- | --- |
| Tiếp nhận câu hỏi và phản hồi | [Chat controller](../../../backend/apps/ai-service/src/modules/chat/chat.controller.ts) | [Chat service](../../../backend/apps/ai-service/src/modules/chat/services/chat.service.ts) · [Test](../../../backend/apps/ai-service/src/modules/chat/tests/chat.service.spec.ts) |
| Dữ liệu tra cứu | [Knowledge controller](../../../backend/apps/ai-service/src/modules/knowledge/knowledge.controller.ts) | [Module](../../../backend/apps/ai-service/src/modules/knowledge/knowledge.module.ts) |
| Xử lý bằng Python | [FastAPI](../../../ai-python/main.py) | [Cấu hình Python](../../../ai-python/README.md) |
| Hiển thị câu trả lời | [Client](../../../frontend/src/features/ai-chat/api/chatApi.ts) | [Test client](../../../frontend/src/features/ai-chat/tests/chatApi.spec.ts) · [Phạm vi runner](../testing/README.md) |

Khi đổi luồng trả lời, đối chiếu định tuyến và thời hạn chờ tại [gateway](../../../gateway/conf.d/routes.conf) với hai phía ứng dụng.

## Từ câu hỏi đến câu trả lời

[Widget](../../../frontend/src/features/ai-chat/components/ChatWidget.tsx) gửi yêu cầu qua NGINX tới AI Service (5001). [ChatService](../../../backend/apps/ai-service/src/modules/chat/services/chat.service.ts) kiểm tra hạn mức, mở hoặc lấy phiên của người dùng, lưu câu hỏi và đọc tối đa 20 tin nhắn gần nhất. [Client LangGraph](../../../backend/apps/ai-service/src/modules/chat/services/langgraph-client.service.ts) gọi Python (5002).

```mermaid
sequenceDiagram
    autonumber
    participant W as Web
    participant A as AI Service
    participant P as Python
    W->>A: POST /api/ai/chat
    A-->>W: session_init
    A->>P: POST /internal/rag/query
    P-->>A: Kết quả theo luồng
    A-->>W: status và chunk hoặc error
    opt Kết thúc vòng đọc và lưu được câu trả lời
      A-->>W: done kèm mã tin nhắn
    end
```

Khi kiểm tra lỗi, xem cả sự kiện `error` trong luồng. Nếu Python phát lỗi rồi kết thúc bình thường, ChatService vẫn có thể lưu câu trả lời thay thế và gửi `done`. [Giới hạn tin nhắn](../../../backend/apps/ai-service/src/modules/chat/services/rate-limit.service.ts) trả 429 khi vượt ngưỡng, bỏ qua bước đếm khi mất kết nối Redis.

## API qua gateway

Đường dẫn dưới đây gồm tiền tố của gateway. Hai controller dùng `JwtAuthGuard`. Phiên và phản hồi gắn với người dùng đã xác thực.

| Method | URL | Đầu vào | Kết quả chính |
| --- | --- | --- | --- |
| POST | `/api/ai/chat` | Tin nhắn và mã phiên nếu có | Luồng SSE, có thể gặp 401 hoặc 429 trước khi mở luồng |
| GET | `/api/ai/sessions` | Trang, số dòng | 200, danh sách phiên |
| GET | `/api/ai/sessions/:id/messages` | Mã phiên | 200, tin nhắn |
| DELETE | `/api/ai/sessions/:id` | Mã phiên | 204 |
| POST | `/api/ai/messages/:id/feedback` | Điểm và nhận xét | 201, phản hồi |
| POST | `/api/ai/knowledge/reindex` | Yêu cầu nạp lại | 201, kết quả và số lượng hoặc 503 khi nạp lỗi |
| GET | `/api/ai/knowledge/stats` | Không cần tham số | 200, số đoạn theo loại nguồn |

[FastAPI](../../../ai-python/main.py) cung cấp thông tin tại `GET /`. [Router nội bộ](../../../ai-python/app/api/routes.py) phục vụ truy vấn, nạp dữ liệu (`POST /internal/rag/embed`) và kiểm tra tình trạng (`GET /internal/rag/health`). Đối chiếu [đồ thị truy xuất và tạo câu trả lời](../../../ai-python/app/graph/crag_graph.py) với [Knowledge Service](../../../backend/apps/ai-service/src/modules/knowledge/services/knowledge.service.ts) khi kết quả khác nội dung nguồn.

Các tệp trong [kho tri thức Python](../../../ai-python/knowledge-base/) là đầu vào của trợ lý. Khi đối chiếu câu trả lời về [hủy đơn](../../business/ordering/cancellation.md) hoặc [điểm](../../business/promotions/loyalty.md), dùng quy tắc trong bài nghiệp vụ tương ứng.

[Test phiên](../../../backend/apps/ai-service/src/modules/chat/tests/session.service.spec.ts) · [Test giới hạn](../../../backend/apps/ai-service/src/modules/chat/tests/rate-limit.service.spec.ts) · [Test client Python](../../../backend/apps/ai-service/src/modules/chat/tests/langgraph-client.service.spec.ts) · [Test nạp dữ liệu](../../../backend/apps/ai-service/src/modules/knowledge/tests/knowledge.service.spec.ts)
