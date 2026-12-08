# MusAIc

MusAIc helps pianists decide what to play next. Start with a recording or enter a
chord progression, then try one of the suggested continuations at the piano.

## Run locally

With Python 3.10+ and Node.js/npm available, install the dependencies from the
repository root.

```bash
make setup
```

Run `make api` and `make web` in separate terminals, then open
<http://localhost:5173>. Vite proxies `/api` to FastAPI on port 8000.

## Try a progression

1. Choose **Audio recognition** or **Manual**. Set **Continuation length** to
   the number of new chords you want, using the numbered stops from **1**
   (the default) to **8**. You can
   also choose a **Style**, a **Decade** or both.
2. In **Audio recognition**, upload a piano recording (MP3, WAV, M4A, FLAC or
   OGG, up to 25 MB). Basic Pitch transcribes the notes. MusAIc detects the
   chords and estimates the key. Play the recording to check the detected
   chords, then correct a chord or use **+** to insert a missed one.
   In **Manual**, search the chord library, select chords in playing order and
   click **Suggest next chords**. Try `C → Am → F` with the slider at **2**.
3. In **Analysis**, MusAIc displays up to three ranked continuations. The slider
   sets the maximum length, and repeated loops are shown once.
   **Explore improvisation** reveals an expandable chord tree below **Analysis**
   and **Chat** and scrolls to it.
   Select a chord to expand its branch. Use **Update suggestions** to change
   the filters or the length for the same progression.

MusAIc adds Roman-numeral degrees when it can estimate the key. The manual
library uses ChordSeqAI's chord vocabulary and includes alternate spellings.

## How suggestions work

Both modes run a bundled ChordSeqAI Transformer locally through ONNX Runtime.
Leaving the filters at **Any** uses `transformer_small.onnx`. Choosing a style
or decade uses `conditional_small.onnx`. The model starts from the final
uninterrupted sequence of recognized or entered chords.

The model scores all possible next chord tokens in one call. MusAIc keeps up to
five choices per prefix, ranks the resulting sequences by the product of their
conditional probabilities and carries forward the five highest-scoring
sequences at each step (*beam search*). At length **2**, six model calls score
up to 25 two-chord continuations. After ranking, MusAIc stops each suggestion at
the end of the first turn of any consecutively repeated loop. For example,
`F7 → F6 → F7 → F6` appears as `F7 → F6`. The explorer reuses the model calls
and scores any other selected branch when you expand it, up to the requested length.

The CLI and API requests that omit filters can use server defaults.

```bash
MUSAIC_CHORD_GENRE=jazz MUSAIC_CHORD_DECADE=1990 make api
```

## Enable the theory chat

The optional chat discusses the chords and suggested continuations, explains
their musical effect and offers playable variations. Chroma retrieves relevant
scale lessons and example progressions, and Ollama uses them to answer the
question. [Browse the knowledge base](backend/data/rag_knowledge)

With Ollama running, pull the two chat dependencies and build the index.

```bash
ollama pull llama3.2:3b
ollama pull nomic-embed-text
make ingest
```

Run `make ingest` after changing the knowledge-base files.

## Command line

`musaic path/to/recording.mp3` analyzes a recording, prints the detected chords
and next-chord suggestions, then opens the theory chat when it finds chords. Running
`musaic` without a path uses the sample recording.

## API

Interactive documentation is available at <http://localhost:8000/docs>.

| Endpoint | Purpose |
| --- | --- |
| `GET /api/health` | Check API availability |
| `GET /api/chords` | List chord options and their alternate spellings |
| `GET /api/prediction-options` | List the available styles, decades and maximum continuation length |
| `POST /api/analyze` | Analyze an uploaded recording |
| `POST /api/analyze/manual` | Analyze chord symbols in playing order |
| `POST /api/analyze/suggest` | Recalculate suggestions for the same progression with new settings |
| `POST /api/analyze/explore` | Score the next choices on a selected branch |
| `POST /api/analyze/correct` | Correct a detected audio chord and recalculate suggestions |
| `POST /api/analyze/insert` | Insert a timed audio chord and recalculate suggestions |
| `POST /api/chat` | Answer a theory question using the conversation history and analysis |

See the [backend](backend/README.md) and [frontend](frontend/README.md) guides
for development commands and project layout.
