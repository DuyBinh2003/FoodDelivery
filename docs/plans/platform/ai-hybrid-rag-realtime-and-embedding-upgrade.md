# `[COMPLETED]` Kế Hoạch Nâng Cấp Hybrid RAG, Truy Vấn Realtime Ngoài `.md` & Bổ Sung Embedding Model

- **Mã Task:** `ai-hybrid-rag-realtime-and-embedding-upgrade`
- **Miền:** `platform` (`ai-python`, `ai-service`, `docker-compose`)
- **Trạng thái:** `[COMPLETED]`

---

## 1. Nguyên Nhân Gốc Đã Xác Minh

Qua đối chiếu log thực tế trên `fd_ai_python` giữa nhánh có sẵn trong `.md` (`REFUND_POLICY` mất **11.1s**) và nhánh ngoài `.md` (`MENU_RECOMMENDATION` mất **100s**):

1. **Vòng lặp `rewrite_query` $\rightarrow$ `web_search` bị đứt gãy trong [crag_graph.py](file:///d:/code/FoodDelivery/ai-python/app/graph/crag_graph.py#L57-L58):**
   - Khi `grade_documents_node` chấm `< 0.75` (ví dụ `0.4`), nhánh `rewrite_query` viết lại `rewritten_question` nhưng lại đi thẳng vào `web_search` (bị skip khi thiếu `TAVILY_API_KEY`) rồi sang `generate` — **không hề nối lại `retrieve`** để tìm kiếm lại bằng `rewritten_question`.
2. **Truy vấn Realtime (món ăn, quán đang mở, bán kính km) chỉ khớp từ khóa thô:**
   - [elasticsearch_retriever.py](file:///d:/code/FoodDelivery/ai-python/app/retrievers/elasticsearch_retriever.py) chỉ truyền nguyên câu chat dài vào `multi_match` và cố định `geo_distance = 15km`, chưa tách được bộ lọc có cấu trúc (từ khóa món ăn, bán kính `1.5km`, giá tối đa, tags, trạng thái `is_active`).
   - [retriever.py](file:///d:/code/FoodDelivery/ai-python/app/graph/nodes/retriever.py#L34-L38) trộn cả kết quả `pg_retriever` (FAQ/Policy không liên quan) vào ngữ cảnh tìm món $\rightarrow$ `grade_documents_node` mất ~32s và chấm điểm thấp (`0.4`).
3. **Phụ thuộc đơn nhất vào Gemini API cho cả LLM Quality và Embedding:**
   - `gemini-3.8-flash` thường xuyên trả `503 UNAVAILABLE`, gây trễ trước khi fallback sang `gemini-3.1-flash-lite`.
   - `LLMFactory.get_embeddings()` chỉ có `models/gemini-embedding-001`, chưa có cache embedding và chưa có cơ chế local embedding fallback.
4. **Kết nối Internal API trong Hybrid Dev:**
   - `ai-python` trong `docker-compose.yml` trỏ `ORDER_SERVICE_URL=http://order-service:4004`, không gọi được service chạy trên host khi dev bằng `Dev: Start All`.

---

## 2. Kiến Trúc Mục Tiêu (Tách Biệt Tri Thức Tĩnh & Dữ Liệu Realtime)

```mermaid
flowchart TD
    Q["Câu hỏi người dùng"] --> C["classify_intent + Structured Query Expansion\n(Intent + keywords, radius_km, tags, max_price)"]

    C -->|"FAQ / POLICY / SYSTEM_INFO\n(Tri thức tĩnh - quản trị tại ai-service)"| PG["PgVectorRetriever\n(Gemini Embedding + Cache / Local Fallback)"]
    C -->|"MENU_RECOMMENDATION / RESTAURANT_SEARCH\n(Dữ liệu biến động realtime)"| ES["ElasticsearchRetriever\n(menu_items & restaurants: is_active, geo_distance, tags)"]
    C -->|"ORDER_STATUS / LOYALTY_PROGRAM\n(Dữ liệu người dùng realtime)"| API["InternalApiRetriever\n(order-service, user-service)"]

    PG --> G["grade_documents"]
    ES --> G
    API --> G

    G -->|"Đủ liên quan (>= 0.75)"| GEN["generate (gemini-3.1-flash-lite / stream)"]
    G -->|"Chưa đủ & rewrite_count < 1"| RW["rewrite_query"]
    RW -->|"Nối lại retrieve với rewritten_question"| R2["Re-Retrieve (ES / pgvector)"]
    R2 --> GEN
    GEN --> HC["check_hallucination (nhẹ/nhanh)"]
```

### Nguyên tắc phân tách dữ liệu:
- **PostgreSQL `pgvector` (`schema_ai.m_knowledge_chunks` — quản trị qua `ai-service`):** **Chỉ** lưu tri thức tĩnh (`FAQ`, `POLICY`, `SYSTEM` — hướng dẫn sử dụng, quy định hoàn/hủy đơn, điểm thưởng, thông tin nền tảng). **Không** embed món ăn, quán đang mở, hay dữ liệu đơn hàng vào `pgvector`.
- **Elasticsearch + Internal APIs:** Phục vụ 100% câu hỏi realtime (*"nhà hàng đang active trong bán kính 1.5km có bán phở"*, *"món ăn trưa thanh đạm dưới 60k"*, *"đơn hàng gần nhất của tôi"*).

---

## 3. Phạm Vi Nâng Cấp Chi Tiết

### 3.1. Bổ Sung & Tối Ưu Embedding Model (`ai-python`)
- **Tạo lớp `EmbeddingService` trong [llm_factory.py](file:///d:/code/FoodDelivery/ai-python/app/models/llm_factory.py) (hoặc `app/models/embedding_factory.py`):**
  - **Primary:** `models/gemini-embedding-001` (`output_dimensionality=768`).
  - **Query Embedding Cache:** Lưu cache vector (Redis hoặc LRU in-memory TTL) để các câu hỏi tĩnh tương đồng không phải gọi lại Gemini Embedding API nhiều lần.
  - **Local Embedding Fallback (768 chiều, ví dụ `fastembed` `intfloat/multilingual-e5-base` hoặc `BAAI/bge-base-en-v1.5`):**
    - Ghi `embedding_model` vào cột `metadata` (`{"language": "vi", "embedding_model": "..."}`) trong `schema_ai.m_knowledge_chunks` khi embed.
    - Khi query bằng fallback model, chỉ so sánh vector với các chunks được embed cùng không gian vector (`metadata->>'embedding_model' = ...`) hoặc hỗ trợ re-embed nhanh qua `/ai/knowledge/reindex` để đảm bảo độ chính xác cosine similarity.
- **Mở rộng API thống kê tri thức tĩnh ở `ai-service`:**
  - Cập nhật [knowledge.service.ts](file:///d:/code/FoodDelivery/backend/apps/ai-service/src/modules/knowledge/services/knowledge.service.ts) trả thêm thống kê theo `sourceType` (`FAQ`, `POLICY`, `SYSTEM`) tại `GET /ai/knowledge/stats` (giữ tương thích field `totalChunks`).

### 3.2. Structured Query Expansion & Hybrid Search (`ai-python`)
- **Cập nhật [state.py](file:///d:/code/FoodDelivery/ai-python/app/graph/state.py) & [intent_classifier.py](file:///d:/code/FoodDelivery/ai-python/app/graph/nodes/intent_classifier.py):**
  - Mở rộng JSON output của `classify_intent_node` (cùng 1 lần gọi LLM Fast, không phát sinh thêm latency):
    ```json
    {
      "intent": "MENU_RECOMMENDATION | RESTAURANT_SEARCH | ...",
      "query_filters": {
        "keywords": ["phở", "phở bò"],
        "radius_km": 1.5,
        "max_price": null,
        "tags": ["Không Cay"]
      }
    }
    ```
  - Chuyển đổi các khái niệm ngữ nghĩa tự nhiên (ví dụ *"thanh đạm, ít dầu mỡ"* $\rightarrow$ `["cháo", "phở", "bún", "salad", "hấp", "gỏi"]`) ngay tại bước Query Expansion.
- **Cập nhật [elasticsearch_retriever.py](file:///d:/code/FoodDelivery/ai-python/app/retrievers/elasticsearch_retriever.py):**
  - Nhận `query_filters` (`keywords`, `radius_km`, `max_price`, `tags`):
    - Dùng `radius_km` động cho `geo_distance` (mặc định `15km` nếu người dùng không nêu bán kính cụ thể).
    - Hỗ trợ filter `price <= max_price` và `tags` nếu được trích xuất.
    - Tìm kiếm kết hợp `multi_match` trên mảng `keywords` đã mở rộng.
- **Cập nhật [retriever.py](file:///d:/code/FoodDelivery/ai-python/app/graph/nodes/retriever.py):**
  - Với `MENU_RECOMMENDATION` / `RESTAURANT_SEARCH`: chỉ dùng `ElasticsearchRetriever` (không trộn FAQ/Policy vào gây nhiễu `grade_documents`), chỉ bổ sung từ `pg_retriever` nếu ES trả về rỗng.
  - Khi chạy lại sau `rewrite_query`, dùng `rewritten_question` để truy vấn.

### 3.3. Sửa Đồ Thị CRAG & Tăng Tốc Độ Phản Hồi (`< 8s`)
- **Cập nhật [crag_graph.py](file:///d:/code/FoodDelivery/ai-python/app/graph/crag_graph.py):**
  - Nối `rewrite_query` $\rightarrow$ `retrieve` (hoặc `web_search` $\rightarrow$ `retrieve` nếu có `TAVILY_API_KEY` hợp lệ), giới hạn `RAG_MAX_REWRITE_ATTEMPTS=1` để tránh vòng lặp kéo dài.
  - Bỏ qua bước LLM `grade_documents` hoặc `check_hallucination` tốn thời gian khi `documents` đến từ truy vấn chính xác của Elasticsearch/Internal API và `rewrite_count == 0`, hoặc chỉ giữ tối đa 1 bước kiểm tra nhanh bằng `gemini-3.1-flash-lite`.
- **Cấu hình Model ổn định ([ai-python/.env](file:///d:/code/FoodDelivery/ai-python/.env)):**
  - Đặt `GEMINI_MODEL_QUALITY=gemini-3.1-flash-lite` (đã kiểm chứng ổn định ~2s, không bị `503` như `gemini-3.8-flash`) hoặc stream token trực tiếp.
- **Kết nối Hybrid Dev cho Internal API:**
  - Bổ sung file `docker-compose.local-ai.yml` (hoặc cấu hình trong task Dev) truyền `ORDER_SERVICE_URL=http://host.docker.internal:4004`, `USER_SERVICE_URL=http://host.docker.internal:4001`, `RESTAURANT_SERVICE_URL=http://host.docker.internal:4003` cho `ai-python` khi chạy cùng `Dev: Backend` trên host (tuyệt đối không fallback ngầm trong code).

---

## 4. Kịch Bản Kiểm Thử 3 Nhánh (Test Scenarios)

### Nhánh 1: Happy Path
- **TC-HP-01 (Realtime Geo + Keyword):** Hỏi *"Những nhà hàng đang hoạt động trong phạm vi 1.5km có bán phở"* $\rightarrow$ `classify_intent` trích xuất `intent=RESTAURANT_SEARCH`, `keywords=["phở"]`, `radius_km=1.5` $\rightarrow$ `ElasticsearchRetriever` lọc `is_active: true` + `geo_distance: 1.5km` $\rightarrow$ trả lời chính xác trong < 10s.
- **TC-HP-02 (Semantic Food Query):** Hỏi *"Gợi ý vài món ăn trưa thanh đạm, ít dầu mỡ"* $\rightarrow$ Query Expansion sinh keywords phù hợp (`cháo`, `phở`, `salad`, `bún`), không trộn FAQ/Policy, trả về danh sách món thật từ `menu_items`.
- **TC-HP-03 (Static Knowledge via `ai-service`):** Hỏi về chính sách hoàn tiền / kiến trúc dự án $\rightarrow$ `PgVectorRetriever` hit cache / embedding trả lời chuẩn xác từ `schema_ai.m_knowledge_chunks`; `GET /ai/knowledge/stats` trả thống kê theo `sourceType`.

### Nhánh 2: Edge Cases
- **TC-EC-01 (Re-retrieve sau Rewrite):** Khi lần retrieve đầu trả ít kết quả (`score < 0.75`), `rewrite_query` quay lại `retrieve` 1 lần với `rewritten_question` thay vì đi thẳng `generate` với context rỗng.
- **TC-EC-02 (Không có `user_location` nhưng hỏi theo bán kính):** Trích xuất được `radius_km=1.5` nhưng `user_location=None` $\rightarrow$ không lỗi `geo_distance`, bỏ qua filter địa lý và nhắc người dùng bật vị trí nếu muốn lọc chính xác theo khoảng cách.
- **TC-EC-03 (Query Embedding Cache Hit):** Gửi câu hỏi tĩnh lặp lại $\rightarrow$ lấy vector từ cache mà không gọi lại Gemini Embedding API.

### Nhánh 3: Error / Rejection Flow
- **TC-ER-01 (Gemini Embedding lỗi / hết quota):** Primary `gemini-embedding-001` thất bại $\rightarrow$ tự động chuyển sang Local Embedding Fallback (hoặc log cảnh báo rõ ràng và trả lỗi kiểm soát được nếu chưa embed model fallback), không làm sập service.
- **TC-ER-02 (Internal Service không phản hồi):** `order-service` tắt hoặc timeout $\rightarrow$ `InternalApiRetriever` log warn và trả thông báo bảo trì rõ ràng, không làm treo stream.
- **TC-ER-03 (Thiếu biến môi trường cấu hình):** Thiếu `ELASTICSEARCH_URL` / `POSTGRES_URI` / `ORDER_SERVICE_URL` $\rightarrow$ Fail-Fast ném lỗi rõ ràng ngay khi khởi tạo (No Hidden Fallbacks).

---

## 5. Cổng Kiểm Soát & Nghiệm Thu (CI Gate)
- **Backend (`backend/`):** `npm run lint`, `npx tsc -p apps/ai-service/tsconfig.json --noEmit`, `npm test`, `npm run build` (pass 100%, bổ sung Vitest 3 nhánh cho `KnowledgeService`).
- **Python (`ai-python/`):** Rebuild container `fd_ai_python`, chạy `python -m py_compile` trong container và kiểm thử end-to-end qua `POST http://localhost:8080/api/ai/chat` với cả câu hỏi realtime (món ăn/bán kính `1.5km`) và câu hỏi tri thức tĩnh (`.md`).
