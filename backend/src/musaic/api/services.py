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
    ChordInsertion,
    DetectedChord,
    ExploreBranchRequest,
    PredictionBranch,
    Suggestion,
)
from musaic.audio.chord_detector import ChordSegment
from musaic.config import SEMIS
from musaic.engine.chordseqai import PredictionFilters, manual_chords, predict_continuations
from musaic.engine.tonality import KeyEstimate, enharmonic_to_sharp
from musaic.pipeline import (
    DetectedChord as AnalyzedChord,
    RecordingAnalysis,
    analyze_chords,
    analyze_manual_progression,
    analyze_progression,
    analyze_recording,
)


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


def analyze_audio(
    audio_path: Path, file_name: str, *, filters: PredictionFilters | None = None, length: int = 1,
) -> Analysis:
    return _build_analysis(analyze_recording(audio_path, filters=filters, length=length), file_name)


def analyze_manual(
    chords: list[str], *, filters: PredictionFilters | None = None, length: int = 1,
) -> Analysis:
    result = analyze_manual_progression(manual_chords(chords), filters=filters, length=length)
    return _build_analysis(result, "Manual progression")


def refresh_suggestions(analysis: Analysis, filters: PredictionFilters, length: int | None) -> Analysis:
    progression = [
        AnalyzedChord(event.chord, event.degree, event.start, event.end)
        for event in analysis.progression
    ]
    result = analyze_chords(
        progression, _key_estimate(analysis), filters=filters,
        length=analysis.continuationLength if length is None else length,
    )
    return _build_analysis(result, analysis.fileName)


def explore_branch(request: ExploreBranchRequest) -> PredictionBranch:
    prefix = manual_chords(request.prefix)
    result = predict_continuations(request.progression, filters=request.filters, prefix=prefix)
    return PredictionBranch(prefix=prefix, choices=list(result.branches.get((), ())))


def correct_chord(correction: ChordCorrection) -> Analysis:
    analysis = correction.analysis
    if correction.index >= len(analysis.progression):
        raise ValueError("This chord segment is no longer available.")

    segments = _chord_segments(analysis)
    segments[correction.index]["chord"] = (
        _normalize_chord(correction.chord) if correction.chord is not None else None
    )
    return _reanalyze_progression(analysis, segments)


def insert_chord(insertion: ChordInsertion) -> Analysis:
    analysis = insertion.analysis
    index = insertion.index
    start, end = insertion.start, insertion.end
    if index > len(analysis.progression):
        raise ValueError("This insertion point is no longer available.")
    if end <= start:
        raise ValueError("The end time must be after the start time.")
    if insertion.duration is not None and end > insertion.duration:
        raise ValueError("The chord must end within the recording.")

    chord = _normalize_chord(insertion.chord)
    segments = _chord_segments(analysis)
    previous = segments[index - 1] if index > 0 else None
    following = segments[index] if index < len(segments) else None
    if (previous is not None and start <= previous["start"]) or (
        following is not None and end >= following["end"]
    ):
        raise ValueError("Choose times that leave room for the neighboring chords.")

    if previous is not None:
        previous["end"] = min(previous["end"], start)
    if following is not None:
        following["start"] = max(following["start"], end)
    segments.insert(index, {"chord": chord, "start": start, "end": end})
    return _reanalyze_progression(analysis, segments)


def _normalize_chord(chord: str) -> str:
    chord = chord.strip().replace("♭", "b").replace("♯", "#")
    symbol, slash, bass = chord.rpartition("/")
    if not slash or bass == "9":
        symbol, slash, bass = chord, "", ""
    symbol = symbol[:1].upper() + symbol[1:]
    bass = bass[:1].upper() + bass[1:]
    try:
        chord_to_parse = symbol.replace("6/9", "69")
        if "/" in chord_to_parse:
            raise ValueError("Invalid chord extension.")
        parsed = Chord(chord_to_parse)
        if enharmonic_to_sharp(parsed.root) not in SEMIS:
            raise ValueError("Invalid root.")
        if slash and enharmonic_to_sharp(bass) not in SEMIS:
            raise ValueError("Invalid bass note.")
    except ValueError as error:
        raise ValueError("Enter a chord symbol such as Am, Bb7 or C/E.") from error
    return symbol + slash + bass


def _chord_segments(analysis: Analysis) -> list[ChordSegment]:
    segments: list[ChordSegment] = []
    for event in analysis.progression:
        if event.start is None or event.end is None:
            raise ValueError("This edit requires a timed recording.")
        segments.append({"chord": event.chord, "start": event.start, "end": event.end})
    return segments


def _reanalyze_progression(analysis: Analysis, segments: list[ChordSegment]) -> Analysis:
    result = analyze_progression(
        segments, _key_estimate(analysis), filters=analysis.filters, length=analysis.continuationLength,
    )
    return _build_analysis(result, analysis.fileName)


def _key_estimate(analysis: Analysis) -> KeyEstimate:
    key = None
    if analysis.keyRoot is not None:
        root = enharmonic_to_sharp(analysis.keyRoot)
        if root not in SEMIS:
            raise ValueError("The estimated key has an invalid root.")
        key = root + ("m" if analysis.keyMode == "minor" else "")

    return KeyEstimate(key, analysis.keyStatus, analysis.alternativeKey)


def _build_analysis(result: RecordingAnalysis, file_name: str) -> Analysis:
    key_root, key_mode = _parse_key(result.key) if result.key else (None, None)
    continuations = [
        [ChordEvent(chord=event.chord, degree=event.degree) for event in sequence]
        for sequence in result.continuations
    ]
    candidates = [sequence[0] for sequence in continuations if len(sequence) == 1]

    if continuations:
        rationale = (
            "Our model ranked these continuations from the final confirmed chords."
        )
        if any(len(sequence) < result.continuation_length for sequence in continuations):
            rationale += " Repeated loops are shown once."
    elif result.suggestion_error:
        rationale = result.suggestion_error
    elif not result.progression:
        rationale = "No chords were detected in this recording."
    elif result.progression[-1].chord is None:
        rationale = (
            "The ending is harmonically unclear, so no continuation was inferred."
        )
    else:
        rationale = "Our model could not match the final chord to its vocabulary."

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
        suggestion=Suggestion(
            candidates=candidates, rationale=rationale, continuations=continuations,
            branches=[
                PredictionBranch(prefix=list(prefix), choices=list(choices))
                for prefix, choices in result.branches.items()
            ],
        ),
        filters=result.filters,
        continuationLength=result.continuation_length,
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
