"""Contextual piano improvisation chat powered by Ollama."""

from collections.abc import Sequence
from dataclasses import dataclass
from functools import lru_cache
from typing import Literal

from ollama import Client, Message

from musaic.config import LLM_MODEL, OLLAMA_BASE_URL, SEMIS
from musaic.engine.tonality import degrees_to_chords

SYSTEM_PROMPT = (
    "You are a practical piano improvisation teacher. Reply in the language of the original "
    "question unless the user requests another. Treat the analysis as evidence, "
    "and use only the details relevant to the question. When discussing a suggested chord, "
    "distinguish the chords in the progression from the model's predictions. "
    "The continuations are the main suggestions in ranked order. The analysis tree lists "
    "chords available after each exact prefix of new chords. An empty prefix is the starting "
    "progression. A missing branch has not been evaluated. Distinguish options from the tree "
    "from any new variations you propose. "
    "Explain their musical effect. Give a short playable example and a variation when "
    "that helps. Check chord spellings and use Roman-numeral "
    "case to distinguish major and minor chords. Examples from a different key must be "
    "transposed before use. Always follow the verified facts when provided. "
    "If the evidence is insufficient, explain what remains uncertain."
)


@dataclass(frozen=True)
class RecordingContext:
    summary: str
    key_mode: Literal["major", "minor"] | None
    key_root: str | None = None


@lru_cache(maxsize=1)
def get_client() -> Client:
    return Client(host=OLLAMA_BASE_URL)


def answer_question(
    query: str, history: Sequence[Message], *, context: RecordingContext | None = None
) -> str:
    instructions = SYSTEM_PROMPT
    if context and context.key_mode == "minor" and context.key_root in SEMIS:
        key = f"{context.key_root}m"
        natural, harmonic = degrees_to_chords(key, ["v", "V"])
        instructions += (
            f" Verified facts for this key: in {key} natural minor, v is {natural}. "
            f"In {key} harmonic minor, V is {harmonic}, with the raised seventh of the scale. "
            f"When comparing these sounds, use {key} → {natural} → {key} and "
            f"{key} → {harmonic} → {key} as the playable examples."
        )

    question = f"Original question: {query}"
    if context:
        question += f"\nProgression analysis: {context.summary}"

    response = get_client().chat(
        model=LLM_MODEL,
        messages=[
            Message(role="system", content=instructions),
            *history,
            Message(role="user", content=question),
        ],
        options={"temperature": 0},
    )
    return response.message.content or ""
