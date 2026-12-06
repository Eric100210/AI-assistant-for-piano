# MusAIc

MusAIc is an assistant for piano improvisation and composition. It suggests what
you could play next from an audio recording or a progression you enter yourself.

## Modes

- **Audio.** Upload a recording. Basic Pitch transcribes the notes, and MusAIc
  estimates the key and detects timed chord segments. You can listen to the
  recording, correct a chord or insert a missed chord before, between or after
  detected segments. Each edit updates the suggestions.
- **Manual.** Search the chord library and select the chords in playing order.
  The library uses ChordSeqAI's vocabulary and includes alternate spellings.
  Click **Suggest next chords** to analyze the progression without timestamps.

Both modes use a bundled ChordSeqAI Transformer through ONNX Runtime. It ranks up
to three next chords from the final confirmed chord symbols. When a key can be
estimated, MusAIc adds Roman-numeral degrees to the display and the chat context.

The chat uses Ollama and Chroma to explain the suggestions, discuss the
progression and offer playable variations. It can retrieve both the scale
lessons and the example progressions in [the knowledge base](backend/data/rag_knowledge).

## Run locally

Install the Python and frontend dependencies from the repository root.

```bash
make setup
```

Run `make api` and `make web` in separate terminals, then open
<http://localhost:5173>. Vite proxies `/api` to FastAPI on port 8000.

### Configure the suggestions

In Audio or Manual mode, choose a **Style**, a **Decade** or both before asking
for suggestions. Leave both at **Any** to use `transformer_small.onnx`. A choice
in either field selects `conditional_small.onnx`. After analyzing a recording,
use **Update suggestions** to try new filters on the same chords.

The command line and API requests that omit filters can use server defaults.

```bash
MUSAIC_CHORD_GENRE=jazz MUSAIC_CHORD_DECADE=1990 make api
```

### Enable the theory chat

With Ollama running, pull the two chat dependencies and index the Markdown
knowledge base.

```bash
ollama pull llama3.2:3b
ollama pull nomic-embed-text
make ingest
```

Run `make ingest` after changing the knowledge-base files.

### Command line

`musaic path/to/recording.mp3` analyzes a recording, prints the detected chords
and suggestions, then opens the theory chat when it finds chords. Running
`musaic` without a path uses the sample recording.

## API

Interactive documentation is available at <http://localhost:8000/docs>.

| Endpoint | Purpose |
| --- | --- |
| `GET /api/health` | Check API availability |
| `GET /api/chords` | List chord options and their alternate spellings |
| `GET /api/prediction-options` | List the styles and decades supported by the model |
| `POST /api/analyze` | Analyze an uploaded recording |
| `POST /api/analyze/manual` | Analyze chord symbols in playing order |
| `POST /api/analyze/suggest` | Recalculate suggestions for the same progression with new filters |
| `POST /api/analyze/correct` | Correct a detected audio chord and recalculate suggestions |
| `POST /api/analyze/insert` | Insert a timed audio chord and recalculate suggestions |
| `POST /api/chat` | Answer a theory question using the conversation history and analysis |

See the [backend](backend/README.md) and [frontend](frontend/README.md) guides
for development commands and project layout.
