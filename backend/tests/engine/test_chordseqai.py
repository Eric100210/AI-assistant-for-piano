from pathlib import Path
from types import SimpleNamespace

import numpy as np
import pytest

from musaic.engine import chordseqai


def test_two_step_search_ranks_joint_probabilities_and_keeps_all_explored_choices(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    labels = ["C", "G", "Dm", "F", "Am", "Em"]
    tokens = {label: index for index, label in enumerate(labels)}
    vocabulary = {index: [label] for label, index in tokens.items()}
    calls = []

    class Session:
        def get_inputs(self):
            return [SimpleNamespace(name="tokens")]

        def run(self, _, feeds):
            context_length = 1 if not calls else 2
            last_chord = feeds["tokens"][0, context_length]
            calls.append(last_chord)
            probabilities = {
                tokens["C"]: [0, .40, .25, .16, .12, .07],
                tokens["G"]: [.25, 0, .20, .20, .20, .15],
                tokens["Dm"]: [.60, .10, 0, .10, .10, .10],
            }.get(last_chord, [.20 if index != last_chord else 0 for index in vocabulary])
            logits = np.full((1, chordseqai.CONTEXT_SIZE, len(labels) + 2), -np.inf)
            with np.errstate(divide="ignore"):
                # Shifting all logits for one branch does not change its probabilities.
                logits[0, context_length, :len(labels)] = np.log(probabilities) + 80 * (last_chord == tokens["G"])
            return [logits]

    monkeypatch.setattr(chordseqai, "_vocabulary", lambda: (vocabulary, tokens))
    monkeypatch.setattr(chordseqai, "_session", lambda _: Session())
    result = chordseqai.predict_continuations(["C"], length=2, filters=chordseqai.PredictionFilters())

    assert len(calls) == 6
    assert result.branches[()] == ("G", "Dm", "F", "Am", "Em")
    assert sum(len(choices) for path, choices in result.branches.items() if path) == 25
    assert result.sequences[:2] == [("Dm", "C"), ("G", "C")]
    assert len(result.sequences) == 3


def test_conditional_export_uses_the_configured_style(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setattr(chordseqai, "CHORDSEQAI_GENRE", "jazz")
    monkeypatch.setattr(chordseqai, "CHORDSEQAI_DECADE", "1990")

    assert chordseqai.predict_next_chords(["C", "Am", "F/A"]) == ["C", "G", "Dm"]


def test_analysis_keeps_chords_when_model_assets_are_missing(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch,
) -> None:
    from musaic import pipeline
    from musaic.engine.tonality import KeyEstimate

    monkeypatch.setattr(chordseqai, "CHORDSEQAI_ASSETS", tmp_path)
    chordseqai._vocabulary.cache_clear()
    result = pipeline.analyze_progression(
        [{"chord": "F", "start": 0, "end": 1}], KeyEstimate("C", "estimated")
    )
    assert result.progression[0].degree == "IV"
    assert result.suggestions == []
    assert result.suggestion_error == "ChordSeqAI could not load or run the chord model."
