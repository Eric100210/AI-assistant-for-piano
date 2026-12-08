import { topicInfo, type TestTarget, type Topic } from "./theory";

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

export function correctCount(answers: readonly Pick<Answer, "outcome">[]): number {
  return answers.filter(({ outcome }) => outcome === "correct").length;
}

export function targetLabel(target: TestTarget): string {
  if (target === "mixed") return "Mixed test";
  if (target === "theory") return "Theory test";
  if (target === "ear-basics") return "Major or minor by ear";
  return topicInfo[target].label;
}
