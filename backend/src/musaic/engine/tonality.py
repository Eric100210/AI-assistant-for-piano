"""Tonal estimates and conversions between chord symbols and degrees."""

from collections.abc import Iterable, Iterator, Mapping, Sequence
from dataclasses import dataclass
from typing import Literal, overload

import numpy as np

from musaic.config import SEMIS

CHROMATIC_DEGREES_MAJOR = [
    "I",
    "bII",
    "ii",
    "bIII",
    "iii",
    "IV",
    "#IV",
    "V",
    "bVI",
    "vi",
    "bVII",
    "vii°",
]

CHROMATIC_DEGREES_MINOR = [
    "i",
    "bII",
    "ii°",
    "III",
    "#III",
    "iv",
    "#IV",
    "v",
    "VI",
    "#VI",
    "VII",
    "#VII",
]

# Qualité « naturelle » de chaque degré selon le mode. C'est elle qui permet
# l'aller-retour degré <-> accord : un degré sans spécification (ex. "vi") doit
# se reconstruire avec sa qualité naturelle (ex. "Am", et non "A").
NATURAL_SPECIFICATIONS_MAJOR = {
    0: "",  # I
    2: "m",  # ii
    4: "m",  # iii
    5: "",  # IV
    7: "",  # V
    9: "m",  # vi
    11: "dim",  # vii°
}

NATURAL_SPECIFICATIONS_MINOR = {
    0: "m",  # i
    2: "dim",  # ii°
    3: "",  # III
    5: "m",  # iv
    7: "m",  # v
    8: "",  # VI
    10: "",  # VII
}

# Krumhansl-Kessler profiles
MAJOR_PROFILE = np.array(
    [6.35, 2.23, 3.48, 2.33, 4.38, 4.09, 2.52, 5.19, 2.39, 3.66, 2.29, 2.88]
)

MINOR_PROFILE = np.array(
    [6.33, 2.68, 3.52, 5.38, 2.60, 3.53, 2.54, 4.75, 3.98, 2.69, 3.34, 3.17]
)


@dataclass(frozen=True)
class KeyEstimate:
    key: str | None
    status: Literal["estimated", "tentative", "undetermined"]
    alternative: str | None = None


def estimate_key(pitches: Iterable[int]) -> KeyEstimate:
    """Compare pitch classes with the 24 Krumhansl-Kessler profiles."""
    note_profile = np.bincount([note % 12 for note in pitches], minlength=12)
    if not np.any(note_profile != note_profile[0]):
        return KeyEstimate(None, "undetermined")

    scores = [
        (float(np.corrcoef(note_profile, np.roll(profile, index))[0, 1]), key + suffix)
        for index, key in enumerate(SEMIS)
        for profile, suffix in ((MAJOR_PROFILE, ""), (MINOR_PROFILE, "m"))
    ]
    scores.sort(key=lambda entry: entry[0], reverse=True)
    (score, key), (second_score, alternative) = scores[:2]

    # Heuristics for sparse evidence and close fits. These scores are not probabilities.
    close = score - second_score < 0.06
    if np.count_nonzero(note_profile) < 4 or score < 0.60 or close:
        return KeyEstimate(key, "tentative", alternative if close else None)
    return KeyEstimate(key, "estimated")


@overload
def enharmonic_to_sharp(note: str) -> str: ...


@overload
def enharmonic_to_sharp(note: str | None) -> str | None: ...


def enharmonic_to_sharp(note: str | None) -> str | None:
    conversion: dict[str | None, str] = {
        "B#": "C",
        "Cb": "B",
        "Db": "C#",
        "E#": "F",
        "Eb": "D#",
        "Fb": "E",
        "Gb": "F#",
        "Ab": "G#",
        "Bb": "A#",
    }

    return conversion.get(note, note)


def split_chord(chord: object) -> tuple[str, str]:
    """
    Separate the root note from the chord specification.
    Examples :
        C       -> ("C", "")
        Am      -> ("A", "m")
        Cmaj7   -> ("C", "maj7")
        F#dim   -> ("F#", "dim")
        Bb7     -> ("Bb", "7")
    """
    chord = str(chord)
    if len(chord) >= 2 and chord[1] in ["#", "b"]:
        root = chord[:2]
        specification = chord[2:]
    else:
        root = chord[:1]
        specification = chord[1:]

    return root, specification


