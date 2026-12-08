const letters = ["C", "D", "E", "F", "G", "A", "B"];
const naturalPitches = [0, 2, 4, 5, 7, 9, 11];
const ordinals = ["1st", "2nd", "3rd", "4th", "5th", "6th", "7th"];

export const qualities = {
  major: { intervals: [0, 4, 7], suffix: "" },
  minor: { intervals: [0, 3, 7], suffix: "m" },
  diminished: { intervals: [0, 3, 6], suffix: "dim" },
  augmented: { intervals: [0, 4, 8], suffix: "aug" },
};
type Quality = keyof typeof qualities;

const majorTonics = ["C", "D♭", "D", "E♭", "E", "F", "F♯", "G", "A♭", "A", "B♭", "B"];
const minorTonics = ["C", "C♯", "D", "E♭", "E", "F", "F♯", "G", "G♯", "A", "B♭", "B"];

export const modes = {
  major: { label: "Major", intervals: [0, 2, 4, 5, 7, 9, 11], tonics: majorTonics, example: "C" },
  natural: { label: "Natural minor", intervals: [0, 2, 3, 5, 7, 8, 10], tonics: minorTonics, example: "G" },
  harmonic: { label: "Harmonic minor", intervals: [0, 2, 3, 5, 7, 8, 11], tonics: minorTonics, example: "G" },
  melodic: { label: "Melodic minor", intervals: [0, 2, 3, 5, 7, 9, 11], tonics: minorTonics, example: "G" },
};

export type Mode = keyof typeof modes;
export type Direction = "ascending" | "descending";
export type Topic = `scale-${Mode}` | `degrees-${Mode}` | "ear";
export type TestTarget = Topic | "mixed" | "theory" | "ear-basics";
export const modeIds: Mode[] = ["major", "natural", "harmonic", "melodic"];

export const topicInfo: Record<Topic, { label: string; mode?: Mode }> = {
  "scale-major": { label: "Major scales", mode: "major" },
  "degrees-major": { label: "Major scale chords", mode: "major" },
  "scale-natural": { label: "Natural minor scales", mode: "natural" },
  "degrees-natural": { label: "Natural minor scale chords", mode: "natural" },
  ear: { label: "Chord quality by ear" },
  "scale-harmonic": { label: "Harmonic minor scales", mode: "harmonic" },
  "degrees-harmonic": { label: "Harmonic minor scale chords", mode: "harmonic" },
  "scale-melodic": { label: "Melodic minor scales", mode: "melodic" },
  "degrees-melodic": { label: "Melodic minor scale chords", mode: "melodic" },
};

export const topics = Object.keys(topicInfo) as Topic[];

export interface Question {
  id: string;
  topic: Topic;
  prompt: string;
  answer: string;
  options: string[];
  explanation: string;
  pitches?: number[];
}

function pitchClass(pitch: number): number {
  return ((pitch % 12) + 12) % 12;
}

function pitchOf(note: string): number {
  return naturalPitches[letters.indexOf(note[0])] + [...note.slice(1)]
    .reduce((offset, accidental) => offset + (accidental === "♯" ? 1 : -1), 0);
}

function spell(letter: number, pitch: number): string {
  const offset = pitchClass(pitch - naturalPitches[letter] + 6) - 6;
  return letters[letter] + (offset < 0 ? "♭".repeat(-offset) : "♯".repeat(offset));
}

function degreeSymbol(index: number, quality: Quality): string {
  const numeral = ["I", "II", "III", "IV", "V", "VI", "VII"][index];
  if (quality === "minor" || quality === "diminished") {
    return numeral.toLowerCase() + (quality === "diminished" ? "°" : "");
  }
  return numeral + (quality === "augmented" ? "+" : "");
}

export function buildScale(mode: Mode, tonic: string, direction: Direction = "ascending") {
  const intervals = mode === "melodic" && direction === "descending"
    ? modes.natural.intervals
    : modes[mode].intervals;
  const rootLetter = letters.indexOf(tonic[0]);
  const rootPitch = pitchOf(tonic);
  const notes = intervals.map((interval, index) => spell((rootLetter + index) % 7, rootPitch + interval));
  const triads = notes.map((note, index) => {
    const third = (index + 2) % 7;
    const fifth = (index + 4) % 7;
    const thirdInterval = pitchClass(intervals[third] - intervals[index]);
    const fifthInterval = pitchClass(intervals[fifth] - intervals[index]);
    const quality: Quality = thirdInterval === 4
      ? (fifthInterval === 8 ? "augmented" : "major")
      : (fifthInterval === 6 ? "diminished" : "minor");
    return {
      degree: degreeSymbol(index, quality),
      chord: note + qualities[quality].suffix,
      notes: [note, notes[third], notes[fifth]],
      quality,
    };
  });

  const formula = intervals.map((interval, index) => (intervals[index + 1] ?? 12) - interval);
  return { notes, triads, formula };
}

function shuffled<T>(items: readonly T[], random: () => number): T[] {
  const result = [...items];
  for (let index = result.length - 1; index > 0; index -= 1) {
    const other = Math.floor(random() * (index + 1));
    [result[index], result[other]] = [result[other], result[index]];
  }
  return result;
}

