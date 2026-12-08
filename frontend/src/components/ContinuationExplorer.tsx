import { useEffect, useId, useLayoutEffect, useRef, useState } from "react";

import { exploreBranch } from "../api/client";
import type { Analysis, PredictionBranch } from "../types";
import { Sparkles } from "./Icons";
import { Panel } from "./Panel";
import styles from "./ContinuationExplorer.module.css";

type LoadChoices = (prefix: string[], signal: AbortSignal) => Promise<void>;

interface ChordBranchesProps {
  choices: string[];
  prefix: string[];
  length: number;
  knownChoices: Map<string, string[]>;
  loadChoices: LoadChoices;
}

interface ContinuationExplorerProps {
  analysis: Analysis;
  exploredBranches: PredictionBranch[];
  onBranchLoaded: (branch: PredictionBranch) => void;
}

export function ContinuationExplorer({ analysis, exploredBranches, onBranchLoaded }: ContinuationExplorerProps): JSX.Element {
  const viewport = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const area = viewport.current;
    if (area) area.scrollLeft = (area.scrollWidth - area.clientWidth) / 2;
  }, []);

  const { progression, filters, continuationLength: length, suggestion: { branches } } = analysis;
  const knownChoices = new Map([...branches, ...exploredBranches].map(({ prefix, choices }) => [JSON.stringify(prefix), choices]));

  async function loadChoices(prefix: string[], signal: AbortSignal): Promise<void> {
    const branch = await exploreBranch({ progression: progression.map(({ chord }) => chord), filters, prefix }, signal);
    if (!signal.aborted) onBranchLoaded(branch);
  }

  return (
    <Panel
      title="Improvisation explorer"
      icon={<Sparkles width={19} height={19} />}
      subtitle={length > 1 ? `Up to ${length} new chords. Select a chord to reveal what could follow.` : undefined}
    >
      <div className={styles.viewport} ref={viewport} tabIndex={0} role="region" aria-label="Chord tree">
        <div className={styles.tree}>
          <section className={styles.root} aria-labelledby="starting-progression">
            <h3 id="starting-progression">Starting progression</h3>
            <ol className={styles.progression}>
              {progression.map(({ chord }, index) => (
                <li key={index}>
                  {index > 0 && <span className={styles.arrow} aria-hidden="true">→</span>}
                  {chord ?? <span aria-label="Unclear chord">—</span>}
                </li>
              ))}
            </ol>
          </section>
          <ChordBranches
            choices={knownChoices.get("[]") ?? []}
            prefix={[]}
            length={length}
            knownChoices={knownChoices}
            loadChoices={loadChoices}
          />
        </div>
      </div>
    </Panel>
  );
}

function ChordBranches({ choices, prefix, ...props }: ChordBranchesProps): JSX.Element {
  const canExpand = prefix.length + 1 < props.length;
  return (
    <ul className={styles.branches} role="list">
      {choices.map((chord) => (
        <li className={styles.branch} key={chord}>
          {canExpand ? (
            <ChordBranch {...props} prefix={[...prefix, chord]} />
          ) : <span className={styles.chord}>{chord}</span>}
        </li>
      ))}
    </ul>
  );
}

function ChordBranch({ prefix, length, knownChoices, loadChoices }: Omit<ChordBranchesProps, "choices">): JSX.Element {
  const [expanded, setExpanded] = useState(false);
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState<string>();
  const pending = useRef<AbortController | null>(null);
  const node = useRef<HTMLButtonElement>(null);
  const childrenId = useId();
  const choices = knownChoices.get(JSON.stringify(prefix));

  useEffect(() => () => pending.current?.abort(), []);

  useLayoutEffect(() => {
    if (expanded) node.current?.scrollIntoView({ block: "nearest", inline: "nearest" });
  }, [expanded, choices]);

  async function load(): Promise<void> {
    if (choices !== undefined || pending.current) return;
    const request = new AbortController();
    pending.current = request;
    setError(undefined);
    setIsLoading(true);
    try {
      await loadChoices(prefix, request.signal);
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
    <>
      <button
        ref={node}
        type="button"
        className={styles.chord}
        aria-expanded={expanded}
        aria-controls={childrenId}
        onClick={() => {
          setExpanded(!expanded);
          if (!expanded) void load();
        }}
      >
        {prefix[prefix.length - 1]}
        <span className={styles.toggle} aria-hidden="true">{expanded ? "−" : "+"}</span>
      </button>
      <div id={childrenId} hidden={!expanded}>
        {choices !== undefined && (choices.length ? (
          <ChordBranches {...{ choices, prefix, length, knownChoices, loadChoices }} />
        ) : <p className={styles.feedback}>No further chord suggestions.</p>)}
        {isLoading && <p className={styles.feedback} role="status">Finding chords…</p>}
        {error && <p className={styles.feedback} role="alert">
          {error} <button type="button" onClick={() => { void load(); }}>Retry</button>
        </p>}
      </div>
    </>
  );
}
