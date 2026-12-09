import { useEffect, useRef, useState } from "react";

import { ChordAudio, chordDurationSeconds } from "./chordAudio";
import { correctCount, recommend, targetLabel, topicScores, type Outcome, type Session } from "./progress";
import {
  buildScale, createQuestions, modeIds, modes, qualities, questionCount, topicInfo, triadNotes,
  type Direction, type Mode, type Question, type TestTarget,
} from "./theory";
import { newRecordId } from "./usePracticeData";
import styles from "./Workspace.module.css";

type Response = { question: Question; selected: string | null; outcome: Outcome };

interface Attempt {
  id: string;
  target: TestTarget;
  questions: Question[];
  responses: Response[];
  index: number;
}

interface PracticeProps {
  active: boolean;
  sessions: Session[];
  onComplete: (session: Session) => void;
}

const stepNames = ["", "1/2", "1", "1 1/2"];
const minorModes = ["natural", "harmonic", "melodic"] as const;

export function Practice({ active, sessions, onComplete }: PracticeProps): JSX.Element {
  const [mode, setMode] = useState<Mode>("major");
  const [tonic, setTonic] = useState(modes.major.example);
  const [direction, setDirection] = useState<Direction>("ascending");
  const [showReference, setShowReference] = useState(true);
  const [attempt, setAttempt] = useState<Attempt>();
  const [heardQuestion, setHeardQuestion] = useState<string>();
  const [audioError, setAudioError] = useState(false);
  const [isStartingAudio, setIsStartingAudio] = useState(false);
  const [playingQuestion, setPlayingQuestion] = useState<string>();
  const [graded, setGraded] = useState<string>();
  const [view, setView] = useState<"library" | "quiz">("library");
  const reference = useRef<HTMLElement>(null);
  const heading = useRef<HTMLHeadingElement>(null);
  const primaryAction = useRef<HTMLButtonElement>(null);
  const audio = useRef<ChordAudio>();
  const audioRequest = useRef(0);
  const advanced = useRef(false);
  const question = attempt?.questions[attempt.index];
  const response = attempt?.responses[attempt.index];
  const finished = attempt !== undefined && attempt.index === attempt.questions.length;
  const { review, fallback } = recommend(topicScores(sessions));

  function stopAudio(): void {
    audioRequest.current += 1;
    audio.current?.stop();
    setIsStartingAudio(false);
    setPlayingQuestion(undefined);
  }

  useEffect(() => {
    if (!active) stopAudio();
  }, [active]);

  useEffect(() => () => audio.current?.close(), []);

  useEffect(() => {
    if (view === "quiz" && active) heading.current?.focus();
  }, [view, attempt?.index, active]);

  useEffect(() => {
    if (graded && graded === question?.id) primaryAction.current?.focus();
  }, [graded, question?.id]);

  function openReference(next: Mode | "ear"): void {
    setShowReference(next !== "ear");
    if (next !== "ear") {
      setMode(next);
      setTonic(modes[next].example);
      setDirection("ascending");
    }
    requestAnimationFrame(() => reference.current?.focus());
  }

  function start(target: TestTarget): void {
    if (attempt && !finished && !window.confirm("Start a new test and discard the current attempt?")) return;
    stopAudio();
    setAudioError(false);
    setHeardQuestion(undefined);
    setAttempt({ id: newRecordId(), target, questions: createQuestions(target), responses: [], index: 0 });
    setView("quiz");
    heading.current?.focus();
  }

  async function play(current: Question): Promise<void> {
    if (!current.pitches) return;
    const request = ++audioRequest.current;
    setIsStartingAudio(true);
    setAudioError(false);
    try {
      const player = audio.current ??= new ChordAudio();
      if (await player.play(current.pitches) && request === audioRequest.current) {
        setHeardQuestion(current.id);
        setPlayingQuestion(current.id);
        window.setTimeout(() => {
          if (request === audioRequest.current) setPlayingQuestion(undefined);
        }, chordDurationSeconds * 1000);
      }
    } catch {
      if (request === audioRequest.current) setAudioError(true);
    } finally {
      if (request === audioRequest.current) setIsStartingAudio(false);
    }
  }

  function answer(selected: string | null): void {
    if (!attempt || !question || response || (selected !== null && question.pitches && heardQuestion !== question.id)) return;
    stopAudio();
    const outcome = selected === null ? "skipped" : selected === question.answer ? "correct" : "incorrect";
    setAttempt({ ...attempt, responses: [...attempt.responses, { question, selected, outcome }] });
    setGraded(question.id);
  }

  function next(): void {
    if (!attempt || !response || advanced.current) return;
    advanced.current = true;
    stopAudio();
    setAudioError(false);
    setHeardQuestion(undefined);
    const index = attempt.index + 1;
    setAttempt({ ...attempt, index });
    if (index === attempt.questions.length) {
      onComplete({
        id: attempt.id,
        completedAt: Date.now(),
        target: attempt.target,
        answers: attempt.responses.map(({ question, outcome }) => ({ topic: question.topic, outcome })),
      });
    }
  }

  useEffect(() => {
    advanced.current = false;
  }, [attempt?.index]);

  function continueWithTheory(): void {
    if (!attempt) return;
    stopAudio();
    const reserved = new Set(attempt.questions.map(({ id }) => id));
    const replacements = createQuestions("theory", Math.random, reserved);
    const firstUnanswered = attempt.responses.length;
    const remaining = attempt.questions.map((current, index) =>
      index >= firstUnanswered && current.pitches ? replacements.shift() ?? current : current
    );
    const includesEar = attempt.responses.some(({ question }) => question.topic === "ear");
    setAttempt({ ...attempt, questions: remaining, target: includesEar ? "mixed" : "theory" });
    setAudioError(false);
    setHeardQuestion(undefined);
    heading.current?.focus();
  }

  function showLibrary(): void {
    stopAudio();
    setView("library");
    requestAnimationFrame(() => heading.current?.focus());
  }

  if (view === "quiz" && attempt) {
    return (
      <div className={styles.page}>
        <button type="button" className={styles.back} onClick={showLibrary}>← Back to Practice</button>
        {finished ? (
          <section className={styles.card}>
            <p className={styles.kicker}>{targetLabel(attempt.target)}</p>
            <h1 ref={heading} tabIndex={-1}>Test complete</h1>
            <p className={styles.score}>{correctCount(attempt.responses)}<span> / {attempt.responses.length} correct</span></p>
            <p>{attempt.responses.filter(({ outcome }) => outcome === "skipped").length} skipped</p>
            {attempt.responses.some(({ outcome }) => outcome !== "correct") && (
              <>
                <h2>Review your answers</h2>
                <ol className={styles.reviewList}>
                  {attempt.responses.map(({ question, selected, outcome }, index) => outcome === "correct" ? null : (
                    <li key={question.id} value={index + 1}>
                      <strong>{question.prompt}</strong>
                      <p>{selected === null ? "Skipped." : `You answered ${selected}.`} {question.explanation}</p>
                    </li>
                  ))}
                </ol>
                <div className={styles.actions}>
                  {[...new Set(attempt.responses
                    .filter(({ outcome }) => outcome !== "correct")
                    .map(({ question }) => topicInfo[question.topic].mode ?? "ear"))]
                    .map((item) => (
                      <button key={item} type="button" onClick={() => { stopAudio(); setView("library"); openReference(item); }}>
                        {item === "ear" ? "Review triad qualities" : `Review ${modes[item].label.toLowerCase()}`}
                      </button>
                    ))}
                </div>
              </>
            )}
            <div className={styles.actions}>
              <button type="button" className={styles.primary} onClick={() => start(attempt.target)}>Try again</button>
              <a href="#profile">View test history</a>
            </div>
          </section>
        ) : question && (
          <section className={styles.card} aria-label="Current test">
            <div className={styles.progress}>
              <p>{targetLabel(attempt.target)} · Question {attempt.index + 1} of {attempt.questions.length}</p>
              <progress max={attempt.questions.length} value={attempt.responses.length} aria-label="Questions answered" />
            </div>
            <h1 ref={heading} tabIndex={-1}>{question.prompt}</h1>
            {question.pitches && (
              <div className={styles.actions}>
                <button type="button" className={styles.primary} disabled={isStartingAudio} onClick={() => void play(question)}>
                  {isStartingAudio ? "Starting audio…" : heardQuestion === question.id ? "Replay chord" : "Play chord"}
                </button>
                <span role="status">{playingQuestion === question.id ? "Playing…" : ""}</span>
              </div>
            )}
            {question.pitches && (audioError || isStartingAudio) && (
              <div className={styles.notice}>
                {audioError && <p role="alert">Audio is unavailable. Try playing again or continue with theory questions.</p>}
                <button type="button" onClick={continueWithTheory}>Continue with theory</button>
              </div>
            )}
            <div className={styles.options}>
              {question.options.map((option) => (
                <button
                  key={option}
                  type="button"
                  disabled={Boolean(response) || (Boolean(question.pitches) && heardQuestion !== question.id)}
                  data-result={response && (option === question.answer ? "correct" : option === response.selected ? "incorrect" : undefined)}
                  onClick={() => answer(option)}
                >
                  {option}
                  {response && option === question.answer ? " ✓" : response?.selected === option ? " ×" : ""}
                </button>
              ))}
            </div>
            {response ? (
              <>
                <div className={styles.notice} aria-live="polite">
                  <strong>{response.outcome === "correct" ? "Correct" : response.outcome === "skipped" ? "Skipped" : "Incorrect"}</strong>
                  <p>{response.question.explanation}</p>
                </div>
                <button ref={primaryAction} type="button" className={styles.primary} onClick={next}>
                  {attempt.index + 1 === attempt.questions.length ? "See results" : "Next question"}
                </button>
              </>
            ) : <button type="button" className={styles.back} onClick={() => answer(null)}>Skip question</button>}
          </section>
        )}
      </div>
    );
  }

  return (
    <div className={styles.page}>
      <div className={styles.intro}>
        <h1 ref={heading} tabIndex={-1}>Practice</h1>
        <p>Study scales and chords, then test what you can recall or hear.</p>
      </div>
      {attempt && !finished && (
        <div className={styles.notice}>
          <div className={styles.actions}>
            <button type="button" className={styles.primary} onClick={() => setView("quiz")}>Resume test</button>
            <span>{targetLabel(attempt.target)} · {attempt.responses.length} of {attempt.questions.length} answered</span>
          </div>
        </div>
      )}
      <section className={styles.card} aria-labelledby="start-a-test">
        <h2 id="start-a-test">Start a test</h2>
        <p>{questionCount} questions per test.</p>
        <div className={styles.actions}>
          <button type="button" className={styles.primary} onClick={() => start("mixed")}>Mixed test</button>
          <button type="button" onClick={() => start("ear")}>By ear only</button>
          <button type="button" onClick={() => start("theory")}>Theory only</button>
        </div>
      </section>
      {(review.length > 0 || fallback !== "mixed") && (
        <section className={styles.card} aria-labelledby="practice-recommendations">
          <h2 id="practice-recommendations">Recommended practice</h2>
          {review.length > 0 ? (
            <ul className={styles.rows}>
              {review.map(({ topic, correct, total }) => (
                <li key={topic}>
                  <div>
                    <strong>{topicInfo[topic].label}</strong>
                    <p>{correct}/{total} correct in recent questions</p>
                  </div>
                  <div className={styles.actions}>
                    <button type="button" onClick={() => openReference(topicInfo[topic].mode ?? "ear")}>Review guide</button>
                    <button type="button" className={styles.primary} onClick={() => start(topic)}>Start test</button>
                  </div>
                </li>
              ))}
            </ul>
          ) : fallback !== "mixed" && (
            <div className={styles.actions}>
              <span>Least practiced · {topicInfo[fallback].label}</span>
              <button type="button" className={styles.primary} onClick={() => start(fallback)}>Start test</button>
            </div>
          )}
        </section>
      )}

      <section ref={reference} tabIndex={-1} className={styles.card} aria-labelledby="reference-title">
        <h2 id="reference-title">Study guides</h2>
        <div className={styles.actions} role="group" aria-label="Study guide type">
          <button type="button" aria-pressed={showReference} onClick={() => setShowReference(true)}>Scales &amp; degrees</button>
          <button type="button" aria-pressed={!showReference} onClick={() => setShowReference(false)}>Chord qualities</button>
        </div>
        {showReference ? (
          <>
            <div className={styles.fields}>
              <label>Scale type
                <select value={mode} onChange={(event) => {
                  const picked = modeIds.find((item) => item === event.target.value);
                  if (picked) {
                    setMode(picked);
                    setTonic(modes[picked].tonics.includes(tonic) ? tonic : modes[picked].example);
                    setDirection("ascending");
                  }
                }}>
                  {modeIds.map((item) => <option key={item} value={item}>{modes[item].label}</option>)}
                </select>
              </label>
              <label>Tonic
                <select value={tonic} onChange={(event) => setTonic(event.target.value)}>
                  {modes[mode].tonics.map((note) => <option key={note}>{note}</option>)}
                </select>
              </label>
              {mode === "melodic" && (
                <label>Direction
                  <select value={direction} onChange={(event) => setDirection(event.target.value === "ascending" ? "ascending" : "descending")}>
                    <option value="ascending">Ascending</option>
                    <option value="descending">Descending</option>
                  </select>
                </label>
              )}
            </div>
            <ScaleGuide mode={mode} tonic={tonic} direction={direction} />
            <div className={styles.actions}>
              <button type="button" onClick={() => start(`scale-${mode}`)}>Test scale notes</button>
              <button type="button" onClick={() => start(`degrees-${mode}`)}>Test chords by degree</button>
            </div>
          </>
        ) : <EarGuide onStart={start} />}
      </section>
    </div>
  );
}

