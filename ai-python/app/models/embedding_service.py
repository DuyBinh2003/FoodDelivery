from collections import OrderedDict
import os
import threading
import structlog
from fastembed import TextEmbedding
from app.models.llm_factory import LLMFactory

logger = structlog.get_logger(__name__)

LOCAL_EMBEDDING_MODEL = "intfloat/multilingual-e5-base"
MAX_CACHE_SIZE = 256


class EmbeddingService:
    """Provides primary Gemini embeddings with LRU cache and local FastEmbed 768d fallback."""

    _cache: OrderedDict[tuple[str, str], list[float]] = OrderedDict()
    _cache_lock = threading.Lock()
    _local_model: TextEmbedding | None = None
    _local_model_lock = threading.Lock()

    @classmethod
    def _get_local_model(cls) -> TextEmbedding:
        with cls._local_model_lock:
            if cls._local_model is None:
                logger.info("loading_local_fastembed_model", model=LOCAL_EMBEDDING_MODEL)
                cls._local_model = TextEmbedding(model_name=LOCAL_EMBEDDING_MODEL)
            return cls._local_model

    @classmethod
    def _get_cached(cls, model_name: str, text: str) -> list[float] | None:
        with cls._cache_lock:
            key = (model_name, text)
            if key in cls._cache:
                cls._cache.move_to_end(key)
                return cls._cache[key]
        return None

    @classmethod
    def _set_cached(cls, model_name: str, text: str, vector: list[float]) -> None:
        with cls._cache_lock:
            key = (model_name, text)
            cls._cache[key] = vector
            cls._cache.move_to_end(key)
            if len(cls._cache) > MAX_CACHE_SIZE:
                cls._cache.popitem(last=False)

    @classmethod
    def embed_query(cls, query: str) -> tuple[list[float], str]:
        """Embed a search query using Gemini primary, falling back to local FastEmbed 768d."""
        gemini_model = os.getenv("GEMINI_EMBEDDING_MODEL", "models/gemini-embedding-001")
        cached = cls._get_cached(gemini_model, query)
        if cached is not None:
            logger.debug("embedding_cache_hit", model=gemini_model)
            return cached, gemini_model

        try:
            embedder = LLMFactory.get_embeddings()
            vector = embedder.embed_query(query)
            cls._set_cached(gemini_model, query, vector)
            return vector, gemini_model
        except Exception as err:
            logger.warn(
                "gemini_embedding_failed_using_local_fallback",
                error=str(err) or type(err).__name__,
                fallback_model=LOCAL_EMBEDDING_MODEL,
            )

        local_cached = cls._get_cached(LOCAL_EMBEDDING_MODEL, query)
        if local_cached is not None:
            return local_cached, LOCAL_EMBEDDING_MODEL

        local_model = cls._get_local_model()
        vector = list(next(local_model.embed([f"query: {query}"])))
        float_vec = [float(x) for x in vector]
        cls._set_cached(LOCAL_EMBEDDING_MODEL, query, float_vec)
        return float_vec, LOCAL_EMBEDDING_MODEL

    @classmethod
    def embed_document(cls, text: str, use_local: bool = False) -> tuple[list[float], str]:
        """Embed a knowledge document chunk using Gemini primary or local FastEmbed."""
        if not use_local:
            gemini_model = os.getenv("GEMINI_EMBEDDING_MODEL", "models/gemini-embedding-001")
            try:
                embedder = LLMFactory.get_embeddings()
                vector = embedder.embed_query(text)
                return vector, gemini_model
            except Exception as err:
                logger.warn(
                    "gemini_doc_embedding_failed_using_local",
                    error=str(err) or type(err).__name__,
                    fallback_model=LOCAL_EMBEDDING_MODEL,
                )

        local_model = cls._get_local_model()
        vector = list(next(local_model.embed([f"passage: {text}"])))
        return [float(x) for x in vector], LOCAL_EMBEDDING_MODEL
