# MusAIc — Frontend

Web interface for **MusAIc**, the assistant for piano improvisation and composition.

The interface supports audio recordings and manually entered chord progressions.
Network calls go through `/api`, proxied by Vite to FastAPI on port 8000.

## Stack

- **React 18** + **TypeScript**
- **Vite** (dev server + build)
- **CSS Modules** for styling (no UI library, built from scratch)
- No runtime dependencies beyond React

## Getting started

The frontend needs the MusAIc API (see the root `README.md` and `backend/README.md`).
In two terminals from the repository root:

```bash
# 1) backend
make install
make api                   # http://localhost:8000

# 2) frontend
make install-frontend
make web                   # http://localhost:5173
```

Without the Makefile:

```bash
pip install -e "backend[api]" && musaic-api
cd frontend && npm install && npm run dev
```

Other commands:

```bash
npm run build      # production build in dist/
npm run preview    # preview the build
npm run typecheck  # type checking only
```

The theory chat requires Ollama (`llama3.2:3b` and `nomic-embed-text`) and a Chroma
index built with `make ingest`. Both analysis modes use the bundled ChordSeqAI model.

## User flow

1. Choose **Audio** to upload a recording or **Manual** to search and select a chord sequence.
2. Set the number of new chords with **Continuation length** (1–8). You can also choose a style or decade.
3. The **Analysis** panel shows the estimated key and up to three suggested continuations.
   **Explore improvisation** reveals an expandable chord tree below Analysis and Chat.
   In Audio mode you can also
   play the recording, correct detected chords and insert missed chords.
4. Use **Chat** to discuss the current progression and suggestions.

## Structure

```text
frontend/
├── index.html
├── vite.config.ts            # build + proxy `/api` -> localhost:8000
├── src/
│   ├── main.tsx              # React entry point
│   ├── App.tsx               # global state + page composition
│   ├── types.ts              # domain types (mirror of backend/src/musaic/api/schemas.py)
│   ├── api/client.ts         # `fetch` calls to the FastAPI API
│   ├── styles/globals.css    # design tokens + reset
│   └── components/
│       ├── AppHeader.tsx        # header / brand
│       ├── Panel.tsx            # reusable section card
│       ├── UploadPanel.tsx      # step 1 — audio upload (drag & drop)
│       ├── ManualPanel.tsx      # step 1 — chord library and manual progression
│       ├── AnalyzingPanel.tsx   # loading state
│       ├── AnalysisPanel.tsx    # step 2 — key, chords, ranked continuations
│       ├── ContinuationExplorer.tsx # expandable chord branches
│       ├── ChatPanel.tsx        # step 3 — RAG conversation
│       └── Icons.tsx            # SVG icons
```

## API contract

The frontend uses these endpoints from `backend/src/musaic/api/`.

| Function (`src/api/client.ts`) | Endpoint | Body / response |
| --- | --- | --- |
| `analyzeAudio(file, filters, continuationLength)` | `POST /api/analyze` | Multipart `file` and prediction settings in the query → `Analysis` |
| `loadChordCatalog(signal)` | `GET /api/chords` | Chord options and spellings |
| `analyzeManual(progression, signal)` | `POST /api/analyze/manual` | `{ chords, filters, continuationLength }` → `Analysis` |
| `refreshSuggestions(request, signal)` | `POST /api/analyze/suggest` | `{ analysis, filters, continuationLength }` → `Analysis` |
| `exploreBranch(request, signal)` | `POST /api/analyze/explore` | `{ progression, prefix, filters }` → next branch choices |
| `saveChordEdit(analysis, edit)` | `POST /api/analyze/correct` or `POST /api/analyze/insert` | Analysis and chord edit → `Analysis` |
| `sendMessage(query, history, analysis, signal)` | `POST /api/chat` | `{ query, history, analysis }` → `{ response }` |

The types in `src/types.ts` describe these responses exactly (they are the mirror
of the Pydantic schemas in `backend/src/musaic/api/schemas.py`).

## Design

The interface uses a warm neutral palette and Jost and Lora typography. Colors,
radii and typography are defined in `src/styles/globals.css`.
