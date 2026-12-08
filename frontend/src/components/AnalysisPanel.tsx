import { useCallback, useEffect, useMemo, useRef, useState } from "react";

import { knownChords, withContinuation } from "../practice/progress";
import type { Analysis, ChordEdit, DetectedChord } from "../types";
import { Activity, Check, Copy, Sparkles } from "./Icons";
import { Panel } from "./Panel";
import styles from "./AnalysisPanel.module.css";

interface AnalysisPanelProps {
  active: boolean;
  analysis: Analysis;
  file?: File;
  onChordEdit: (edit: ChordEdit) => Promise<Analysis>;
  onExplore?: () => void;
  isUpdating: boolean;
  isFavorite: (chords: string[]) => boolean;
  onSaveFavorite: (chords: string[], continuation?: boolean) => void;
}

type TimedChord = DetectedChord & { start: number; end: number };

/** Étape 2 — restitution de l'analyse : suggestion, accords, tonalité. */
export function AnalysisPanel({ active, analysis, file, onChordEdit, onExplore, isUpdating, isFavorite, onSaveFavorite }: AnalysisPanelProps): JSX.Element {
  const { keyRoot, keyMode, keyStatus, alternativeKey, progression, suggestion, filters, continuationLength } = analysis;
  const symbols = progression.map(({ chord }) => chord);
  const currentChords = knownChords(symbols);
  const appliedFilters = [filters?.genre, filters?.decade && `${filters.decade}s`].filter(Boolean).join(" · ");
  const timedChords = useMemo(() => progression.filter(
    (event): event is TimedChord => event.start !== null && event.end !== null,
  ), [progression]);
  const audioRef = useRef<HTMLAudioElement>(null);
  const [audioUrl, setAudioUrl] = useState<string>();
  const [duration, setDuration] = useState<number>();
  const [activeIndex, setActiveIndex] = useState(-1);
  const [isPlaying, setIsPlaying] = useState(false);
  const [editing, setEditing] = useState<{ action: "correct" | "insert"; index: number } | null>(null);
  const [chordDraft, setChordDraft] = useState("");
  const [isSaving, setIsSaving] = useState(false);
  const editsLocked = isSaving || isUpdating;
  const [editError, setEditError] = useState<string>();
  const [editStatus, setEditStatus] = useState("");
  const chordInput = useRef<HTMLInputElement>(null);
  const editedEvent = editing?.action === "correct" ? timedChords[editing.index] : undefined;
  const insertTimes = editing?.action === "insert"
    ? insertionTimes(timedChords, editing.index, duration)
    : undefined;
  const proposedChord = chordDraft.trim() || null;
  const canSave = insertTimes ? proposedChord !== null : proposedChord !== editedEvent?.chord;

  useEffect(() => {
    if (!active && audioRef.current && !audioRef.current.paused) audioRef.current.pause();
  }, [active]);

  useEffect(() => {
    if (active && editing !== null) {
      chordInput.current?.focus();
      chordInput.current?.select();
    }
  }, [editing]);

  function editChord(action: "correct" | "insert", index: number): void {
    if (action === editing?.action && index === editing.index) return;
    setEditing({ action, index });
    setChordDraft(action === "correct" ? timedChords[index].chord ?? "" : "");
    setEditError(undefined);
    setEditStatus("");
  }

  async function saveChord(form: FormData): Promise<void> {
    if (editing === null || editsLocked || !canSave) return;
    const { action, index } = editing;
    let edit: ChordEdit = { index, chord: proposedChord };
    if (action === "insert") {
      if (proposedChord === null) return;
      edit = {
        index,
        chord: proposedChord,
        start: Number(form.get("start")),
        end: Number(form.get("end")),
        duration: duration ?? null,
      };
    }

    setIsSaving(true);
    setEditError(undefined);
    setEditStatus("");
    try {
      const updated = await onChordEdit(edit);
      setChordDraft(updated.progression[index].chord ?? "");
      if (action === "insert") setEditing({ action: "correct", index });
      setEditStatus(action === "insert" ? "Chord added." : "Chord updated.");
    } catch (error) {
      setEditError(error instanceof Error ? error.message : "The chord could not be saved.");
    } finally {
      setIsSaving(false);
      chordInput.current?.focus();
    }
  }

  const highlightAt = useCallback((time: number): void => {
    setActiveIndex(timedChords.findIndex((event) => time >= event.start && time < event.end));
  }, [timedChords]);

  useEffect(() => {
    if (audioRef.current) highlightAt(audioRef.current.currentTime);
  }, [highlightAt]);

  useEffect(() => {
    if (!isPlaying) return;
    let frame: number;
    function highlightPlayback(): void {
      if (!audioRef.current) return;
      highlightAt(audioRef.current.currentTime);
      frame = requestAnimationFrame(highlightPlayback);
    }
    frame = requestAnimationFrame(highlightPlayback);
    return () => cancelAnimationFrame(frame);
  }, [isPlaying, highlightAt]);
  const [playbackError, setPlaybackError] = useState<string>();

  useEffect(() => {
    if (!file) return;
    const url = URL.createObjectURL(file);
    setAudioUrl(url);
    return () => URL.revokeObjectURL(url);
  }, [file]);

  function playFrom(start: number): void {
    const audio = audioRef.current;
    if (!audio) return;
    audio.currentTime = Math.min(start, audio.duration);
    highlightAt(audio.currentTime);
    setPlaybackError(undefined);
    void audio.play().catch((error: unknown) => {
      if (!(error instanceof DOMException && error.name === "AbortError")) {
        setPlaybackError("Playback could not start. Try the audio controls.");
      }
    });
  }
  const [copied, setCopied] = useState(false);

  // Retour visuel « Copié ! » pendant 2 s, annulé si le composant est démonté.
  useEffect(() => {
    if (!copied) return;
    const id = window.setTimeout(() => setCopied(false), 2000);
    return () => window.clearTimeout(id);
  }, [copied]);

  async function copyProgression(): Promise<void> {
    await copyText(formatProgression(analysis));
    setCopied(true);
  }

  function addChordButton(index: number): JSX.Element {
    let label = `Add chord between segments ${index} and ${index + 1}`;
    if (timedChords.length === 0) label = "Add the first chord";
    else if (index === 0) label = "Add chord before the first chord";
    else if (index === timedChords.length) label = "Add chord after the last chord";

    return (
      <button
        type="button"
        className={styles.addButton}
        aria-label={label}
        title={label}
        aria-pressed={editing?.action === "insert" && editing.index === index}
        disabled={editsLocked}
        onClick={() => editChord("insert", index)}
      >
        +
      </button>
    );
  }

  return (
    <Panel
      step="2"
      icon={<Activity width={19} height={19} />}
      title="Analysis"
      subtitle={duration === undefined ? analysis.fileName : `${analysis.fileName} · ${formatTime(duration)}`}
    >
      <div className={styles.stack}>
        {/* ---------------------------- Suggestion ---------------------------- */}
        <div className={styles.block}>
          <div className={styles.blockHeading}>
            <span className={styles.blockLabel}>
              {continuationLength === 1 ? "Suggested next chords" : `Suggested continuations · up to ${continuationLength} new chords`}
            </span>
            {appliedFilters && <span className={styles.appliedFilters}>{appliedFilters}</span>}
          </div>
          <div className={styles.suggestion}>
            {suggestion.continuations.length ? (
              <ol className={styles.candidates}>
                {suggestion.continuations.map((sequence, index) => {
                  const chords = withContinuation(symbols, sequence.map(({ chord }) => chord));
                  const saved = isFavorite(chords);
                  return (
                    <li key={JSON.stringify(sequence.map(({ chord }) => chord))} className={styles.candidate}>
                      <div className={styles.candidateRow}>
                        <div className={styles.sequence}>
                          {sequence.map(({ chord, degree }, index) => (
                            <span className={styles.sequenceStep} key={index}>
                              {index > 0 && <span className={styles.sequenceArrow} aria-hidden="true">→</span>}
                              <span><b>{chord}</b>{degree ? ` · ${degree}` : ""}</span>
                            </span>
                          ))}
                        </div>
                        <button
                          type="button"
                          className={styles.actionButton}
                          disabled={saved}
                          aria-label={saved ? `Continuation ${index + 1} saved to favorites` : `Save continuation ${index + 1}`}
                          onClick={() => onSaveFavorite(chords, true)}
                        >
                          {saved ? "Saved" : "Save"}
                        </button>
                      </div>
                    </li>
                  );
                })}
              </ol>
            ) : (
              <div className={styles.suggestionHead}>
                <Sparkles width={16} height={16} />
                <span>No suggested continuation</span>
              </div>
            )}
            <p className={styles.rationale}>{suggestion.rationale}</p>
            {onExplore && (
              <button
                type="button"
                className={`${styles.actionButton} ${styles.exploreButton}`}
                disabled={isUpdating}
                onClick={onExplore}
              >
                Explore improvisation <span aria-hidden="true">↓</span>
              </button>
            )}
          </div>
        </div>

        {/* --------------------------- Progression ---------------------------- */}
        {file && <div className={styles.block}>
          <div className={styles.blockHeading}>
            <span className={styles.blockLabel}>Background harmony</span>
            {(timedChords.length > 0 || editing !== null) && (
              <button
                type="button"
                className={styles.actionButton}
                disabled={editsLocked}
                onClick={() => editing === null ? editChord("correct", Math.max(0, activeIndex)) : setEditing(null)}
              >
                {editing === null ? "Edit chords" : "Done"}
              </button>
            )}
          </div>
          <audio
            ref={audioRef}
            className={styles.player}
            src={audioUrl}
            controls
            preload="metadata"
            aria-label="Listen to your recording"
            onDurationChange={(event) => {
              const seconds = event.currentTarget.duration;
              setDuration(Number.isFinite(seconds) && seconds > 0 ? seconds : undefined);
            }}
            onTimeUpdate={(event) => highlightAt(event.currentTarget.currentTime)}
            onSeeking={(event) => highlightAt(event.currentTarget.currentTime)}
            onPlaying={() => setIsPlaying(true)}
            onPause={() => setIsPlaying(false)}
            onEnded={() => setIsPlaying(false)}
            onError={() => setPlaybackError("This audio format could not be played in your browser.")}
          />
          {playbackError ? <p role="status" className={styles.keyMode}>{playbackError}</p> : null}
          {timedChords.length > 0 && (editing !== null || duration !== undefined) && (
            <span className={styles.keyMode}>
              {editing === null
                ? "Select a passage to start there. Passing notes remain audible during playback."
                : "Select the chord or unclear passage you want to correct."}
            </span>
          )}
          <div className={styles.progression}>
            {timedChords.map((event, index) => (
              <div className={styles.chordSlot} key={`${event.start}-${index}`}>
                {addChordButton(index)}
                <ChordChip
                  event={event}
                  active={index === activeIndex}
                  selected={editing === null ? undefined : editing.action === "correct" && index === editing.index}
                  disabled={editing === null ? duration === undefined : editsLocked}
                  onSelect={() => editing === null ? playFrom(event.start) : editChord("correct", index)}
                />
                {index === timedChords.length - 1 && addChordButton(timedChords.length)}
              </div>
            ))}
            {timedChords.length === 0 && (
              <div className={styles.chordSlot}>
                {addChordButton(0)}
                <span>No chords detected</span>
              </div>
            )}
          </div>
          {editing !== null && (
            <form
              key={`${editing.action}-${editing.index}`}
              className={styles.editForm}
              onSubmit={(event) => {
                event.preventDefault();
                void saveChord(new FormData(event.currentTarget));
              }}
            >
              <label htmlFor="chord-correction">
                {editedEvent ? `Chord at ${formatTime(editedEvent.start)}` : "New chord"}
              </label>
              <div className={styles.editControls}>
                <input
                  id="chord-correction"
                  className={styles.chordInput}
                  ref={chordInput}
                  value={chordDraft}
                  onChange={(event) => {
                    setChordDraft(event.target.value);
                    setEditError(undefined);
                    setEditStatus("");
                  }}
                  aria-describedby="chord-correction-hint"
                  aria-invalid={editError ? true : undefined}
                  autoComplete="off"
                  spellCheck={false}
                  maxLength={32}
                  readOnly={editsLocked}
                />
                <button
                  type="submit"
                  className={styles.actionButton}
                  disabled={editsLocked || !canSave}
                >
                  {isSaving ? "Saving…" : insertTimes ? "Add chord" : "Save chord"}
                </button>
              </div>
              {insertTimes && (
                <div className={styles.editControls}>
                  <label className={styles.timeField}>
                    Start (seconds)
                    <input
                      className={styles.chordInput}
                      type="number"
                      name="start"
                      min="0"
                      step="any"
                      defaultValue={insertTimes.start}
                      required
                      readOnly={editsLocked}
                    />
                  </label>
                  <label className={styles.timeField}>
                    End (seconds)
                    <input
                      className={styles.chordInput}
                      type="number"
                      name="end"
                      min="0"
                      step="any"
                      defaultValue={insertTimes.end}
                      required
                      readOnly={editsLocked}
                    />
                  </label>
                </div>
              )}
              <span id="chord-correction-hint" className={styles.keyMode}>
                {insertTimes
                  ? "Enter a chord such as Am, Bb7 or C/E. The times can shorten neighboring chords."
                  : "Enter a chord such as Am, Bb7 or C/E. Leave blank for unclear harmony."}
              </span>
              {editError && <p className={styles.editError} role="alert">{editError}</p>}
              <span className={styles.keyMode} role="status">{editStatus}</span>
            </form>
          )}
          {isPlaying && activeIndex === -1 && timedChords.length > 0 && (
            <span className={styles.keyMode}>No sustained harmony identified here.</span>
          )}
        </div>}
        {!file && (
          <div className={styles.block}>
            <span className={styles.blockLabel}>Your progression</span>
            <ol className={styles.progression} aria-label="Analyzed progression">
              {progression.map(({ chord, degree }, index) => (
                <li className={styles.chordChip} key={`${index}-${chord}`}>
                  {degree && <span className={styles.chordDegree}>{degree}</span>}
                  <span>{chord}</span>
                </li>
              ))}
            </ol>
          </div>
        )}

        {/* ----------------------------- Tonalité ----------------------------- */}
        <div className={styles.keyCard}>
          <div className={styles.keyGlow} />
          <div className={styles.keyInfo}>
            <span className={styles.keyLabel}>{keyStatus === "tentative" ? "Tentative key" : "Estimated key"}</span>
            <div className={styles.keyValue}>
              <span className={styles.keyRoot}>{keyRoot ?? "Undetermined"}</span>
              <span className={styles.keyMode}>{keyMode}</span>
            </div>
            {keyStatus === "tentative" && (
              <span className={styles.keyMode}>
                {alternativeKey ? `Also plausible: ${alternativeKey}` : "Limited tonal evidence"}
              </span>
            )}
          </div>
        </div>

        {/* --------------------------- Copier la progression ------------------ */}
        <div className={styles.copyRow}>
          <button
            type="button"
            className={`${styles.actionButton} ${copied ? styles.copied : ""}`}
            onClick={copyProgression}
            disabled={progression.every((event) => event.chord === null)}
          >
            {copied ? (
              <Check width={15} height={15} />
            ) : (
              <Copy width={15} height={15} />
            )}
            {copied ? "Copied" : "Copy progression"}
          </button>
          <button
            type="button"
            className={styles.actionButton}
            disabled={!currentChords.length || isFavorite(currentChords)}
            onClick={() => onSaveFavorite(currentChords)}
          >
            {isFavorite(currentChords) ? "Saved to favorites" : "Save progression"}
          </button>
        </div>
      </div>
    </Panel>
  );
}

