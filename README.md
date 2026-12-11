# DocuMind AI

**Intelligence Beyond Documents**

An AI-powered document intelligence workspace that transforms documents into searchable knowledge using Retrieval-Augmented Generation (RAG), Google Gemini, vector embeddings, hybrid retrieval and OCR.

![React](https://img.shields.io/badge/React-19-61DAFB?logo=react&logoColor=black) ![TypeScript](https://img.shields.io/badge/TypeScript-3178C6?logo=typescript&logoColor=white) ![Node.js](https://img.shields.io/badge/Node.js-339933?logo=nodedotjs&logoColor=white) ![Gemini](https://img.shields.io/badge/Google-Gemini-4285F4?logo=googlegemini&logoColor=white) ![RAG](https://img.shields.io/badge/Architecture-RAG-6366F1)

## Overview

DocuMind AI is designed to reduce the time spent manually reading, searching and comparing documents. Users can upload files, ask natural-language questions, inspect supporting passages, generate summaries, extract structured information and export reports from a unified web interface.

Unlike a basic LLM chatbot, DocuMind AI retrieves relevant document passages before generating answers. Its retrieval engine combines semantic similarity and BM25 keyword ranking to supply focused context to Gemini.

## Key features

| Module | Capabilities |
| --- | --- |
| Document management | Upload, organize, preview and process documents; detect duplicate files |
| AI assistant | Multi-document question answering, streaming responses and source references |
| Semantic search | Meaning-based, keyword and hybrid retrieval |
| Summarization | AI-generated document summaries |
| Comparison | Analyze similarities and differences across documents |
| Information extraction | Structured extraction with JSON, CSV and XLSX exports |
| Multimodal analysis | Gemini-assisted visual document analysis |
| OCR | Text recognition for images and scanned PDF pages |
| Reports | Export reports as PDF, DOCX, Markdown or TXT |
| Workspaces | Browser-local document collections and conversation history |
| Analytics and settings | Inspect application activity and configure retrieval preferences |

Supported file formats: PDF, DOCX, TXT, Markdown, CSV, XLSX, PNG, JPG and JPEG.

## System architecture

```mermaid
flowchart TD
    UI[React and TypeScript UI] --> P[Browser document parsers and OCR]
    P --> C[Text cleaning and chunking]
    C --> E[Express embedding endpoint]
    E --> G[Google Gemini API]
    E --> DB[(IndexedDB: chunks and embeddings)]
    UI --> Q[Question and query embedding]
    Q --> S[Cosine similarity]
    Q --> B[BM25 keyword search]
    DB --> S
    DB --> B
    S --> H[Hybrid ranking: RRF and weighted scores]
    B --> H
    H --> A[Express RAG chat endpoint]
    A --> G
    G --> R[Streamed answer with source references]
    R --> UI
```

### How the RAG pipeline works

1. **Ingestion:** Parse uploaded files and use OCR when needed.
2. **Chunking:** Divide extracted content into overlapping passages while retaining source metadata.
3. **Embeddings:** Convert passages into numerical vectors using the Gemini embedding API.
4. **Indexing:** Persist chunks and vectors in IndexedDB through a vector-store adapter.
5. **Retrieval:** Embed the user query and score candidate passages using cosine similarity and BM25.
6. **Hybrid ranking:** Combine retrieval ranks using Reciprocal Rank Fusion (RRF) and weighted relevance scores.
7. **Generation:** Send selected passages and the question to Gemini through the Express backend.
8. **Source grounding:** Present answers with references to supporting document chunks. References help users verify answers but do not guarantee factual correctness.

## Technology stack

| Layer | Technologies | Purpose |
| --- | --- | --- |
| Frontend | React, TypeScript, Vite | Interactive document workspace |
| Styling | Tailwind CSS, Lucide React, Motion | Responsive UI, icons and transitions |
| Visualization | Recharts | Analytics visualization |
| Backend | Node.js, Express.js | API routes and server-side AI integration |
| Generative AI | Google Gemini, `@google/genai` | Embeddings, reasoning and generation |
| Retrieval | Cosine similarity, BM25, RRF | Semantic and keyword relevance ranking |
| Storage | IndexedDB | Browser-local documents, embeddings and history |
| Document parsing | PDF.js, Mammoth.js, SheetJS | PDF, Word and spreadsheet processing |
| OCR | Tesseract.js | Image-to-text recognition |
| Validation | Zod | API and structured data validation |
| Export | jsPDF, docx, SheetJS | Downloadable reports and extracted data |

## Getting started

### Prerequisites

- A Node.js version compatible with the project's Vite dependencies (a recent LTS release is recommended).
- npm and Git.
- A [Google Gemini API key](https://aistudio.google.com/apikey) with access to the models configured in the project.

### Installation

```bash
git clone https://github.com/Navdii55/DocuMind-AI.git
cd DocuMind-AI
npm install
```

Create a `.env` file in the project root using `.env.example` as a template.

```env
GEMINI_API_KEY=your_gemini_api_key
APP_URL=http://localhost:3000
```

On Windows PowerShell, you can copy the template using:

```powershell
Copy-Item .env.example .env
```

Replace the placeholder with your own key. Never commit `.env` or real credentials.

### Run locally

```bash
npm run dev
```

Open **http://localhost:3000** (or the URL printed by the server).

The development command starts Express with Vite middleware, serving the frontend and API from the same application.

### Type checking and frontend build

```bash
npm run lint
npm run build
```

The build generates frontend assets in `dist/`. A complete deployment also requires the Express API server and server-side environment configuration; a static frontend deployment alone is insufficient.

## Project structure

```text
DocuMind-AI/
├── public/                 # Static assets
├── server/
│   ├── geminiClient.ts      # Gemini integration and error handling
│   └── routes.ts           # AI API endpoints
├── src/
│   ├── components/         # Workspace and feature interfaces
│   ├── services/
│   │   ├── api.ts          # Client API integration
│   │   ├── db.ts           # IndexedDB persistence
│   │   ├── parser.ts       # Document parsing and OCR
│   │   ├── ingestion.ts    # Document processing pipeline
│   │   ├── vectorStore.ts  # Chunking and hybrid retrieval
│   │   └── exporters.ts    # Report and data exports
│   ├── types/              # TypeScript data models
│   ├── App.tsx
│   └── main.tsx
├── server.ts               # Express application entry point
├── .env.example            # Environment template
├── .gitignore
├── package.json
├── vite.config.ts
└── README.md
```

## API endpoints

| Method | Endpoint | Purpose |
| --- | --- | --- |
| GET | `/api/health` | Service health and configuration status |
| POST | `/api/embeddings` | Generate text embeddings |
| POST | `/api/rag/chat` | Document-grounded AI chat |
| POST | `/api/summarize` | Document summarization |
| POST | `/api/compare` | Document comparison |
| POST | `/api/extract` | Structured information extraction |
| POST | `/api/multimodal` | Visual analysis |
| POST | `/api/report` | AI-assisted report generation |

## Applications

- Academic research and study material analysis
- Technical documentation and knowledge retrieval
- Business report analysis and document comparison
- Invoice and structured information extraction
- Internal knowledge management prototypes

## Security and limitations

- Gemini credentials are intended to remain server-side; use `.env.example` only for placeholders.
- Document data is stored locally in the browser, but text and selected visual content may be sent to Gemini for AI processing. Do not upload sensitive documents without appropriate authorization.
- Browser-local workspaces are not production-grade multi-user authentication or authorization.
- The current vector search scans candidate vectors and is best suited to smaller document collections.
- OCR and AI-generated answers may contain errors. Verify important findings against original sources.
- Gemini model identifiers are configured in `server/geminiClient.ts`; model access and API quotas depend on the account and provider availability.
- The project is a development prototype. Runtime compatibility, retrieval quality and production security have not been independently benchmarked.

## Roadmap

- [ ] Dedicated neural Cross-Encoder reranking
- [ ] Claim-level citation verification and stronger abstention
- [ ] Scalable vector database integration
- [ ] Secure authentication and server-side workspace authorization
- [ ] Multilingual OCR improvements
- [ ] Automated unit, integration and browser tests
- [ ] RAG evaluation using Recall@K, MRR, faithfulness and citation accuracy
- [ ] Docker packaging and production deployment

## Author

**Nahush Thale** — AI & Data Science

[GitHub Profile](https://github.com/Navdii55) · [Project Repository](https://github.com/Navdii55/DocuMind-AI)

---

Built as an AI engineering portfolio project, with an emphasis on document processing, information retrieval, Generative AI and full-stack development.
