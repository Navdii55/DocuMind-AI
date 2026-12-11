import type { DocumentChunk, DocumentFileType, ParsedSegment, SearchHit } from '../types/documind';
import { dbService } from './db';

/**
 * Abstraction layer for Vector Storage & Hybrid Retrieval.
 * Production vector backends (e.g. Pinecone, pgvector, Qdrant) can implement this interface.
 */
export interface VectorStoreAdapter {
  upsertChunks(chunks: DocumentChunk[]): Promise<void>;
  deleteDocumentChunks(documentId: string): Promise<void>;
  search(params: {
    workspaceId: string;
    query: string;
    queryEmbedding?: number[];
    documentIds?: string[];
    fileTypes?: DocumentFileType[];
    topK: number;
    mode: 'semantic' | 'keyword' | 'hybrid';
  }): Promise<SearchHit[]>;
}

export function cleanText(input: string): string {
  return input
    .replace(/\r\n/g, '\n')
    .replace(/[ \t]+/g, ' ')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

export function chunkSegments(params: {
  documentId: string;
  documentName: string;
  workspaceId: string;
  fileType: DocumentFileType;
  segments: ParsedSegment[];
  chunkSize: number;
  chunkOverlap: number;
}): Array<Omit<DocumentChunk, 'embedding'>> {
  const { documentId, documentName, workspaceId, fileType, segments, chunkSize, chunkOverlap } = params;
  const safeSize = Math.max(250, Math.min(3000, chunkSize));
  const safeOverlap = Math.max(0, Math.min(Math.floor(safeSize * 0.45), chunkOverlap));
  const chunks: Array<Omit<DocumentChunk, 'embedding'>> = [];
  let counter = 1;

  for (const seg of segments) {
    const cleaned = cleanText(seg.text);
    if (!cleaned) continue;

    if (cleaned.length <= safeSize) {
      chunks.push({
        chunkId: `${documentId.slice(0, 8)}-c${counter++}`,
        documentId,
        documentName,
        workspaceId,
        fileType,
        pageNumber: seg.pageNumber ?? null,
        sectionHeading: seg.sectionHeading ?? null,
        sheetName: seg.sheetName ?? null,
        rowReference: seg.rowReference ?? null,
        text: cleaned,
        tokenEstimate: Math.ceil(cleaned.length / 4),
      });
      continue;
    }

    let start = 0;
    while (start < cleaned.length) {
      let end = Math.min(start + safeSize, cleaned.length);
      if (end < cleaned.length) {
        // Snap cleanly to sentence or word boundary
        const windowText = cleaned.slice(start, end);
        const sentenceBreak = Math.max(windowText.lastIndexOf('. '), windowText.lastIndexOf('\n'));
        if (sentenceBreak > safeSize * 0.55) {
          end = start + sentenceBreak + 1;
        } else {
          const spaceBreak = windowText.lastIndexOf(' ');
          if (spaceBreak > safeSize * 0.65) {
            end = start + spaceBreak;
          }
        }
      }

      const sliceText = cleaned.slice(start, end).trim();
      if (sliceText.length > 0) {
        chunks.push({
          chunkId: `${documentId.slice(0, 8)}-c${counter++}`,
          documentId,
          documentName,
          workspaceId,
          fileType,
          pageNumber: seg.pageNumber ?? null,
          sectionHeading: seg.sectionHeading ?? null,
          sheetName: seg.sheetName ?? null,
          rowReference: seg.rowReference ?? null,
          text: sliceText,
          tokenEstimate: Math.ceil(sliceText.length / 4),
        });
      }

      if (end >= cleaned.length) break;
      start = Math.max(start + 1, end - safeOverlap);
    }
  }

  return chunks;
}

export function cosineSimilarity(a: number[], b: number[]): number {
  if (a.length === 0 || b.length === 0 || a.length !== b.length) return 0;
  let dot = 0;
  let normA = 0;
  let normB = 0;
  for (let i = 0; i < a.length; i++) {
    dot += a[i] * b[i];
    normA += a[i] * a[i];
    normB += b[i] * b[i];
  }
  const denom = Math.sqrt(normA) * Math.sqrt(normB);
  return denom === 0 ? 0 : dot / denom;
}

const STOP_WORDS = new Set([
  'the', 'is', 'at', 'which', 'on', 'a', 'an', 'and', 'or', 'of', 'to', 'in', 'for', 'with', 'as', 'by', 'this', 'that', 'it', 'from', 'are', 'was', 'be', 'what', 'how', 'why', 'when', 'where', 'who',
]);

export function tokenizeKeywords(text: string): string[] {
  return text
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, ' ')
    .split(/\s+/)
    .filter((w) => w.length >= 2 && !STOP_WORDS.has(w));
}

