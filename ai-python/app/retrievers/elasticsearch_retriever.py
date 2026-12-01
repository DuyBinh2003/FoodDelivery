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
        keywords: list[str],
        fields: list[str],
        active_field: str,
        user_location: dict[str, float] | None,
        top_k: int,
        radius_km: float | None = None,
        max_price: int | None = None,
        tags: list[str] | None = None,
        use_keyword: bool = True,
    ) -> dict[str, Any]:
        filters: list[dict[str, Any]] = [{"term": {active_field: True}}]

        if user_location and "lat" in user_location and "lng" in user_location:
            effective_radius = radius_km if (radius_km and radius_km > 0) else 15.0
            filters.append(
                {
                    "geo_distance": {
                        "distance": f"{effective_radius}km",
                        "location": {
                            "lat": user_location["lat"],
                            "lon": user_location["lng"],
                        },
                    }
                }
            )

        if max_price is not None and max_price > 0 and active_field == "is_available":
            filters.append({"range": {"price": {"lte": max_price}}})

        bool_query: dict[str, Any] = {"filter": filters}
        should_clauses: list[dict[str, Any]] = []

        if use_keyword:
            for kw in keywords:
                clean_kw = kw.strip()
                if clean_kw:
                    should_clauses.append(
                        {
                            "multi_match": {
                                "query": clean_kw,
                                "fields": fields,
                                "fuzziness": "AUTO",
                            }
                        }
                    )

        if tags:
            tag_query = " ".join(t.strip() for t in tags if t.strip())
            if tag_query:
                should_clauses.append(
                    {
                        "multi_match": {
                            "query": tag_query,
                            "fields": ["tags^2"],
                            "fuzziness": "AUTO",
                        }
                    }
                )

        if should_clauses:
            bool_query["should"] = should_clauses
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
        query_filters: dict[str, Any] | None = None,
    ) -> list[dict[str, Any]]:
        results: list[dict[str, Any]] = []
        if not self.client:
            return results

        qf = query_filters or {}
        raw_keywords = qf.get("keywords")
        keywords = [str(k) for k in raw_keywords if str(k).strip()] if isinstance(raw_keywords, list) and raw_keywords else [query]
        radius_km = float(qf["radius_km"]) if qf.get("radius_km") is not None else None
        max_price = int(qf["max_price"]) if qf.get("max_price") is not None else None
        raw_tags = qf.get("tags")
        tags = [str(t) for t in raw_tags if str(t).strip()] if isinstance(raw_tags, list) else []

        try:
            # 1. Tìm kiếm món ăn trong index menu_items
            menu_body = self._build_query_body(
                keywords=keywords,
                fields=["name^3", "description^2", "category_name^2", "tags^2", "restaurant_name"],
                active_field="is_available",
                user_location=user_location,
                top_k=top_k,
                radius_km=radius_km,
                max_price=max_price,
                tags=tags,
                use_keyword=True,
            )
            menu_resp = self.client.search(index="menu_items", body=menu_body)
            menu_hits = menu_resp.get("hits", {}).get("hits", [])

            # Fallback lấy món nổi bật theo rating nếu từ khóa không khớp trực tiếp
            if not menu_hits:
                fallback_menu_body = self._build_query_body(
                    keywords=[],
                    fields=[],
                    active_field="is_available",
                    user_location=user_location,
                    top_k=top_k,
                    radius_km=radius_km,
                    max_price=max_price,
                    use_keyword=False,
                )
                menu_resp = self.client.search(index="menu_items", body=fallback_menu_body)
                menu_hits = menu_resp.get("hits", {}).get("hits", [])

            for hit in menu_hits:
                src = hit.get("_source", {})
                price = src.get("price", 0)
                orig_price = src.get("original_price")
                price_str = f"{price:,.0f}đ" + (f" (giá gốc {orig_price:,.0f}đ)" if orig_price and orig_price > price else "")
                item_tags = ", ".join(src.get("tags", []) or [])
                content_lines = [
                    f"Món ăn: {src.get('name', '')} — Giá: {price_str}",
                    f"Danh mục: {src.get('category_name', '')} | Tags: {item_tags}",
                    f"Mô tả: {src.get('description', '')}",
                    f"Nhà hàng: {src.get('restaurant_name', '')} ({src.get('restaurant_address', '')}) | Rating: {src.get('rating', 'N/A')}",
                ]
                results.append({
                    "source_type": "ELASTICSEARCH_MENU",
                    "source_ref": str(src.get("id", hit.get("_id"))),
                    "content": "\n".join(content_lines),
                    "score": float(hit.get("_score") or 1.0),
                })

            # 2. Tìm kiếm nhà hàng đang mở trong index restaurants
            rest_body = self._build_query_body(
                keywords=keywords,
                fields=["name^3", "categories^2", "tags^2", "address"],
                active_field="is_active",
                user_location=user_location,
                top_k=max(3, top_k // 2),
                radius_km=radius_km,
                tags=tags,
                use_keyword=True,
            )
            rest_resp = self.client.search(index="restaurants", body=rest_body)
            rest_hits = rest_resp.get("hits", {}).get("hits", [])
            for hit in rest_hits:
                src = hit.get("_source", {})
                categories = ", ".join(src.get("categories", []) or [])
                rest_tags = ", ".join(src.get("tags", []) or [])
                content_lines = [
                    f"Nhà hàng (đang mở): {src.get('name', '')} | Đánh giá: {src.get('rating', 'N/A')} ({src.get('total_reviews', 0)} lượt)",
                    f"Địa chỉ: {src.get('address', '')}",
                    f"Danh mục: {categories} | Tags: {rest_tags}",
                ]
                results.append({
                    "source_type": "ELASTICSEARCH_RESTAURANT",
                    "source_ref": str(src.get("id", hit.get("_id"))),
                    "content": "\n".join(content_lines),
                    "score": float(hit.get("_score") or 1.0),
                })
        except (ConnectionError, ConnectionTimeout) as e:
            logger.warn("elasticsearch_connection_unreachable", error=str(e) or type(e).__name__, query=query)
        except Exception as e:
            logger.warn("elasticsearch_search_failed", error=str(e) or type(e).__name__, query=query)

        return results
