"""Shared analysis of piano recordings for the CLI and the API."""

import logging
from collections.abc import Sequence
from dataclasses import dataclass
from pathlib import Path
from typing import Literal

from musaic.audio.chord_detector import ChordSegment, detect_chords
from musaic.audio.transcriber import transcribe_audio
from musaic.engine.chordseqai import ChordModelError, predict_next_chords
from musaic.engine.tonality import KeyEstimate, chord_degrees, estimate_key, split_bass

logger = logging.getLogger(__name__)


@dataclass(frozen=True)
class DetectedChord:
    chord: str | None
    degree: str | None
    start: float
    end: float


@dataclass(frozen=True)
class ChordSuggestion:
    chord: str
    degree: str | None


@dataclass(frozen=True)
class RecordingAnalysis:
    key: str | None
    progression: list[DetectedChord]
    suggestions: list[ChordSuggestion]
    key_status: Literal["estimated", "tentative", "undetermined"] = "undetermined"
    alternative_key: str | None = None
    suggestion_error: str | None = None


def analyze_recording(audio_path: str | Path) -> RecordingAnalysis:
    notes = transcribe_audio(audio_path)
    key_estimate = estimate_key(note["pitch"] for note in notes)
    return analyze_progression(detect_chords(notes), key_estimate)


def analyze_progression(
    segments: Sequence[ChordSegment], key_estimate: KeyEstimate
) -> RecordingAnalysis:
    """Derive degrees and suggestions from timed chords."""
    key = key_estimate.key
    labeled = (
        {"chord": split_bass(chord)[0]}
        for segment in segments
        if (chord := segment["chord"]) is not None
    )
    degrees = chord_degrees(key, labeled) if key else iter(())
    progression = [
        DetectedChord(
            segment["chord"],
            next(degrees, None) if segment["chord"] is not None else None,
            segment["start"],
            segment["end"],
        )
        for segment in segments
    ]

    try:
        predicted = predict_next_chords([event.chord for event in progression])
    except ChordModelError as error:
        logger.exception("Could not suggest the next chord")
        return RecordingAnalysis(
            key, progression, [], key_estimate.status, key_estimate.alternative, str(error)
        )

    candidate_degrees = (
        chord_degrees(key, ({"chord": split_bass(chord)[0]} for chord in predicted))
        if key else [None] * len(predicted)
    )
    suggestions = [
        ChordSuggestion(chord, degree) for chord, degree in zip(predicted, candidate_degrees)
    ]
    return RecordingAnalysis(
        key, progression, suggestions, key_estimate.status, key_estimate.alternative
    )
