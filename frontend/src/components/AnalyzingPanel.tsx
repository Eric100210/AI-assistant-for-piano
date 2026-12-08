import { Activity } from "./Icons";
import { Panel } from "./Panel";
import styles from "./AnalyzingPanel.module.css";

/** Panneau de chargement affiché pendant l'analyse. */
export function AnalyzingPanel({ transcribing }: { transcribing: boolean }): JSX.Element {
  return (
    <Panel
      step="2"
      icon={<Activity width={19} height={19} />}
      title="Analyzing"
      subtitle={transcribing
        ? "Transcribing, recognizing chords, finding what comes next…"
        : "Finding what comes next in your progression…"}
    >
      <div className={styles.loading}>
        <span className={styles.spinner} aria-hidden />
        <div className={styles.skeleton} aria-hidden>
          <span className={styles.barWide} />
          <span className={styles.bar} />
          <span className={styles.barShort} />
        </div>
      </div>
    </Panel>
  );
}
