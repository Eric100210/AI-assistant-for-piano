import { useEffect, useMemo, useRef, useState } from "react";

import { loadChordCatalog } from "../api/client";
import { Music } from "./Icons";
import { Panel } from "./Panel";
import styles from "./ManualPanel.module.css";

interface ManualPanelProps {
  chords: string[];
  onChange: (chords: string[]) => void;
  onAnalyze: () => void;
  onSaveFavorite: () => void;
  isFavorite: boolean;
  isAnalyzing: boolean;
}

function findChords(catalog: string[][], query: string): string[] {
  const search = query.replace(/♭/g, "b").replace(/♯/g, "#").replace(/\s+/g, "");
  if (!search) return catalog.map(([name]) => name);

  const lower = search.toLowerCase();
  const exact: string[] = [];
  const startsWith: string[] = [];
  const includes: string[] = [];

  for (const spellings of catalog) {
    const match = spellings.find((name) => name === search);
    if (match) {
      exact.unshift(match);
      continue;
    }
    const same = spellings.find((name) => name.toLowerCase() === lower);
    if (same) {
      exact.push(same);
      continue;
    }
    const prefix = spellings.find((name) => name.startsWith(search))
      ?? spellings.find((name) => name.toLowerCase().startsWith(lower));
    if (prefix) {
      startsWith.push(prefix);
      continue;
    }
    const partial = spellings.find((name) => name.toLowerCase().includes(lower));
    if (partial) includes.push(partial);
  }

  return [...new Set([...exact, ...startsWith, ...includes])];
}

export function ManualPanel({ chords, onChange, onAnalyze, onSaveFavorite, isFavorite, isAnalyzing }: ManualPanelProps): JSX.Element {
  const [catalog, setCatalog] = useState<string[][] | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [attempt, setAttempt] = useState(0);
  const [query, setQuery] = useState("");
  const searchInput = useRef<HTMLInputElement>(null);
  const results = useRef<HTMLUListElement>(null);
  const strip = useRef<HTMLOListElement>(null);
  const options = useMemo(() => catalog ? findChords(catalog, query) : [], [catalog, query]);

  useEffect(() => {
    const request = new AbortController();
    loadChordCatalog(request.signal)
      .then((loaded) => {
        if (!request.signal.aborted) setCatalog(loaded);
      })
      .catch(() => {
        if (!request.signal.aborted) setLoadError("The chord library could not be loaded.");
      });
    return () => request.abort();
  }, [attempt]);

  useEffect(() => {
    if (results.current) results.current.scrollTop = 0;
  }, [query]);

  function addChord(chord: string): void {
    if (isAnalyzing) return;
    onChange([...chords, chord]);
    setQuery("");
    searchInput.current?.focus();
    requestAnimationFrame(() => {
      if (strip.current) strip.current.scrollLeft = strip.current.scrollWidth;
    });
  }

  return (
    <Panel step="1" icon={<Music width={19} height={19} />} title="Enter your progression">
      <div className={styles.layout}>
        <div className={styles.progressionRow}>
          <div className={styles.progression}>
            {chords.length ? (
              <ol className={styles.strip} ref={strip} aria-label="Selected progression" tabIndex={-1}>
                {chords.map((chord, index) => (
                  <li key={`${index}-${chord}`} className={styles.selectedChord}>
                    <span>{chord}</span>
                    <button
                      type="button"
                      aria-label={`Remove ${chord} at position ${index + 1}`}
                      disabled={isAnalyzing}
                      onClick={() => onChange(chords.filter((_, position) => position !== index))}
                    >
                      ×
                    </button>
                  </li>
                ))}
              </ol>
            ) : <p className={styles.empty}>Select chords in the order you play them.</p>}
          </div>
          <div className={styles.actions}>
            <button type="button" className={styles.predict} disabled={!chords.length || isAnalyzing} onClick={onAnalyze}>
              {isAnalyzing ? "Analyzing…" : "Suggest next chords"}
            </button>
            {chords.length > 0 && (
              <button type="button" className={styles.save} disabled={isFavorite} onClick={onSaveFavorite}>
                {isFavorite ? "Saved to favorites" : "Save progression"}
              </button>
            )}
          </div>
        </div>

        <details open className={styles.catalog}>
          <summary>Chord library</summary>
          <div className={styles.catalogBody}>
            {loadError ? (
              <div className={styles.retry}>
                <p role="alert">{loadError}</p>
                <button type="button" onClick={() => { setLoadError(null); setAttempt(attempt + 1); }}>
                  Retry
                </button>
              </div>
            ) : catalog === null ? (
              <p role="status">Loading chords…</p>
            ) : (
              <form onSubmit={(event) => {
                event.preventDefault();
                if (options.length) addChord(options[0]);
              }}>
                <label className={styles.searchLabel} htmlFor="manual-chord-search">Search chords</label>
                <input
                  type="search"
                  id="manual-chord-search"
                  className={styles.search}
                  ref={searchInput}
                  value={query}
                  onChange={(event) => setQuery(event.target.value)}
                  placeholder="Cmaj7, Bb7, Am…"
                  autoComplete="off"
                  spellCheck={false}
                  disabled={isAnalyzing}
                />
                {options.length ? (
                  <ul className={styles.options} ref={results} aria-label="Available chords">
                    {options.map((chord) => (
                      <li key={chord}>
                        <button
                          type="button"
                          aria-label={`Add ${chord}`}
                          disabled={isAnalyzing}
                          onClick={() => addChord(chord)}
                        >
                          {chord}
                        </button>
                      </li>
                    ))}
                  </ul>
                ) : <p className={styles.empty} role="status">No matching chords.</p>}
              </form>
            )}
          </div>
        </details>
      </div>
    </Panel>
  );
}
