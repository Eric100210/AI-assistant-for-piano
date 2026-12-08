"""Pydantic schemas for the API.

⚠️ This file is THE DATA CONTRACT shared with the frontend: it must stay an
exact mirror of ``frontend/src/types.ts``. If you change a field here, remember
to make the equivalent change on the TypeScript side.
"""

from typing import Annotated, Literal

from pydantic import BaseModel, Field

from musaic.engine.chordseqai import MAX_CONTINUATION_LENGTH, PredictionFilters

ChordSymbol = Annotated[str, Field(min_length=1, max_length=32)]
ContinuationLength = Annotated[int, Field(ge=1, le=MAX_CONTINUATION_LENGTH)]


class ChordEvent(BaseModel):
    """A suggested chord and its degree when a key is available."""

    degree: str | None
    chord: str


class DetectedChord(BaseModel):
    """A chord, optionally tied to a timed audio segment."""

    chord: str | None
    degree: str | None
    start: float | None
    end: float | None


class PredictionBranch(BaseModel):
    prefix: list[str]
    choices: list[str]


class Suggestion(BaseModel):
    """Ranked suggestions for the continuation of the progression."""

    candidates: list[ChordEvent]
    rationale: str
    continuations: list[list[ChordEvent]] = Field(default_factory=list)
    branches: list[PredictionBranch] = Field(default_factory=list)


class Analysis(BaseModel):
    """Full result of an audio or manual progression analysis."""

    fileName: str
    keyRoot: str | None
    keyMode: Literal["major", "minor"] | None
    keyStatus: Literal["estimated", "tentative", "undetermined"] = "undetermined"
    alternativeKey: str | None = None
    progression: list[DetectedChord]
    suggestion: Suggestion
    filters: PredictionFilters | None = None
    continuationLength: ContinuationLength = 1


class PredictionOptions(BaseModel):
    genres: tuple[str, ...]
    decades: tuple[str, ...]
    maxContinuationLength: int = MAX_CONTINUATION_LENGTH


class PredictionRequest(BaseModel):
    """Request new suggestions for an already analyzed progression."""

    analysis: Analysis
    filters: PredictionFilters
    continuationLength: ContinuationLength | None = None


class ExploreBranchRequest(BaseModel):
    progression: list[str | None] = Field(min_length=1)
    prefix: list[ChordSymbol] = Field(min_length=1, max_length=MAX_CONTINUATION_LENGTH - 1)
    filters: PredictionFilters | None = None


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

    chords: list[ChordSymbol] = Field(min_length=1)
    filters: PredictionFilters | None = None
    continuationLength: ContinuationLength = 1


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
