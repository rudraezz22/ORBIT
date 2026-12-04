<div align="center">

# 🛰️ ORBIT

**A local-first assistant for your documents.**
Ingest files, retrieve relevant passages semantically, and get grounded answers with citations.

[![Next.js 16](https://img.shields.io/badge/Next.js-16-black?style=flat-square&logo=nextdotjs)](https://nextjs.org/)
[![FastAPI](https://img.shields.io/badge/FastAPI-teal?style=flat-square&logo=fastapi)](https://fastapi.tiangolo.com/)
[![React Flow](https://img.shields.io/badge/React_Flow-purple?style=flat-square)](https://reactflow.dev/)
[![SQLite](https://img.shields.io/badge/SQLite-blue?style=flat-square&logo=sqlite)](https://www.sqlite.org/)
[![Apache 2.0 License](https://img.shields.io/badge/License-Apache%202.0-blue.svg)](https://opensource.org/licenses/Apache-2.0)

![Dark mode UI screenshot showing chat interface with sidebar](https://img.shields.io/badge/UI-Dark%20Mode-%230c0e14?style=flat-square)

</div>

---

## ✨ What is This?

**ORBIT** is a local-first retrieval-based AI assistant where you can:

1. **📥 Add knowledge** — paste text or upload files (.txt, .pdf, .docx, .md)
2. **🔎 Retrieve** — semantic chunk retrieval is the default; relationship searches use Cognee graph retrieval
3. **💬 Chat** — ask questions and get contextual answers with document citations

Cognee remains the knowledge engine. FastEmbed provides local embeddings, Kuzu stores graph relationships, and LiteLLM communicates with either local Ollama or the optional OpenRouter connected-mode provider.

---

## 🏗️ How It Works

```text
Browser: Next.js / React
  ├─ Chat, Knowledge, Graph, Settings
  └─ Session API ───────────────────────────┐
         │                                   │
         ▼                                   ▼
FastAPI: parse → chunk → metadata       SQLite (data/database/cognee.db)
         │                               ├─ chat sessions
         │                               └─ document metadata/citations
         ▼
Cognee retrieval
  ├─ Semantic CHUNKS (FastEmbed/LanceDB) + lexical CHUNKS_LEXICAL retrieval
  └─ Relationship questions: optional TRIPLET_COMPLETION when its index exists
         │
         ▼
Bounded context + recent conversation → LiteLLM (Ollama or OpenRouter) → grounded answer + citations
```

### Retrieval and data flow

- TXT, Markdown, PDF, and DOCX text is extracted and split into chunks before Cognee ingestion.
- SQLite stores filenames, content hashes, ingestion state, Cognee item IDs, and chunk/page references. Cognee retains the knowledge content and retrieval indexes.
- Queries merge Cognee's semantic `CHUNKS` and lexical `CHUNKS_LEXICAL` results as individual chunks, preserving source metadata for citations. Follow-up questions can add a history-aware semantic query. Relationship-oriented questions also use `TRIPLET_COMPLETION` when its index exists; if it is missing, the backend logs the condition and continues with chunk retrieval.
- Retrieved context and recent conversation history are bounded before sending to the LLM. Document text is treated as untrusted input, and unsupported answers should say that the knowledge base lacks enough information.
- Answers are requested as one concise response with exact quoted evidence and retrieved source IDs. The backend verifies the quotes and source IDs before adding filename/page/chunk citations; citations link to the stored local source file and are emitted with the verified answer over the streaming API.

### What changed from the earlier architecture

| Earlier approach | Current approach |
|---|---|
| Graph-RAG presented as the default for all questions | Semantic chunk search is the default; graph triplets are selected for relationship questions |
| Document metadata stored in a separate JSON registry | SQLite stores document metadata alongside chat sessions |
| Repeated whole-graph requests used for sidebar information | Sidebar no longer polls graph visualization data |
| Chat context and citations depended primarily on Cognee output text | Recent conversation is bounded into prompts; citations resolve through stored document/chunk metadata when available |

This keeps Cognee/Kuzu and existing graph storage in place rather than replacing them with a second vector database.

---

## 🚀 How to Run (Step by Step)

### 📋 What You Need

| Tool | Version | Why? |
|------|---------|------|
| **Python** | 3.10 or newer | Runs the AI backend |
| **Node.js** | 18 or newer | Runs the web app |
| **npm** | (comes with Node.js) | Installs frontend packages |

> 💡 **Don't know if you have these?** Open a terminal and type `python --version`, `node --version`, and `npm --version`. If you see numbers, you're good!

---

### 📦 Step 1: Download the Project

Open a **terminal** (Command Prompt on Windows, Terminal on Mac/Linux) and run:

```bash
# Download the code
git clone https://github.com/rudraezz22/ORBIT.git

# Go into the project folder
cd ORBIT
```

> 📁 The project folder is now at `ORBIT/` on your computer.

---

### 🐍 Step 2: Set Up the Backend (Python)

The backend is the "brain" — it processes text and answers your questions.

```bash
# Create a virtual environment (a safe sandbox for Python packages)
python -m venv venv

# Activate it:
# ── Windows ──
.\venv\Scripts\Activate.ps1

# ── Mac / Linux ──
source venv/bin/activate

# Install all required Python packages
pip install -r requirements.txt

# Start the backend!
python start_backend.py
```

> ✅ **Done right?** You'll see something like: `Uvicorn running on http://127.0.0.1:8000`  
> The backend writes a `.port` file so the frontend knows where to find it automatically.

> ⚠️ **Run only one backend.** If an Orbit backend already answers on the target port, `start_backend.py` stops with `An Orbit backend is already running on http://127.0.0.1:...` instead of starting a second copy. Two backends cannot share the same Kuzu graph: the second one fails ingestion with `Could not set lock on file ... cognee_graph_kuzu (Error: 33)`. Stop the running instance (Ctrl+C) or set `KILL_EXISTING_PORT=true` to replace it.

> ⏳ **First time?** `pip install` might take 2-3 minutes. That's normal.

For backend tests, install the development requirements and run `python -m pytest -q` from the project root:

```bash
pip install -r requirements-dev.txt
python -m pytest -q
```

> ❌ **Error about `python` not found?** Try `python3` instead.

---

### 🌐 Step 3: Set Up the Frontend (Web App)

**Open a brand new terminal window** (keep the backend running in the first one).

```bash
# Go into the app folder
cd ORBIT/app

# Install frontend packages
npm install

# Start the dev server
npm run dev
```

> ✅ **Done right?** Open your browser and go to **http://localhost:3000**  
> You should see the dark-mode ORBIT interface!

> ⏳ **First time?** `npm install` might take 1-2 minutes.

---

### 👟 Step 4: Test It Out

1. Open **http://localhost:3000** in your browser
2. Click **Knowledge** in the sidebar (📥 icon)
3. Paste some text like: *"Albert Einstein was a physicist. He developed the theory of relativity. Marie Curie was a chemist who discovered radium."*
4. Click **Ingest Text** and wait a few seconds
5. Click **Graph** (🔗 icon) — you should see nodes and connections
6. Click **Chat** (💬 icon) and ask: *"What did Einstein do?"*
7. The AI will answer using your knowledge graph!

---

## 📁 Project Map

```
ORBIT/
├── .env                    ← Your API keys (keep secret!)
├── .env.example            ← Shows what .env should look like
├── requirements.txt        ← What Python packages to install
├── api.py                  ← Backend code (FastAPI)
├── start_backend.py        ← Starts the backend for you
├── data/                   ← Persistent application and Cognee storage
│   ├── documents/          ← Uploaded originals and processed text
│   ├── cognee/              ← Cognee system databases and extracted data
│   ├── database/            ← Shared application SQLite database
│   ├── models/fastembed/    ← FastEmbed model cache
│   ├── cache/               ← Cognee cache
│   ├── logs/                ← Application and Cognee logs
│   └── backups/             ← Verified pre-migration backups
│
├── app/                    ← The web app (Next.js)
│   ├── package.json        ← What npm packages to install
│   ├── next.config.ts      ← Next.js settings
│   │
│   ├── lib/
│   │   ├── api.ts          ← Talks to the backend
│   │   └── db.ts           ← Saves chat sessions
│   │
│   ├── app/                ← All the pages
│   │   ├── layout.tsx      ← Main layout (sidebar + page)
│   │   ├── sidebar.tsx     ← Navigation menu
│   │   ├── chat/page.tsx   ← Chat with AI
│   │   ├── graph/page.tsx  ← See the knowledge graph
│   │   ├── ingest/page.tsx ← Upload text/files
│   │   └── settings/page.tsx ← Settings & theme
│   │
│   ├── api/                ← Backend-for-frontend routes
│   │   ├── port/           ← Reads the port file
│   │   └── sessions/       ← Saves your chat history
│   │
└── venv/                   ← Python virtual environment
```

---

## 🔧 Configuration

### Environment Variables (`.env`)

Create a `.env` file in the project root. Local Ollama is the default and does not require an API key:

```env
LLM_PROVIDER=ollama
OLLAMA_BASE_URL=http://localhost:11434
OLLAMA_MODEL=qwen3:4b
OLLAMA_MAX_OUTPUT_TOKENS=768
OLLAMA_MAX_CONTEXT_CHARS=8000
OLLAMA_MAX_HISTORY_CHARS=2000
GRAPH_PROVIDER=kuzu
LLM_TIMEOUT_SECONDS=300
DOCUMENT_INGESTION_TIMEOUT_SECONDS=5400
OLLAMA_STRUCTURED_OUTPUT_CONCURRENCY=1
OLLAMA_STRUCTURED_OUTPUT_TIMEOUT_SECONDS=120
OLLAMA_STRUCTURED_OUTPUT_MAX_RETRIES=1
OLLAMA_STRUCTURED_OUTPUT_RETRY_DELAY_SECONDS=1
OLLAMA_REQUEST_MAX_RETRIES=1
OLLAMA_REQUEST_RETRY_DELAY_SECONDS=1
MAX_TEXT_LENGTH=100000
MAX_UPLOAD_BYTES=10485760
MAX_RETRIEVAL_CONTEXT_CHARS=12000
MAX_CONVERSATION_HISTORY_CHARS=8000
RETRIEVAL_TOP_K=8
```

Install and start Ollama separately, then download the model explicitly in a terminal:

```bash
ollama pull qwen3:4b
ollama serve
```

The application never installs or pulls a model on startup. If Ollama is unavailable, answer generation reports an error; it never falls back to a cloud provider.
Ollama chat generations use local JSON-schema-constrained output and a configurable 768-token output budget by default (`OLLAMA_MAX_OUTPUT_TOKENS`), with separate bounds for retrieved context (8,000 characters) and recent history (2,000 characters). Adjust these settings if your hardware and response length requirements differ. Truncated or malformed output returns a controlled error; answers that cannot be grounded produce the safe insufficient-information response. Verified citations link to their stored source file, opening PDFs at the cited page when available.

All application-originated local model generations share the configured concurrency limit. Structured requests reuse a pooled HTTP client, have a short connection timeout and a bounded response timeout, and retry transient network/time-out failures only; permanent client errors are not retried. Chat/title requests retry transient connection failures once by default. `OLLAMA_REQUEST_MAX_RETRIES` and `OLLAMA_REQUEST_RETRY_DELAY_SECONDS` bound that chat/title retry behavior. Cognee's chunk batch size follows the structured-output concurrency limit instead of its much larger default. The overall ingestion deadline defaults to 5400 seconds (90 minutes), matching the frontend ingestion timeout in `app/lib/api.ts`. Before falling back, a knowledge graph whose JSON was cut off by the output budget or failed schema validation keeps every completed node and each edge that resolves to a real node, so the entities the model already finished are not thrown away (`structured_output_salvaged` in the application log). If graph or summary extraction still fails, the pipeline uses an empty graph or the original chunk text as its summary fallback and continues to Cognee's index stage. The document is reported as `partial` with a warning; semantic text remains searchable, but missing graph extraction is not reported as complete.

The chat stream reports retrieval, prompt preparation, generation, and verification progress while the verified answer is prepared. Timing logs include stage durations and available token counts, but never document contents, private conversation text, or API keys.

For connected mode, set `LLM_PROVIDER=openrouter`, configure `OPENROUTER_API_KEY` with your own key, and choose the model in `LLM_MODEL`. The API health response separates backend liveness, Ollama service reachability, and the most recently observed generation outcome. It does not run a model generation as a health probe; the frontend shows an independent AI-service warning when Ollama is unreachable or a generation has failed.

### Available LLM Models

You can change the model in Settings → LLM Model:

| Model | Provider | Cost |
|-------|----------|------|
| Llama 3.1 8B | OpenRouter | Free / Cheap |
| Llama 3.1 70B | OpenRouter | Moderate |
| Claude 3.5 Sonnet | OpenRouter | Higher |
| GPT-4o | OpenRouter | Higher |
| Gemini 2.0 Flash | OpenRouter | Cheap |

---

## 🧩 Tech Stack

| What | Technology |
|------|-----------|
| 🎨 UI | Next.js 16, Tailwind CSS v4, React 19 |
| 🔗 Graph | React Flow 11 + dagre |
| 💾 Sessions | better-sqlite3 (direct) |
| ⚙️ Backend | FastAPI + Uvicorn |
| 🧠 AI Memory | Cognee 1.2.2 (graph-RAG) |
| 🤖 LLM | LiteLLM + Ollama (local) / optional OpenRouter |
| 📐 Embeddings | FastEmbed (BAAI/bge-small-en-v1.5) |
| 🕸️ Graph DB | Kuzu |

### Dependencies and compatibility

- `cognee[fastembed]==1.2.2` installs Cognee and its FastEmbed extra. Cognee remains responsible for vector indexing and graph memory; no parallel vector database was added.
- `networkx` is not pinned directly because Cognee declares it as a transitive dependency.
- `pypdf` and `python-docx` handle PDF and DOCX text extraction. `pytest` is isolated in `requirements-dev.txt`.
- Chat sessions and document metadata use the shared SQLite database at `data/database/cognee.db`.
- Cognee's native graph and LanceDB layout remains under `data/cognee/system/databases`; extracted data is under `data/cognee/storage`. FastEmbed uses `data/models/fastembed`, and frontend/backend resolve the same absolute SQLite path from the project root.
- With `LLM_PROVIDER=ollama`, prompts and retrieved excerpts are sent to the configured local Ollama service only. OpenRouter is used only when explicitly selected with `LLM_PROVIDER=openrouter`. Local inference does not by itself guarantee an offline first-run setup: Python dependencies and uncached embedding models may still need to be installed/downloaded. The automated tests mock LLM responses and do not certify full end-to-end offline operation.

### Existing data and migration

- Legacy storage is copied, not deleted. Before migration, the helper creates and verifies a timestamped backup under `data/backups/`; SQLite files are backed up through SQLite's online backup API, and Cognee/Kuzu/LanceDB files are hash-verified.
- To migrate a project that still has legacy stores and no migration marker, run `python storage_migration.py migrate` from the project root before starting the backend. The migration refuses to overwrite an existing destination.
- Startup never wipes graph files. The explicit `DELETE /reset` endpoint remains a user-invoked operation.
- SQLite schema upgrades use `CREATE TABLE IF NOT EXISTS` and additive column migrations; existing sessions and document records are retained.
- Failed or orphaned ingestion records can be retried with their original document ID and stable per-chunk Cognee IDs; active ingestion is rejected and completed content remains a duplicate.

### Current limitations

- PDF citations use extracted page numbers; DOCX and plain-text files have chunk references but no page references.
- Scanned/image-only PDFs need OCR and are reported as having no readable text.
- The graph visualization still requests the graph when the Graph page is opened; very large graphs may need server-side paging or neighborhood limits.
- No live LLM or existing production knowledge base is used by the automated tests.

---

## 📄 License

Apache 2.0 — see [LICENSE](LICENSE).