function choices(answer: string, distractors: string[], random: () => number): string[] {
  return shuffled([answer, ...shuffled(distractors.filter((item) => item !== answer), random).slice(0, 3)], random);
}

function scaleQuestions(mode: Mode, direction: Direction, tonic: string, random: () => number): Question[] {
  const { notes, triads } = buildScale(mode, tonic, direction);
  const name = `${tonic} ${modes[mode].label.toLowerCase()}${mode === "melodic" ? ` (${direction})` : ""}`;
  const writtenScale = [...notes, notes[0]].join(" – ");
  const questions = notes.flatMap((note, index): Question[] => {
    const { chord, degree, notes: chordNotes } = triads[index];
    const baseId = `${mode}-${direction}-${tonic}-${index + 1}`;
    const explanation = `${degree} is ${chord}, built by stacking thirds from ${note}: ${chordNotes.join(" – ")}.`;
    return [
      {
        id: `${baseId}-note`, topic: `scale-${mode}`,
        prompt: `What note is on the ${ordinals[index]} degree in ${name}?`,
        answer: note, options: choices(note, notes, random),
        explanation: `Count degrees from the tonic: ${writtenScale}. ${note} is degree ${index + 1}.`,
      },
      {
        id: `${baseId}-chord`, topic: `degrees-${mode}`,
        prompt: `Which triad belongs to the ${ordinals[index]} degree in ${name}?`,
        answer: chord, options: choices(chord, triads.map((triad) => triad.chord), random), explanation,
      },
      {
        id: `${baseId}-degree`, topic: `degrees-${mode}`,
        prompt: `Which degree is ${chord} in ${name}?`,
        answer: degree, options: choices(degree, triads.map((triad) => triad.degree), random), explanation,
      },
    ];
  });
  if (mode === "major" || mode === "natural") {
    const isMajor = mode === "major";
    const relative = isMajor ? "natural minor" : "major";
    const degree = isMajor ? 5 : 2;
    const answer = `${notes[degree]} ${relative}`;
    questions.push({
      id: `${mode}-${tonic}-relative`, topic: `scale-${mode}`,
      prompt: `What is the relative ${relative} of ${name}?`,
      answer, options: choices(answer, notes.map((note) => `${note} ${relative}`), random),
      explanation: `The relative ${relative} starts on degree ${degree + 1} (${notes[degree]}). The two scales share the same notes.`,
    });
  }
  return questions;
}

export function triadNotes(tonic: string, quality: Quality): string[] {
  return qualities[quality].intervals.map((interval, position) => {
    const letter = (letters.indexOf(tonic[0]) + 2 * position) % 7;
    return spell(letter, pitchOf(tonic) + interval);
  });
}

function earQuestionsByQuality(random: () => number, basicsOnly: boolean): Question[][] {
  const kinds: Quality[] = basicsOnly ? ["major", "minor"] : Object.keys(qualities) as Quality[];
  return kinds.map((quality) => majorTonics.map((tonic, index) => {
    const { intervals, suffix } = qualities[quality];
    const chordNotes = triadNotes(tonic, quality);
    return {
      id: `ear-${quality}-${index}`, topic: "ear",
      prompt: "What is the quality of this triad?",
      answer: quality, options: shuffled(kinds, random),
      explanation: `You heard ${tonic}${suffix} (${chordNotes.join(" – ")}). Its third is ${intervals[1]} semitones above the root and its fifth is ${intervals[2]} semitones above it.`,
      pitches: intervals.map((interval) => 60 + index + interval),
    };
  }));
}

export const questionCount = 10;

export function createQuestions(target: TestTarget, random = Math.random, excluded = new Set<string>()): Question[] {
  const included = target === "mixed" ? topics : target === "theory"
    ? topics.filter((topic) => topic !== "ear")
    : [target === "ear-basics" ? "ear" : target];
  const scalePools = modeIds.flatMap((mode) => {
    if (!included.some((topic) => topicInfo[topic].mode === mode)) return [];
    return modes[mode].tonics.flatMap((tonic) => {
      const ascending = scaleQuestions(mode, "ascending", tonic, random);
      return mode === "melodic"
        ? [...ascending, ...scaleQuestions(mode, "descending", tonic, random)]
        : ascending;
    });
  });
  const earOnly = target === "ear" || target === "ear-basics";
  const earBanks = included.includes("ear") ? earQuestionsByQuality(random, target === "ear-basics") : [];
  const groups = earOnly ? earBanks : included.map((topic) =>
    topic === "ear" ? earBanks.flat() : scalePools.filter((question) => question.topic === topic)
  );
  const banks = groups.map((group) => shuffled(group.filter(({ id }) => !excluded.has(id)), random));
  const order = shuffled(banks, random);
  const questions: Question[] = [];
  const depth = Math.max(...order.map((bank) => bank.length));
  for (let index = 0; index < depth && questions.length < questionCount; index += 1) {
    for (const bank of order) {
      if (bank[index]) questions.push(bank[index]);
      if (questions.length === questionCount) break;
    }
  }
  return earOnly ? shuffled(questions, random) : questions;
}
