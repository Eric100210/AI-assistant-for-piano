import { useEffect, useRef, useState } from "react";

import { exploreBranch } from "../api/client";
import type { Analysis } from "../types";
import styles from "./ContinuationExplorer.module.css";

type LoadChoices = (prefix: string[], signal: AbortSignal) => Promise<string[]>;

interface ChordBranchesProps {
  choices: string[];
  prefix: string[];
  length: number;
  knownChoices: Map<string, string[]>;
  loadChoices: LoadChoices;
}

export function ContinuationExplorer({ analysis }: { analysis: Analysis }): JSX.Element | null {
  const knownChoices = new Map(analysis.suggestion.branches.map(({ prefix, choices }) => [
    JSON.stringify(prefix), choices,
  ]));
  const firstChords = knownChoices.get("[]");
  if (!firstChords?.length) return null;

  async function loadChoices(prefix: string[], signal: AbortSignal): Promise<string[]> {
    const branch = await exploreBranch({
      prefix,
      progression: analysis.progression.map(({ chord }) => chord),
      filters: analysis.filters,
    }, signal);
    return branch.choices;
  }

  return (
    <details className={styles.explorer}>
      <summary>Explore improvisation</summary>
      {analysis.continuationLength > 1 && <p>Open a chord to see what could follow it.</p>}
      <ChordBranches
        choices={firstChords}
        prefix={[]}
        length={analysis.continuationLength}
        knownChoices={knownChoices}
        loadChoices={loadChoices}
      />
    </details>
  );
}

function ChordBranches({ choices, prefix, ...props }: ChordBranchesProps): JSX.Element {
  const canExpand = prefix.length + 1 < props.length;
  return (
    <ul className={styles.branches}>
      {choices.map((chord) => (
        <li key={chord}>
          {canExpand ? (
            <ChordBranch {...props} prefix={[...prefix, chord]} />
          ) : <span className={styles.chord}>{chord}</span>}
        </li>
      ))}
    </ul>
  );
}

function ChordBranch({ prefix, length, knownChoices, loadChoices }: Omit<ChordBranchesProps, "choices">): JSX.Element {
  const [opened, setOpened] = useState(false);
  const [loadedChoices, setLoadedChoices] = useState<string[]>();
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState<string>();
  const pending = useRef<AbortController | null>(null);
  const choices = knownChoices.get(JSON.stringify(prefix)) ?? loadedChoices;

  useEffect(() => () => pending.current?.abort(), []);

  async function load(): Promise<void> {
    if (choices !== undefined || pending.current) return;
    const request = new AbortController();
    pending.current = request;
    setError(undefined);
    setIsLoading(true);
    try {
      const next = await loadChoices(prefix, request.signal);
      if (!request.signal.aborted) setLoadedChoices(next);
    } catch (cause) {
      if (!request.signal.aborted) {
        setError(cause instanceof Error ? cause.message : "Could not explore this branch.");
      }
    } finally {
      pending.current = null;
      if (!request.signal.aborted) setIsLoading(false);
    }
  }

  return (
    <details onToggle={(event) => {
      if (event.target !== event.currentTarget || !event.currentTarget.open) return;
      setOpened(true);
      void load();
    }}>
      <summary className={styles.chord}>{prefix[prefix.length - 1]}</summary>
      {opened && choices !== undefined && (choices.length ? (
        <ChordBranches {...{ choices, prefix, length, knownChoices, loadChoices }} />
      ) : <p className={styles.feedback}>No further chord suggestions.</p>)}
      {isLoading && <p className={styles.feedback} role="status">Finding chords…</p>}
      {error && <p className={styles.feedback} role="alert">
        {error} <button type="button" onClick={() => { void load(); }}>Retry</button>
      </p>}
    </details>
  );
}
