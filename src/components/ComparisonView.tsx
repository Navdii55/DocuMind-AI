import React, { useState } from 'react';
import { FilePlus2, GitCompare, Loader2 } from 'lucide-react';
import type {
  AnalyticsEvent,
  AppSettings,
  CitationReference,
  ComparisonResult,
  DocumentChunk,
  DocumentRecord,
} from '../types/documind';
import { apiClient } from '../services/api';
import { dbService } from '../services/db';

interface ComparisonViewProps {
  workspaceId: string;
  documents: DocumentRecord[];
  settings: AppSettings;
  onInspectCitation: (cit: CitationReference, all: CitationReference[]) => void;
  onLogAnalytics: (evt: AnalyticsEvent) => Promise<void>;
  onCreateReportFromText: (title: string, sourceType: 'comparison', content: string, refs: string[]) => void;
}

export const ComparisonView: React.FC<ComparisonViewProps> = ({
  workspaceId,
  documents,
  settings,
  onInspectCitation,
  onLogAnalytics,
  onCreateReportFromText,
}) => {
  const readyDocs = documents.filter((d) => d.status === 'Ready');
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [focusArea, setFocusArea] = useState('');
  const [loading, setLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [result, setResult] = useState<ComparisonResult | null>(null);
  const [chunkLookup, setChunkLookup] = useState<Map<string, DocumentChunk>>(new Map());

  const toggleDoc = (id: string) => {
    setSelectedIds((prev) => {
      if (prev.includes(id)) return prev.filter((x) => x !== id);
      if (prev.length >= 6) return prev;
      return [...prev, id];
    });
  };

  const handleCompare = async () => {
    if (selectedIds.length < 2 || loading) return;
    setLoading(true);
    setErrorMsg(null);
    const start = performance.now();

    try {
      const docInputs = await Promise.all(
        selectedIds.map(async (id) => {
          const doc = readyDocs.find((d) => d.id === id)!;
          const chunks = await dbService.getChunksByDocument(id);
          return {
            documentId: id,
            documentName: doc.name,
            chunks: chunks.slice(0, 30),
          };
        })
      );

      const map = new Map<string, DocumentChunk>();
      for (const d of docInputs) {
        for (const c of d.chunks) map.set(c.chunkId, c);
      }
      setChunkLookup(map);

      const res = await apiClient.compareDocuments({
        model: settings.model,
        documents: docInputs,
        focusArea: focusArea.trim() || undefined,
      });

      setResult(res);

      await onLogAnalytics({
        id: `evt-${crypto.randomUUID()}`,
        workspaceId,
        type: 'compare',
        latencyMs: Math.round(performance.now() - start),
        retrievedCount: docInputs.reduce((acc, d) => acc + d.chunks.length, 0),
        success: true,
        detail: `Compared ${docInputs.length} documents`,
        createdAt: Date.now(),
      });
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Comparison failed.');
    } finally {
      setLoading(false);
    }
  };

  const inspectChunk = (chunkId: string) => {
    const c = chunkLookup.get(chunkId);
    if (!c) return;
    const cit: CitationReference = {
      chunkId: c.chunkId,
      documentId: c.documentId,
      documentName: c.documentName,
      pageNumber: c.pageNumber,
      sectionHeading: c.sectionHeading,
      sheetName: c.sheetName,
      rowReference: c.rowReference,
      excerpt: c.text,
    };
    onInspectCitation(cit, [cit]);
  };

  const handleSendToReport = () => {
    if (!result) return;
    const docNames = result.individualSummaries.map((s) => s.documentName);
    const md = [
      `## Overall Findings\n${result.overallFindings}`,
      `## Individual Summaries\n${result.individualSummaries.map((s) => `### ${s.documentName}\n${s.summary}`).join('\n\n')}`,
      `## Similarities\n${result.similarities.map((s) => `- ${s.point}`).join('\n')}`,
      `## Differences\n${result.differences.map((d) => `- ${d.point}`).join('\n')}`,
      `## Contradictions\n${result.contradictions.map((c) => `- **${c.topic}**: ${c.details}`).join('\n')}`,
      `## Comparative Table\n| ${result.comparativeTable.columns.join(' | ')} |\n| ${result.comparativeTable.columns.map(() => '---').join(' | ')} |\n${result.comparativeTable.rows.map((r) => `| ${r.join(' | ')} |`).join('\n')}`,
    ].join('\n\n');

    onCreateReportFromText(
      `Comparative Analysis: ${docNames.slice(0, 2).join(' vs ')}`,
      'comparison',
      md,
      docNames
    );
  };

  return (
    <div className="workspace-page space-y-6">
      <header className="workspace-heading flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div>
          <h1>
            Document Comparison
          </h1>
          <p className="mt-2 text-sm leading-5">
            Select two to six documents for side-by-side synthesis, contradiction detection, and comparative tables.
          </p>
        </div>
        {result && (
          <button
            type="button"
            onClick={handleSendToReport}
            className="workspace-action workspace-secondary inline-flex items-center gap-1.5 px-3.5 py-2 font-medium text-zinc-700 dark:text-zinc-200 cursor-pointer shrink-0 whitespace-nowrap"
          >
            <FilePlus2 className="w-3.5 h-3.5" />
            <span>Generate Report</span>
          </button>
        )}
      </header>

      {/* Selector Bar */}
      <div className="rounded-lg border border-slate-200 dark:border-white/10 bg-white dark:bg-[#111a2b] p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <span className="text-xs font-medium text-zinc-900 dark:text-zinc-100">
            Select 2–6 Ready Documents ({selectedIds.length} selected)
          </span>
          <span className="text-[11px] text-zinc-500 tabular-nums">{readyDocs.length} ready in workspace</span>
        </div>

        {readyDocs.length < 2 ? (
          <p className="text-xs text-zinc-500 py-2">
            At least two indexed documents are required to run a comparison.
          </p>
        ) : (
          <div className="grid grid-cols-1 @min-[480px]:grid-cols-2 @min-[860px]:grid-cols-3 gap-2 max-h-44 overflow-y-auto">
            {readyDocs.map((doc) => {
              const checked = selectedIds.includes(doc.id);
              return (
                <label
                  key={doc.id}
                  className={`flex items-center gap-2 px-3 py-2 rounded-lg border text-xs cursor-pointer transition-colors ${
                    checked
                      ? 'border-white/90 dark:border-white/25 bg-white dark:bg-white/[0.12] text-zinc-950 dark:text-zinc-50 shadow-xs'
                      : 'border-slate-200 dark:border-white/10 bg-slate-50 dark:bg-[#111a2b] text-zinc-700 dark:text-zinc-300 hover:bg-slate-100 dark:hover:bg-[#1a2740]'
                  }`}
                >
                  <input
                    type="checkbox"
                    checked={checked}
                    onChange={() => toggleDoc(doc.id)}
                    className="rounded border-zinc-300 dark:border-zinc-700 accent-zinc-900 dark:accent-zinc-100"
                  />
                  <span className="truncate">{doc.name}</span>
                </label>
              );
            })}
          </div>
        )}

        <div className="flex flex-col sm:flex-row gap-3">
          <input
            type="text"
            value={focusArea}
            onChange={(e) => setFocusArea(e.target.value)}
            placeholder="Optional comparison focus (e.g. pricing terms, methodology, SLA obligations)..."
            className="workspace-field flex-1 px-3.5 py-2 text-zinc-900 dark:text-zinc-100 placeholder:text-zinc-400 focus:border-zinc-400/80 dark:focus:border-white/25"
          />
          <button
            type="button"
            onClick={handleCompare}
            disabled={selectedIds.length < 2 || loading}
            className="px-5 py-2 rounded-lg bg-zinc-900/90 hover:bg-zinc-900 dark:bg-white/90 dark:hover:bg-white disabled:opacity-40 text-white dark:text-zinc-950 text-xs font-medium inline-flex items-center justify-center gap-2 shadow-sm cursor-pointer whitespace-nowrap transition-colors"
          >
            {loading ? <Loader2 className="w-4 h-4 animate-spin" /> : <GitCompare className="w-4 h-4" />}
            <span>{loading ? 'Comparing...' : 'Compare Documents'}</span>
          </button>
        </div>
      </div>

      {errorMsg && (
        <div className="rounded-lg border border-rose-500/30 bg-rose-500/10 px-4 py-3 text-xs text-rose-600 dark:text-rose-400">
          {errorMsg}
        </div>
      )}

      {/* Side-by-Side Results */}
      {result && (
        <div className="space-y-6">
          {/* Overall Findings */}
          <div className="rounded-lg border border-slate-200 dark:border-white/10 bg-white dark:bg-[#111a2b] p-5 space-y-2">
            <h2 className="text-base font-display font-semibold text-zinc-900 dark:text-zinc-100">
              Overall Findings
            </h2>
            <p className="text-xs text-zinc-600 dark:text-zinc-300 leading-relaxed">{result.overallFindings}</p>
            {result.commonTopics.length > 0 && (
              <div className="pt-2 text-xs text-zinc-500 dark:text-zinc-400">
                <span className="font-medium text-zinc-700 dark:text-zinc-300">Common Topics: </span>
                {result.commonTopics.join(' · ')}
              </div>
            )}
          </div>

          {/* Side-by-side Individual Summaries */}
          <div className="grid grid-cols-1 @min-[640px]:grid-cols-2 @min-[860px]:grid-cols-3 gap-4">
            {result.individualSummaries.map((item) => (
              <div
                key={item.documentName}
                className="rounded-lg border border-slate-200 dark:border-white/10 bg-white dark:bg-[#111a2b] p-5 space-y-2"
              >
                <h3 className="text-xs font-medium text-zinc-900 dark:text-zinc-100 truncate">
                  {item.documentName}
                </h3>
                <p className="text-xs text-zinc-600 dark:text-zinc-300 leading-relaxed">{item.summary}</p>
              </div>
            ))}
          </div>

          {/* Side-by-side Similarities vs Differences */}
          <div className="grid grid-cols-1 @min-[860px]:grid-cols-2 gap-6">
            <div className="rounded-lg border border-slate-200 dark:border-white/10 bg-white dark:bg-[#111a2b] p-5 space-y-3">
              <h2 className="text-base font-display font-semibold text-zinc-900 dark:text-zinc-100">
                Key Similarities
              </h2>
              <ul className="space-y-2.5 text-xs text-zinc-600 dark:text-zinc-300">
                {result.similarities.map((sim, idx) => (
                  <li key={idx} className="space-y-1">
                    <p className="leading-relaxed">{sim.point}</p>
                    {sim.citations.length > 0 && (
                      <div className="flex flex-wrap gap-1.5">
                        {sim.citations.map((cid) => (
                          <button
                            key={cid}
                            type="button"
                            onClick={() => inspectChunk(cid)}
                            className="font-mono text-[10px] px-1.5 py-0.5 rounded-md border border-slate-200 dark:border-white/10 bg-white dark:bg-white/[0.08] text-zinc-700 dark:text-zinc-300 hover:bg-slate-100 dark:hover:bg-white/[0.15] cursor-pointer transition-colors"
                          >
                            {cid}
                          </button>
                        ))}
                      </div>
                    )}
                  </li>
                ))}
              </ul>
            </div>

            <div className="rounded-lg border border-slate-200 dark:border-white/10 bg-white dark:bg-[#111a2b] p-5 space-y-3">
              <h2 className="text-base font-display font-semibold text-zinc-900 dark:text-zinc-100">
                Key Differences
              </h2>
              <ul className="space-y-2.5 text-xs text-zinc-600 dark:text-zinc-300">
                {result.differences.map((diff, idx) => (
                  <li key={idx} className="space-y-1">
                    <p className="leading-relaxed">{diff.point}</p>
                    {diff.citations.length > 0 && (
                      <div className="flex flex-wrap gap-1.5">
                        {diff.citations.map((cid) => (
                          <button
                            key={cid}
                            type="button"
                            onClick={() => inspectChunk(cid)}
                            className="font-mono text-[10px] px-1.5 py-0.5 rounded-md border border-slate-200 dark:border-white/10 bg-white dark:bg-white/[0.08] text-zinc-700 dark:text-zinc-300 hover:bg-slate-100 dark:hover:bg-white/[0.15] cursor-pointer transition-colors"
                          >
                            {cid}
                          </button>
                        ))}
                      </div>
                    )}
                  </li>
                ))}
              </ul>
            </div>
          </div>

          {/* Contradictions & Missing Info */}
          <div className="grid grid-cols-1 @min-[860px]:grid-cols-2 gap-6">
            <div className="rounded-lg border border-slate-200 dark:border-white/10 bg-white dark:bg-[#111a2b] p-5 space-y-3">
              <h2 className="text-base font-display font-semibold text-zinc-900 dark:text-zinc-100">
                Potential Contradictions
              </h2>
              {result.contradictions.length === 0 ? (
                <p className="text-xs text-zinc-500">No direct contradictions detected across retrieved excerpts.</p>
              ) : (
                <div className="space-y-3 text-xs">
                  {result.contradictions.map((c, idx) => (
                    <div key={idx} className="space-y-1 pb-2.5 border-b last:border-b-0 border-slate-200 dark:border-white/10">
                      <div className="font-medium text-amber-600 dark:text-amber-400">{c.topic}</div>
                      <p className="text-zinc-600 dark:text-zinc-300">{c.details}</p>
                      <div className="flex flex-wrap gap-1.5">
                        {c.citations.map((cid) => (
                          <button
                            key={cid}
                            type="button"
                            onClick={() => inspectChunk(cid)}
                            className="font-mono text-[10px] px-1.5 py-0.5 rounded-md border border-slate-200 dark:border-white/10 bg-white dark:bg-white/[0.08] text-zinc-700 dark:text-zinc-300 hover:bg-slate-100 dark:hover:bg-white/[0.15] cursor-pointer transition-colors"
                          >
                            {cid}
                          </button>
                        ))}
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>

            <div className="rounded-lg border border-slate-200 dark:border-white/10 bg-white dark:bg-[#111a2b] p-5 space-y-3">
              <h2 className="text-base font-display font-semibold text-zinc-900 dark:text-zinc-100">
                Missing Information &amp; Coverage Gaps
              </h2>
              <div className="space-y-2.5 text-xs">
                {result.missingInformation.map((m, idx) => (
                  <div key={idx} className="pb-2.5 border-b last:border-b-0 border-slate-200 dark:border-white/10">
                    <div className="font-medium text-zinc-900 dark:text-zinc-100">{m.documentName}</div>
                    <p className="mt-0.5 text-zinc-600 dark:text-zinc-400">{m.missingTopics}</p>
                  </div>
                ))}
              </div>
            </div>
          </div>

          {/* Comparative Matrix Table */}
          {result.comparativeTable.columns.length > 0 && (
            <div className="workspace-panel overflow-hidden">
              <div className="px-5 py-3.5 border-b border-slate-200 dark:border-white/10">
                <h2 className="text-base font-display font-semibold text-zinc-900 dark:text-zinc-100">
                  Comparative Matrix
                </h2>
              </div>
              <div className="overflow-x-auto">
                <table className="min-w-full divide-y divide-slate-200 dark:divide-white/10 text-xs">
                  <thead className="bg-slate-50 dark:bg-[#111a2b] text-zinc-500 dark:text-zinc-400">
                    <tr>
                      {result.comparativeTable.columns.map((col, idx) => (
                        <th key={idx} className="px-4 py-2.5 text-left font-medium whitespace-nowrap">
                          {col}
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-200 dark:divide-white/10">
                    {result.comparativeTable.rows.map((row, rIdx) => (
                      <tr key={rIdx} className="hover:bg-slate-100 dark:hover:bg-white/[0.04] transition-colors">
                        {row.map((cell, cIdx) => (
                          <td key={cIdx} className="px-4 py-2.5 text-zinc-700 dark:text-zinc-300 align-top">
                            {cell}
                          </td>
                        ))}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
};
