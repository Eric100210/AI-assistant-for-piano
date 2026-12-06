import { useCallback, useEffect, useRef, useState } from "react";

import type { Analysis, DetectedChord } from "../types";
import { Activity, ArrowRight, Check, Copy, Sparkles } from "./Icons";
import { Panel } from "./Panel";
import styles from "./AnalysisPanel.module.css";

interface AnalysisPanelProps {
  analysis: Analysis;
  file: File;
  onCorrectChord: (index: number, chord: string | null) => Promise<Analysis>;
}

/** Étape 2 — restitution de l'analyse : suggestion, accords, tonalité. */
export function AnalysisPanel({ analysis, file, onCorrectChord }: AnalysisPanelProps): JSX.Element {
  const { keyRoot, keyMode, keyStatus, alternativeKey, progression, suggestion } = analysis;
  const audioRef = useRef<HTMLAudioElement>(null);
  const [audioUrl, setAudioUrl] = useState<string>();
  const [duration, setDuration] = useState<number>();
  const [activeIndex, setActiveIndex] = useState(-1);
  const [isPlaying, setIsPlaying] = useState(false);
  const [editIndex, setEditIndex] = useState<number | null>(null);
  const [chordDraft, setChordDraft] = useState("");
  const [isSaving, setIsSaving] = useState(false);
  const [editError, setEditError] = useState<string>();
  const [editStatus, setEditStatus] = useState("");
  const chordInput = useRef<HTMLInputElement>(null);
  const editedEvent = editIndex === null ? undefined : progression[editIndex];
  const proposedChord = chordDraft.trim() || null;

  useEffect(() => {
    if (editIndex !== null) {
      chordInput.current?.focus();
      chordInput.current?.select();
    }
  }, [editIndex]);

  function editChord(index: number): void {
    if (index === editIndex) return;
    setEditIndex(index);
    setChordDraft(progression[index].chord ?? "");
    setEditError(undefined);
    setEditStatus("");
  }

  async function saveChord(): Promise<void> {
    if (editIndex === null || isSaving || proposedChord === editedEvent?.chord) return;
    setIsSaving(true);
    setEditError(undefined);
    setEditStatus("");
    try {
      const updated = await onCorrectChord(editIndex, proposedChord);
      setChordDraft(updated.progression[editIndex].chord ?? "");
      setEditStatus("Chord updated.");
    } catch (error) {
      setEditError(error instanceof Error ? error.message : "The chord could not be saved.");
    } finally {
      setIsSaving(false);
      chordInput.current?.focus();
    }
  }

  const highlightAt = useCallback((time: number): void => {
    setActiveIndex(progression.findIndex((event) => time >= event.start && time < event.end));
  }, [progression]);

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
          <span className={styles.blockLabel}>Suggested next chord</span>
          <div className={styles.suggestion}>
            {suggestion.candidates.length ? (
              <ol className={styles.candidates}>
                {suggestion.candidates.map((candidate) => (
                  <li key={candidate.chord} className={styles.candidate}>
                    <span><b>{candidate.chord}</b>{candidate.degree ? ` · ${candidate.degree}` : ""}</span>
                    {candidate.matchKind !== "model" && (
                      <span className={styles.candidateEvidence}>
                        {candidate.matchKind === "similar" ? "Similar match · " : ""}
                        {candidate.matchKind === "short" ? "Two-degree match · " : ""}
                        {candidate.matchKind === "gap" ? "Analogy across unclear harmony · " : ""}
                        {candidate.referenceMatches} {candidate.referenceMatches === 1 ? "reference" : "references"}
                        {candidate.example.length > 0 ? ` · ${candidate.example.join(" – ")}` : ""}
                      </span>
                    )}
                  </li>
                ))}
              </ol>
            ) : (
              <div className={styles.suggestionHead}>
                <Sparkles width={16} height={16} />
                <span>No suggested chord</span>
              </div>
            )}
            <p className={styles.rationale}>{suggestion.rationale}</p>
          </div>
        </div>

        {/* --------------------------- Progression ---------------------------- */}
        <div className={styles.block}>
          <div className={styles.blockHeading}>
            <span className={styles.blockLabel}>Background harmony</span>
            {progression.length > 0 && (
              <button
                type="button"
                className={styles.actionButton}
                disabled={isSaving}
                onClick={() => editIndex === null ? editChord(Math.max(0, activeIndex)) : setEditIndex(null)}
              >
                {editIndex === null ? "Edit chords" : "Done"}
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
              setDuration(Number.isFinite(seconds) ? seconds : undefined);
            }}
            onTimeUpdate={(event) => highlightAt(event.currentTarget.currentTime)}
            onSeeking={(event) => highlightAt(event.currentTarget.currentTime)}
            onPlaying={() => setIsPlaying(true)}
            onPause={() => setIsPlaying(false)}
            onEnded={() => setIsPlaying(false)}
            onError={() => setPlaybackError("This audio format could not be played in your browser.")}
          />
          {playbackError ? <p role="status" className={styles.keyMode}>{playbackError}</p> : null}
          {progression.length > 0 && (editIndex !== null || duration !== undefined) && (
            <span className={styles.keyMode}>
              {editIndex === null
                ? "Select a passage to start there. Passing notes remain audible during playback."
                : "Select the chord or unclear passage you want to correct."}
            </span>
          )}
          <div className={styles.progression}>
            {progression.map((event, index) => (
              <ChordChip
                key={`${event.start}-${index}`}
                event={event}
                index={index}
                active={index === activeIndex}
                selected={editIndex === null ? undefined : index === editIndex}
                disabled={editIndex === null ? duration === undefined : isSaving}
                onSelect={() => editIndex === null ? playFrom(event.start) : editChord(index)}
              />
            ))}
            {progression.length === 0 ? <span>No chords detected</span> : null}
          </div>
          {editedEvent && (
            <form
              className={styles.editForm}
              onSubmit={(event) => {
                event.preventDefault();
                void saveChord();
              }}
            >
              <label htmlFor="chord-correction">
                Chord at {formatTime(editedEvent.start)}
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
                  readOnly={isSaving}
                />
                <button
                  type="submit"
                  className={styles.actionButton}
                  disabled={isSaving || proposedChord === editedEvent.chord}
                >
                  {isSaving ? "Saving…" : "Save chord"}
                </button>
              </div>
              <span id="chord-correction-hint" className={styles.keyMode}>
                Enter a chord such as Am, Bb7 or C/E. Leave blank for unclear harmony.
              </span>
              {editError && <p className={styles.editError} role="alert">{editError}</p>}
              <span className={styles.keyMode} role="status">{editStatus}</span>
            </form>
          )}
          {isPlaying && activeIndex === -1 && progression.length > 0 && (
            <span className={styles.keyMode}>No sustained harmony identified here.</span>
          )}
        </div>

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

interface ChordChipProps {
  event: DetectedChord;
  index: number;
  active: boolean;
  selected?: boolean;
  disabled: boolean;
  onSelect: () => void;
}

function ChordChip({ event, index, active, selected, disabled, onSelect }: ChordChipProps): JSX.Element {
  return (
    <>
      {index > 0 ? (
        <span className={styles.arrow} aria-hidden>
          <ArrowRight width={14} height={14} />
        </span>
      ) : null}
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
    </>
  );
}