function computeBm25KeywordScores(
  query: string,
  chunks: DocumentChunk[]
): Map<string, { score: number; matchedTerms: string[] }> {
  const queryTerms = Array.from(new Set(tokenizeKeywords(query)));
  const results = new Map<string, { score: number; matchedTerms: string[] }>();
  if (queryTerms.length === 0 || chunks.length === 0) return results;

  const docCount = chunks.length;
  const termDocFreq = new Map<string, number>();
  const docTokens = new Map<string, string[]>();
  let totalLength = 0;

  for (const chunk of chunks) {
    const tokens = tokenizeKeywords(chunk.text);
    docTokens.set(chunk.chunkId, tokens);
    totalLength += tokens.length;
    const unique = new Set(tokens);
    for (const term of queryTerms) {
      if (unique.has(term)) {
        termDocFreq.set(term, (termDocFreq.get(term) ?? 0) + 1);
      }
    }
  }

  const avgDl = totalLength / docCount || 1;
  const k1 = 1.5;
  const b = 0.75;
  const normalizedQuery = query.toLowerCase().trim();

  for (const chunk of chunks) {
    const tokens = docTokens.get(chunk.chunkId) ?? [];
    const dl = tokens.length || 1;
    let score = 0;
    const matchedTerms: string[] = [];

    for (const term of queryTerms) {
      let tf = 0;
      for (const tok of tokens) {
        if (tok === term) tf++;
      }
      if (tf > 0) {
        matchedTerms.push(term);
        const df = termDocFreq.get(term) ?? 0;
        const idf = Math.log(1 + (docCount - df + 0.5) / (df + 0.5));
        const numerator = tf * (k1 + 1);
        const denominator = tf + k1 * (1 - b + (b * dl) / avgDl);
        score += idf * (numerator / denominator);
      }
    }

    if (normalizedQuery.length > 4 && chunk.text.toLowerCase().includes(normalizedQuery)) {
      score += 2.0; // exact phrase boost
    }

    results.set(chunk.chunkId, { score, matchedTerms });
  }

  return results;
}

class IndexedDBVectorStore implements VectorStoreAdapter {
  async upsertChunks(chunks: DocumentChunk[]): Promise<void> {
    await dbService.saveChunks(chunks);
  }

  async deleteDocumentChunks(documentId: string): Promise<void> {
    await dbService.deleteChunksByDocument(documentId);
  }

  async search(params: {
    workspaceId: string;
    query: string;
    queryEmbedding?: number[];
    documentIds?: string[];
    fileTypes?: DocumentFileType[];
    topK: number;
    mode: 'semantic' | 'keyword' | 'hybrid';
  }): Promise<SearchHit[]> {
    const { workspaceId, query, queryEmbedding, documentIds, fileTypes, topK, mode } = params;
    let candidates = await dbService.getChunksByWorkspace(workspaceId);

    if (documentIds && documentIds.length > 0) {
      const allowed = new Set(documentIds);
      candidates = candidates.filter((c) => allowed.has(c.documentId));
    }
    if (fileTypes && fileTypes.length > 0) {
      const allowedTypes = new Set(fileTypes);
      candidates = candidates.filter((c) => allowedTypes.has(c.fileType));
    }
    if (candidates.length === 0) return [];

    const bm25Map = computeBm25KeywordScores(query, candidates);

    // Normalize keyword scores to [0, 1]
    let maxKeyword = 0;
    for (const val of bm25Map.values()) {
      if (val.score > maxKeyword) maxKeyword = val.score;
    }

    const rawHits: SearchHit[] = candidates.map((chunk) => {
      const semanticScore =
        queryEmbedding && queryEmbedding.length > 0 && chunk.embedding.length === queryEmbedding.length
          ? Math.max(0, cosineSimilarity(queryEmbedding, chunk.embedding))
          : 0;
      const kw = bm25Map.get(chunk.chunkId) ?? { score: 0, matchedTerms: [] };
      const normalizedKw = maxKeyword > 0 ? kw.score / maxKeyword : 0;

      return {
        chunk,
        semanticScore,
        keywordScore: normalizedKw,
        hybridScore: 0,
        matchedTerms: kw.matchedTerms,
      };
    });

    if (mode === 'semantic') {
      return rawHits
        .map((h) => ({ ...h, hybridScore: h.semanticScore }))
        .sort((a, b) => b.semanticScore - a.semanticScore)
        .slice(0, topK);
    }

    if (mode === 'keyword') {
      return rawHits
        .filter((h) => h.keywordScore > 0)
        .map((h) => ({ ...h, hybridScore: h.keywordScore }))
        .sort((a, b) => b.keywordScore - a.keywordScore)
        .slice(0, topK);
    }

    // Hybrid ranking combining Reciprocal Rank Fusion + weighted score blend
    const bySemantic = [...rawHits].sort((a, b) => b.semanticScore - a.semanticScore);
    const byKeyword = [...rawHits].sort((a, b) => b.keywordScore - a.keywordScore);

    const semRank = new Map<string, number>();
    bySemantic.forEach((h, idx) => semRank.set(h.chunk.chunkId, idx + 1));

    const kwRank = new Map<string, number>();
    byKeyword.forEach((h, idx) => kwRank.set(h.chunk.chunkId, idx + 1));

    const kRrf = 60;
    const ranked = rawHits.map((h) => {
      const rSem = semRank.get(h.chunk.chunkId) ?? candidates.length;
      const rKw = h.keywordScore > 0 ? (kwRank.get(h.chunk.chunkId) ?? candidates.length) : candidates.length * 2;
      const rrf = 1 / (kRrf + rSem) + 1 / (kRrf + rKw);
      const weighted = 0.68 * h.semanticScore + 0.32 * h.keywordScore;
      const hybridScore = weighted * 0.8 + rrf * 12;
      return { ...h, hybridScore };
    });

    return ranked.sort((a, b) => b.hybridScore - a.hybridScore).slice(0, topK);
  }
}

export const vectorStore: VectorStoreAdapter = new IndexedDBVectorStore();
