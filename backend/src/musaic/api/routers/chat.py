"""Chat route for the theory assistant."""

from fastapi import APIRouter
from ollama import Message

from musaic.api.schemas import ChatRequest, ChatResponse
from musaic.chat import RecordingContext, answer_question

router = APIRouter(tags=["chat"])


@router.post("/chat", response_model=ChatResponse)
def chat(payload: ChatRequest) -> ChatResponse:
    """Answer a question about the progression.

    The API is stateless: the frontend sends the conversation history in
    ``payload.history`` with every request.
    """
    history = [Message(role=message.role, content=message.content) for message in payload.history]
    context = None
    if (analysis := payload.analysis) is not None:
        context = RecordingContext(
            summary=analysis.model_dump_json(exclude={"fileName": True, "suggestion": {"branches"}}),
            key_mode=analysis.keyMode,
            key_root=analysis.keyRoot,
        )
    response = answer_question(payload.query, history, context=context)
    return ChatResponse(response=response)
