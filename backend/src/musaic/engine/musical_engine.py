"""Previous reference-based chord continuation engine."""

import json
from collections.abc import Iterable, Mapping, Sequence
from dataclasses import dataclass
from functools import lru_cache
from typing import Literal, TypedDict

from musaic.config import PROGRESSIONS_JSON
from musaic.engine.tonality import (
    KeyEstimate as KeyEstimate,
    chord_degrees as chord_degrees,
    degrees_to_chords as degrees_to_chords,
    enharmonic_to_sharp as enharmonic_to_sharp,
    estimate_key as estimate_key,
    split_chord as split_chord,
)

SPECIFICATIONS = [
    "m",
    "maj",
    "2",
    "4",
    "5",
    "6",
    "7",
    "9",
    "sus",
    "dim",
    "aug",
    "add",
    "°",
]


ProgressionMode = Literal["major", "minor"]
MatchKind = Literal["exact", "similar", "short", "gap"]


class ProgressionMetadata(TypedDict, total=False):
    degres: list[str]
    id: str
    tonalite: Literal["majeure", "mineure"]


class ProgressionRecord(TypedDict):
    metadata: ProgressionMetadata


@dataclass(frozen=True)
class ReferenceProgression:
    degrees: tuple[str, ...]
    mode: ProgressionMode
    reference_id: str | None = None


@dataclass(frozen=True)
class RankedContinuation:
    degree: str
    reference_matches: int
    example: tuple[str, ...]
    match_kind: MatchKind
    reference_id: str | None = None


# not used anymore
@lru_cache(maxsize=1)
def load_reference_progressions() -> tuple[ReferenceProgression, ...]:
    """Load the reference progressions once."""
    with open(PROGRESSIONS_JSON, encoding="utf-8") as source:
        content: list[ProgressionRecord] = json.load(source)
    return tuple(
        ReferenceProgression(
            tuple(metadata["degres"]),
            "minor" if metadata["tonalite"] == "mineure" else "major",
            metadata.get("id"),
        )
        for record in content
        if (metadata := record["metadata"]).get("degres") and "tonalite" in metadata
    )


# not used anymore
def detect_key_from_notes(pitches: Iterable[int]) -> str | None:
    return estimate_key(pitches).key


# not used anymore
def chords_to_degree_events(
    key: str | None, chords: Iterable[Mapping[str, object]]
) -> list[tuple[str, str]]:
    if key is None:
        return []
    chord_list = list(chords)
    return [
        (degree, str(chord["chord"]))
        for chord, degree in zip(chord_list, chord_degrees(key, chord_list))
        if degree is not None
    ]


# not used anymore
def chords_to_degrees(
    key: str | None, chords: Iterable[Mapping[str, object]]
) -> list[str]:
    """Degrés seuls (sans les accords). Voir ``chords_to_degree_events``."""
    return [degree for degree, _ in chords_to_degree_events(key, chords)]


# not used anymore
def progression_simplification(
    progression: Sequence[str], *, collapse_repeats: bool = True
) -> list[str]:
    simplified_progression = list(progression)

    # removing extra specifications
    for i, chord in enumerate(simplified_progression):
        while any(chord.endswith(spec) for spec in SPECIFICATIONS) or "/" in chord:
            for spec in SPECIFICATIONS:
                if chord.endswith(spec):
                    chord = chord[: -len(spec)]
                    break
                if "/" in chord:
                    chord = chord.split("/")[0]
                    break
        simplified_progression[i] = chord

    if not collapse_repeats:
        return simplified_progression

    # removing consecutive identical chords
    simplified: list[str] = []
    for chord in simplified_progression:
        if not simplified or chord != simplified[-1]:
            simplified.append(chord)

    return simplified


# not used anymore
def suggest_next_chord(
    key: str | None, chords: Iterable[Mapping[str, object]]
) -> tuple[list[str], list[str]]:
    degree_progression = chords_to_degrees(key, chords)
    mode: ProgressionMode | None = ("minor" if key.endswith("m") else "major") if key else None
    return degree_progression, [
        match.degree for match in rank_next_degrees(degree_progression, mode=mode)
    ]


# not used anymore
def suggest_next_degrees(degree_progression: list[str]) -> list[str]:
    return [match.degree for match in rank_next_degrees(degree_progression)]


# not used anymore
def reference_distance(observed: tuple[str, ...], prefix: tuple[str, ...]) -> int | None:
    # Anchor on the current harmony and prefer retaining the most recent approach.
    if len(observed) < 2 or observed[-1] != prefix[-1]:
        return None
    if len(observed) == 2:
        return 3 if observed == prefix[-2:] else None
    differences = (observed[0] != prefix[0], observed[1] != prefix[1])
    if all(differences):
        return None
    return int(differences[0]) + 2 * int(differences[1])


# not used anymore
def rank_next_degrees(
    progression: Sequence[str],
    *,
    mode: ProgressionMode | None = None,
    earlier_degrees: Sequence[str] = (),
) -> list[RankedContinuation]:
    """Rank the confirmed ending, using degrees across a gap only as secondary evidence."""
    observed = progression_simplification(progression, collapse_repeats=False)
    earlier = set(progression_simplification(earlier_degrees))
    if not observed or (len(observed) < 2 and not earlier):
        return []
    contexts = {tuple(observed[-3:]), tuple(progression_simplification(observed)[-3:])}

    best_distance: int | None = None
    matches: dict[str, list[tuple[int, ReferenceProgression]]] = {}
    for reference in load_reference_progressions():
        if len(reference.degrees) < 4 or (mode is not None and mode != reference.mode):
            continue
        prefix = tuple(progression_simplification(reference.degrees[:3], collapse_repeats=False))
        distances = [reference_distance(context, prefix) for context in contexts]
        distance = min((value for value in distances if value is not None), default=None)
        if distance is None:
            if not earlier or observed[-1] != prefix[-1]:
                continue
            distance = 4  # Same current chord, without a reliable match for its approach.
        if best_distance is not None and distance > best_distance:
            continue
        if best_distance is None or distance < best_distance:
            matches.clear()
            best_distance = distance
        support = len(earlier.intersection(prefix[:-1])) if distance else 0
        matches.setdefault(reference.degrees[3], []).append((support, reference))

    kinds: dict[int, MatchKind] = {0: "exact", 1: "similar", 2: "similar", 3: "short", 4: "gap"}
    if best_distance is None:
        return []
    ranked = []
    for degree, examples in matches.items():
        support, reference = min(
            examples, key=lambda entry: (-entry[0], entry[1].degrees, entry[1].reference_id or "")
        )
        ranked.append(
            (
                support,
                RankedContinuation(
                    degree, len(examples), reference.degrees, kinds[best_distance],
                    reference.reference_id,
                ),
            )
        )
    ranked.sort(key=lambda entry: (-entry[0], -entry[1].reference_matches, entry[1].degree))
    return [match for _, match in ranked]
