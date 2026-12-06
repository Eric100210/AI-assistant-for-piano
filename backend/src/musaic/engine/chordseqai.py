"""Predict the next chord with ChordSeqAI's local ONNX exports."""

import ast
import re
from collections.abc import Sequence
from dataclasses import dataclass
from functools import lru_cache

import numpy as np
import onnxruntime as ort
from onnxruntime.capi import onnxruntime_pybind11_state as ort_errors
from pychord import Chord

from musaic.config import CHORDSEQAI_ASSETS, CHORDSEQAI_DECADE, CHORDSEQAI_GENRE, SEMIS
from musaic.engine.tonality import enharmonic_to_sharp, split_bass, split_chord

CONTEXT_SIZE = 256
SUGGESTION_COUNT = 3

# The conditional export uses the order defined in ChordSeqAI's src/data/conditions.ts.
GENRES = (
    "rock", "folk", "pop", "soundtrack", "r&b, funk & soul", "country", "jazz",
    "experimental", "religious music", "reggae & ska", "hip hop", "electronic",
    "comedy", "metal", "blues", "world music", "disco", "classical", "new age",
    "darkwave",
)
DECADES = tuple(str(year) for year in range(1950, 2030, 10))
QUALITY_ALIASES = {
    "maj": "", "M": "", "min": "m", "-": "m", "M7": "maj7",
    "m7b5": "m7-5", "sus": "sus4", "°": "dim", "°7": "dim7", "69": "6/9",
}
FLAT_SPELLINGS = {"A#": "Bb", "C#": "Db", "D#": "Eb", "F#": "Gb", "G#": "Ab"}
SINGLE_NOTE = re.compile(r"[A-G]#?3")


class ChordModelError(RuntimeError):
    """ChordSeqAI could not produce a prediction."""


@dataclass(frozen=True)
class PredictionFilters:
    genre: str | None = None
    decade: str | None = None

    def __post_init__(self) -> None:
        genre = (self.genre or "").strip().casefold() or None
        decade = (self.decade or "").strip() or None
        if genre is not None and genre not in GENRES:
            raise ValueError("Choose a style from the prediction options.")
        if decade is not None and decade not in DECADES:
            raise ValueError("Choose a decade between the 1950s and the 2020s.")
        object.__setattr__(self, "genre", genre)
        object.__setattr__(self, "decade", decade)


def configured_filters() -> PredictionFilters:
    try:
        return PredictionFilters(CHORDSEQAI_GENRE, CHORDSEQAI_DECADE)
    except ValueError as error:
        raise ChordModelError("Check MUSAIC_CHORD_GENRE and MUSAIC_CHORD_DECADE.") from error


@lru_cache(maxsize=1)
def _vocabulary() -> tuple[dict[int, list[str]], dict[str, int]]:
    source = (CHORDSEQAI_ASSETS / "token_to_chord.ts").read_text(encoding="utf-8")
    # The exported object is a data literal with quoted keys and trailing commas.
    literal = source.partition("=")[2].strip().removesuffix(";")
    vocabulary: dict[int, list[str]] = {
        int(token): labels for token, labels in ast.literal_eval(literal).items()
    }
    if not vocabulary or set(vocabulary) != set(range(len(vocabulary))):
        raise ValueError("Invalid ChordSeqAI vocabulary.")
    return vocabulary, {
        label: token for token, labels in vocabulary.items() for label in labels
    }


@lru_cache(maxsize=2)
def _session(conditional: bool) -> ort.InferenceSession:
    filename = "conditional_small.onnx" if conditional else "transformer_small.onnx"
    options = ort.SessionOptions()
    options.intra_op_num_threads = 1
    return ort.InferenceSession(
        str(CHORDSEQAI_ASSETS / filename), options, providers=["CPUExecutionProvider"]
    )


@lru_cache(maxsize=1)
def chord_catalog() -> tuple[tuple[str, ...], ...]:
    """Group chord spellings by token for manual selection."""
    vocabulary, _ = _manual_vocabulary()

    groups = []
    for labels in vocabulary.values():
        if SINGLE_NOTE.fullmatch(labels[0]):
            continue
        primary = _playable_label(labels) or labels[0]
        aliases = dict.fromkeys((primary, *labels))
        for label in labels:
            symbol, bass = split_bass(label)
            root, quality = split_chord(symbol)
            if quality == "m7-5":
                quality = "m7b5"
            flat_label = FLAT_SPELLINGS.get(root, root) + quality
            if bass is not None:
                flat_label += "/" + FLAT_SPELLINGS.get(bass, bass)
            aliases[flat_label] = None
        groups.append(tuple(aliases))

    def chord_order(group: tuple[str, ...]) -> tuple[int, int, str]:
        root, _ = split_chord(group[0])
        pitch = enharmonic_to_sharp(root)
        return (SEMIS.index(pitch) if pitch in SEMIS else len(SEMIS), len(group[0]), group[0])

    return tuple(sorted(groups, key=chord_order))


