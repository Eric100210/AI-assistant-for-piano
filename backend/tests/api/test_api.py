"""Tests de l'API FastAPI.

Ils utilisent le ``TestClient`` : l'application tourne en mémoire, sans lancer
uvicorn. Ils sont ignorés automatiquement si FastAPI n'est pas installé.
"""

import pytest

pytest.importorskip("fastapi")

from fastapi.testclient import TestClient  # noqa: E402

from musaic.api.main import app  # noqa: E402

client = TestClient(app)


def test_health() -> None:
    response = client.get("/api/health")
    assert response.status_code == 200
    assert response.json() == {"status": "ok"}


def test_chat_validates_request_body() -> None:
    # Un corps sans "query" doit être rejeté par Pydantic (422) avant
    # même d'appeler Ollama.
    response = client.post("/api/chat", json={})
    assert response.status_code == 422


def test_manual_chord_catalog_offers_spellings_of_the_same_chord() -> None:
    response = client.get("/api/chords")
    assert response.status_code == 200
    groups = response.json()
    assert any("C" in group and "C/E" in group for group in groups)
    assert any("A#7" in group and "Bb7" in group for group in groups)
    assert all("C3" not in group for group in groups)


def test_manual_analysis_uses_chordseqai_without_audio(monkeypatch: pytest.MonkeyPatch) -> None:
    from musaic import pipeline
    from musaic.engine import chordseqai

    def unexpected_transcription(_):
        pytest.fail("Manual analysis should not invoke audio transcription.")

    monkeypatch.setattr(pipeline, "transcribe_audio", unexpected_transcription)
    monkeypatch.setattr(chordseqai, "CHORDSEQAI_GENRE", "")
    monkeypatch.setattr(chordseqai, "CHORDSEQAI_DECADE", "")
    response = client.post("/api/analyze/manual", json={"chords": ["C", "C", "Am", "F"]})
    assert response.status_code == 200
    analysis = response.json()
    assert [event["chord"] for event in analysis["progression"]] == ["C", "C", "Am", "F"]
    assert all(event["start"] is None and event["end"] is None for event in analysis["progression"])
    assert [event["chord"] for event in analysis["suggestion"]["candidates"]] == ["C", "G", "Am"]


@pytest.mark.parametrize("chords", [[], ["unknown"]])
def test_manual_analysis_rejects_empty_or_unknown_chords(chords: list[str]) -> None:
    response = client.post("/api/analyze/manual", json={"chords": chords})
    assert response.status_code == 422


def test_manual_continuations_and_lazy_exploration_use_the_same_context() -> None:
    chords = ["C", "Am", "F"]
    filters = {"genre": "jazz", "decade": "1990"}
    response = client.post("/api/analyze/manual", json={
        "chords": chords, "filters": filters, "continuationLength": 8,
    })
    assert response.status_code == 200
    analysis = response.json()
    assert analysis["continuationLength"] == 8
    suggestion = analysis["suggestion"]
    assert [len(sequence) for sequence in suggestion["continuations"]] == [3, 4, 8]
    assert "Repeated loops are shown once." in suggestion["rationale"]
    branches = {tuple(branch["prefix"]): branch["choices"] for branch in suggestion["branches"]}
    assert len(branches) == 36
    # Pick a valid path that the beam discarded before scoring its next chord.
    prefix = next(
        [*path, chord] for path, choices in branches.items() if len(path) == 1
        for chord in choices if (*path, chord) not in branches
    )
    response = client.post("/api/analyze/explore", json={
        "progression": chords, "prefix": prefix, "filters": filters,
    })
    assert response.status_code == 200
    explored = response.json()
    assert explored["prefix"] == prefix
    assert len(explored["choices"]) == 5
    direct = client.post("/api/analyze/manual", json={"chords": chords + prefix, "filters": filters})
    assert explored["choices"] == direct.json()["suggestion"]["branches"][0]["choices"]


@pytest.mark.parametrize("length", [0, 9])
def test_manual_analysis_validates_continuation_length(length: int) -> None:
    response = client.post("/api/analyze/manual", json={"chords": ["C"], "continuationLength": length})
    assert response.status_code == 422


