from pathlib import Path

import pytest

from musaic.engine import chordseqai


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
