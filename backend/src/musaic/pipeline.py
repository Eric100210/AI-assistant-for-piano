"""Shared analysis of piano recordings for the CLI and the API."""

import logging
from collections.abc import Sequence
from dataclasses import dataclass, replace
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
    predict_next_chords,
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
    suggestions: list[ChordSuggestion]
    key_status: Literal["estimated", "tentative", "undetermined"] = "undetermined"
    alternative_key: str | None = None
    suggestion_error: str | None = None
    filters: PredictionFilters | None = None


def analyze_recording(
    audio_path: str | Path, *, filters: PredictionFilters | None = None,
) -> RecordingAnalysis:
    notes = transcribe_audio(audio_path)
    key_estimate = estimate_key(note["pitch"] for note in notes)
    return analyze_progression(detect_chords(notes), key_estimate, filters=filters)


def analyze_progression(
    segments: Sequence[ChordSegment], key_estimate: KeyEstimate, *,
    filters: PredictionFilters | None = None,
) -> RecordingAnalysis:
    """Derive degrees and suggestions from timed chords."""
    progression = [
        DetectedChord(segment["chord"], None, segment["start"], segment["end"])
        for segment in segments
    ]
    return analyze_chords(progression, key_estimate, filters=filters)


def analyze_manual_progression(
    chords: Sequence[str], *, filters: PredictionFilters | None = None,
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
    return analyze_chords(progression, estimate_key(pitches), filters=filters)


def analyze_chords(
    progression: list[DetectedChord], key_estimate: KeyEstimate, *,
    filters: PredictionFilters | None = None,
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
        predicted = predict_next_chords([event.chord for event in progression], filters=filters)
    except ChordModelError as error:
        logger.exception("Could not suggest the next chord")
        return RecordingAnalysis(
            key, progression, [], key_estimate.status, key_estimate.alternative, str(error),
            filters=filters,
        )

    candidate_degrees = (
        chord_degrees(key, ({"chord": split_bass(chord)[0]} for chord in predicted))
        if key else [None] * len(predicted)
    )
    suggestions = [
        ChordSuggestion(chord, degree) for chord, degree in zip(predicted, candidate_degrees)
    ]
    return RecordingAnalysis(
        key, progression, suggestions, key_estimate.status, key_estimate.alternative,
        filters=filters,
    )
