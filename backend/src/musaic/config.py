"""Single source of truth for project configuration.

Models, RAG parameters and paths are defined once here and imported
everywhere else. All paths are absolute, so they work regardless of the
current working directory.

``BACKEND_ROOT`` is the backend root (``backend/``, where ``data/`` and
``db/`` live). It can be overridden with the ``MUSAIC_ROOT`` environment
variable when the package is not used from a checkout.
"""

import os
from pathlib import Path

# Package directory (.../backend/src/musaic) and backend root (.../backend)
PACKAGE_ROOT = Path(__file__).resolve().parent
BACKEND_ROOT = Path(os.getenv("MUSAIC_ROOT", PACKAGE_ROOT.parents[1])).resolve()

# --- Knowledge base directories ---
RAG_KNOWLEDGE_DIR = BACKEND_ROOT / "data" / "rag_knowledge"
PROGRESSIONS_DIR = RAG_KNOWLEDGE_DIR / "progressions"

# Generated musical-engine data (shipped as package data)
PROGRESSIONS_JSON = PACKAGE_ROOT / "engine" / "progressions.json"

# Persisted vector store (generated artifact, not versioned)
DB_DIR = BACKEND_ROOT / "db"
PERSIST_DIRECTORY = DB_DIR / "chroma_db"

# Test data
TEST_AUDIO_DIR = BACKEND_ROOT / "data" / "test_audio"
TEST_AUDIO_LONGER_PATH = TEST_AUDIO_DIR / "test_audio_longer.mp3"

# --- Models ---
CHORDSEQAI_ASSETS = PACKAGE_ROOT / "engine" / "chordseqai_assets"
CHORDSEQAI_GENRE = os.getenv("MUSAIC_CHORD_GENRE", "").strip().casefold()
CHORDSEQAI_DECADE = os.getenv("MUSAIC_CHORD_DECADE", "").strip()
OLLAMA_BASE_URL = "http://localhost:11434"
LLM_MODEL = "llama3.2:3b"  # try "llama3.2:7b" for a larger model
EMBEDDING_MODEL = "nomic-embed-text"

# --- RAG parameters ---
NB_RESULTS_RAG = 4

# --- Music constants ---
SEMIS = ["C", "C#", "D", "D#", "E", "F", "F#", "G", "G#", "A", "A#", "B"]
