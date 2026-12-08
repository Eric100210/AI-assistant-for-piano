import { topicInfo, topics, type TestTarget, type Topic } from "./theory";

export type Outcome = "correct" | "incorrect" | "skipped";

export interface Answer {
  topic: Topic;
  outcome: Outcome;
}

export interface Session {
  id: string;
  completedAt: number;
  target: TestTarget;
  answers: Answer[];
}

export interface Profile {
  nickname: string;
  level: "" | "beginner" | "intermediate" | "advanced";
}

export interface Favorite {
  id: string;
  name: string;
  chords: string[];
}

interface TopicScore {
  topic: Topic;
  correct: number;
  total: number;
  lifetimeTotal: number;
}

export function correctCount(answers: readonly Pick<Answer, "outcome">[]): number {
  return answers.filter(({ outcome }) => outcome === "correct").length;
}

export function topicScores(sessions: Session[]): TopicScore[] {
  const answers = [...sessions]
    .sort((a, b) => a.completedAt - b.completedAt || a.id.localeCompare(b.id))
    .flatMap((session) => session.answers);

  return topics.map((topic) => {
    const forTopic = answers.filter((answer) => answer.topic === topic);
    const recent = forTopic.slice(-20);
    return { topic, correct: correctCount(recent), total: recent.length, lifetimeTotal: forTopic.length };
  });
}

export function recommend(scores: TopicScore[]) {
  const eligible = scores.filter(({ total }) => total >= 5);
  const review = eligible
    .filter(({ correct, total }) => correct / total < 0.7)
    .sort((a, b) => a.correct / a.total - b.correct / b.total)
    .slice(0, 3);
  const leastPracticed = [...scores].sort((a, b) => a.lifetimeTotal - b.lifetimeTotal)[0];
  return { review, fallback: eligible.length ? leastPracticed.topic : "mixed" } as const;
}

export function targetLabel(target: TestTarget): string {
  if (target === "mixed") return "Mixed test";
  if (target === "theory") return "Theory test";
  if (target === "ear-basics") return "Major or minor by ear";
  return topicInfo[target].label;
}

export function sameChords(left: readonly string[], right: readonly string[]): boolean {
  return left.length === right.length && left.every((chord, index) => chord === right[index]);
}

export function knownChords(progression: readonly (string | null)[]): string[] {
  return progression.filter((chord): chord is string => chord !== null);
}

export function withContinuation(progression: readonly (string | null)[], extension: readonly string[]): string[] {
  return [...knownChords(progression.slice(progression.lastIndexOf(null) + 1)), ...extension];
}
