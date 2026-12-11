import React, { useState } from 'react';
import { BookOpenCheck, Check, Copy, FilePlus2, Loader2 } from 'lucide-react';
import type {
  AnalyticsEvent,
  AppSettings,
  CitationReference,
  DocumentChunk,
  DocumentRecord,
  SummaryMode,
} from '../types/documind';
import { apiClient } from '../services/api';
import { dbService } from '../services/db';
import { SafeMarkdown } from './SafeMarkdown';

interface SummarizationViewProps {
  workspaceId: string;
  documents: DocumentRecord[];
  settings: AppSettings;
  onInspectCitation: (cit: CitationReference, all: CitationReference[]) => void;
  onLogAnalytics: (evt: AnalyticsEvent) => Promise<void>;
  onCreateReportFromText: (title: string, sourceType: 'summary', content: string, refs: string[]) => void;
}

const SUMMARY_MODES: Array<{ id: SummaryMode; label: string; description: string }> = [
  { id: 'short', label: 'Short Summary', description: '1-2 concise paragraphs' },
  { id: 'detailed', label: 'Detailed Summary', description: 'Comprehensive multi-section digest' },
  { id: 'executive', label: 'Executive Summary', description: 'Strategic context, decisions & risks' },
  { id: 'bullets', label: 'Bullet-Point Summary', description: 'Thematic scannable bullet points' },
  { id: 'key_findings', label: 'Key Findings', description: 'Empirical findings and insights' },
  { id: 'action_items', label: 'Action Items', description: 'Tasks, owners, deadlines & dependencies' },
  { id: 'research_paper', label: 'Research Paper Digest', description: 'Objective, methodology, results & limits' },
  { id: 'custom', label: 'Custom Summary', description: 'Tailored instructions' },
];

