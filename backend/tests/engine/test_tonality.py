import pytest

from musaic.engine.tonality import chord_degrees, degrees_to_chords, estimate_key, split_chord

# Real progressions: chord tones played as a sequence (I - vi - IV - V).
C_MAJOR_I_VI_IV_V = [
    60,
    64,
    67,  # C
    57,
    60,
    64,  # Am
    53,
    57,
    60,  # F
    55,
    59,
    62,  # G
]
G_MAJOR_I_VI_IV_V = [
    55,
    59,
    62,  # G
    52,
    55,
    59,  # Em
    48,
    52,
    55,  # C
    50,
    54,
    57,  # D
]
F_MAJOR_I_VI_IV_V = [
    53,
    57,
    60,  # F
    50,
    53,
    57,  # Dm
    46,
    50,
    53,  # Bb
    48,
    52,
    55,  # C
]
A_MINOR_I_IV_V_I = [
    57,
    60,
    64,  # Am
    53,
    57,
    60,  # Dm
    52,
    56,
    59,  # E
    57,
    60,
    64,  # Am
]


class TestTonality:
    @pytest.mark.parametrize(
        "notes, expected_key",
        [
            (C_MAJOR_I_VI_IV_V, "C"),
            (G_MAJOR_I_VI_IV_V, "G"),
            (F_MAJOR_I_VI_IV_V, "F"),
            (A_MINOR_I_IV_V_I, "Am"),
        ],
    )
    def test_estimate_key_from_notes(self, notes: list[int], expected_key: str) -> None:
        assert estimate_key(notes).key == expected_key

    @pytest.mark.parametrize(
        "chord, expected",
        [
            ("C", ("C", "")),
            ("Am", ("A", "m")),
            ("Cmaj7", ("C", "maj7")),
            ("F#dim", ("F#", "dim")),
            ("Bb7", ("Bb", "7")),
        ],
    )
    def test_split_chord(self, chord: str, expected: tuple[str, str]) -> None:
        assert split_chord(chord) == expected

    def test_chords_to_degrees(self) -> None:
        major_chords = [{"chord": chord} for chord in ["C", "Am", "F", "G"]]
        assert list(chord_degrees("C", major_chords)) == ["I", "vi", "IV", "V"]

        minor_chords = [{"chord": chord} for chord in ["Am", "C", "F", "G"]]
        assert list(chord_degrees("Am", minor_chords)) == ["i", "III", "VI", "VII"]

    def test_chord_degrees_preserves_position(self) -> None:
        chords = [{"chord": "C"}, {"chord": "Xyz"}, {"chord": "F"}]
        assert list(chord_degrees("C", chords)) == ["I", None, "IV"]

    def test_chord_degrees_accepts_chord_objects(self) -> None:
        from pychord import Chord

        chords = [{"chord": Chord("Cm")}, {"chord": Chord("F")}]
        assert list(chord_degrees("C", chords)) == ["Im", "IV"]

    def test_degrees_to_chords(self) -> None:
        degrees = ["I", "vi", "IV", "V"]
        assert degrees_to_chords("C", degrees) == ["C", "Am", "F", "G"]

        degrees = ["i", "III", "VI", "VII"]
        assert degrees_to_chords("Am", degrees) == ["Am", "C", "F", "G"]

    def test_degrees_to_chords_round_trip(self) -> None:
        # accord -> degré -> accord doit redonner la progression de départ
        chords = [{"chord": chord} for chord in ["C", "Am", "F", "G"]]
        degrees = [degree for degree in chord_degrees("C", chords) if degree is not None]
        assert degrees_to_chords("C", degrees) == ["C", "Am", "F", "G"]

    def test_degrees_to_chords_with_specifications(self) -> None:
        # les spécifications explicites sont conservées, dans le bon ordre
        assert degrees_to_chords("C", ["Imaj7", "V7", "vi"]) == ["Cmaj7", "G7", "Am"]
        # les degrés "naturels" reprennent leur qualité, majeur comme mineur
        assert degrees_to_chords("C", ["ii", "vii°"]) == ["Dm", "Bdim"]
        assert degrees_to_chords("Am", ["i", "v"]) == ["Am", "Em"]

    def test_key_estimate_surfaces_ambiguity(self) -> None:
        assert estimate_key([]).status == "undetermined"
        assert estimate_key([60]).status == "tentative"
        assert estimate_key(C_MAJOR_I_VI_IV_V).status == "estimated"
        estimate = estimate_key([60, 62, 64, 65, 67, 69, 71])
        assert (estimate.key, estimate.status, estimate.alternative) == ("C", "tentative", "Am")
