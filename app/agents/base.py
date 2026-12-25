from functools import lru_cache
from typing import TypeVar

from langchain_core.prompts import ChatPromptTemplate
from pydantic import BaseModel

from app.core.llm import get_gemini_model

ResponseT = TypeVar("ResponseT", bound=BaseModel)


@lru_cache
def get_agent_chain(
    system_prompt: str,
    response_schema: type[BaseModel],
):
    """Build and cache a structured LangChain agent."""

    prompt = ChatPromptTemplate.from_messages(
        [
            ("system", system_prompt),
            (
                "human",
                "Analyze the following business context:\n{context}",
            ),
        ]
    )

    structured_model = get_gemini_model().with_structured_output(response_schema)

    return prompt | structured_model


def run_agent(
    system_prompt: str,
    context: str,
    response_schema: type[ResponseT],
) -> ResponseT:
    """Execute an agent and return its structured response."""

    chain = get_agent_chain(system_prompt, response_schema)

    return chain.invoke({"context": context})
