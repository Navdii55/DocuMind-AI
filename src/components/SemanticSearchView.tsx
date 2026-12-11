import React, { useState, useEffect } from 'react';
import { motion } from 'motion/react';
import { ExternalLink, Loader2, Search } from 'lucide-react';
import type {
  AnalyticsEvent,
  CitationReference,
  DocumentFileType,
  DocumentRecord,
  SearchHit,
} from '../types/documind';
import { apiClient } from '../services/api';
import { vectorStore } from '../services/vectorStore';

interface SemanticSearchViewProps {
  workspaceId: string;
  workspaceName: string;
  documents: DocumentRecord[];
  initialQuery: string;
  onInspectCitation: (cit: CitationReference, all: CitationReference[]) => void;
  onLogAnalytics: (evt: AnalyticsEvent) => Promise<void>;
}

export const SemanticSearchView: React.FC<SemanticSearchViewProps> = ({
  workspaceId,
  workspaceName,
  documents,
  initialQuery,
  onInspectCitation,
  onLogAnalytics,
}) => {
  const readyDocs = documents.filter((d) => d.status === 'Ready');
  const [query, setQuery] = useState(initialQuery);
  const [mode, setMode] = useState<'hybrid' | 'semantic' | 'keyword'>('hybrid');
  const [selectedDocId, setSelectedDocId] = useState<string>('ALL');
  const [selectedType, setSelectedType] = useState<string>('ALL');
  const [hits, setHits] = useState<SearchHit[]>([]);
  const [searching, setSearching] = useState(false);
  const [hasSearched, setHasSearched] = useState(false);
  const [latencyMs, setLatencyMs] = useState<number | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const runSearch = async (searchText: string) => {
    const trimmed = searchText.trim();
    if (!trimmed) return;
    setSearching(true);
    setErrorMsg(null);
    const start = performance.now();

    try {
      let queryVec: number[] | undefined;
      let effectiveMode = mode;
      if (mode !== 'keyword') {
        try {
          const vecs = await apiClient.generateEmbeddings([trimmed]);
          queryVec = vecs[0];
        } catch (embedErr) {
          const msg = embedErr instanceof Error ? embedErr.message.toLowerCase() : '';
          if (msg.includes('rate limit') || msg.includes('quota') || msg.includes('429')) {
            effectiveMode = 'keyword';
            setErrorMsg('Gemini embedding rate limit reached — showing BM25 keyword search results.');
          } else {
            throw embedErr;
          }
        }
      }

      const results = await vectorStore.search({
        workspaceId,
        query: trimmed,
        queryEmbedding: queryVec,
        documentIds: selectedDocId !== 'ALL' ? [selectedDocId] : undefined,
        fileTypes: selectedType !== 'ALL' ? [selectedType as DocumentFileType] : undefined,
        topK: 15,
        mode: effectiveMode,
      });

      const elapsed = Math.round(performance.now() - start);
      setHits(results);
      setLatencyMs(elapsed);
      setHasSearched(true);

      await onLogAnalytics({
        id: `evt-${crypto.randomUUID()}`,
        workspaceId,
        type: 'query',
        latencyMs: elapsed,
        retrievalLatencyMs: elapsed,
        retrievedCount: results.length,
        success: true,
        detail: `Search (${mode}): ${trimmed.slice(0, 60)}`,
        createdAt: Date.now(),
      });
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Search failed.');
    } finally {
      setSearching(false);
    }
  };

  useEffect(() => {
    if (initialQuery && initialQuery !== query) {
      setQuery(initialQuery);
      void runSearch(initialQuery);
    }
  }, [initialQuery]);

  const toCitation = (hit: SearchHit): CitationReference => ({
    chunkId: hit.chunk.chunkId,
    documentId: hit.chunk.documentId,
    documentName: hit.chunk.documentName,
    pageNumber: hit.chunk.pageNumber,
    sectionHeading: hit.chunk.sectionHeading,
    sheetName: hit.chunk.sheetName,
    rowReference: hit.chunk.rowReference,
    excerpt: hit.chunk.text,
  });

  return (
    <div className="workspace-page space-y-6">
      <header className="workspace-heading">
        <h1>
          Semantic &amp; Hybrid Search
        </h1>
        <p className="mt-2 text-sm leading-5">
          Search across <span className="font-medium text-white">{workspaceName}</span> using
          Gemini vector similarity, BM25 keyword matching, or fused hybrid ranking.
        </p>
      </header>

      {/* Search Bar & Filters */}
      <form
        onSubmit={(e) => {
          e.preventDefault();
          runSearch(query);
        }}
        className="rounded-lg border border-slate-200 dark:border-white/10 bg-white dark:bg-[#111a2b] p-4 space-y-4"
      >
        <div className="flex flex-col sm:flex-row gap-3">
          <div className="relative flex-1">
            <Search className="w-4 h-4 text-zinc-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="search"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              aria-label="Search documents"
              placeholder="Ask a question or enter keywords"
              className="workspace-field w-full pl-10 pr-4 py-2.5 text-sm text-zinc-900 dark:text-zinc-100 placeholder:text-zinc-400 dark:placeholder:text-zinc-500 focus:border-zinc-400/80 dark:focus:border-white/25"
            />
          </div>
          <button
            type="submit"
            disabled={searching || !query.trim() || readyDocs.length === 0}
            className="workspace-action workspace-primary px-5 py-2.5 disabled:opacity-40 font-medium inline-flex items-center justify-center gap-2 cursor-pointer whitespace-nowrap"
          >
            {searching ? <Loader2 className="w-4 h-4 animate-spin" /> : <Search className="w-4 h-4" />}
            <span>Search</span>
          </button>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
          <div className="flex items-center gap-1 p-1 rounded-lg bg-slate-50 dark:bg-[#111a2b] border border-slate-200 dark:border-white/10">
            {(['hybrid', 'semantic', 'keyword'] as const).map((m) => (
              <button
                key={m}
                type="button"
                onClick={() => setMode(m)}
                aria-pressed={mode === m}
                className={`relative px-3 py-1 rounded-lg text-xs font-medium capitalize transition-colors cursor-pointer whitespace-nowrap ${
                  mode === m
                    ? 'text-zinc-950 dark:text-zinc-50'
                    : 'text-zinc-600 dark:text-zinc-400 hover:text-zinc-900 dark:hover:text-zinc-200'
                }`}
              >
                {mode === m && (
                  <motion.span
                    layoutId="search-mode-tab"
                    transition={{ duration: 0.16, ease: 'easeOut' }}
                    aria-hidden="true"
                      className="workspace-segment-indicator"
                  />
                )}
                <span className="relative z-10">{m[0].toUpperCase() + m.slice(1)}</span>
              </button>
            ))}
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <select
              value={selectedDocId}
              onChange={(e) => setSelectedDocId(e.target.value)}
              className="workspace-field px-3 py-1.5 text-zinc-800 dark:text-zinc-200 max-w-[220px] focus:border-zinc-400/80 dark:focus:border-white/25"
            >
              <option value="ALL" className="bg-white dark:bg-zinc-900">All Documents ({readyDocs.length})</option>
              {readyDocs.map((d) => (
                <option key={d.id} value={d.id} className="bg-white dark:bg-zinc-900">
                  {d.name}
                </option>
              ))}
            </select>

            <select
              value={selectedType}
              onChange={(e) => setSelectedType(e.target.value)}
              className="workspace-field px-3 py-1.5 text-zinc-800 dark:text-zinc-200 focus:border-zinc-400/80 dark:focus:border-white/25"
            >
              <option value="ALL" className="bg-white dark:bg-zinc-900">All File Types</option>
              {['pdf', 'docx', 'txt', 'md', 'csv', 'xlsx', 'png', 'jpg'].map((t) => (
                <option key={t} value={t} className="bg-white dark:bg-zinc-900">
                  {t.toUpperCase()}
                </option>
              ))}
            </select>
          </div>
        </div>
      </form>

      {errorMsg && (
        <div className="rounded-lg border border-rose-500/30 bg-rose-500/10 px-4 py-3 text-xs text-rose-600 dark:text-rose-400">
          {errorMsg}
        </div>
      )}

      {/* Results */}
      {hasSearched && (
        <div className="space-y-4">
          <div className="flex items-center justify-between text-xs text-zinc-500 dark:text-zinc-400">
            <span className="tabular-nums">
              {hits.length} matching passages{latencyMs !== null ? ` · ${latencyMs} ms` : ''}
            </span>
            <span>Relative retrieval scores</span>
          </div>

          {hits.length === 0 ? (
            <div className="rounded-lg border border-slate-200 dark:border-white/10 bg-white dark:bg-[#111a2b] py-14 text-center text-xs text-zinc-500">
              No passages matched your query with the current filters.
            </div>
          ) : (
            <div className="workspace-panel divide-y divide-slate-200 dark:divide-white/10 overflow-hidden">
              {hits.map((hit, idx) => {
                const cit = toCitation(hit);
                const allCits = hits.map(toCitation);
                return (
                  <div
                    key={hit.chunk.chunkId}
                    className="p-5 hover:bg-slate-100 dark:hover:bg-white/[0.04] transition-colors space-y-2.5"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex items-center gap-2 text-xs min-w-0">
                        <span className="font-mono text-zinc-400 tabular-nums">#{idx + 1}</span>
                        <span className="font-medium text-zinc-900 dark:text-zinc-100 truncate">
                          {hit.chunk.documentName}
                        </span>
                        <span className="text-zinc-400" aria-hidden="true">·</span>
                        <span className="text-zinc-500 dark:text-zinc-400 truncate">
                          {[
                            hit.chunk.pageNumber ? `Page ${hit.chunk.pageNumber}` : null,
                            hit.chunk.sectionHeading ? hit.chunk.sectionHeading : null,
                            hit.chunk.sheetName ? `Sheet ${hit.chunk.sheetName}` : null,
                            hit.chunk.rowReference ? hit.chunk.rowReference : null,
                          ]
                            .filter(Boolean)
                            .join(' · ') || hit.chunk.fileType.toUpperCase()}
                        </span>
                      </div>

                      <div className="flex items-center gap-3 text-[11px] font-mono tabular-nums text-zinc-500 dark:text-zinc-400">
                        {mode !== 'keyword' && <span>cos {hit.semanticScore.toFixed(3)}</span>}
                        {mode !== 'semantic' && <span>kw {hit.keywordScore.toFixed(3)}</span>}
                        <span className="text-zinc-900 dark:text-zinc-200 font-medium">
                          rank {hit.hybridScore.toFixed(3)}
                        </span>
                        <button
                          type="button"
                          onClick={() => onInspectCitation(cit, allCits)}
                          className="inline-flex items-center gap-1 font-sans text-xs text-zinc-700 dark:text-zinc-300 hover:text-zinc-950 dark:hover:text-white underline underline-offset-2 cursor-pointer"
                        >
                          <span>Inspect</span>
                          <ExternalLink className="w-3 h-3" />
                        </button>
                      </div>
                    </div>

                    <p className="text-xs text-zinc-600 dark:text-zinc-300 leading-relaxed whitespace-pre-wrap">
                      {hit.chunk.text}
                    </p>

                    {hit.matchedTerms.length > 0 && (
                      <div className="text-[11px] text-zinc-500 dark:text-zinc-400">
                        Matched terms: <span className="font-mono text-zinc-700 dark:text-zinc-300">{hit.matchedTerms.join(', ')}</span>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}
    </div>
  );
};
