# MusAIc — Backend

The Python core of **MusAIc** provides audio and manual progression analysis,
ChordSeqAI suggestions and theory chat through FastAPI.

## Stack

- **Python ≥ 3.10**, `setuptools` packaging (`src/` layout)
- **FastAPI** + **uvicorn** for the HTTP layer
- **Basic Pitch** for audio transcription and **pychord** for chord symbols
- **ONNX Runtime** / **ChordSeqAI** for chord continuations
- **LangChain** + **Chroma** + **Ollama** for the RAG

## Getting started

From the repository root:

```bash
make install            # pip install -e "backend[api]"
make api                # musaic-api -> http://localhost:8000
```

Without the Makefile:

```bash
pip install -e "backend[api]"
musaic-api
```

Interactive API documentation: <http://localhost:8000/docs>.

## ChordSeqAI

The Python package includes both ONNX exports and the chord vocabulary. A
prediction with an empty filter selection uses `transformer_small.onnx`.
A genre or decade selects `conditional_small.onnx`. The interface sends its
selection with each request. When a CLI or API call omits filters, the server
can use these defaults.

```bash
MUSAIC_CHORD_GENRE=jazz MUSAIC_CHORD_DECADE=1990 make api
```

Decades run from 1950 through 2020. Analysis returns up to three ranked
continuations of up to `continuationLength` new chords (1–8), plus the branches
scored during the search. Ranked suggestions end after the first turn of a
consecutively repeated loop. `POST /api/analyze/explore` scores the next choices
after a selected prefix with the same model filters. [ChordSeqAI model documentation](https://chordseqai.com/wiki/technical/models)

## Useful commands

```bash
make test               # tests (pytest)
make ingest             # rebuild the Chroma store
```

Direct equivalents:

```bash
cd backend
python -m pytest
PYTHONPATH=src python -m musaic.rag.ingestion
```

## Structure

```text
backend/
├── pyproject.toml          # packaging + dependencies + pytest config
├── src/musaic/             # importable Python package
│   ├── config.py           # single source of truth for paths, models and parameters
│   ├── pipeline.py         # audio and manual progression analysis
│   ├── cli.py              # `musaic` entry point
│   ├── api/                # FastAPI app (routers, schemas, services)
│   ├── audio/              # transcription + chord detection
│   ├── engine/             # tonal analysis and ChordSeqAI inference
│   └── rag/                # ingestion, retrieval, chat
├── tests/                  # pytest test suites
├── data/                   # knowledge base + test audio
└── db/                     # persisted Chroma store (generated, not versioned)
```

`config.py` resolves paths from `backend/`, so `data/` and `db/` are always found
regardless of the current working directory. The `MUSAIC_ROOT` environment
variable can override this root.

## Required Ollama models

```bash
ollama pull llama3.2:3b       # LLM
ollama pull nomic-embed-text  # embeddings
```

The bundled ONNX model serves audio and manual suggestions. `POST /api/chat`
requires Ollama and a Chroma index built with `make ingest`.
