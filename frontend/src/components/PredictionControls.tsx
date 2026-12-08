import { useEffect, useState } from "react";

import { loadPredictionOptions } from "../api/client";
import type { PredictionFilters, PredictionOptions } from "../types";
import styles from "./PredictionControls.module.css";

interface PredictionControlsProps {
  filters: PredictionFilters;
  length: number;
  disabled: boolean;
  onChange: (filters: PredictionFilters) => void;
  onLengthChange: (length: number) => void;
  onApply?: () => void;
}

export function PredictionControls({
  filters, length, disabled, onChange, onLengthChange, onApply,
}: PredictionControlsProps): JSX.Element {
  const [options, setOptions] = useState<PredictionOptions | null>(null);
  const [loadError, setLoadError] = useState(false);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    const request = new AbortController();
    loadPredictionOptions(request.signal)
      .then((loaded) => {
        if (!request.signal.aborted) setOptions(loaded);
      })
      .catch(() => {
        if (!request.signal.aborted) setLoadError(true);
      });
    return () => request.abort();
  }, [attempt]);

  return (
    <fieldset className={styles.filters} disabled={disabled}>
      <legend>Prediction settings</legend>
      <div className={styles.controls}>
        <label>
          <span>Style</span>
          <select
            value={filters.genre ?? ""}
            disabled={options === null}
            onChange={(event) => onChange({ ...filters, genre: event.target.value || null })}
          >
            <option value="">Any style</option>
            {options?.genres.map((genre) => (
              <option key={genre} value={genre}>
                {genre.replace(/\b[a-z]/g, (letter) => letter.toUpperCase())}
              </option>
            ))}
          </select>
        </label>
        <label>
          <span>Decade</span>
          <select
            value={filters.decade ?? ""}
            disabled={options === null}
            onChange={(event) => onChange({ ...filters, decade: event.target.value || null })}
          >
            <option value="">Any decade</option>
            {options?.decades.map((decade) => <option key={decade} value={decade}>{decade}s</option>)}
          </select>
        </label>
      </div>
      {loadError && (
        <p className={styles.error} role="status">
          Filters could not be loaded.
          <button type="button" onClick={() => { setLoadError(false); setAttempt(attempt + 1); }}>
            Retry
          </button>
        </p>
      )}
      <div className={styles.lengthRow}>
        <label className={styles.lengthControl}>
          <span>Continuation length</span>
          <strong aria-hidden="true">{length} new {length === 1 ? "chord" : "chords"}</strong>
          <input
            type="range"
            min={1}
            max={options?.maxContinuationLength ?? 8}
            value={length}
            aria-label="Continuation length"
            aria-valuetext={`${length} new ${length === 1 ? "chord" : "chords"}`}
            onChange={(event) => onLengthChange(event.target.valueAsNumber)}
          />
        </label>
        {onApply && <button type="button" onClick={onApply}>Update suggestions</button>}
      </div>
    </fieldset>
  );
}
