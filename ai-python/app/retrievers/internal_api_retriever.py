import os
import httpx
import structlog
from typing import Any

logger = structlog.get_logger(__name__)

class InternalApiRetriever:
    def __init__(self) -> None:
        order_url = os.getenv("ORDER_SERVICE_URL")
        user_url = os.getenv("USER_SERVICE_URL")
        if not order_url or not user_url:
            raise ValueError(
                "CRITICAL: ORDER_SERVICE_URL and USER_SERVICE_URL environment variables are required."
            )
        self.order_service_url = order_url.rstrip("/")
        self.user_service_url = user_url.rstrip("/")

    async def fetch_user_orders(self, user_id: str, query: str) -> list[dict[str, Any]]:
        results: list[dict[str, Any]] = []
        try:
            async with httpx.AsyncClient(timeout=3.0) as client:
                resp = await client.get(
                    f"{self.order_service_url}/internal/orders/customer/{user_id}",
                    params={"limit": 5},
                )
                if resp.status_code == 200:
                    orders_data = resp.json()
                    orders = orders_data.get("data", orders_data) if isinstance(orders_data, dict) else orders_data
                    if isinstance(orders, list) and orders:
                        formatted_orders = []
                        for order in orders:
                            formatted_orders.append(
                                f"Mã đơn: {order.get('id', 'N/A')}\n"
                                f"Trạng thái: {order.get('status', 'N/A')}\n"
                                f"Tổng tiền: {order.get('total_amount', order.get('totalAmount', order.get('total', 0)))} VNĐ\n"
                                f"Địa chỉ giao: {order.get('delivery_address', 'N/A')}\n"
                                f"Thời gian tạo: {order.get('created_at', order.get('createdAt', 'N/A'))}"
                            )
                        results.append({
                            "source_type": "ORDER_SERVICE",
                            "source_ref": "recent_orders",
                            "content": "\n---\n".join(formatted_orders),
                            "score": 1.0,
                        })
                    else:
                        results.append({
                            "source_type": "ORDER_SERVICE",
                            "source_ref": "no_orders",
                            "content": "Người dùng hiện tại chưa có đơn hàng nào được ghi nhận gần đây.",
                            "score": 0.9,
                        })
                else:
                    logger.warn("order_service_bad_status", status=resp.status_code)
        except Exception as e:
            logger.warn("order_service_call_failed", error=str(e) or type(e).__name__, user_id=user_id)
            results.append({
                "source_type": "ORDER_SERVICE",
                "source_ref": "service_down",
                "content": "Hệ thống tra cứu đơn hàng hiện đang bảo trì, không thể truy xuất danh sách đơn lúc này.",
                "score": 0.5,
            })
        return results

    async def fetch_loyalty_info(self, user_id: str) -> list[dict[str, Any]]:
        results: list[dict[str, Any]] = []
        try:
            async with httpx.AsyncClient(timeout=3.0) as client:
                resp = await client.get(f"{self.user_service_url}/internal/loyalty/wallet/{user_id}")
                if resp.status_code == 200:
                    data = resp.json()
                    wallet = data.get("wallet", {}) if isinstance(data, dict) else {}
                    tier_progress = data.get("tier_progress", {}) if isinstance(data, dict) else {}
                    available_points = wallet.get("available_points", data.get("points", 0))
                    lifetime_points = wallet.get("lifetime_points", 0)
                    tier = wallet.get("tier", data.get("tier", "BRONZE"))
                    next_tier = tier_progress.get("next_tier")
                    points_needed = tier_progress.get("points_needed", 0)
                    content_lines = [
                        "Thông tin điểm thưởng người dùng:",
                        f"- Điểm khả dụng: {available_points} FoodPoints (tổng tích lũy: {lifetime_points})",
                        f"- Hạng thành viên hiện tại: {tier}",
                    ]
                    if next_tier:
                        content_lines.append(f"- Cần thêm {points_needed} điểm để lên hạng {next_tier}")
                    results.append({
                        "source_type": "USER_SERVICE",
                        "source_ref": "loyalty_program",
                        "content": "\n".join(content_lines),
                        "score": 1.0,
                    })
                else:
                    logger.warn("user_loyalty_service_bad_status", status=resp.status_code)
        except Exception as e:
            logger.warn("user_service_call_failed", error=str(e) or type(e).__name__, user_id=user_id)
        return results
