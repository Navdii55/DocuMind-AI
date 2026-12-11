import type {
  AnalyticsEvent,
  AppSettings,
  DocumentCategory,
  DocumentChunk,
  DocumentRecord,
  DocumentStatus,
} from '../types/documind';
import { apiClient } from './api';
import { dbService } from './db';
import { computeSha256, parseDocumentFile, validateUploadFile } from './parser';
import { chunkSegments, vectorStore } from './vectorStore';

export interface IngestCallbacks {
  onDocumentUpdate: (doc: DocumentRecord) => void;
  onNotify: (title: string, message: string, kind: 'info' | 'success' | 'warning' | 'error') => void;
}

export async function ingestUploadedFile(params: {
  file: File;
  workspaceId: string;
  category: DocumentCategory;
  existingDocs: DocumentRecord[];
  settings: AppSettings;
  callbacks: IngestCallbacks;
}): Promise<DocumentRecord | null> {
  const { file, workspaceId, category, existingDocs, settings, callbacks } = params;
  const startTime = performance.now();

  let fileInfo;
  try {
    fileInfo = validateUploadFile(file);
  } catch (err) {
    callbacks.onNotify('Validation Failed', err instanceof Error ? err.message : 'Invalid file', 'error');
    return null;
  }

  const sha256 = await computeSha256(file);
  const duplicate = existingDocs.find((d) => d.sha256 === sha256 && d.workspaceId === workspaceId);
  if (duplicate) {
    callbacks.onNotify(
      'Duplicate Document Detected',
      `"${file.name}" has the same content hash as "${duplicate.name}" already in this workspace.`,
      'warning'
    );
    return null;
  }

  const docId = `doc-${crypto.randomUUID()}`;
  const now = Date.now();

  let doc: DocumentRecord = {
    id: docId,
    workspaceId,
    name: file.name,
    originalName: file.name,
    fileType: fileInfo.fileType,
    mimeType: fileInfo.mimeType,
    sizeBytes: file.size,
    category,
    sha256,
    status: 'Uploaded',
    progressPercent: 10,
    pageCount: null,
    chunkCount: 0,
    processingTimeMs: null,
    ocrApplied: false,
    extractedFullText: '',
    createdAt: now,
    updatedAt: now,
  };

  const updateState = async (status: DocumentStatus, progressPercent: number, patch?: Partial<DocumentRecord>) => {
    doc = {
      ...doc,
      ...patch,
      status,
      progressPercent,
      updatedAt: Date.now(),
    };
    await dbService.saveDocument(doc);
    callbacks.onDocumentUpdate(doc);
  };

  await dbService.saveDocument(doc);
  callbacks.onDocumentUpdate(doc);

  try {
    await updateState('Processing', 25);
    const parsed = await parseDocumentFile(file, fileInfo.fileType, settings.ocrEnabled, (pct) => {
      doc = { ...doc, status: 'Processing', progressPercent: Math.min(55, pct), updatedAt: Date.now() };
      callbacks.onDocumentUpdate(doc);
    });

    await updateState('Chunking', 60, {
      pageCount: parsed.pageCount,
      ocrApplied: parsed.ocrApplied,
      extractedFullText: parsed.fullText,
      parsedSegments: parsed.segments,
      previewDataUrl: parsed.previewDataUrl,
      sheetPreviews: parsed.sheetPreviews,
    });

    const rawChunks = chunkSegments({
      documentId: doc.id,
      documentName: doc.name,
      workspaceId,
      fileType: doc.fileType,
      segments: parsed.segments,
      chunkSize: settings.chunkSize,
      chunkOverlap: settings.chunkOverlap,
    });

    if (rawChunks.length === 0) {
      throw new Error('No extractable text or visual content could be indexed from this document.');
    }

    await updateState('Embedding', 75, { chunkCount: rawChunks.length });

    let usedKeywordFallback = false;
    let embeddings: number[][] = [];
    try {
      embeddings = await apiClient.generateEmbeddings(rawChunks.map((c) => c.text));
      if (!Array.isArray(embeddings) || embeddings.length !== rawChunks.length) {
        throw new Error('Embedding service did not return a vector for every document chunk.');
      }
    } catch (embedErr) {
      const msg = embedErr instanceof Error ? embedErr.message.toLowerCase() : '';
      const isQuotaOrRate = msg.includes('rate limit') || msg.includes('quota') || msg.includes('429');
      if (!isQuotaOrRate) throw embedErr;
      usedKeywordFallback = true;
      embeddings = rawChunks.map(() => []);
    }

    const fullChunks: DocumentChunk[] = rawChunks.map((c, idx) => ({
      ...c,
      embedding: embeddings[idx] ?? [],
    }));

    await updateState('Indexed', 92);
    await vectorStore.upsertChunks(fullChunks);

    const processingTimeMs = Math.round(performance.now() - startTime);
    await updateState('Ready', 100, {
      chunkCount: fullChunks.length,
      processingTimeMs,
    });

    const event: AnalyticsEvent = {
      id: `evt-${crypto.randomUUID()}`,
      workspaceId,
      type: 'ingest',
      latencyMs: processingTimeMs,
      retrievedCount: fullChunks.length,
      success: true,
      detail: usedKeywordFallback ? `${doc.name} (Keyword fallback)` : doc.name,
      createdAt: Date.now(),
    };
    await dbService.logAnalyticsEvent(event);

    if (usedKeywordFallback) {
      callbacks.onNotify(
        'Indexed in Keyword Mode (Quota Reached)',
        `"${doc.name}" (${fullChunks.length} chunks) hit the Gemini embedding rate limit and was indexed for BM25 keyword retrieval. Summarization, extraction, and Q&A work now; click Reindex later for semantic vectors.`,
        'warning'
      );
    } else {
      callbacks.onNotify(
        'Document Ready',
        `"${doc.name}" indexed into ${fullChunks.length} searchable chunks (${(processingTimeMs / 1000).toFixed(1)}s).`,
        'success'
      );
    }
    return doc;
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Document processing failed.';
    const elapsed = Math.round(performance.now() - startTime);
    await updateState('Failed', 0, { errorMessage: message, processingTimeMs: elapsed });

    await dbService.logAnalyticsEvent({
      id: `evt-${crypto.randomUUID()}`,
      workspaceId,
      type: 'error',
      latencyMs: elapsed,
      success: false,
      detail: `${doc.name}: ${message}`,
      createdAt: Date.now(),
    });

    callbacks.onNotify('Processing Failed', `"${doc.name}": ${message}`, 'error');
    return doc;
  }
}

