import os
from typing import Any
import structlog
from elasticsearch import Elasticsearch
from elasticsearch.exceptions import ConnectionError, ConnectionTimeout

logger = structlog.get_logger(__name__)

class ElasticsearchRetriever:
    def __init__(self) -> None:
        es_url = os.getenv("ELASTICSEARCH_URL")
        if not es_url:
            raise ValueError(
                "CRITICAL: ELASTICSEARCH_URL environment variable is missing. "
                "ElasticsearchRetriever cannot operate without Elasticsearch connection."
            )
        self.es_url = es_url
        try:
            self.client: Elasticsearch | None = Elasticsearch(
                self.es_url,
                request_timeout=3,
                max_retries=1,
            )
        except (ConnectionError, ConnectionTimeout) as e:
            logger.warn("elasticsearch_init_connection_error", error=str(e))
            self.client = None
        except Exception as e:
            logger.warn("elasticsearch_init_error", error=str(e))
            self.client = None

    def _build_query_body(
        self,
        query: str,
        fields: list[str],
        active_field: str,
        user_location: dict[str, float] | None,
        top_k: int,
        use_keyword: bool = True,
    ) -> dict[str, Any]:
        filters: list[dict[str, Any]] = [{"term": {active_field: True}}]
        if user_location and "lat" in user_location and "lng" in user_location:
            filters.append(
                {
                    "geo_distance": {
                        "distance": "15km",
                        "location": {
                            "lat": user_location["lat"],
                            "lon": user_location["lng"],
                        },
                    }
                }
            )

        bool_query: dict[str, Any] = {"filter": filters}
        if use_keyword and query.strip():
            bool_query["should"] = [
                {
                    "multi_match": {
                        "query": query,
                        "fields": fields,
                        "fuzziness": "AUTO",
                    }
                }
            ]
            bool_query["minimum_should_match"] = 1

        return {
            "size": top_k,
            "query": {"bool": bool_query},
            "sort": ["_score", {"rating": {"order": "desc", "unmapped_type": "float"}}],
        }

    def search(
        self,
        query: str,
        user_location: dict[str, float] | None = None,
        top_k: int = 5,
    ) -> list[dict[str, Any]]:
        results: list[dict[str, Any]] = []
        if not self.client:
            return results

        try:
            # 1. Tìm kiếm món ăn trong index menu_items
            menu_body = self._build_query_body(
                query=query,
                fields=["name^3", "description^2", "category_name^2", "tags^2", "restaurant_name"],
                active_field="is_available",
                user_location=user_location,
                top_k=top_k,
                use_keyword=True,
            )
            menu_resp = self.client.search(index="menu_items", body=menu_body)
            menu_hits = menu_resp.get("hits", {}).get("hits", [])

            # Fallback lấy món nổi bật theo rating nếu từ khóa không khớp trực tiếp
            if not menu_hits:
                fallback_menu_body = self._build_query_body(
                    query=query,
                    fields=[],
                    active_field="is_available",
                    user_location=user_location,
                    top_k=top_k,
                    use_keyword=False,
                )
                menu_resp = self.client.search(index="menu_items", body=fallback_menu_body)
                menu_hits = menu_resp.get("hits", {}).get("hits", [])

            for hit in menu_hits:
                src = hit.get("_source", {})
                price = src.get("price", 0)
                orig_price = src.get("original_price")
                price_str = f"{price:,.0f}đ" + (f" (giá gốc {orig_price:,.0f}đ)" if orig_price and orig_price > price else "")
                tags = ", ".join(src.get("tags", []) or [])
                content_lines = [
                    f"Món ăn: {src.get('name', '')} — Giá: {price_str}",
                    f"Danh mục: {src.get('category_name', '')} | Tags: {tags}",
                    f"Mô tả: {src.get('description', '')}",
                    f"Nhà hàng: {src.get('restaurant_name', '')} ({src.get('restaurant_address', '')}) | Rating: {src.get('rating', 'N/A')}",
                ]
                results.append({
                    "source_type": "ELASTICSEARCH_MENU",
                    "source_ref": str(src.get("id", hit.get("_id"))),
                    "content": "\n".join(content_lines),
                    "score": float(hit.get("_score") or 1.0),
                })

            # 2. Tìm kiếm nhà hàng trong index restaurants
            rest_body = self._build_query_body(
                query=query,
                fields=["name^3", "categories^2", "tags^2", "address"],
                active_field="is_active",
                user_location=user_location,
                top_k=max(2, top_k // 2),
                use_keyword=True,
            )
            rest_resp = self.client.search(index="restaurants", body=rest_body)
            rest_hits = rest_resp.get("hits", {}).get("hits", [])
            for hit in rest_hits:
                src = hit.get("_source", {})
                categories = ", ".join(src.get("categories", []) or [])
                tags = ", ".join(src.get("tags", []) or [])
                content_lines = [
                    f"Nhà hàng: {src.get('name', '')} | Đánh giá: {src.get('rating', 'N/A')} ({src.get('total_reviews', 0)} lượt)",
                    f"Địa chỉ: {src.get('address', '')}",
                    f"Danh mục: {categories} | Tags: {tags}",
                ]
                results.append({
                    "source_type": "ELASTICSEARCH_RESTAURANT",
                    "source_ref": str(src.get("id", hit.get("_id"))),
                    "content": "\n".join(content_lines),
                    "score": float(hit.get("_score") or 1.0),
                })
        except (ConnectionError, ConnectionTimeout) as e:
            logger.warn("elasticsearch_connection_unreachable", error=str(e), query=query)
        except Exception as e:
            logger.warn("elasticsearch_search_failed", error=str(e), query=query)

        return results