def test_manual_filters_use_the_model_options_and_override_server_defaults(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    from musaic.engine import chordseqai

    monkeypatch.setattr(chordseqai, "CHORDSEQAI_GENRE", "jazz")
    monkeypatch.setattr(chordseqai, "CHORDSEQAI_DECADE", "1990")
    options = client.get("/api/prediction-options").json()
    assert "jazz" in options["genres"]
    assert options["decades"] == ["1950", "1960", "1970", "1980", "1990", "2000", "2010", "2020"]

    chords = ["C", "Am", "F"]
    payloads = (
        ({"genre": " Jazz "}, {"genre": "jazz", "decade": None}),
        ({"decade": "1990"}, {"genre": None, "decade": "1990"}),
    )
    for submitted, applied in payloads:
        response = client.post("/api/analyze/manual", json={"chords": chords, "filters": submitted})
        assert response.status_code == 200
        assert response.json()["filters"] == applied

    default_response = client.post("/api/analyze/manual", json={"chords": chords})
    assert default_response.status_code == 200
    default = default_response.json()
    assert default["filters"] == {"genre": "jazz", "decade": "1990"}
    unfiltered_response = client.post("/api/analyze/manual", json={"chords": chords, "filters": {}})
    assert unfiltered_response.status_code == 200
    unfiltered = unfiltered_response.json()
    assert unfiltered["filters"] == {"genre": None, "decade": None}
    assert unfiltered["suggestion"]["candidates"] != default["suggestion"]["candidates"]


@pytest.mark.parametrize("filters", [{"genre": "unknown"}, {"decade": "1993"}])
def test_manual_analysis_rejects_unknown_filters(filters: dict[str, str]) -> None:
    response = client.post("/api/analyze/manual", json={"chords": ["C"], "filters": filters})
    assert response.status_code == 422


def test_audio_filters_can_be_changed_without_retranscribing_and_survive_edits(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    from musaic import pipeline
    from musaic.engine import chordseqai

    monkeypatch.setattr(chordseqai, "CHORDSEQAI_GENRE", "jazz")
    monkeypatch.setattr(chordseqai, "CHORDSEQAI_DECADE", "1990")
    transcriptions = []

    def transcribe_audio(path):
        transcriptions.append(path)
        return []

    monkeypatch.setattr(pipeline, "transcribe_audio", transcribe_audio)
    monkeypatch.setattr(pipeline, "detect_chords", lambda _: [
        {"chord": "C", "start": 0, "end": 1},
        {"chord": "Am", "start": 1, "end": 2},
        {"chord": "F", "start": 2, "end": 3},
    ])
    response = client.post("/api/analyze?genre=&decade=", files={"file": ("clip.wav", b"sample")})
    assert response.status_code == 200
    plain = response.json()
    assert plain["filters"] == {"genre": None, "decade": None}

    filters = {"genre": "jazz", "decade": "1990"}
    response = client.post("/api/analyze/suggest", json={"analysis": plain, "filters": filters})
    assert response.status_code == 200
    styled = response.json()
    assert styled["filters"] == filters
    assert styled["progression"] == plain["progression"]
    assert styled["suggestion"]["candidates"] != plain["suggestion"]["candidates"]

    longer = client.post("/api/analyze/suggest", json={
        "analysis": styled, "filters": filters, "continuationLength": 2,
    })
    assert longer.status_code == 200
    updated = longer.json()
    assert updated["continuationLength"] == 2
    assert updated["progression"] == plain["progression"]
    assert [len(sequence) for sequence in updated["suggestion"]["continuations"]] == [2, 2, 2]

    corrected = client.post("/api/analyze/correct", json={"analysis": updated, "index": 2, "chord": "F/A"})
    assert corrected.status_code == 200
    assert corrected.json()["filters"] == filters
    assert corrected.json()["continuationLength"] == 2
    assert [len(sequence) for sequence in corrected.json()["suggestion"]["continuations"]] == [2, 2, 2]
    assert len(transcriptions) == 1


def test_analyze_rejects_unknown_format() -> None:
    response = client.post(
        "/api/analyze",
        files={"file": ("notes.txt", b"not music", "text/plain")},
    )
    assert response.status_code == 400
    assert "Unsupported audio format" in response.json()["detail"]


def test_analyze_rejects_oversized_upload(monkeypatch: pytest.MonkeyPatch) -> None:
    from musaic.api.routers import analyze

    monkeypatch.setattr(analyze, "MAX_UPLOAD_BYTES", 8)

    response = client.post(
        "/api/analyze",
        files={"file": ("recording.wav", b"123456789", "audio/wav")},
    )

    assert response.status_code == 413
    assert "25 MB" in response.json()["detail"]


def test_analyze_rejects_empty_upload() -> None:
    response = client.post(
        "/api/analyze",
        files={"file": ("recording.wav", b"", "audio/wav")},
    )

    assert response.status_code == 422
    assert "empty" in response.json()["detail"]


def test_analyze_reports_decoder_failure(monkeypatch: pytest.MonkeyPatch) -> None:
    from pathlib import Path

    from audioread import NoBackendError

    from musaic.audio import transcriber

    temporary_paths: list[Path] = []

    def predict(path: str | Path) -> None:
        temporary_paths.append(Path(path))
        raise NoBackendError()

    monkeypatch.setattr(transcriber, "predict", predict)
    response = client.post(
        "/api/analyze",
        files={"file": ("recording.wav", b"not audio", "audio/wav")},
    )

    assert response.status_code == 422
    assert response.json()["detail"] == "Could not decode this audio file."
    assert len(temporary_paths) == 1
    assert not temporary_paths[0].parent.exists()


def test_analyze_accepts_a_recording_without_notes(monkeypatch: pytest.MonkeyPatch) -> None:
    from pathlib import Path

    from musaic import pipeline
    from musaic.api.routers import analyze
    from musaic.audio.transcriber import MidiNote

    def transcribe_audio(path: str | Path) -> list[MidiNote]:
        assert Path(path).read_bytes() == b"recording"
        return []

    monkeypatch.setattr(analyze, "MAX_UPLOAD_BYTES", len(b"recording"))
    monkeypatch.setattr(pipeline, "transcribe_audio", transcribe_audio)
    response = client.post(
        "/api/analyze",
        files={"file": ("recording.wav", b"recording", "audio/wav")},
    )

    assert response.status_code == 200
    result = response.json()
    assert result["keyRoot"] is None
    assert result["progression"] == []
    assert result["suggestion"]["candidates"] == []


@pytest.mark.parametrize("with_key", [True, False])
def test_correct_analysis_recomputes_degrees_and_suggestions(
    with_key: bool, monkeypatch: pytest.MonkeyPatch,
) -> None:
    from musaic.engine import chordseqai

    monkeypatch.setattr(chordseqai, "CHORDSEQAI_GENRE", "")
    monkeypatch.setattr(chordseqai, "CHORDSEQAI_DECADE", "")
    analysis = {
        "fileName": "recording.wav",
        "keyRoot": "C" if with_key else None,
        "keyMode": "major" if with_key else None,
        "keyStatus": "tentative" if with_key else "undetermined",
        "alternativeKey": "Am" if with_key else None,
        "progression": [
            {"chord": "C", "degree": "I" if with_key else None, "start": 0, "end": 1},
            {"chord": "Am", "degree": "vi" if with_key else None, "start": 1, "end": 2},
            {"chord": None, "degree": None, "start": 2.2, "end": 3.5},
        ],
        "suggestion": {"candidates": [], "rationale": "Unclear ending."},
    }

    response = client.post(
        "/api/analyze/correct", json={"analysis": analysis, "index": 2, "chord": "f/a"}
    )
    assert response.status_code == 200
    corrected = response.json()
    assert corrected["progression"][:2] == analysis["progression"][:2]
    assert corrected["progression"][2] == {
        "chord": "F/A", "degree": "IV" if with_key else None, "start": 2.2, "end": 3.5,
    }
    assert corrected["keyStatus"] == analysis["keyStatus"]
    assert corrected["alternativeKey"] == analysis["alternativeKey"]
    candidates = corrected["suggestion"]["candidates"]
    assert [(candidate["chord"], candidate["degree"]) for candidate in candidates] == [
        ("C", "I" if with_key else None),
        ("G", "V" if with_key else None),
        ("Am", "vi" if with_key else None),
    ]

    response = client.post(
        "/api/analyze/correct", json={"analysis": corrected, "index": 2, "chord": None}
    )
    assert response.status_code == 200
    assert response.json()["progression"] == analysis["progression"]
    assert response.json()["suggestion"]["candidates"] == []


@pytest.mark.parametrize(("index", "chord"), [(0, "unknown"), (0, "C/4"), (-1, "C"), (1, "C")])
def test_correct_analysis_rejects_bad_chord_or_index(index: int, chord: str) -> None:
    response = client.post(
        "/api/analyze/correct",
        json={
            "index": index,
            "chord": chord,
            "analysis": {
                "fileName": "recording.wav",
                "keyRoot": None,
                "keyMode": None,
                "progression": [{"chord": "C", "degree": None, "start": 0, "end": 1}],
                "suggestion": {"candidates": [], "rationale": "Undetermined key."},
            },
        },
    )
    assert response.status_code == 422


@pytest.fixture
def analyzed_progression() -> dict:
    return {
        "fileName": "recording.wav",
        "keyRoot": "C",
        "keyMode": "major",
        "keyStatus": "estimated",
        "progression": [
            {"chord": "C", "degree": "I", "start": 0, "end": 1},
            {"chord": "Am", "degree": "vi", "start": 2, "end": 3},
        ],
        "suggestion": {"candidates": [], "rationale": "Previous suggestion."},
    }


@pytest.mark.parametrize(("index", "start", "end", "expected"), [
    (0, 0, 0.5, [("F/A", 0, 0.5), ("C", 0.5, 1), ("Am", 2, 3)]),
    (1, 1, 2, [("C", 0, 1), ("F/A", 1, 2), ("Am", 2, 3)]),
    (1, 0.5, 2.5, [("C", 0, 0.5), ("F/A", 0.5, 2.5), ("Am", 2.5, 3)]),
    (2, 2.5, 3, [("C", 0, 1), ("Am", 2, 2.5), ("F/A", 2.5, 3)]),
    (2, 3, 4, [("C", 0, 1), ("Am", 2, 3), ("F/A", 3, 4)]),
])
def test_insert_chord_keeps_segments_in_order_and_recomputes_analysis(
    index: int, start: float, end: float, expected: list[tuple[str, float, float]],
    analyzed_progression: dict, monkeypatch: pytest.MonkeyPatch,
) -> None:
    from musaic import pipeline
    from musaic.engine.chordseqai import ContinuationSearch

    def predict(chords: list[str], *, filters, length: int) -> ContinuationSearch:
        assert chords == [chord for chord, _, _ in expected]
        return ContinuationSearch([("G",)], {(): ("G",)})

    monkeypatch.setattr(pipeline, "predict_continuations", predict)
    response = client.post("/api/analyze/insert", json={
        "analysis": analyzed_progression,
        "index": index,
        "chord": "f/a",
        "start": start,
        "end": end,
        "duration": 4,
    })
    assert response.status_code == 200
    updated = response.json()
    assert [(event["chord"], event["start"], event["end"]) for event in updated["progression"]] == expected
    assert updated["progression"][index]["degree"] == "IV"
    assert [candidate["chord"] for candidate in updated["suggestion"]["candidates"]] == ["G"]


def test_insert_chord_into_empty_progression(analyzed_progression: dict) -> None:
    analyzed_progression["progression"] = []
    response = client.post("/api/analyze/insert", json={
        "analysis": analyzed_progression, "index": 0, "chord": "Dm", "start": 0, "end": 1,
    })
    assert response.status_code == 200
    assert response.json()["progression"] == [{"chord": "Dm", "degree": "ii", "start": 0, "end": 1}]


@pytest.mark.parametrize(("index", "start", "end"), [(3, 2, 3), (1, 1.5, 1.5), (1, 0, 2), (1, 1, 3), (2, 3, 5)])
def test_insert_chord_rejects_invalid_timing_or_position(
    index: int, start: float, end: float, analyzed_progression: dict,
) -> None:
    response = client.post("/api/analyze/insert", json={
        "analysis": analyzed_progression, "index": index, "chord": "F",
        "start": start, "end": end, "duration": 4,
    })
    assert response.status_code == 422


@pytest.mark.parametrize("include_tree", [False, True])
def test_chat_sends_history_and_analysis_to_ollama(monkeypatch: pytest.MonkeyPatch, include_tree: bool) -> None:
    import json

    from ollama import ChatResponse, Message

    from musaic import chat
    from musaic.config import LLM_MODEL

    calls = []

    class OllamaClient:
        def chat(self, *, model: str, messages: list[Message], options: dict) -> ChatResponse:
            calls.append(messages)
            assert model == LLM_MODEL
            assert options == {"temperature": 0}
            return ChatResponse(message=Message(role="assistant", content="E is the major dominant in A minor."))

    monkeypatch.setattr(chat, "get_client", OllamaClient)
    continuations = [
        [{"chord": "E", "degree": "V"}, {"chord": "Am", "degree": "i"}],
        [{"chord": "Dm", "degree": "iv"}, {"chord": "E", "degree": "V"}],
        [{"chord": "Em", "degree": "v"}, {"chord": "Am", "degree": "i"}],
    ] if include_tree else []
    branches = [
        {"prefix": [], "choices": ["E", "Dm", "Em", "F"]},
        {"prefix": ["E"], "choices": ["Am"]},
        {"prefix": ["Dm"], "choices": ["E"]},
        {"prefix": ["Em"], "choices": ["Am"]},
        {"prefix": ["F"], "choices": ["G", "Dm"]},
    ] if include_tree else []
    response = client.post(
        "/api/chat",
        json={
            "query": "Why E?",
            "history": [
                {"id": "1", "role": "user", "content": "What could I play?"},
                {"id": "2", "role": "assistant", "content": "Try E."},
            ],
            "analysis": {
                "fileName": "recording.wav",
                "keyRoot": "A",
                "keyMode": "minor",
                "progression": [{"chord": "Am", "degree": "i", "start": 0, "end": 1}],
                "suggestion": {
                    "candidates": [{"chord": "E", "degree": "V", "referenceId": "prog_min__024"}],
                    "rationale": "Suggested next chord.",
                    **({"continuations": continuations, "branches": branches} if include_tree else {}),
                },
            },
        },
    )

    assert response.status_code == 200
    assert response.json() == {"response": "E is the major dominant in A minor."}
    assert len(calls) == 1
    system, prior_question, prior_answer, question = calls[0]
    assert system.role == "system"
    assert "a practical piano improvisation teacher" in system.content
    assert "a short playable example and a variation" in system.content
    assert "main suggestions in ranked order" in system.content
    assert "in Am natural minor, v is Em" in system.content
    assert "In Am harmonic minor, V is E" in system.content
    assert (prior_question.role, prior_question.content) == ("user", "What could I play?")
    assert (prior_answer.role, prior_answer.content) == ("assistant", "Try E.")
    assert question.role == "user"
    query, summary = question.content.split("\nProgression analysis: ", 1)
    assert query == "Original question: Why E?"
    analysis = json.loads(summary)
    assert analysis["keyMode"] == "minor"
    assert analysis["keyRoot"] == "A"
    assert analysis["progression"][0]["chord"] == "Am"
    assert analysis["suggestion"]["candidates"] == [{"chord": "E", "degree": "V"}]
    assert "fileName" not in analysis
    assert analysis["suggestion"]["continuations"] == continuations
    assert analysis["suggestion"]["branches"] == branches
