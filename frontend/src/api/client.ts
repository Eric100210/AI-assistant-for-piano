import type {
  Analysis, ChatMessage, ChordEdit, ExploreBranchRequest, ManualProgression,
  PredictionBranch, PredictionFilters, PredictionOptions, PredictionRequest,
} from "../types";

// =============================================================================
// Client API
// -----------------------------------------------------------------------------
// Appels réels au back-end FastAPI (`backend/src/musaic/api`).
//
// En développement, le serveur Vite proxyfie `/api` vers http://localhost:8000
// (voir `vite.config.ts`). Il faut donc lancer l'API en parallèle du front :
//
//     musaic-api        # ou : uvicorn musaic.api.main:app --reload --port 8000
//     npm run dev       # dans frontend/
//
// ⚠️ `POST /api/chat` a besoin qu'Ollama tourne et que la base Chroma soit
// construite (`make ingest`) ; sinon l'assistant répondra
// par le message d'erreur de repli.
// =============================================================================

/** Préfixe de l'API (le dev server Vite proxyfie `/api` vers FastAPI). */
const API_BASE = "/api";
const MAX_UPLOAD_BYTES = 25_000_000;

/** Récupère un message d'erreur lisible depuis une réponse non-OK (FastAPI). */
async function errorMessage(res: Response): Promise<string> {
  try {
    const payload = (await res.json()) as { detail?: unknown };
    if (typeof payload.detail === "string") return payload.detail;
  } catch {
    // réponse non-JSON : on retombe sur le code HTTP
  }
  return `Error ${res.status}`;
}

/** Analyse un fichier audio et renvoie le résultat (tonalité, accords, suite). */
export async function analyzeAudio(
  file: File, filters: PredictionFilters, continuationLength: number, signal?: AbortSignal,
): Promise<Analysis> {
  if (file.size > MAX_UPLOAD_BYTES) {
    throw new Error("Audio files must be 25 MB or smaller.");
  }

  const form = new FormData();
  form.append("file", file);
  const query = new URLSearchParams({
    genre: filters.genre ?? "", decade: filters.decade ?? "", continuationLength: String(continuationLength),
  });

  let res: Response;
  try {
    res = await fetch(`${API_BASE}/analyze?${query}`, { method: "POST", body: form, signal });
  } catch {
    throw new Error(
      "Analysis server unreachable. Start the MusAIc API on port 8000.",
    );
  }

  if (!res.ok) throw new Error(await errorMessage(res));
  return (await res.json()) as Analysis;
}

export async function loadPredictionOptions(signal: AbortSignal): Promise<PredictionOptions> {
  const res = await fetch(`${API_BASE}/prediction-options`, { signal });
  if (!res.ok) throw new Error(await errorMessage(res));
  return (await res.json()) as PredictionOptions;
}

export async function loadChordCatalog(signal: AbortSignal): Promise<string[][]> {
  const res = await fetch(`${API_BASE}/chords`, { signal });
  if (!res.ok) throw new Error(await errorMessage(res));
  return (await res.json()) as string[][];
}

export async function analyzeManual(progression: ManualProgression, signal: AbortSignal): Promise<Analysis> {
  const res = await fetch(`${API_BASE}/analyze/manual`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(progression),
    signal,
  });
  if (!res.ok) throw new Error(await errorMessage(res));
  return (await res.json()) as Analysis;
}

export async function refreshSuggestions(request: PredictionRequest, signal: AbortSignal): Promise<Analysis> {
  const res = await fetch(`${API_BASE}/analyze/suggest`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(request),
    signal,
  });
  if (!res.ok) throw new Error(await errorMessage(res));
  return (await res.json()) as Analysis;
}

export async function exploreBranch(request: ExploreBranchRequest, signal: AbortSignal): Promise<PredictionBranch> {
  const res = await fetch(`${API_BASE}/analyze/explore`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(request),
    signal,
  });
  if (!res.ok) throw new Error(await errorMessage(res));
  return (await res.json()) as PredictionBranch;
}

export async function saveChordEdit(analysis: Analysis, edit: ChordEdit): Promise<Analysis> {
  const action = "start" in edit ? "insert" : "correct";
  let res: Response;
  try {
    res = await fetch(`${API_BASE}/analyze/${action}`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ analysis, ...edit }),
    });
  } catch {
    throw new Error("Analysis server unreachable. Try saving again.");
  }

  if (!res.ok) throw new Error(await errorMessage(res));
  return (await res.json()) as Analysis;
}

/** Envoie une question à l'assistant et renvoie sa réponse. */
export async function sendMessage(
  query: string,
  history: ChatMessage[],
  analysis: Analysis,
  signal: AbortSignal,
): Promise<string> {
  let res: Response;
  try {
    res = await fetch(`${API_BASE}/chat`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ query, history, analysis }),
      signal,
    });
  } catch {
    throw new Error(
      "Assistant unreachable. Check that the API and Ollama are running.",
    );
  }

  if (!res.ok) throw new Error(await errorMessage(res));
  return ((await res.json()) as { response: string }).response;
}
