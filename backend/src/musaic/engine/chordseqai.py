"""Predict chord continuations with ChordSeqAI's local ONNX exports."""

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
BEAM_WIDTH = 5
MAX_CONTINUATION_LENGTH = 8
CONDITIONAL_MODEL = "conditional_large.onnx"
TRANSFORMER_MODEL = "transformer_small.onnx"

# The conditional export uses the order defined in ChordSeqAI's src/data/conditions.ts.
GENRES = (
    "rock",
    "folk",
    "pop",
    "soundtrack",
    "r&b, funk & soul",
    "country",
    "jazz",
    "experimental",
    "religious music",
    "reggae & ska",
    "hip hop",
    "electronic",
    "comedy",
    "metal",
    "blues",
    "world music",
    "disco",
    "classical",
    "new age",
    "darkwave",
)
DECADES = tuple(str(year) for year in range(1950, 2030, 10))
QUALITY_ALIASES = {
    "maj": "",
    "M": "",
    "min": "m",
    "-": "m",
    "M7": "maj7",
    "m7b5": "m7-5",
    "sus": "sus4",
    "°": "dim",
    "°7": "dim7",
    "69": "6/9",
}
FLAT_SPELLINGS = {"A#": "Bb", "C#": "Db", "D#": "Eb", "F#": "Gb", "G#": "Ab"}
SINGLE_NOTE = re.compile(r"[A-G]#?3")


class ChordModelError(RuntimeError):
    """ChordSeqAI could not produce a prediction."""


@dataclass(frozen=True)
class ContinuationSearch:
    sequences: list[tuple[str, ...]]
    branches: dict[tuple[str, ...], tuple[str, ...]]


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
        raise ChordModelError(
            "Check MUSAIC_CHORD_GENRE and MUSAIC_CHORD_DECADE."
        ) from error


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
    filename = CONDITIONAL_MODEL if conditional else TRANSFORMER_MODEL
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
        return (
            SEMIS.index(pitch) if pitch in SEMIS else len(SEMIS),
            len(group[0]),
            group[0],
        )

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
        inversion = (
            f"{symbol}/{enharmonic_to_sharp(bass)}" if bass is not None else symbol
        )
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
    progression: Sequence[str | None],
    *,
    filters: PredictionFilters | None = None,
) -> list[str]:
    """Return the best single-chord suggestions."""
    return [
        sequence[0]
        for sequence in predict_continuations(progression, filters=filters).sequences
    ]


def predict_continuations(
    progression: Sequence[str | None],
    *,
    length: int = 1,
    filters: PredictionFilters | None = None,
    prefix: Sequence[str] = (),
) -> ContinuationSearch:
    """Rank full continuations, then shorten repeated loops in the suggestions."""
    if not 1 <= length <= MAX_CONTINUATION_LENGTH:
        raise ValueError(
            f"Choose a continuation length from 1 to {MAX_CONTINUATION_LENGTH}."
        )
    if not progression or progression[-1] is None:
        return ContinuationSearch([], {})

    try:
        vocabulary, chord_tokens = _vocabulary()
        context = _encode_context(progression, chord_tokens)
        if not context:
            return ContinuationSearch([], {})
        style = _style(filters if filters is not None else configured_filters())
        session = _session(style is not None)
        prefix_tokens = []
        for chord in prefix:
            token = _chord_token(chord, chord_tokens)
            if token is None:
                raise ValueError(f"Unknown chord in the continuation: {chord!r}.")
            prefix_tokens.append(token)
        start = context + tuple(prefix_tokens)
        beam: list[tuple[float, tuple[int, ...], tuple[str, ...]]] = [(0.0, start, ())]
        branches: dict[tuple[str, ...], tuple[str, ...]] = {}
        for _ in range(length):
            extensions = []
            for score, tokens, chords in beam:
                choices = _rank_next(tokens, vocabulary, session, style)
                branches[chords] = tuple(label for _, label, _ in choices)
                extensions.extend(
                    (score + log_probability, tokens + (token,), chords + (label,))
                    for token, label, log_probability in choices
                )
            extensions.sort(key=lambda extension: extension[0], reverse=True)
            beam = extensions[:BEAM_WIDTH]

        # Rank with the full sequences, then keep distinct suggestions after trimming.
        sequences = dict.fromkeys(_trim_repeated_loop(chords) for _, _, chords in beam)
        return ContinuationSearch(list(sequences)[:SUGGESTION_COUNT], branches)
    except (
        OSError,
        SyntaxError,
        ValueError,
        ort_errors.Fail,
        ort_errors.InvalidArgument,
        ort_errors.InvalidGraph,
        ort_errors.InvalidProtobuf,
        ort_errors.NoSuchFile,
        ort_errors.NotImplemented,
        ort_errors.RuntimeException,
    ) as error:
        raise ChordModelError(
            "ChordSeqAI could not load or run the chord model."
        ) from error


def _trim_repeated_loop(chords: tuple[str, ...]) -> tuple[str, ...]:
    """Keep the prefix and first turn of the earliest consecutively repeated block."""
    for boundary in range(2, len(chords) - 1):
        for period in range(2, min(boundary, len(chords) - boundary) + 1):
            if (
                chords[boundary - period : boundary]
                == chords[boundary : boundary + period]
            ):
                return chords[:boundary]
    return chords


def _encode_context(
    progression: Sequence[str | None], chord_tokens: dict[str, int]
) -> tuple[int, ...]:
    """Take the final uninterrupted, encodable chords, collapsing immediate repeats."""
    context: list[int] = []
    for chord in reversed(progression):
        token = _chord_token(chord, chord_tokens) if chord is not None else None
        if token is None:
            break
        if not context or token != context[-1]:
            context.append(token)
        if len(context) == CONTEXT_SIZE - 1:
            break
    return tuple(reversed(context))


def _rank_next(
    context: tuple[int, ...],
    vocabulary: dict[int, list[str]],
    session: ort.InferenceSession,
    style: np.ndarray | None,
) -> list[tuple[int, str, float]]:
    context = context[-(CONTEXT_SIZE - 1) :]
    inputs = np.zeros((1, CONTEXT_SIZE), dtype=np.int64)
    inputs[0, 0] = len(vocabulary)  # Start token follows the chord vocabulary.
    inputs[0, 1 : len(context) + 1] = context
    names = [entry.name for entry in session.get_inputs()]
    feeds = {names[0]: inputs}
    if style is not None:
        feeds[names[1]] = style
    output = session.run(None, feeds)[0]
    if output.shape != (1, CONTEXT_SIZE, len(vocabulary) + 2):
        raise ValueError("The ChordSeqAI model and vocabulary do not match.")

    # Normalize over chord tokens and accumulate log probabilities across steps.
    logits = output[0, len(context), : len(vocabulary)].astype(np.float64)
    finite = np.isfinite(logits)
    if not finite.any():
        return []
    logits[~finite] = -np.inf
    log_total = np.logaddexp.reduce(logits)
    candidates = []
    for index in np.argsort(-logits, kind="stable"):
        token = int(index)
        if token == context[-1] or not finite[token]:
            continue
        label = _playable_label(vocabulary[token])
        if label is not None:
            candidates.append((token, label, float(logits[token] - log_total)))
        if len(candidates) == BEAM_WIDTH:
            break
    return candidates
