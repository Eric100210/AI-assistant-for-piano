// =============================================================================
// Types du domaine MusAIc
// -----------------------------------------------------------------------------
// Ces types décrivent les données renvoyées par le back-end FastAPI. Ils sont
// le miroir de `backend/src/musaic/api/schemas.py` : si tu changes l'un, change l'autre.
// =============================================================================

/** Un accord suggéré, avec son degré si la tonalité est connue. */
export interface ChordEvent {
  /** Degré dans la tonalité, ex. "I", "VIm", "IV", "vii°". */
  degree: string | null;
  /** Nom de l'accord, ex. "C", "Am", "F". */
  chord: string;
}

export interface DetectedChord {
  chord: string | null;
  degree: string | null;
  start: number | null;
  end: number | null;
}

export interface PredictionFilters {
  genre: string | null;
  decade: string | null;
}

export interface PredictionOptions {
  genres: string[];
  decades: string[];
}

/** Résultat complet d'une analyse audio ou manuelle. */
export interface Analysis {
  /** Nom du fichier analysé. */
  fileName: string;
  /** Tonique détectée, ex. "C", "F#". */
  keyRoot: string | null;
  /** Mode détecté. */
  keyMode: "major" | "minor" | null;
  keyStatus: "estimated" | "tentative" | "undetermined";
  alternativeKey: string | null;
  /** Progression d'accords détectée, dans l'ordre chronologique. */
  progression: DetectedChord[];
  /** Suggestions de ChordSeqAI pour la suite. */
  suggestion: {
    /** Accords proposés pour la suite de la progression, dans l'ordre. */
    candidates: ChordEvent[];
    /** Explication courte de la provenance de la suggestion. */
    rationale: string;
  };
  filters: PredictionFilters | null;
}

export interface PredictionRequest {
  analysis: Analysis;
  filters: PredictionFilters;
}

export interface ChordCorrection {
  analysis: Analysis;
  index: number;
  chord: string | null;
}

export interface ChordInsertion extends ChordCorrection {
  chord: string;
  start: number;
  end: number;
  duration: number | null;
}

export type ChordEdit = Omit<ChordCorrection, "analysis"> | Omit<ChordInsertion, "analysis">;

export interface ManualProgression {
  chords: string[];
  filters?: PredictionFilters | null;
}

/** Rôles possibles d'un message de chat. */
export type ChatRole = "user" | "assistant";

/** Un message dans la conversation avec l'assistant théorique (RAG). */
export interface ChatMessage {
  id: string;
  role: ChatRole;
  content: string;
}
