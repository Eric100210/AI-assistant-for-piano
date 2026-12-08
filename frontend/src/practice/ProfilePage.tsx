import { useState } from "react";

import { followPage } from "../navigation";
import { correctCount, targetLabel, topicScores, type Favorite, type Profile, type Session } from "./progress";
import { topicInfo } from "./theory";
import styles from "./Workspace.module.css";

interface ProfilePageProps {
  profile: Profile;
  favorites: Favorite[];
  sessions: Session[];
  onSaveProfile: (profile: Profile) => void;
  onSaveFavorite: (favorite: Favorite) => void;
  onDeleteFavorite: (id: string) => void;
  onOpenFavorite: (favorite: Favorite) => void;
  onOpenChords: () => void;
}

const dates = new Intl.DateTimeFormat("en", { dateStyle: "medium", timeStyle: "short" });

export function ProfilePage({
  profile, favorites, sessions, onSaveProfile, onSaveFavorite, onDeleteFavorite, onOpenFavorite, onOpenChords,
}: ProfilePageProps): JSX.Element {
  const history = [...sessions].sort((a, b) => b.completedAt - a.completedAt);
  return (
    <div className={styles.page}>
      <div className={styles.intro}>
        <h1 tabIndex={-1}>Profile</h1>
        <p>Your profile, favorites and scores are saved in this browser.</p>
      </div>
      <section className={styles.card}>
        <h2>Personal details</h2>
        <ProfileForm key={JSON.stringify(profile)} profile={profile} onSave={onSaveProfile} />
      </section>
      <section className={styles.card}>
        <h2>Favorite progressions</h2>
        {favorites.length ? (
          <ul className={styles.rows}>
            {favorites.map((favorite) => (
              <FavoriteRow
                key={favorite.id}
                favorite={favorite}
                onOpen={onOpenFavorite}
                onSave={onSaveFavorite}
                onDelete={onDeleteFavorite}
              />
            ))}
          </ul>
        ) : (
          <p>Save a progression or a continuation from <a href="/" onClick={(event) => followPage(event, onOpenChords)}>Chord Suggestions</a> to find it here.</p>
        )}
      </section>
      <section className={styles.card}>
        <h2>Results by topic</h2>
        {history.length ? (
          <>
            <p>Scores use up to the last 20 questions per topic. Skipped questions count toward the total.</p>
            <table className={styles.table}>
              <thead><tr><th scope="col">Topic</th><th scope="col">Recent score</th><th scope="col">Questions attempted</th></tr></thead>
              <tbody>
                {topicScores(sessions).map(({ topic, correct, total, lifetimeTotal }) => (
                  <tr key={topic}>
                    <th scope="row">{topicInfo[topic].label}</th>
                    <td>{total ? `${correct}/${total} · ${Math.round(100 * correct / total)}%` : "—"}</td>
                    <td>{lifetimeTotal}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </>
        ) : <p><a href="#practice">Complete a practice test</a> to see your results here.</p>}
      </section>
      <section className={styles.card}>
        <h2>Test history</h2>
        {history.length ? (
          <ul className={styles.rows}>
            {history.map((session) => (
              <li key={session.id}>
                <div>
                  <strong>{targetLabel(session.target)}</strong>
                  <p><time dateTime={new Date(session.completedAt).toISOString()}>{dates.format(session.completedAt)}</time></p>
                </div>
                <span>{correctCount(session.answers)}/{session.answers.length} correct</span>
              </li>
            ))}
          </ul>
        ) : <p>No completed tests yet.</p>}
      </section>
    </div>
  );
}

function ProfileForm({ profile, onSave }: { profile: Profile; onSave: (profile: Profile) => void }): JSX.Element {
  const [draft, setDraft] = useState(profile);
  const canSave = draft.nickname.trim() !== profile.nickname || draft.level !== profile.level;
  return (
    <form className={styles.fields} onSubmit={(event) => {
      event.preventDefault();
      onSave({ ...draft, nickname: draft.nickname.trim() });
    }}>
      <label>Nickname
        <input value={draft.nickname} maxLength={60} onChange={(event) => setDraft({ ...draft, nickname: event.target.value })} />
      </label>
      <label>Piano experience
        <select value={draft.level} onChange={(event) => setDraft({ ...draft, level: event.target.value as Profile["level"] })}>
          <option value="">Select a level (optional)</option>
          <option value="beginner">Beginner</option>
          <option value="intermediate">Intermediate</option>
          <option value="advanced">Advanced</option>
        </select>
      </label>
      <button type="submit" className={styles.primary} disabled={!canSave}>Save profile</button>
    </form>
  );
}

function FavoriteRow({
  favorite, onSave, onDelete, onOpen,
}: {
  favorite: Favorite;
  onSave: (favorite: Favorite) => void;
  onDelete: (id: string) => void;
  onOpen: (favorite: Favorite) => void;
}): JSX.Element {
  const [draft, setDraft] = useState<string>();
  return (
    <li>
      <div>
        <strong>{favorite.name}</strong>
        <p className={styles.notes}>{favorite.chords.join(" → ")}</p>
      </div>
      {draft === undefined ? (
        <div className={styles.actions}>
          <button type="button" className={styles.primary} onClick={() => onOpen(favorite)}>Open in editor</button>
          <button type="button" onClick={() => setDraft(favorite.name)}>Rename</button>
          <button type="button" onClick={() => {
            if (window.confirm(`Remove “${favorite.name}” from favorites?`)) onDelete(favorite.id);
          }}>Remove</button>
        </div>
      ) : (
        <form className={styles.fields} onSubmit={(event) => {
          event.preventDefault();
          if (!draft.trim()) return;
          onSave({ ...favorite, name: draft.trim() });
          setDraft(undefined);
        }}>
          <label>Progression name
            <input autoFocus value={draft} maxLength={80} onChange={(event) => setDraft(event.target.value)} />
          </label>
          <button type="submit" className={styles.primary} disabled={!draft.trim()}>Save name</button>
          <button type="button" onClick={() => setDraft(undefined)}>Cancel</button>
        </form>
      )}
    </li>
  );
}