/** Met en forme la progression pour le presse-papiers (lisible par l'assistant). */
function formatProgression(analysis: Analysis): string {
  const progression = analysis.progression
    .map(({ chord, degree }) => degree ? `${chord} (${degree})` : chord ?? "[unclear harmony]")
    .join(" – ");
  const key = analysis.keyRoot ? ` in ${analysis.keyRoot} ${analysis.keyMode}` : "";
  return `I played ${progression}${key}.`;
}

/** Copie un texte dans le presse-papiers, avec un repli pour les contextes non sécurisés. */
async function copyText(text: string): Promise<void> {
  try {
    await navigator.clipboard.writeText(text);
  } catch {
    const area = document.createElement("textarea");
    area.value = text;
    area.style.position = "fixed";
    area.style.opacity = "0";
    document.body.appendChild(area);
    area.select();
    document.execCommand("copy");
    document.body.removeChild(area);
  }
}

function formatTime(seconds: number): string {
  const tenths = Math.floor(seconds * 10 + 1e-6);
  const minutes = Math.floor(tenths / 600);
  const remainder = ((tenths % 600) / 10).toFixed(1).padStart(4, "0");
  return `${minutes}:${remainder}`;
}

function insertionTimes(
  progression: TimedChord[], index: number, duration: number | undefined,
): { start: number; end: number } {
  const previous = progression[index - 1];
  const following = progression[index];
  const start = previous?.end ?? 0;
  const end = following?.start ?? duration ?? start;
  if (end > start) return { start, end };
  if (previous) return { start: (previous.start + previous.end) / 2, end: previous.end };
  if (following) return { start: following.start, end: (following.start + following.end) / 2 };
  return { start: 0, end: 1 };
}

interface ChordChipProps {
  event: TimedChord;
  active: boolean;
  selected?: boolean;
  disabled: boolean;
  onSelect: () => void;
}

function ChordChip({ event, active, selected, disabled, onSelect }: ChordChipProps): JSX.Element {
  return (
    <button
      type="button"
      className={event.chord === null ? `${styles.chordChip} ${styles.uncertainChip}` : styles.chordChip}
      disabled={disabled}
      aria-current={active || undefined}
      aria-pressed={selected}
      onClick={onSelect}
    >
      {event.degree ? <span className={styles.chordDegree}>{event.degree}</span> : null}
      <span className={styles.chordName}>{event.chord ?? "Unclear harmony"}</span>
      <span className={styles.chordTime}>{formatTime(event.start)}–{formatTime(event.end)}</span>
    </button>
  );
}
