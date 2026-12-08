"""Command-line entry point (``musaic`` or ``python -m musaic``)."""

import argparse
from collections.abc import Sequence

from ollama import Message

from musaic.chat import RecordingContext, answer_question
from musaic.config import TEST_AUDIO_LONGER_PATH
from musaic.pipeline import RecordingAnalysis, analyze_recording


def start_assistant(result: RecordingAnalysis) -> None:
    progression = ", ".join(
        f"{event.chord} ({event.degree})" if event.degree else event.chord or "unclear harmony"
        for event in result.progression
    )
    key = result.key or "undetermined"
    summary = f"I played {progression}. The estimated key is {key}."
    if result.key_status == "tentative":
        summary += " The key estimate is tentative."
    if result.continuations:
        summary += "\nMain suggestions from ChordSeqAI, in ranked order:"
        for rank, sequence in enumerate(result.continuations, start=1):
            chords = " → ".join(f"{event.chord} ({event.degree})" if event.degree else event.chord for event in sequence)
            summary += f"\n{rank}. {chords}"
        query = "Explain the effect of each suggested continuation and offer a playable variation."
    else:
        query = "Suggest a continuation I can play and briefly explain its effect."

    if result.branches:
        summary += "\nAnalysis tree (prefix → available next chords):"
        for prefix, choices in result.branches.items():
            path = " → ".join(prefix) or "Starting progression"
            summary += f"\n{path}: {', '.join(choices)}"

    context = RecordingContext(
        summary=summary,
        key_mode=("minor" if result.key.endswith("m") else "major") if result.key else None,
        key_root=result.key.removesuffix("m") if result.key else None,
    )
    history: list[Message] = []
    while True:
        response = answer_question(query, history, context=context)
        history.extend([Message(role="user", content=query), Message(role="assistant", content=response)])
        print(f"MusAIc: {response}")
        query = input("Your question: ")
        if query.lower() in {"exit", "quit", "q"}:
            print("Goodbye!")
            break


def main(argv: Sequence[str] | None = None) -> None:
    parser = argparse.ArgumentParser(
        prog="musaic",
        description="Analyze an audio file and suggest the next chord in a progression.",
    )
    parser.add_argument(
        "audio",
        nargs="?",
        default=str(TEST_AUDIO_LONGER_PATH),
        help="Path to the audio file to analyze (default: test audio).",
    )
    args = parser.parse_args(argv)

    result = analyze_recording(args.audio)
    if not any(event.chord is not None for event in result.progression):
        print("No chords were detected in this recording.")
        return
    if result.key_status == "tentative":
        also_plausible = f" (also plausible: {result.alternative_key})" if result.alternative_key else ""
        print(f"Tentative key: {result.key}{also_plausible}")
    print("Detected chords:", ", ".join(event.chord or "unclear harmony" for event in result.progression))
    if result.suggestions:
        print("Suggested next chords:", ", ".join(event.chord for event in result.suggestions))
    elif result.suggestion_error:
        print(result.suggestion_error)
    start_assistant(result)


if __name__ == "__main__":
    main()
