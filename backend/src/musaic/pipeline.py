"""Analyze piano recordings and manually entered chord progressions."""

import logging
from collections.abc import Sequence
from dataclasses import dataclass, field, replace
from pathlib import Path
from typing import Literal

from pychord import Chord
from pychord.utils import note_to_val

from musaic.audio.chord_detector import ChordSegment, detect_chords
from musaic.audio.transcriber import transcribe_audio
from musaic.engine.chordseqai import (
    ChordModelError,
    PredictionFilters,
    configured_filters,
    predict_continuations,
)
from musaic.engine.tonality import KeyEstimate, chord_degrees, estimate_key, split_bass

logger = logging.getLogger(__name__)


@dataclass(frozen=True)
class DetectedChord:
    chord: str | None
    degree: str | None
    start: float | None = None
    end: float | None = None


@dataclass(frozen=True)
class ChordSuggestion:
    chord: str
    degree: str | None


@dataclass(frozen=True)
class RecordingAnalysis:
    key: str | None
    progression: list[DetectedChord]
    continuations: list[list[ChordSuggestion]]
    key_status: Literal["estimated", "tentative", "undetermined"] = "undetermined"
    alternative_key: str | None = None
    suggestion_error: str | None = None
    filters: PredictionFilters | None = None
    continuation_length: int = 1
    branches: dict[tuple[str, ...], tuple[str, ...]] = field(default_factory=dict)

    @property
    def suggestions(self) -> list[ChordSuggestion]:
        return [sequence[0] for sequence in self.continuations if len(sequence) == 1]


def analyze_recording(
    audio_path: str | Path, *, filters: PredictionFilters | None = None, length: int = 1,
) -> RecordingAnalysis:
    notes = transcribe_audio(audio_path)
    key_estimate = estimate_key(note["pitch"] for note in notes)
    return analyze_progression(detect_chords(notes), key_estimate, filters=filters, length=length)


def analyze_progression(
    segments: Sequence[ChordSegment], key_estimate: KeyEstimate, *,
    filters: PredictionFilters | None = None, length: int = 1,
) -> RecordingAnalysis:
    """Derive degrees and suggestions from timed chords."""
    progression = [
        DetectedChord(segment["chord"], None, segment["start"], segment["end"])
        for segment in segments
    ]
    return analyze_chords(progression, key_estimate, filters=filters, length=length)


def analyze_manual_progression(
    chords: Sequence[str], *, filters: PredictionFilters | None = None, length: int = 1,
) -> RecordingAnalysis:
    """Estimate a key from the chosen chords and predict their continuation."""
    pitches: list[int] = []
    for chord in chords:
        symbol, bass = split_bass(chord)
        try:
            notes = set(Chord(symbol.replace("6/9", "69")).components())
            if bass is not None:
                notes.add(bass)
            chord_pitches = [note_to_val(note) for note in notes]
        except ValueError:
            # Some model aliases are outside the notation accepted by PyChord.
            continue
        pitches.extend(chord_pitches)
    progression = [DetectedChord(chord, None) for chord in chords]
    return analyze_chords(progression, estimate_key(pitches), filters=filters, length=length)


def analyze_chords(
    progression: list[DetectedChord], key_estimate: KeyEstimate, *,
    filters: PredictionFilters | None = None, length: int = 1,
) -> RecordingAnalysis:
    key = key_estimate.key
    if key:
        labeled = (
            {"chord": split_bass(event.chord)[0]}
            for event in progression
            if event.chord is not None
        )
        degrees = chord_degrees(key, labeled)
        progression = [
            replace(event, degree=next(degrees)) if event.chord is not None else event
            for event in progression
        ]

    try:
        filters = filters if filters is not None else configured_filters()
        predicted = predict_continuations(
            [event.chord for event in progression], filters=filters, length=length,
        )
    except ChordModelError as error:
        logger.exception("Could not suggest a chord continuation")
        return RecordingAnalysis(
            key, progression, [], key_estimate.status, key_estimate.alternative, str(error),
            filters=filters, continuation_length=length,
        )

    continuations = []
    for sequence in predicted.sequences:
        degrees = (
            chord_degrees(key, ({"chord": split_bass(chord)[0]} for chord in sequence))
            if key else [None] * len(sequence)
        )
        continuations.append([ChordSuggestion(chord, degree) for chord, degree in zip(sequence, degrees)])
    return RecordingAnalysis(
        key, progression, continuations, key_estimate.status, key_estimate.alternative,
        filters=filters, continuation_length=length, branches=predicted.branches,
    )
