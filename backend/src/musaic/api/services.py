"""Adapt application results to the HTTP schemas."""

from pathlib import Path
from typing import Literal

from langchain_core.messages import AIMessage, BaseMessage, HumanMessage
from pychord import Chord

from musaic.api.schemas import (
    Analysis,
    ChatMessage,
    ChordCorrection,
    ChordEvent,
    DetectedChord,
    Suggestion,
)
from musaic.audio.chord_detector import ChordSegment
from musaic.config import SEMIS
from musaic.engine.musical_engine import KeyEstimate, enharmonic_to_sharp
from musaic.pipeline import RecordingAnalysis, analyze_progression, analyze_recording


def _parse_key(key: str) -> tuple[str, Literal["major", "minor"]]:
    """Split the key returned by the engine into ``(root, mode)``.

    The engine returns e.g. ``"C"`` (major) or ``"Am"`` (minor): minor mode is
    indicated by a trailing ``"m"``.

    Expected examples:
        "C"  -> ("C",  "major")
        "F#" -> ("F#", "major")
        "Am" -> ("A",  "minor")
        "Cm" -> ("C",  "minor")
    """
    if key.endswith("m"):
        return key[:-1], "minor"
    return key, "major"


def analyze_audio(audio_path: Path, file_name: str) -> Analysis:
    return _build_analysis(analyze_recording(audio_path), file_name)


def correct_chord(correction: ChordCorrection) -> Analysis:
    analysis = correction.analysis
    if correction.index >= len(analysis.progression):
        raise ValueError("This chord segment is no longer available.")

    chord = correction.chord
    if chord is not None:
        chord = chord.strip().replace("♭", "b").replace("♯", "#")
        symbol, slash, bass = chord.partition("/")
        symbol = symbol[:1].upper() + symbol[1:]
        bass = bass[:1].upper() + bass[1:]
        try:
            parsed = Chord(symbol)
            if enharmonic_to_sharp(parsed.root) not in SEMIS:
                raise ValueError("Invalid root.")
            if slash and enharmonic_to_sharp(bass) not in SEMIS:
                raise ValueError("Invalid bass note.")
        except ValueError as error:
            raise ValueError("Enter a chord symbol such as Am, Bb7 or C/E.") from error
        chord = symbol + slash + bass

    key = None
    if analysis.keyRoot is not None:
        root = enharmonic_to_sharp(analysis.keyRoot)
        if root not in SEMIS:
            raise ValueError("The estimated key has an invalid root.")
        key = root + ("m" if analysis.keyMode == "minor" else "")

    segments: list[ChordSegment] = [
        {"chord": event.chord, "start": event.start, "end": event.end}
        for event in analysis.progression
    ]
    segments[correction.index]["chord"] = chord
    key_estimate = KeyEstimate(key, analysis.keyStatus, analysis.alternativeKey)
    return _build_analysis(analyze_progression(segments, key_estimate), analysis.fileName)


def _build_analysis(result: RecordingAnalysis, file_name: str) -> Analysis:
    key_root, key_mode = _parse_key(result.key) if result.key else (None, None)
    candidates = [
        ChordEvent(
            chord=event.chord,
            degree=event.degree,
            referenceMatches=event.reference_matches,
            example=event.example,
            matchKind=event.match_kind,
            referenceId=event.reference_id,
        )
        for event in result.suggestions
    ]

    if candidates:
        rationale = {
            "exact": "Exact match for the last three harmonic degrees.",
            "similar": "Suggested by analogy with the closest reference progressions.",
            "short": "Based on a reference with the same final two harmonic degrees.",
            "gap": (
                "Suggested by analogy with references that end on the same chord. "
                "Earlier confirmed chords help rank them across the unclear passage."
            ),
        }[candidates[0].matchKind]
        if result.key_status == "tentative":
            rationale += " These suggestions use the tentative key."
    elif not result.progression:
        rationale = "No chords were detected in this recording."
    elif result.progression[-1].chord is None:
        rationale = "The ending is harmonically unclear, so no continuation was inferred."
    elif result.key is None:
        rationale = "The key is undetermined, so no continuation was inferred."
    else:
        rationale = "No sufficiently similar reference progression was found."

    return Analysis(
        fileName=file_name,
        keyRoot=key_root,
        keyMode=key_mode,
        keyStatus=result.key_status,
        alternativeKey=result.alternative_key,
        progression=[
            DetectedChord(
                chord=event.chord, degree=event.degree, start=event.start, end=event.end
            )
            for event in result.progression
        ],
        suggestion=Suggestion(candidates=candidates, rationale=rationale),
    )


def build_history_messages(history: list[ChatMessage]) -> list[BaseMessage]:
    """Convertit l'historique (contrat API) en messages LangChain.

    Le front envoie l'historique à chaque requête : l'API reste sans état.
    """
    messages: list[BaseMessage] = []
    for message in history:
        if message.role == "user":
            messages.append(HumanMessage(content=message.content))
        else:
            messages.append(AIMessage(content=message.content))
    return messages
