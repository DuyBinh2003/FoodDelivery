import json
import re
from typing import Any
import structlog
from app.graph.state import GraphState
from app.models.llm_factory import LLMFactory

logger = structlog.get_logger(__name__)

INTENT_CLASSIFIER_PROMPT = """Bạn là bộ phân loại ý định và trích xuất bộ lọc tìm kiếm (Intent Classifier & Query Expansion) cho ứng dụng FoodDelivery.
Hãy phân loại câu hỏi vào ĐÚNG 1 trong 10 intent sau và trích xuất bộ lọc tìm kiếm nếu có:

1. MENU_RECOMMENDATION: Gợi ý món ăn, thèm ăn gì, đồ uống, chọn món theo sở thích/ngân sách.
2. ORDER_STATUS: Hỏi vị trí đơn hàng, thời gian giao đơn, tình trạng đơn vừa đặt, hóa đơn của tôi.
3. REFUND_POLICY: Khiếu nại hoàn tiền, đổi trả món hỏng, bồi thường, không nhận được món, chính sách hủy đơn.
4. RESTAURANT_SEARCH: Tìm quán ăn gần đây, nhà hàng đang mở/active trong bán kính km, địa chỉ quán, giờ mở cửa.
5. LOYALTY_PROGRAM: Điểm thưởng, đổi quà, hạng thành viên, mã giảm giá FoodPoints.
6. DELIVERY_SUPPORT: Dành cho tài xế hỏi đường, báo cáo sự cố giao hàng, cách nhận cuốc.
7. PARTNER_SUPPORT: Dành cho đối tác quán ăn hỏi về đăng ký menu, đóng mở quán, phí chiết khấu.
8. SYSTEM_INFO: Hỏi thông tin về dự án FoodDelivery, kiến trúc hệ thống, công nghệ sử dụng, các microservices, tính năng nền tảng, phương thức thanh toán.
9. GENERAL_CHITCHAT: Lời chào hỏi, cảm ơn, hỏi tên bot, trò chuyện xã giao thông thường.
10. OUT_OF_SCOPE: Các chủ đề hoàn toàn không liên quan (thời tiết, chính trị, code lập trình, toán học...).

Quy tắc trích xuất `query_filters` (chỉ áp dụng khi tìm món/nhà hàng):
- `keywords`: Danh sách 1-5 từ khóa món ăn / loại món mở rộng ngữ nghĩa tiếng Việt (VD: "thanh đạm, ít dầu mỡ" -> ["cháo", "phở", "bún", "salad", "hấp", "gỏi"]; "bán phở" -> ["phở", "phở bò", "phở gà"]).
- `radius_km`: Số km nếu người dùng nêu cụ thể (VD: "trong phạm vi 1.5km" -> 1.5), nếu không có thì null.
- `max_price`: Số tiền tối đa (VNĐ) nếu người dùng nêu (VD: "dưới 60k" -> 60000), nếu không có thì null.
- `tags`: Các nhãn phù hợp nếu có (VD: ["Không Cay", "Món Nước", "Bán Chạy"]), mặc định [].

Câu hỏi người dùng: "{question}"
Vai trò người dùng: "{user_role}"

Trả về JSON duy nhất định dạng:
{{"intent": "TEN_INTENT", "query_filters": {{"keywords": [], "radius_km": null, "max_price": null, "tags": []}}}}
"""


def _extract_fallback_filters(question: str) -> dict[str, Any]:
    """Rule-based fallback filter extraction when LLM is unavailable."""
    lowered = question.lower()
    radius_match = re.search(r"(\d+(?:[.,]\d+)?)\s*km", lowered)
    radius_km = float(radius_match.group(1).replace(",", ".")) if radius_match else None
    price_match = re.search(r"(?:dưới|tối đa|<=)\s*(\d+)\s*k\b", lowered)
    max_price = int(price_match.group(1)) * 1000 if price_match else None

    keywords: list[str] = []
    for kw in ["phở", "bún", "cơm", "cháo", "salad", "trà sữa", "cà phê", "bánh mì", "lẩu", "gà", "bò"]:
        if kw in lowered:
            keywords.append(kw)
    if any(w in lowered for w in ["thanh đạm", "ít dầu", "nhẹ bụng", "healthy"]):
        keywords.extend(["cháo", "phở", "bún", "salad"])

    return {
        "keywords": list(dict.fromkeys(keywords)),
        "radius_km": radius_km,
        "max_price": max_price,
        "tags": [],
    }


def _infer_fallback_intent(question: str) -> str:
    """Rule-based fallback intent detection when LLM classifier hits 503/timeout."""
    q = question.lower()
    if any(w in q for w in ["hoàn tiền", "hủy đơn", "chính sách", "bồi thường", "đổi trả"]):
        return "REFUND_POLICY"
    if any(w in q for w in ["điểm thưởng", "foodpoints", "hạng thành viên", "đổi điểm"]):
        return "LOYALTY_PROGRAM"
    if any(w in q for w in ["đơn hàng", "hóa đơn", "trạng thái đơn", "giao tới đâu"]):
        return "ORDER_STATUS"
    if any(w in q for w in ["dự án", "kiến trúc", "microservice", "tech stack", "hệ thống fooddelivery"]):
        return "SYSTEM_INFO"
    if any(w in q for w in ["nhà hàng", "quán ăn", "quán nào", "đang mở", "active", "km"]):
        return "RESTAURANT_SEARCH"
    if any(w in q for w in ["tài xế", "nhận cuốc", "giao hàng"]):
        return "DELIVERY_SUPPORT"
    if any(w in q for w in ["đối tác", "mở quán", "chiết khấu", "kds"]):
        return "PARTNER_SUPPORT"
    return "MENU_RECOMMENDATION"


async def classify_intent_node(state: GraphState) -> dict[str, Any]:
    question = state.get("question", "")
    user_role = state.get("user_role", "CUSTOMER")

    # Fast rules cho các lời chào đơn giản
    lowered = question.lower().strip()
    if lowered in ["hi", "hello", "xin chào", "chào bạn", "bạn là ai"]:
        return {"intent": "GENERAL_CHITCHAT", "query_filters": {}}

    try:
        llm = LLMFactory.get_fast()
        prompt = INTENT_CLASSIFIER_PROMPT.format(question=question, user_role=user_role)
        response = await llm.ainvoke(prompt)
        text = LLMFactory.extract_text(response.content)
        clean_text = text.replace("```json", "").replace("```", "").strip()
        data = json.loads(clean_text)
        intent = data.get("intent") or _infer_fallback_intent(question)
        raw_filters = data.get("query_filters")
        query_filters = raw_filters if isinstance(raw_filters, dict) else _extract_fallback_filters(question)
        return {"intent": intent, "query_filters": query_filters}
    except Exception as e:
        logger.warn(
            "intent_classification_fallback",
            error=str(e) or type(e).__name__,
            question=question,
        )

    return {
        "intent": _infer_fallback_intent(question),
        "query_filters": _extract_fallback_filters(question),
    }
