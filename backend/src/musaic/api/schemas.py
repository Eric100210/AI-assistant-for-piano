"""Pydantic schemas for the API.

⚠️ This file is THE DATA CONTRACT shared with the frontend: it must stay an
exact mirror of ``frontend/src/types.ts``. If you change a field here, remember
to make the equivalent change on the TypeScript side.
"""

from typing import Annotated, Literal

from pydantic import BaseModel, Field


class ChordEvent(BaseModel):
    """A chord expressed both as a degree and as a chord name."""

    degree: str | None
    chord: str
    referenceMatches: int = 0
    example: tuple[str, ...] = ()
    matchKind: Literal["exact", "similar", "short", "gap", "model"] = "exact"
    referenceId: str | None = None


class DetectedChord(BaseModel):
    """A chord, optionally tied to a timed audio segment."""

    chord: str | None
    degree: str | None
    start: float | None
    end: float | None


class Suggestion(BaseModel):
    """Ranked suggestions for the continuation of the progression."""

    candidates: list[ChordEvent]
    rationale: str


class Analysis(BaseModel):
    """Full result of an audio analysis (``POST /api/analyze`` response)."""

    fileName: str
    keyRoot: str | None
    keyMode: Literal["major", "minor"] | None
    keyStatus: Literal["estimated", "tentative", "undetermined"] = "undetermined"
    alternativeKey: str | None = None
    progression: list[DetectedChord]
    suggestion: Suggestion


class ChordCorrection(BaseModel):
    """Replace the label of an existing harmonic segment."""

    analysis: Analysis
    index: int = Field(ge=0)
    chord: str | None = Field(max_length=32)


class ChordInsertion(BaseModel):
    """Insert a chord at an index in the recording's progression."""

    analysis: Analysis
    index: int = Field(ge=0)
    chord: str = Field(min_length=1, max_length=32)
    start: float = Field(ge=0, allow_inf_nan=False)
    end: float = Field(gt=0, allow_inf_nan=False)
    duration: float | None = Field(default=None, gt=0, allow_inf_nan=False)


class ManualProgression(BaseModel):
    """Chord symbols in playing order."""

    chords: list[Annotated[str, Field(min_length=1, max_length=32)]] = Field(min_length=1)


class ChatMessage(BaseModel):
    """A message in the conversation with the theory assistant."""

    id: str
    role: Literal["user", "assistant"]
    content: str


class ChatRequest(BaseModel):
    """Request body for ``POST /api/chat``."""

    query: str
    history: list[ChatMessage] = Field(default_factory=list)
    analysis: Analysis | None = None


class ChatResponse(BaseModel):
    """Response from ``POST /api/chat``."""

    response: str