export async function reindexDocuments(params: {
  docs: DocumentRecord[];
  settings: AppSettings;
  callbacks: IngestCallbacks;
}): Promise<void> {
  const { docs, settings, callbacks } = params;
  for (const existing of docs) {
    const segments =
      existing.parsedSegments && existing.parsedSegments.length > 0
        ? existing.parsedSegments
        : existing.extractedFullText
          ? [{ text: existing.extractedFullText }]
          : [];
    if (segments.length === 0) continue;

    const startTime = performance.now();
    let current: DocumentRecord = { ...existing, status: 'Chunking', progressPercent: 40, errorMessage: undefined };
    await dbService.saveDocument(current);
    callbacks.onDocumentUpdate(current);

    try {
      const rawChunks = chunkSegments({
        documentId: current.id,
        documentName: current.name,
        workspaceId: current.workspaceId,
        fileType: current.fileType,
        segments,
        chunkSize: settings.chunkSize,
        chunkOverlap: settings.chunkOverlap,
      });

      current = { ...current, status: 'Embedding', progressPercent: 70, chunkCount: rawChunks.length };
      await dbService.saveDocument(current);
      callbacks.onDocumentUpdate(current);

      let usedKeywordFallback = false;
      let embeddings: number[][] = [];
      try {
        embeddings = await apiClient.generateEmbeddings(rawChunks.map((c) => c.text));
        if (!Array.isArray(embeddings) || embeddings.length !== rawChunks.length) {
          throw new Error('Embedding service did not return a vector for every document chunk.');
        }
      } catch (embedErr) {
        const msg = embedErr instanceof Error ? embedErr.message.toLowerCase() : '';
        const isQuotaOrRate = msg.includes('rate limit') || msg.includes('quota') || msg.includes('429');
        if (!isQuotaOrRate) throw embedErr;
        usedKeywordFallback = true;
        embeddings = rawChunks.map(() => []);
      }

      const fullChunks: DocumentChunk[] = rawChunks.map((c, idx) => ({
        ...c,
        embedding: embeddings[idx] ?? [],
      }));

      await vectorStore.deleteDocumentChunks(current.id);
      await vectorStore.upsertChunks(fullChunks);

      const elapsed = Math.round(performance.now() - startTime);
      current = {
        ...current,
        status: 'Ready',
        progressPercent: 100,
        chunkCount: fullChunks.length,
        processingTimeMs: elapsed,
        updatedAt: Date.now(),
      };
      await dbService.saveDocument(current);
      callbacks.onDocumentUpdate(current);

      if (usedKeywordFallback) {
        callbacks.onNotify(
          'Reindexed in Keyword Mode (Quota Reached)',
          `"${current.name}" (${fullChunks.length} chunks) hit the Gemini embedding rate limit and is using BM25 keyword retrieval until quota resets.`,
          'warning'
        );
      }
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Reindexing failed.';
      current = { ...current, status: 'Failed', progressPercent: 0, errorMessage: message };
      await dbService.saveDocument(current);
      callbacks.onDocumentUpdate(current);
    }
  }
}
