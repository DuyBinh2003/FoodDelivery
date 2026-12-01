# `[COMPLETED]` Kế Hoạch Khắc Phục Treo LLM 377s, Thêm Timeout & SSE Keep-Alive Heartbeat

- **Mã Task:** `ai-real-token-streaming-and-timeout-fix`
- **Miền:** `platform` (`ai-python`)
- **Trạng thái:** `[COMPLETED]`

---

## 1. Bối Cảnh & Nguyên Nhân Gốc

Ở phiên kiểm thử thực tế, luồng SSE đã chạy qua `starting` $\rightarrow$ `classifying` $\rightarrow$ `retrieving` $\rightarrow$ `grading`, nhưng bị treo tại node kế tiếp (`generate` / `rewrite_query`) tới **376.914 ms (~6 phút)** khiến Node.js `fetch` (`Undici bodyTimeout` mặc định 300s) tự ngắt kết nối với lỗi `"Lỗi gián đoạn khi nhận dữ liệu từ AI"`.

Nguyên nhân gồm 3 điểm:
1. `ChatGoogleGenerativeAI` và `ChatOpenAI` trong [llm_factory.py](file:///d:/code/FoodDelivery/ai-python/app/models/llm_factory.py) chưa đặt `request_timeout` và `max_retries`, nên khi Gemini API phản hồi chậm hoặc treo socket, node chờ vô thời hạn.
2. `GEMINI_MODEL_QUALITY` đang cấu hình `gemini-3.5-flash` có độ trễ rất cao (80s–300s+ cho prompt nhiều context).
3. Trong lúc `graph.astream()` đang chờ một node LLM chạy, không có SSE heartbeat (`: keep-alive`) nào được gửi xuống `ai-service` để giữ kết nối luôn sống.

---

## 2. Phạm Vi Thay Đổi Chi Tiết

### 2.1. Cấu Hình Model Nhanh & Ổn Định (`ai-python/.env`, `ai-python/.env.example`)
- Cập nhật `GEMINI_MODEL_QUALITY=gemini-2.5-flash` (phản hồi nhanh ~2–5s, ổn định cho hội thoại realtime).

### 2.2. Bổ Sung Timeout & Retry Giới Hạn ([llm_factory.py](file:///d:/code/FoodDelivery/ai-python/app/models/llm_factory.py))
- Thêm `request_timeout=45` (45 giây) và `max_retries=1` cho `get_fast()`, `get_quality()`, và `timeout=45, max_retries=1` cho `get_fallback()`.
- Đảm bảo không có lời gọi LLM nào treo quá 45s; nếu primary gặp sự cố sẽ nhanh chóng fallback hoặc trả thông báo an toàn.

### 2.3. SSE Keep-Alive Heartbeat & Status Chính Xác ([routes.py](file:///d:/code/FoodDelivery/ai-python/app/api/routes.py))
- Trong `generate_rag_sse_stream()`:
  - Dùng cơ chế producer-consumer qua `asyncio.Queue` để vừa chạy `graph.astream(initial_state, stream_mode="updates")`, vừa gửi SSE comment `: keep-alive\n\n` mỗi **10 giây** nếu node LLM đang xử lý lâu $\rightarrow$ ngăn tuyệt đối lỗi `Undici bodyTimeout` ở `ai-service` và proxy timeout.
  - Phát status `"Đang tổng hợp câu trả lời..."` ngay khi bước vào giai đoạn sinh câu trả lời.

---

## 3. Kịch Bản Kiểm Thử 3 Nhánh (Test Scenarios)

### Nhánh 1: Happy Path
- **TC-HP-01:** Gửi câu hỏi qua `POST /internal/rag/query` $\rightarrow$ nhận đầy đủ `status` $\rightarrow$ `chunk` $\rightarrow$ `done` trong thời gian < 15 giây với `modelUsed: "gemini-2.5-flash"`.

### Nhánh 2: Edge Cases
- **TC-EC-01:** Khi một node LLM mất > 10s, `ai-python` tự động gửi `: keep-alive\n\n`; `LangGraphClientService` ở `ai-service` bỏ qua dòng comment `:` an toàn và không bị ngắt kết nối.

### Nhánh 3: Error / Rejection Flow
- **TC-ER-01:** Khi Gemini timeout sau 45s và không có OpenAI key $\rightarrow$ `generate_node` bắt exception, log cảnh báo và trả về thông báo bận thân thiện thay vì treo 300s+.

---

## 4. Cổng Kiểm Soát & Nghiệm Thu (Không Cần Python Trên Host)
- Rebuild & chạy lại container `fd_ai_python`: `docker compose -f docker-compose.yml up -d --build --wait ai-python`.
- Kiểm tra syntax bên trong container: `docker exec fd_ai_python python -m py_compile ...`.
- Kiểm tra `backend` CI Gate (`npm run lint`, `npm test` — xác nhận `LangGraphClientService` xử lý `: keep-alive` an toàn).