export const SummarizationView: React.FC<SummarizationViewProps> = ({
  workspaceId,
  documents,
  settings,
  onInspectCitation,
  onLogAnalytics,
  onCreateReportFromText,
}) => {
  const readyDocs = documents.filter((d) => d.status === 'Ready');
  const [selectedDocIds, setSelectedDocIds] = useState<string[]>([]);
  const [mode, setMode] = useState<SummaryMode>('executive');
  const [customPrompt, setCustomPrompt] = useState('');
  const [loading, setLoading] = useState(false);
  const [copiedSummary, setCopiedSummary] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [result, setResult] = useState<{
    summary: string;
    citedChunks: DocumentChunk[];
    hierarchicalUsed: boolean;
    chunksAnalyzed: number;
    docNames: string[];
  } | null>(null);

  const toggleDoc = (id: string) => {
    setSelectedDocIds((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]));
  };

  const handleSummarize = async () => {
    if (selectedDocIds.length === 0 || loading) return;
    setLoading(true);
    setErrorMsg(null);
    const start = performance.now();

    try {
      const chunkLists = await Promise.all(selectedDocIds.map((id) => dbService.getChunksByDocument(id)));
      const allChunks = chunkLists.flat();
      if (allChunks.length === 0) {
        throw new Error('Selected documents have no indexed chunks.');
      }

      const res = await apiClient.summarize({
        model: settings.model,
        mode,
        customPrompt: mode === 'custom' ? customPrompt : undefined,
        chunks: allChunks.slice(0, 160),
      });

      const citedSet = new Set(res.citedChunkIds);
      const citedChunks = allChunks.filter((c) => citedSet.has(c.chunkId));
      const docNames = readyDocs.filter((d) => selectedDocIds.includes(d.id)).map((d) => d.name);

      setResult({
        summary: res.summary,
        citedChunks,
        hierarchicalUsed: res.hierarchicalUsed,
        chunksAnalyzed: res.chunksAnalyzed,
        docNames,
      });

      await onLogAnalytics({
        id: `evt-${crypto.randomUUID()}`,
        workspaceId,
        type: 'summarize',
        latencyMs: Math.round(performance.now() - start),
        retrievedCount: res.chunksAnalyzed,
        citationCount: citedChunks.length,
        success: true,
        detail: `${mode} summary (${docNames.length} docs)`,
        createdAt: Date.now(),
      });
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Summarization failed.');
    } finally {
      setLoading(false);
    }
  };

  const citations: CitationReference[] = (result?.citedChunks ?? []).map((c) => ({
    chunkId: c.chunkId,
    documentId: c.documentId,
    documentName: c.documentName,
    pageNumber: c.pageNumber,
    sectionHeading: c.sectionHeading,
    sheetName: c.sheetName,
    rowReference: c.rowReference,
    excerpt: c.text,
  }));

  return (
    <div className="workspace-page space-y-6">
      <header className="workspace-heading">
        <h1>
          Document Summarization
        </h1>
        <p className="mt-2 text-sm leading-5">
          Generate grounded summaries across one or multiple documents, with automatic hierarchical map-reduce for long
          corpora.
        </p>
      </header>

      <div className="grid grid-cols-1 @min-[860px]:grid-cols-3 gap-6 items-start">
        {/* Controls */}
        <div className="rounded-lg border border-slate-200 dark:border-white/10 bg-white dark:bg-[#111a2b] p-5 space-y-5">
          <div className="space-y-2">
            <div className="flex items-center justify-between">
              <label className="text-xs font-medium text-zinc-900 dark:text-zinc-100">
                1. Select Documents ({selectedDocIds.length})
              </label>
              {readyDocs.length > 0 && (
                <button
                  type="button"
                  onClick={() =>
                    setSelectedDocIds(
                      selectedDocIds.length === readyDocs.length ? [] : readyDocs.map((d) => d.id)
                    )
                  }
                  className="text-[11px] text-zinc-600 dark:text-zinc-300 hover:underline cursor-pointer"
                >
                  {selectedDocIds.length === readyDocs.length ? 'Clear all' : 'Select all'}
                </button>
              )}
            </div>
            {readyDocs.length === 0 ? (
              <p className="text-xs text-zinc-500 py-3">Upload and index documents first.</p>
            ) : (
              <div className="max-h-52 overflow-y-auto space-y-1 border border-slate-200 dark:border-white/10 rounded-lg p-2 bg-slate-50 dark:bg-[#0d192d]">
                {readyDocs.map((doc) => (
                  <label
                    key={doc.id}
                    className="flex items-center gap-2 px-2 py-1.5 rounded-lg hover:bg-slate-100 dark:hover:bg-[#1a2740] text-xs cursor-pointer"
                  >
                    <input
                      type="checkbox"
                      checked={selectedDocIds.includes(doc.id)}
                      onChange={() => toggleDoc(doc.id)}
                      className="rounded border-zinc-300 dark:border-zinc-700 accent-zinc-900 dark:accent-zinc-100"
                    />
                    <span className="truncate text-zinc-700 dark:text-zinc-200">{doc.name}</span>
                  </label>
                ))}
              </div>
            )}
          </div>

          <div className="space-y-2">
            <label className="text-xs font-medium text-zinc-900 dark:text-zinc-100 block">
              2. Summary Format
            </label>
            <div className="space-y-1.5">
              {SUMMARY_MODES.map((m) => (
                <button
                  key={m.id}
                  type="button"
                  onClick={() => setMode(m.id)}
                  className={`w-full text-left px-3 py-2 rounded-lg border text-xs transition-colors cursor-pointer ${
                    mode === m.id
                      ? 'border-white/90 dark:border-white/25 bg-white dark:bg-white/[0.12] text-zinc-950 dark:text-zinc-50 shadow-xs'
                      : 'border-slate-200 dark:border-white/10 bg-slate-50 dark:bg-[#111a2b] text-zinc-700 dark:text-zinc-300 hover:bg-slate-100 dark:hover:bg-[#1a2740]'
                  }`}
                >
                  <div className="font-medium">{m.label}</div>
                  <div className="text-[11px] text-zinc-500 dark:text-zinc-400">{m.description}</div>
                </button>
              ))}
            </div>
          </div>

          {mode === 'custom' && (
            <div className="space-y-1.5">
              <label className="text-xs font-medium text-zinc-700 dark:text-zinc-300 block">
                Custom Instructions
              </label>
              <textarea
                rows={3}
                value={customPrompt}
                onChange={(e) => setCustomPrompt(e.target.value)}
                placeholder="e.g., Focus on regulatory compliance timelines and financial exposure..."
                className="workspace-field w-full px-3 py-2 text-zinc-900 dark:text-zinc-100 placeholder:text-zinc-400 focus:border-zinc-400/80 dark:focus:border-white/25"
              />
            </div>
          )}

          <button
            type="button"
            onClick={handleSummarize}
            disabled={selectedDocIds.length === 0 || loading}
            className="workspace-action workspace-primary w-full py-2.5 px-4 disabled:opacity-40 font-medium inline-flex items-center justify-center gap-2 cursor-pointer"
          >
            {loading ? <Loader2 className="w-4 h-4 animate-spin" /> : <BookOpenCheck className="w-4 h-4" />}
            <span>{loading ? 'Synthesizing Summary...' : 'Generate Summary'}</span>
          </button>
        </div>

        {/* Output Panel */}
        <div className="@min-[860px]:col-span-2 rounded-lg border border-slate-200 dark:border-white/10 bg-white dark:bg-[#111a2b] p-6 ">
          {errorMsg && (
            <div className="mb-4 rounded-lg border border-rose-500/30 bg-rose-500/10 p-3 text-xs text-rose-600 dark:text-rose-400">
              {errorMsg}
            </div>
          )}

          {!result && !loading ? (
            <div className="h-full min-h-[380px] flex flex-col items-center justify-center text-center px-4">
              <BookOpenCheck className="w-7 h-7 text-zinc-400 mb-3" />
              <p className="text-sm font-medium text-zinc-700 dark:text-zinc-300">
                Select documents and choose a summary mode
              </p>
              <p className="mt-1 text-xs text-zinc-500 max-w-sm">
                Long multi-document sets automatically engage hierarchical map-reduce summarization to preserve detail.
              </p>
            </div>
          ) : loading ? (
            <div className="h-full min-h-[380px] flex flex-col items-center justify-center gap-3 text-xs text-zinc-500">
              <Loader2 className="w-5 h-5 animate-spin text-zinc-400" />
              <span>Analyzing document chunks with Gemini...</span>
            </div>
          ) : result ? (
            <div className="space-y-5">
              <div className="flex flex-wrap items-center justify-between gap-3 pb-3 border-b border-slate-200 dark:border-white/10">
                <div className="text-xs text-zinc-500 dark:text-zinc-400 tabular-nums">
                  {result.docNames.join(', ')} · {result.chunksAnalyzed} chunks analyzed
                  {result.hierarchicalUsed ? ' · Hierarchical map-reduce applied' : ''}
                </div>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      navigator.clipboard.writeText(result.summary);
                      setCopiedSummary(true);
                      setTimeout(() => setCopiedSummary(false), 1500);
                    }}
                    className="workspace-action workspace-secondary inline-flex items-center gap-1.5 px-3 py-1.5 font-medium text-zinc-700 dark:text-zinc-200 cursor-pointer whitespace-nowrap"
                  >
                    {copiedSummary ? <Check className="w-3.5 h-3.5 text-emerald-500" /> : <Copy className="w-3.5 h-3.5" />}
                    <span>{copiedSummary ? 'Copied' : 'Copy'}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      onCreateReportFromText(
                        `Executive Summary: ${result.docNames[0] ?? 'Workspace Sources'}`,
                        'summary',
                        result.summary,
                        result.docNames
                      )
                    }
                    className="workspace-action workspace-secondary inline-flex items-center gap-1.5 px-3 py-1.5 font-medium text-zinc-700 dark:text-zinc-200 cursor-pointer whitespace-nowrap"
                  >
                    <FilePlus2 className="w-3.5 h-3.5" />
                    <span>Generate Report</span>
                  </button>
                </div>
              </div>

              <SafeMarkdown
                content={result.summary}
                validChunkIds={new Set(citations.map((c) => c.chunkId))}
                onSelectChunkId={(id) => {
                  const found = citations.find((c) => c.chunkId === id);
                  if (found) onInspectCitation(found, citations);
                }}
              />

              {citations.length > 0 && (
                <div className="pt-4 border-t border-slate-200 dark:border-white/10 space-y-2.5">
                  <div className="text-xs font-medium text-zinc-800 dark:text-zinc-200">
                    Supporting Source Citations ({citations.length})
                  </div>
                  <div className="grid grid-cols-1 @min-[480px]:grid-cols-2 gap-2">
                    {citations.map((c) => (
                      <button
                        key={c.chunkId}
                        type="button"
                        onClick={() => onInspectCitation(c, citations)}
                        className="text-left p-3 rounded-lg border border-slate-200 dark:border-white/10 bg-white hover:bg-slate-100 dark:bg-[#111a2b] dark:hover:bg-[#1a2740] text-xs transition-colors cursor-pointer"
                      >
                        <div className="flex justify-between gap-2 font-medium text-zinc-900 dark:text-zinc-100">
                          <span className="truncate">{c.documentName}</span>
                          <span className="font-mono text-[10px] text-zinc-500 dark:text-zinc-400">{c.chunkId}</span>
                        </div>
                        <p className="mt-1 text-[11px] text-zinc-500 line-clamp-2">{c.excerpt}</p>
                      </button>
                    ))}
                  </div>
                </div>
              )}
            </div>
          ) : null}
        </div>
      </div>
    </div>
  );
};
