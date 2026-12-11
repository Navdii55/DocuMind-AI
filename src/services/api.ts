import type {
  ComparisonResult,
  CustomExtractionField,
  DocumentChunk,
  ExtractedRecord,
  ExtractionPreset,
  GeneratedReport,
  MultimodalResult,
  SummaryMode,
} from '../types/documind';

export interface ApiHealth {
  ok: boolean;
  geminiConfigured: boolean;
  models: string[];
  embeddingModel: string;
}

async function postJson<T>(url: string, body: unknown): Promise<T> {
  let lastErr: Error | null = null;
  for (let attempt = 0; attempt < 3; attempt++) {
    const res = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    });
    const rawText = await res.text();
    let data: Record<string, unknown> = {};
    try {
      data = rawText ? (JSON.parse(rawText) as Record<string, unknown>) : {};
    } catch {
      const snippet = rawText.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 120);
      lastErr = new Error(
        `Server returned non-JSON (${res.status}) from ${url}${snippet ? `: ${snippet}` : '.'}`
      );
      if ((res.status === 502 || res.status === 503 || res.status === 504) && attempt < 2) {
        await new Promise((r) => setTimeout(r, 900 * (attempt + 1)));
        continue;
      }
      throw lastErr;
    }
    if (!res.ok) {
      const errMsg = typeof data.error === 'string' ? data.error : `Request failed with status ${res.status}`;
      if ((res.status === 429 || res.status === 503) && attempt < 2) {
        await new Promise((r) => setTimeout(r, 2500 * Math.pow(2, attempt)));
        continue;
      }
      throw new Error(errMsg);
    }
    return data as T;
  }
  throw lastErr ?? new Error(`Request to ${url} failed.`);
}

function serializeChunkForApi(c: DocumentChunk) {
  return {
    chunkId: c.chunkId,
    documentId: c.documentId,
    documentName: c.documentName,
    pageNumber: c.pageNumber ?? null,
    sectionHeading: c.sectionHeading ?? null,
    sheetName: c.sheetName ?? null,
    rowReference: c.rowReference ?? null,
    text: c.text,
  };
}

export const apiClient = {
  async getHealth(): Promise<ApiHealth> {
    const res = await fetch('/api/health');
    if (!res.ok) {
      throw new Error('Failed to check backend health.');
    }
    return res.json();
  },

  async generateEmbeddings(texts: string[]): Promise<number[][]> {
    if (texts.length === 0) return [];
    const batchSize = 32;
    const allEmbeddings: number[][] = [];

    for (let i = 0; i < texts.length; i += batchSize) {
      if (i > 0) {
        await new Promise((r) => setTimeout(r, 600));
      }
      const batch = texts.slice(i, i + batchSize).map((t) => {
        const normalized = t.length > 0 ? t : ' ';
        return normalized.length > 16000 ? normalized.slice(0, 16000) : normalized;
      });
      const result = await postJson<{ embeddings?: number[][] }>('/api/embeddings', { texts: batch });
      if (!result || !Array.isArray(result.embeddings) || result.embeddings.length !== batch.length) {
        throw new Error('Embeddings endpoint returned an invalid response payload.');
      }
      allEmbeddings.push(...result.embeddings);
    }

    return allEmbeddings;
  },

  async streamRagChat(params: {
    model: 'gemini-4-hydrogen' | 'gemini-3.5-flash-lite';
    query: string;
    history: Array<{ role: 'user' | 'assistant'; content: string }>;
    chunks: DocumentChunk[];
    scopeLabel: string;
    onChunk: (text: string) => void;
  }): Promise<{ citedChunkIds: string[] }> {
    const res = await fetch('/api/rag/chat', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        model: params.model,
        query: params.query,
        history: params.history,
        chunks: params.chunks.map(serializeChunkForApi),
        scopeLabel: params.scopeLabel,
      }),
    });

    if (!res.ok) {
      const errData = await res.json().catch(() => ({}));
      throw new Error(errData.error || `Chat stream failed (${res.status})`);
    }

    const reader = res.body?.getReader();
    if (!reader) {
      throw new Error('Streaming response body unavailable.');
    }

    const decoder = new TextDecoder();
    let buffer = '';
    let citedChunkIds: string[] = [];

    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });

      const events = buffer.split('\n\n');
      buffer = events.pop() ?? '';

      for (const rawEvent of events) {
        const lines = rawEvent.split('\n');
        let eventName = 'message';
        let dataLine = '';
        for (const line of lines) {
          if (line.startsWith('event:')) {
            eventName = line.slice(6).trim();
          } else if (line.startsWith('data:')) {
            dataLine += line.slice(5).trim();
          }
        }
        if (!dataLine) continue;
        const payload = JSON.parse(dataLine);
        if (eventName === 'chunk' && payload.text) {
          params.onChunk(payload.text);
        } else if (eventName === 'done') {
          citedChunkIds = payload.citedChunkIds ?? [];
        } else if (eventName === 'error') {
          throw new Error(payload.error || 'Streaming generation error.');
        }
      }
    }

    return { citedChunkIds };
  },

  async summarize(params: {
    model: 'gemini-4-hydrogen' | 'gemini-3.5-flash-lite';
    mode: SummaryMode;
    customPrompt?: string;
    chunks: DocumentChunk[];
  }): Promise<{
    summary: string;
    citedChunkIds: string[];
    hierarchicalUsed: boolean;
    chunksAnalyzed: number;
  }> {
    return postJson('/api/summarize', {
      model: params.model,
      mode: params.mode,
      customPrompt: params.customPrompt,
      chunks: params.chunks.map(serializeChunkForApi),
    });
  },

  async compareDocuments(params: {
    model: 'gemini-4-hydrogen' | 'gemini-3.5-flash-lite';
    documents: Array<{ documentId: string; documentName: string; chunks: DocumentChunk[] }>;
    focusArea?: string;
  }): Promise<ComparisonResult> {
    return postJson('/api/compare', {
      model: params.model,
      focusArea: params.focusArea,
      documents: params.documents.map((d) => ({
        documentId: d.documentId,
        documentName: d.documentName,
        chunks: d.chunks.map(serializeChunkForApi),
      })),
    });
  },

  async extractInformation(params: {
    model: 'gemini-4-hydrogen' | 'gemini-3.5-flash-lite';
    preset: ExtractionPreset;
    customFields?: CustomExtractionField[];
    chunks: DocumentChunk[];
  }): Promise<{
    schemaName: string;
    records: Array<Omit<ExtractedRecord, 'id'>>;
    notes?: string;
  }> {
    return postJson('/api/extract', {
      model: params.model,
      preset: params.preset,
      customFields: params.customFields?.map((f) => ({
        name: f.name,
        description: f.description,
        type: f.type,
      })),
      chunks: params.chunks.map(serializeChunkForApi),
    });
  },

  async analyzeMultimodal(params: {
    model: 'gemini-4-hydrogen' | 'gemini-3.5-flash-lite';
    mimeType: 'image/png' | 'image/jpeg' | 'image/webp';
    imageBase64: string;
    prompt: string;
    documentName?: string;
  }): Promise<MultimodalResult> {
    return postJson('/api/multimodal', params);
  },

  async generateReport(params: {
    model: 'gemini-4-hydrogen' | 'gemini-3.5-flash-lite';
    title: string;
    sourceType: 'conversation' | 'summary' | 'comparison' | 'extraction' | 'custom';
    sourceContent: string;
    referencedDocuments: string[];
  }): Promise<Omit<GeneratedReport, 'id' | 'workspaceId' | 'sourceType' | 'createdAt'>> {
    return postJson('/api/report', params);
  },
};
