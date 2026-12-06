"""Shared analysis of piano recordings for the CLI and the API."""

from collections.abc import Sequence
from dataclasses import dataclass
from pathlib import Path
from typing import Literal

from musaic.audio.chord_detector import ChordSegment, detect_chords
from musaic.audio.transcriber import transcribe_audio
from musaic.engine.musical_engine import (
    KeyEstimate,
    MatchKind,
    ProgressionMode,
    chord_degrees,
    degrees_to_chords,
    estimate_key,
    rank_next_degrees,
)


@dataclass(frozen=True)
class DetectedChord:
    chord: str | None
    degree: str | None
    start: float
    end: float


@dataclass(frozen=True)
class ChordSuggestion:
    chord: str
    degree: str
    reference_matches: int = 0
    example: tuple[str, ...] = ()
    match_kind: MatchKind = "exact"
    reference_id: str | None = None


@dataclass(frozen=True)
class RecordingAnalysis:
    key: str | None
    progression: list[DetectedChord]
    suggestions: list[ChordSuggestion]
    key_status: Literal["estimated", "tentative", "undetermined"] = "undetermined"
    alternative_key: str | None = None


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
        {"chord": chord.partition("/")[0]}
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

    suggestions = []
    if key is not None:
        boundary = next(
            (index for index in range(len(progression) - 1, -1, -1)
             if progression[index].degree is None),
            -1,
        )
        ending = [event.degree for event in progression[boundary + 1:] if event.degree is not None]
        earlier = [event.degree for event in progression[:max(0, boundary)] if event.degree is not None]
        mode: ProgressionMode = "minor" if key.endswith("m") else "major"
        for match in rank_next_degrees(ending, mode=mode, earlier_degrees=earlier):
            for chord in degrees_to_chords(key, [match.degree]):
                suggestions.append(
                    ChordSuggestion(
                        chord, match.degree, match.reference_matches, match.example, match.match_kind,
                        match.reference_id,
                    )
                )

    return RecordingAnalysis(
        key, progression, suggestions, key_estimate.status, key_estimate.alternative
    )
