"""Audio and manual progression analysis routes."""

import tempfile
from pathlib import Path
from typing import Annotated

from fastapi import APIRouter, File, HTTPException, Query, UploadFile

from musaic.api.schemas import (
    Analysis,
    ChordCorrection,
    ChordInsertion,
    ExploreBranchRequest,
    ManualProgression,
    PredictionBranch,
    PredictionOptions,
    PredictionRequest,
)
from musaic.api.services import (
    analyze_audio,
    analyze_manual,
    correct_chord,
    explore_branch,
    insert_chord,
    refresh_suggestions,
)
from musaic.audio.transcriber import AudioDecodeError
from musaic.engine.chordseqai import (
    DECADES, GENRES, MAX_CONTINUATION_LENGTH, ChordModelError, PredictionFilters, chord_catalog,
)

router = APIRouter(tags=["analysis"])

# Formats allowed by the frontend (see UploadPanel.tsx).
ALLOWED_SUFFIXES = {".mp3", ".wav", ".m4a", ".flac", ".ogg"}
MAX_UPLOAD_BYTES = 25_000_000
COPY_CHUNK_BYTES = 1024 * 1024
UPLOAD_LIMIT_DETAIL = "Audio files must be 25 MB or smaller."


@router.post("/analyze", response_model=Analysis)
def analyze(
    file: UploadFile = File(...), genre: str | None = None, decade: str | None = None,
    length: Annotated[int, Query(alias="continuationLength", ge=1, le=MAX_CONTINUATION_LENGTH)] = 1,
) -> Analysis:
    """Analyze an audio file and return the key, chords and suggestion.

    The frontend sends the file as ``multipart/form-data`` in the ``file`` field.
    """
    suffix = Path(file.filename or "").suffix.lower()
    if suffix not in ALLOWED_SUFFIXES:
        raise HTTPException(
            status_code=400,
            detail=(
                f"Unsupported audio format: '{suffix or 'unknown'}'. "
                f"Accepted formats: {', '.join(sorted(ALLOWED_SUFFIXES))}."
            ),
        )

    if file.size is not None and file.size > MAX_UPLOAD_BYTES:
        raise HTTPException(status_code=413, detail=UPLOAD_LIMIT_DETAIL)

    try:
        # An empty query field explicitly clears the server defaults.
        filters = (
            PredictionFilters(genre, decade) if genre is not None or decade is not None else None
        )
    except ValueError as error:
        raise HTTPException(status_code=422, detail=str(error)) from error

    # Basic Pitch takes a path. Keep the copy scoped to this request.
    with tempfile.TemporaryDirectory() as directory:
        audio_path = Path(directory) / f"recording{suffix}"
        size = 0
        with audio_path.open("wb") as output:
            while chunk := file.file.read(COPY_CHUNK_BYTES):
                size += len(chunk)
                if size > MAX_UPLOAD_BYTES:
                    raise HTTPException(status_code=413, detail=UPLOAD_LIMIT_DETAIL)
                output.write(chunk)

        if size == 0:
            raise HTTPException(status_code=422, detail="The audio file is empty.")
        try:
            return analyze_audio(
                audio_path, file_name=file.filename or audio_path.name, filters=filters, length=length,
            )
        except AudioDecodeError as error:
            raise HTTPException(status_code=422, detail=str(error)) from error


@router.get("/chords")
def list_chords() -> tuple[tuple[str, ...], ...]:
    """List selectable chords and their alternate spellings."""
    try:
        return chord_catalog()
    except ChordModelError as error:
        raise HTTPException(status_code=503, detail=str(error)) from error


@router.get("/prediction-options", response_model=PredictionOptions)
def list_prediction_options() -> PredictionOptions:
    return PredictionOptions(genres=GENRES, decades=DECADES)


@router.post("/analyze/suggest", response_model=Analysis)
def suggest_again(request: PredictionRequest) -> Analysis:
    try:
        return refresh_suggestions(request.analysis, request.filters, request.continuationLength)
    except ValueError as error:
        raise HTTPException(status_code=422, detail=str(error)) from error


@router.post("/analyze/explore", response_model=PredictionBranch)
def explore_continuation(request: ExploreBranchRequest) -> PredictionBranch:
    """Score the next choices on one selected branch."""
    try:
        return explore_branch(request)
    except ChordModelError as error:
        raise HTTPException(status_code=503, detail=str(error)) from error
    except ValueError as error:
        raise HTTPException(status_code=422, detail=str(error)) from error


@router.post("/analyze/manual", response_model=Analysis)
def analyze_manual_input(progression: ManualProgression) -> Analysis:
    """Analyze the pianist's selected chord symbols."""
    try:
        return analyze_manual(
            progression.chords, filters=progression.filters, length=progression.continuationLength,
        )
    except ChordModelError as error:
        raise HTTPException(status_code=503, detail=str(error)) from error
    except ValueError as error:
        raise HTTPException(status_code=422, detail=str(error)) from error


@router.post("/analyze/correct", response_model=Analysis)
def correct_analysis(correction: ChordCorrection) -> Analysis:
    """Refresh the analysis after the pianist corrects a chord label."""
    try:
        return correct_chord(correction)
    except ValueError as error:
        raise HTTPException(status_code=422, detail=str(error)) from error


@router.post("/analyze/insert", response_model=Analysis)
def insert_into_analysis(insertion: ChordInsertion) -> Analysis:
    """Refresh the analysis after the pianist adds a timed chord."""
    try:
        return insert_chord(insertion)
    except ValueError as error:
        raise HTTPException(status_code=422, detail=str(error)) from error