def split_bass(chord: str) -> tuple[str, str | None]:
    """Separate an inversion such as C/E while preserving extensions such as C6/9."""
    symbol, slash, bass = chord.rpartition("/")
    if slash and enharmonic_to_sharp(bass) in SEMIS:
        return symbol, bass
    return chord, None


def chord_degrees(
    key: str, chords: Iterable[Mapping[str, object]]
) -> Iterator[str | None]:
    """Yield one Roman numeral per input chord, preserving its position."""
    key = enharmonic_to_sharp(key)
    key_root, key_spec = split_chord(key)
    key_index = SEMIS.index(key_root)

    if key_spec == "m":
        chromatic_degrees = CHROMATIC_DEGREES_MINOR
        natural_specifications = NATURAL_SPECIFICATIONS_MINOR
    else:
        chromatic_degrees = CHROMATIC_DEGREES_MAJOR
        natural_specifications = NATURAL_SPECIFICATIONS_MAJOR

    for chord_info in chords:
        # Normalize both chord labels and chord objects supplied by callers.
        chord = str(chord_info["chord"])
        root, specification = split_chord(chord)
        root = enharmonic_to_sharp(root)

        try:
            chord_index = SEMIS.index(root)
        except ValueError:
            yield None
            continue

        interval = (chord_index - key_index) % 12

        degree = chromatic_degrees[interval]
        if key_spec == "m" and interval == 7 and specification in {"", "7"}:
            yield "V" + specification
            continue

        # Adding specification if it differs from the natural one of the key
        # (e.g., "Am" in the key of C major is VI, but "Gm" would be Vm)
        if interval in natural_specifications:
            expected = natural_specifications[interval]

            if specification != expected:
                if specification:
                    degree += specification
        else:
            if specification:
                degree += specification

        yield degree


def degrees_to_chords(key: str | None, degrees: Sequence[str]) -> list[str]:
    """Inverse de ``chords_to_degrees`` : transforme des degrés en noms d'accords.

    Un degré est un degré chromatique éventuellement suivi de spécifications
    (ex. ``"vi"``, ``"Imaj7"``, ``"vii°"``, ``"Vadd4"``). S'il n'y a pas de
    spécification explicite, on rétablit la qualité **naturelle** du degré dans
    la tonalité (``"vi"`` en Do majeur -> ``"Am"``, et non ``"A"``).
    """
    if not degrees:
        return []

    key = enharmonic_to_sharp(key)
    key_root, key_spec = split_chord(key)
    key_index = SEMIS.index(key_root)

    if key_spec == "m":
        chromatic_degrees = CHROMATIC_DEGREES_MINOR
        natural_specifications = NATURAL_SPECIFICATIONS_MINOR
    else:
        chromatic_degrees = CHROMATIC_DEGREES_MAJOR
        natural_specifications = NATURAL_SPECIFICATIONS_MAJOR

    # On teste les degrés du plus long au plus court pour que "#IV" soit reconnu
    # avant "I", et "vii°" avant "vi" (sinon le "°" serait pris pour une spec).
    degrees_by_length = sorted(chromatic_degrees, key=len, reverse=True)

    chords = []
    for degree in degrees:
        # The reference progressions use a major dominant in minor keys.
        if key_spec == "m" and degree in {"V", "V7"}:
            chords.append(SEMIS[(key_index + 7) % 12] + degree[1:])
            continue
        base = next((d for d in degrees_by_length if degree.startswith(d)), None)
        if base is None:
            print(f"Unknown degree : {degree}")
            continue

        specification = degree[len(base) :]
        interval = chromatic_degrees.index(base)

        # pas de spécification explicite -> on remet la qualité naturelle du degré
        if not specification:
            specification = natural_specifications.get(interval, "")

        root = SEMIS[(key_index + interval) % 12]
        chords.append(root + specification)

    return chords
