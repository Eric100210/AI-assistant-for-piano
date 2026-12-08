import { useEffect, useRef, useState } from "react";

import { sameChords, type Favorite, type Profile, type Session } from "./progress";
import { questionCount, topics, type TestTarget } from "./theory";

const prefix = "musaic.practice.v1.";
const profileKey = prefix + "profile";
const favoritePrefix = prefix + "favorite.";
const sessionPrefix = prefix + "session.";
const emptyProfile: Profile = { nickname: "", level: "" };
const levels: Profile["level"][] = ["", "beginner", "intermediate", "advanced"];
const testTargets: TestTarget[] = [...topics, "mixed", "theory", "ear-basics"];

interface PracticeData {
  profile: Profile;
  favorites: Favorite[];
  sessions: Session[];
}

function updateEntry(data: PracticeData, key: string, value: string | null): PracticeData {
  try {
    if (key === profileKey) {
      const profile = value === null ? emptyProfile : JSON.parse(value) as Profile | null;
      return profile && typeof profile.nickname === "string" && levels.includes(profile.level)
        ? { ...data, profile }
        : data;
    }
    if (key.startsWith(favoritePrefix)) {
      const id = key.slice(favoritePrefix.length);
      if (value === null) return { ...data, favorites: data.favorites.filter((favorite) => favorite.id !== id) };
      const favorite = JSON.parse(value) as Favorite | null;
      if (!favorite || typeof favorite.name !== "string" || !Array.isArray(favorite.chords)
        || !favorite.chords.length || !favorite.chords.every((chord) => typeof chord === "string" && chord.length)) return data;
      const entry = { ...favorite, id };
      const favorites = data.favorites.some((existing) => existing.id === id)
        ? data.favorites.map((existing) => existing.id === id ? entry : existing)
        : [...data.favorites, entry];
      return { ...data, favorites };
    }
    if (key.startsWith(sessionPrefix)) {
      const id = key.slice(sessionPrefix.length);
      const sessions = data.sessions.filter((session) => session.id !== id);
      if (value === null) return { ...data, sessions };
      const session = JSON.parse(value) as Session | null;
      if (!session || !Number.isFinite(new Date(session.completedAt).valueOf()) || !testTargets.includes(session.target)
        || !Array.isArray(session.answers) || session.answers.length !== questionCount
        || !session.answers.every((answer) => answer && topics.includes(answer.topic)
          && ["correct", "incorrect", "skipped"].includes(answer.outcome))) return data;
      sessions.push({ ...session, id });
      return { ...data, sessions };
    }
  } catch {
    // An unreadable record should leave the remaining profile usable.
  }
  return data;
}

function readData(pending?: ReadonlyMap<string, string | null>) {
  let data: PracticeData = { profile: emptyProfile, favorites: [], sessions: [] };
  let storageError = false;
  try {
    const storage = window.localStorage;
    for (let index = 0; index < storage.length; index += 1) {
      const key = storage.key(index);
      if (key?.startsWith(prefix)) data = updateEntry(data, key, storage.getItem(key));
    }
  } catch {
    storageError = true;
  }
  if (pending) {
    for (const [key, value] of pending) data = updateEntry(data, key, value);
  }
  return { data, storageError };
}

export function newRecordId(): string {
  return Array.from(crypto.getRandomValues(new Uint32Array(4)), (part) => part.toString(16).padStart(8, "0")).join("");
}

export function usePracticeData() {
  const [snapshot, setSnapshot] = useState(readData);
  const current = useRef(snapshot.data);
  const pending = useRef(new Map<string, string | null>());

  useEffect(() => {
    function sync(event: StorageEvent): void {
      if (event.key !== null && !event.key.startsWith(prefix)) return;
      const snapshot = readData(pending.current);
      current.current = snapshot.data;
      setSnapshot({ ...snapshot, storageError: snapshot.storageError || pending.current.size > 0 });
    }
    window.addEventListener("storage", sync);
    return () => window.removeEventListener("storage", sync);
  }, []);

  function flush(): void {
    try {
      const storage = window.localStorage;
      for (const [key, value] of pending.current) {
        if (value === null) storage.removeItem(key);
        else storage.setItem(key, value);
        pending.current.delete(key);
      }
      setSnapshot({ data: current.current, storageError: false });
    } catch {
      setSnapshot({ data: current.current, storageError: true });
    }
  }

  function write(key: string, value: object | null): void {
    const serialized = value === null ? null : JSON.stringify(value);
    current.current = updateEntry(current.current, key, serialized);
    pending.current.set(key, serialized);
    flush();
  }

  return {
    ...snapshot,
    retry: flush,
    saveProfile: (profile: Profile) => write(profileKey, profile),
    saveSession: (session: Session) => write(sessionPrefix + session.id, session),
    addFavorite(chords: string[], name: string) {
      if (!chords.length || current.current.favorites.some((favorite) => sameChords(favorite.chords, chords))) return;
      const id = newRecordId();
      write(favoritePrefix + id, { id, name, chords });
    },
    saveFavorite: (favorite: Favorite) => write(favoritePrefix + favorite.id, favorite),
    deleteFavorite: (id: string) => write(favoritePrefix + id, null),
  };
}