def manual_chords(progression: Sequence[str]) -> list[str]:
    """Validate visible chord symbols before using them as model input."""
    _, tokens = _manual_vocabulary()
    chords = []
    for symbol in progression:
        label = symbol.strip().replace("♭", "b").replace("♯", "#")
        label = label[:1].upper() + label[1:]
        if SINGLE_NOTE.fullmatch(label) or _chord_token(label, tokens) is None:
            raise ValueError(f"Choose a chord from the library for {symbol!r}.")
        chords.append(label)
    return chords


def _manual_vocabulary() -> tuple[dict[int, list[str]], dict[str, int]]:
    try:
        return _vocabulary()
    except (OSError, SyntaxError, ValueError) as error:
        raise ChordModelError("The chord library could not be loaded.") from error


def _style(filters: PredictionFilters) -> np.ndarray | None:
    if not filters.genre and not filters.decade:
        return None

    style = np.zeros((1, len(GENRES) + len(DECADES)), dtype=np.float32)
    if filters.genre:
        style[0, GENRES.index(filters.genre)] = 1
    if filters.decade:
        style[0, len(GENRES) + DECADES.index(filters.decade)] = 1
    return style


def _chord_token(chord: str, tokens: dict[str, int]) -> int | None:
    if chord in tokens:
        return tokens[chord]

    symbol, bass = split_bass(chord)
    root, quality = split_chord(symbol)
    root = enharmonic_to_sharp(root)
    symbols = (f"{root}{quality}", f"{root}{QUALITY_ALIASES.get(quality, quality)}")
    for symbol in symbols:
        inversion = f"{symbol}/{enharmonic_to_sharp(bass)}" if bass is not None else symbol
        if inversion in tokens:
            return tokens[inversion]
    return next((tokens[symbol] for symbol in symbols if symbol in tokens), None)


def _playable_label(labels: Sequence[str]) -> str | None:
    for label in labels:
        symbol, _ = split_bass(label)
        try:
            Chord(symbol.replace("6/9", "69"))
        except ValueError:
            continue
        return label
    return None


def predict_next_chords(
    progression: Sequence[str | None], *, filters: PredictionFilters | None = None,
) -> list[str]:
    """Rank distinct continuations of the last uninterrupted, encodable chords."""
    if not progression or progression[-1] is None:
        return []

    try:
        vocabulary, chord_tokens = _vocabulary()
        context: list[int] = []
        for chord in reversed(progression):
            token = _chord_token(chord, chord_tokens) if chord is not None else None
            if token is None:
                break
            if not context or token != context[-1]:
                context.append(token)
            if len(context) == CONTEXT_SIZE - 1:
                break
        if not context:
            return []

        inputs = np.zeros((1, CONTEXT_SIZE), dtype=np.int64)
        inputs[0, 0] = len(vocabulary)  # Start token follows the chord vocabulary.
        inputs[0, 1:len(context) + 1] = context[::-1]
        style = _style(filters if filters is not None else configured_filters())
        session = _session(style is not None)
        names = [entry.name for entry in session.get_inputs()]
        feeds = {names[0]: inputs}
        if style is not None:
            feeds[names[1]] = style
        output = session.run(None, feeds)[0]
        if output.shape != (1, CONTEXT_SIZE, len(vocabulary) + 2):
            raise ValueError("The ChordSeqAI model and vocabulary do not match.")
    except (
        OSError, SyntaxError, ValueError, ort_errors.Fail, ort_errors.InvalidArgument,
        ort_errors.InvalidGraph, ort_errors.InvalidProtobuf, ort_errors.NoSuchFile,
        ort_errors.NotImplemented, ort_errors.RuntimeException,
    ) as error:
        raise ChordModelError("ChordSeqAI could not load or run the chord model.") from error

    # Rank chord tokens only and exclude an immediate repeat, as ChordSeqAI does.
    logits = output[0, len(context), :len(vocabulary)]
    candidates: list[str] = []
    for token in np.argsort(-logits, kind="stable"):
        if token == context[0] or not np.isfinite(logits[token]):
            continue
        label = _playable_label(vocabulary[token])
        if label is not None:
            candidates.append(label)
        if len(candidates) == SUGGESTION_COUNT:
            break
    return candidates