function ScaleGuide({ mode, tonic, direction }: { mode: Mode; tonic: string; direction: Direction }): JSX.Element {
  const { notes, triads, formula } = buildScale(mode, tonic, direction);
  const orderedNotes = [...notes, notes[0]];
  if (direction === "descending") orderedNotes.reverse();
  const steps = direction === "ascending" ? formula : [...formula].reverse();
  return (
    <>
      <div className={styles.guide}>
        <h3>{tonic} {modes[mode].label.toLowerCase()} {mode === "melodic" ? `· ${direction}` : ""}</h3>
        <p className={styles.notes}>{orderedNotes.join(" – ")}</p>
        <p><strong>Steps (in tones)</strong> {steps.map((step) => stepNames[step]).join(" – ")}</p>
        {mode === "harmonic" && <p>Raise degree 7 by a half step relative to natural minor.</p>}
        {mode === "melodic" && <p>In classical melodic minor, raise degrees 6 and 7 on the way up. Use natural minor on the way down. Degree numbers still count up from the tonic.</p>}
        {mode === "major" && <p>The relative natural minor starts on degree 6 ({notes[5]}).</p>}
        {mode === "natural" && <p>The relative major starts on degree 3 ({notes[2]}).</p>}
      </div>
      <table className={styles.table}>
        <thead><tr><th scope="col">Degree</th><th scope="col">Triad</th><th scope="col">Notes</th></tr></thead>
        <tbody>
          {triads.map(({ degree, chord, notes }) => (
            <tr key={degree}><th scope="row">{degree}</th><td>{chord}</td><td>{notes.join(" – ")}</td></tr>
          ))}
        </tbody>
      </table>
      {mode !== "major" && (
        <p>
          <strong>Compare degree 5 on {tonic}</strong> {minorModes.map((item) => {
            const triad = buildScale(item, tonic).triads[4];
            const label = item === "melodic" ? "melodic ascending" : item;
            return `${triad.chord} (${label})`;
          }).join(" · ")}
        </p>
      )}
    </>
  );
}

function EarGuide({ onStart }: { onStart: (target: "ear-basics" | "ear") => void }): JSX.Element {
  return (
    <>
      <p>Listen for the spacing from the root to the third and fifth. Each test chord is in root position.</p>
      <table className={styles.table}>
        <thead><tr><th scope="col">Quality</th><th scope="col">Third / fifth (semitones)</th><th scope="col">Example</th></tr></thead>
        <tbody>
          {(Object.keys(qualities) as (keyof typeof qualities)[]).map((quality) => (
            <tr key={quality}>
              <th scope="row">{quality[0].toUpperCase() + quality.slice(1)}</th>
              <td>{qualities[quality].intervals.slice(1).join(" / ")}</td>
              <td>{triadNotes("C", quality).join(" – ")}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <div className={styles.actions}>
        <button type="button" onClick={() => onStart("ear-basics")}>Test major and minor by ear</button>
        <button type="button" onClick={() => onStart("ear")}>Test all four qualities by ear</button>
      </div>
    </>
  );
}
