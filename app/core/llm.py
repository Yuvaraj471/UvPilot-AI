from functools import lru_cache

from langchain_google_genai import ChatGoogleGenerativeAI

from app.core.config import settings


@lru_cache
def get_gemini_model() -> ChatGoogleGenerativeAI:
    """Return a cached Gemini chat model instance."""
    return ChatGoogleGenerativeAI(
        model=settings.GEMINI_MODEL,
        google_api_key=settings.GEMINI_API_KEY.get_secret_value(),
    )
