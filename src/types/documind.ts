export type NavPage =
  | 'dashboard'
  | 'documents'
  | 'assistant'
  | 'search'
  | 'summarize'
  | 'compare'
  | 'extract'
  | 'multimodal'
  | 'reports'
  | 'analytics'
  | 'settings';

export type DocumentStatus =
  | 'Uploaded'
  | 'Processing'
  | 'Chunking'
  | 'Embedding'
  | 'Indexed'
  | 'Ready'
  | 'Failed';

export type DocumentFileType = 'pdf' | 'docx' | 'txt' | 'md' | 'csv' | 'xlsx' | 'png' | 'jpg';

export type DocumentCategory =
  | 'General'
  | 'Financial'
  | 'Legal'
  | 'Research'
  | 'Technical'
  | 'Operations'
  | 'Visual / Scan';

export interface Workspace {
  id: string;
  name: string;
  description: string;
  createdAt: number;
  updatedAt: number;
}

export interface ParsedSegment {
  text: string;
  pageNumber?: number | null;
  sectionHeading?: string | null;
  sheetName?: string | null;
  rowReference?: string | null;
}

export interface SheetPreviewData {
  sheetName: string;
  headers: string[];
  rows: string[][];
}

export interface DocumentRecord {
  id: string;
  workspaceId: string;
  name: string;
  originalName: string;
  fileType: DocumentFileType;
  mimeType: string;
  sizeBytes: number;
  category: DocumentCategory;
  sha256: string;
  status: DocumentStatus;
  progressPercent: number;
  errorMessage?: string;
  pageCount: number | null;
  chunkCount: number;
  processingTimeMs: number | null;
  ocrApplied: boolean;
  extractedFullText: string;
  parsedSegments?: ParsedSegment[];
  previewDataUrl?: string;
  sheetPreviews?: SheetPreviewData[];
  createdAt: number;
  updatedAt: number;
}

export interface DocumentChunk {
  chunkId: string;
  documentId: string;
  documentName: string;
  workspaceId: string;
  fileType: DocumentFileType;
  pageNumber?: number | null;
  sectionHeading?: string | null;
  sheetName?: string | null;
  rowReference?: string | null;
  text: string;
  tokenEstimate: number;
  embedding: number[];
}

export interface SearchHit {
  chunk: DocumentChunk;
  semanticScore: number;
  keywordScore: number;
  hybridScore: number;
  matchedTerms: string[];
}

export interface CitationReference {
  chunkId: string;
  documentId: string;
  documentName: string;
  pageNumber?: number | null;
  sectionHeading?: string | null;
  sheetName?: string | null;
  rowReference?: string | null;
  excerpt: string;
}

export interface ChatMessage {
  id: string;
  role: 'user' | 'assistant';
  content: string;
  citations: CitationReference[];
  retrievalLatencyMs?: number;
  generationLatencyMs?: number;
  retrievedChunkCount?: number;
  createdAt: number;
}

export interface Conversation {
  id: string;
  workspaceId: string;
  title: string;
  selectedDocumentIds: string[];
  messages: ChatMessage[];
  createdAt: number;
  updatedAt: number;
}

export type SummaryMode =
  | 'short'
  | 'detailed'
  | 'executive'
  | 'bullets'
  | 'key_findings'
  | 'action_items'
  | 'research_paper'
  | 'custom';

export interface SummaryArtifact {
  id: string;
  workspaceId: string;
  documentIds: string[];
  documentNames: string[];
  mode: SummaryMode;
  summary: string;
  citedChunkIds: string[];
  hierarchicalUsed: boolean;
  chunksAnalyzed: number;
  createdAt: number;
}

export interface ComparisonResult {
  individualSummaries: Array<{ documentName: string; summary: string }>;
  similarities: Array<{ point: string; citations: string[] }>;
  differences: Array<{ point: string; citations: string[] }>;
  commonTopics: string[];
  contradictions: Array<{ topic: string; details: string; citations: string[] }>;
  missingInformation: Array<{ documentName: string; missingTopics: string }>;
  comparativeTable: { columns: string[]; rows: string[][] };
  overallFindings: string;
}

export type ExtractionPreset = 'general_entities' | 'invoice' | 'resume' | 'research_paper' | 'custom';

export interface CustomExtractionField {
  id: string;
  name: string;
  description: string;
  type: 'string' | 'number' | 'date' | 'array';
}

export interface ExtractedRecord {
  id: string;
  category: string;
  field: string;
  value: string;
  sourceDocument: string;
  chunkId: string;
}

export interface MultimodalResult {
  contentType: string;
  extractedText: string;
  visualInterpretation: string;
  structuredTables: Array<{
    caption: string;
    headers: string[];
    rows: string[][];
  }>;
  answer: string;
}

export interface GeneratedReport {
  id: string;
  workspaceId: string;
  title: string;
  sourceType: 'conversation' | 'summary' | 'comparison' | 'extraction' | 'custom';
  executiveSummary: string;
  mainFindings: string[];
  analysis: string;
  comparativeTables: Array<{
    caption: string;
    headers: string[];
    rows: string[][];
  }>;
  conclusion: string;
  references: string[];
  createdAt: number;
}

export interface AnalyticsEvent {
  id: string;
  workspaceId: string;
  type: 'query' | 'ingest' | 'summarize' | 'compare' | 'extract' | 'multimodal' | 'report' | 'error';
  latencyMs: number;
  retrievalLatencyMs?: number;
  retrievedCount?: number;
  citationCount?: number;
  success: boolean;
  detail?: string;
  createdAt: number;
}

export interface AppSettings {
  theme: 'dark' | 'light';
  model: 'gemini-4-hydrogen' | 'gemini-3.5-flash-lite';
  chunkSize: number;
  chunkOverlap: number;
  topK: number;
  hybridRetrieval: boolean;
  ocrEnabled: boolean;
  saveHistory: boolean;
  needsReindex: boolean;
}

export interface NotificationItem {
  id: string;
  title: string;
  message: string;
  kind: 'info' | 'success' | 'warning' | 'error';
  createdAt: number;
  read: boolean;
}
