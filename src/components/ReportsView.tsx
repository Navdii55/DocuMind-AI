import React, { useState, useEffect } from 'react';
import { Download, FileSpreadsheet, Loader2, Trash2 } from 'lucide-react';
import type {
  AnalyticsEvent,
  AppSettings,
  Conversation,
  DocumentRecord,
  GeneratedReport,
} from '../types/documind';
import { apiClient } from '../services/api';
import { dbService } from '../services/db';
import {
  exportReportDocx,
  exportReportMarkdown,
  exportReportPdf,
  exportReportTxt,
} from '../services/exporters';

interface ReportsViewProps {
  workspaceId: string;
  documents: DocumentRecord[];
  conversations: Conversation[];
  reports: GeneratedReport[];
  settings: AppSettings;
  draftSource: {
    title: string;
    sourceType: 'conversation' | 'summary' | 'comparison' | 'extraction' | 'custom';
    content: string;
    refs: string[];
  } | null;
  onClearDraft: () => void;
  onSaveReport: (report: GeneratedReport) => Promise<void>;
  onDeleteReport: (id: string) => Promise<void>;
  onLogAnalytics: (evt: AnalyticsEvent) => Promise<void>;
}

export const ReportsView: React.FC<ReportsViewProps> = ({
  workspaceId,
  documents,
  conversations,
  reports,
  settings,
  draftSource,
  onClearDraft,
  onSaveReport,
  onDeleteReport,
  onLogAnalytics,
}) => {
  const readyDocs = documents.filter((d) => d.status === 'Ready');
  const [title, setTitle] = useState('Executive Intelligence Report');
  const [sourceType, setSourceType] = useState<GeneratedReport['sourceType']>('custom');
  const [selectedConvId, setSelectedConvId] = useState<string>('');
  const [selectedDocIds, setSelectedDocIds] = useState<string[]>([]);
  const [customNotes, setCustomNotes] = useState('');
  const [generating, setGenerating] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [activeReport, setActiveReport] = useState<GeneratedReport | null>(reports[0] ?? null);

  useEffect(() => {
    if (draftSource) {
      setTitle(draftSource.title);
      setSourceType(draftSource.sourceType);
      setCustomNotes(draftSource.content);
    }
  }, [draftSource]);

  useEffect(() => {
    if (!activeReport && reports.length > 0) {
      setActiveReport(reports[0]);
    }
  }, [reports, activeReport]);

  const handleGenerate = async () => {
    if (generating || !title.trim()) return;
    setGenerating(true);
    setErrorMsg(null);
    const start = performance.now();

    try {
      let sourceContent = customNotes.trim();
      let refs = draftSource?.refs ?? [];

      if (sourceType === 'conversation' && !draftSource) {
        const targetConvId = selectedConvId || conversations[0]?.id || '';
        const conv = conversations.find((c) => c.id === targetConvId);
        if (!conv || conv.messages.length === 0) {
          throw new Error('Selected conversation has no messages.');
        }
        const transcript = conv.messages
          .map((m) => `${m.role === 'user' ? 'Question' : 'Answer'}: ${m.content}`)
          .join('\n\n');
        sourceContent = sourceContent ? `Brief:\n${sourceContent}\n\nConversation:\n${transcript}` : transcript;
        refs = Array.from(new Set(conv.messages.flatMap((m) => m.citations.map((c) => c.documentName))));
      } else if (sourceType === 'custom' && selectedDocIds.length > 0 && !sourceContent) {
        const chunkLists = await Promise.all(selectedDocIds.map((id) => dbService.getChunksByDocument(id)));
        const chunks = chunkLists.flat().slice(0, 40);
        sourceContent = chunks.map((c) => `[${c.documentName} | ${c.chunkId}]\n${c.text}`).join('\n\n');
        refs = readyDocs.filter((d) => selectedDocIds.includes(d.id)).map((d) => d.name);
      }

      if (!sourceContent) {
        throw new Error('Provide source notes, select a conversation, or select workspace documents to generate a report.');
      }

      const generated = await apiClient.generateReport({
        model: settings.model,
        title: title.trim(),
        sourceType,
        sourceContent: sourceContent.slice(0, 58000),
        referencedDocuments: refs,
      });

      const fullReport: GeneratedReport = {
        id: `rep-${crypto.randomUUID()}`,
        workspaceId,
        sourceType,
        createdAt: Date.now(),
        ...generated,
      };

      await onSaveReport(fullReport);
      setActiveReport(fullReport);
      onClearDraft();

      await onLogAnalytics({
        id: `evt-${crypto.randomUUID()}`,
        workspaceId,
        type: 'report',
        latencyMs: Math.round(performance.now() - start),
        success: true,
        detail: fullReport.title,
        createdAt: Date.now(),
      });
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Report generation failed.');
    } finally {
      setGenerating(false);
    }
  };

  return (
    <div className="workspace-page space-y-6">
      <header className="workspace-heading">
        <h1>
          Report Studio
        </h1>
        <p className="mt-2 text-sm leading-5">
          Synthesize conversations, summaries, comparisons, or extractions into formatted PDF, DOCX, Markdown, and TXT
          reports.
        </p>
      </header>

      <div className="grid grid-cols-1 @min-[860px]:grid-cols-3 gap-6 items-start">
        {/* Builder & Saved Reports */}
        <div className="space-y-6">
          <div className="workspace-panel p-5 space-y-4">
            <h2 className="text-base font-display font-semibold text-zinc-900 dark:text-zinc-100">
              Generate New Report
            </h2>

            <div className="space-y-1.5">
              <label className="text-xs font-medium text-zinc-700 dark:text-zinc-300 block">Report Title</label>
              <input
                type="text"
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                className="workspace-field w-full px-3 py-2 text-zinc-900 dark:text-zinc-100 placeholder:text-zinc-400 focus:border-zinc-400/80 dark:focus:border-white/25"
              />
            </div>

            <div className="space-y-1.5">
              <label className="text-xs font-medium text-zinc-700 dark:text-zinc-300 block">Source Type</label>
              <select
                value={sourceType}
                onChange={(e) => {
                  const next = e.target.value as GeneratedReport['sourceType'];
                  setSourceType(next);
                  if (next === 'conversation' && !selectedConvId && conversations.length > 0) {
                    setSelectedConvId(conversations[0].id);
                  }
                }}
                className="workspace-field w-full px-3 py-2 text-zinc-900 dark:text-zinc-100 focus:border-zinc-400/80 dark:focus:border-white/25"
              >
                <option value="custom" className="bg-white dark:bg-zinc-900">
                  Workspace Documents / Custom Content
                </option>
                <option value="conversation" className="bg-white dark:bg-zinc-900">
                  AI Assistant Conversation
                </option>
                <option value="summary" className="bg-white dark:bg-zinc-900">
                  Document Summary
                </option>
                <option value="comparison" className="bg-white dark:bg-zinc-900">
                  Document Comparison
                </option>
                <option value="extraction" className="bg-white dark:bg-zinc-900">
                  Extracted Structured Data
                </option>
              </select>
            </div>

            {sourceType === 'conversation' && !draftSource && (
              <div className="space-y-1.5">
                <label className="text-xs font-medium text-zinc-700 dark:text-zinc-300 block">
                  Pick Conversation
                </label>
                <select
                  value={selectedConvId}
                  onChange={(e) => setSelectedConvId(e.target.value)}
                  className="workspace-field w-full px-3 py-2 text-zinc-900 dark:text-zinc-100 focus:border-zinc-400/80 dark:focus:border-white/25"
                >
                  <option value="" className="bg-white dark:bg-zinc-900">
                    Select conversation...
                  </option>
                  {conversations.map((c) => (
                    <option key={c.id} value={c.id} className="bg-white dark:bg-zinc-900">
                      {c.title}
                    </option>
                  ))}
                </select>
              </div>
            )}

            {sourceType === 'custom' && readyDocs.length > 0 && !draftSource && (
              <div className="space-y-1.5">
                <label className="text-xs font-medium text-zinc-700 dark:text-zinc-300 block">
                  Include Documents ({selectedDocIds.length})
                </label>
                <div className="max-h-36 overflow-y-auto rounded-lg border border-slate-200 dark:border-white/10 p-2 space-y-1 bg-slate-50 dark:bg-[#0d192d]">
                  {readyDocs.map((d) => (
                    <label key={d.id} className="flex items-center gap-2 text-xs text-zinc-700 dark:text-zinc-300 cursor-pointer py-0.5">
                      <input
                        type="checkbox"
                        checked={selectedDocIds.includes(d.id)}
                        onChange={() =>
                          setSelectedDocIds((prev) =>
                            prev.includes(d.id) ? prev.filter((x) => x !== d.id) : [...prev, d.id]
                          )
                        }
                        className="rounded border-zinc-300 dark:border-zinc-700 accent-zinc-900 dark:accent-zinc-100"
                      />
                      <span className="truncate">{d.name}</span>
                    </label>
                  ))}
                </div>
              </div>
            )}

            <div className="space-y-1.5">
              <label className="text-xs font-medium text-zinc-700 dark:text-zinc-300 block">
                Source Material / Brief
              </label>
              <textarea
                rows={4}
                value={customNotes}
                onChange={(e) => setCustomNotes(e.target.value)}
                placeholder="Paste notes or generate directly from Assistant, Summarization, Comparison, or Extraction..."
                className="workspace-field w-full px-3 py-2 text-zinc-900 dark:text-zinc-100 placeholder:text-zinc-400 focus:border-zinc-400/80 dark:focus:border-white/25"
              />
            </div>

            {errorMsg && (
              <div className="rounded-lg border border-rose-500/30 bg-rose-500/10 p-2.5 text-xs text-rose-600 dark:text-rose-400">
                {errorMsg}
              </div>
            )}

            <button
              type="button"
              onClick={handleGenerate}
              disabled={generating}
              className="workspace-action workspace-primary w-full py-2.5 px-4 disabled:opacity-40 font-medium inline-flex items-center justify-center gap-2 cursor-pointer"
            >
              {generating ? <Loader2 className="w-4 h-4 animate-spin" /> : <FileSpreadsheet className="w-4 h-4" />}
              <span>{generating ? 'Synthesizing Report...' : 'Generate Professional Report'}</span>
            </button>
          </div>

          {/* Saved Reports List */}
          <div className="workspace-panel p-5 space-y-3">
            <h2 className="text-xs font-medium text-zinc-900 dark:text-zinc-100">
              Saved Reports ({reports.length})
            </h2>
            {reports.length === 0 ? (
              <p className="text-xs text-zinc-500 dark:text-zinc-400">No reports generated yet.</p>
            ) : (
              <div className="space-y-1.5 max-h-64 overflow-y-auto">
                {reports.map((rep) => (
                  <div
                    key={rep.id}
                    className={`flex items-center justify-between gap-2 px-3 py-2 rounded-lg border text-xs transition-colors ${
                      activeReport?.id === rep.id
                        ? 'border-white/90 dark:border-white/25 bg-white dark:bg-white/[0.12] shadow-xs'
                        : 'border-slate-200 dark:border-white/10 bg-slate-50 dark:bg-[#111a2b] hover:bg-slate-100 dark:hover:bg-[#1a2740]'
                    }`}
                  >
                    <button
                      type="button"
                      onClick={() => setActiveReport(rep)}
                      className="flex-1 text-left truncate font-medium text-zinc-800 dark:text-zinc-200 cursor-pointer"
                    >
                      {rep.title}
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        void onDeleteReport(rep.id);
                        if (activeReport?.id === rep.id) setActiveReport(null);
                      }}
                      className="workspace-icon-action text-zinc-400 hover:text-rose-500 cursor-pointer"
                      aria-label="Delete report"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>

        {/* Report Preview & Export */}
        <div className="@min-[860px]:col-span-2 workspace-panel overflow-hidden">
          {!activeReport ? (
            <div className="h-full min-h-[440px] flex flex-col items-center justify-center text-center p-6">
              <FileSpreadsheet className="w-7 h-7 text-zinc-400 mb-3" />
              <p className="text-sm font-medium text-zinc-700 dark:text-zinc-300">No report selected</p>
              <p className="mt-1 text-xs text-zinc-500 dark:text-zinc-400 max-w-sm">
                Generate a structured report from any analysis view or choose a saved report on the left to preview and
                export.
              </p>
            </div>
          ) : (
            <div className="divide-y divide-slate-200 dark:divide-white/10">
              <div className="px-6 py-4 flex flex-wrap items-center justify-between gap-3 bg-slate-50 dark:bg-[#111a2b]">
                <div className="min-w-0">
                  <h2 className="text-base font-display font-semibold text-zinc-900 dark:text-zinc-100 truncate">
                    {activeReport.title}
                  </h2>
                  <div className="text-[11px] text-zinc-500 dark:text-zinc-400 tabular-nums">
                    {new Date(activeReport.createdAt).toLocaleString()} · {activeReport.sourceType}
                  </div>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={() => exportReportPdf(activeReport)}
                    className="workspace-action workspace-primary inline-flex items-center gap-1 px-3 py-1.5 font-medium cursor-pointer whitespace-nowrap"
                  >
                    <Download className="w-3 h-3" />
                    <span>PDF</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => exportReportDocx(activeReport)}
                    className="workspace-action workspace-secondary inline-flex items-center gap-1 px-2.5 py-1.5 text-zinc-700 dark:text-zinc-200 cursor-pointer whitespace-nowrap"
                  >
                    <Download className="w-3 h-3" />
                    <span>DOCX</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => exportReportMarkdown(activeReport)}
                    className="workspace-action workspace-secondary inline-flex items-center gap-1 px-2.5 py-1.5 text-zinc-700 dark:text-zinc-200 cursor-pointer whitespace-nowrap"
                  >
                    <Download className="w-3 h-3" />
                    <span>MD</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => exportReportTxt(activeReport)}
                    className="workspace-action workspace-secondary inline-flex items-center gap-1 px-2.5 py-1.5 text-zinc-700 dark:text-zinc-200 cursor-pointer whitespace-nowrap"
                  >
                    <Download className="w-3 h-3" />
                    <span>TXT</span>
                  </button>
                </div>
              </div>

              <div className="p-6 lg:p-8 space-y-6 text-sm text-zinc-700 dark:text-zinc-300 leading-relaxed">
                <section className="space-y-2">
                  <h3 className="text-base font-display font-semibold text-zinc-900 dark:text-zinc-100">
                    Executive Summary
                  </h3>
                  <p className="text-xs leading-relaxed">{activeReport.executiveSummary}</p>
                </section>

                <section className="space-y-2">
                  <h3 className="text-base font-display font-semibold text-zinc-900 dark:text-zinc-100">
                    Main Findings
                  </h3>
                  <ul className="list-disc pl-5 space-y-1.5 text-xs">
                    {activeReport.mainFindings.map((f, idx) => (
                      <li key={idx}>{f}</li>
                    ))}
                  </ul>
                </section>

                <section className="space-y-2">
                  <h3 className="text-base font-display font-semibold text-zinc-900 dark:text-zinc-100">
                    Detailed Analysis
                  </h3>
                  <div className="text-xs whitespace-pre-wrap leading-relaxed">{activeReport.analysis}</div>
                </section>

                {activeReport.comparativeTables.map((tbl, idx) => (
                  <section key={idx} className="space-y-2">
                    <h3 className="text-xs font-medium text-zinc-900 dark:text-zinc-100">{tbl.caption}</h3>
                    <div className="overflow-x-auto rounded-lg border border-slate-200 dark:border-white/10 bg-slate-50 dark:bg-[#0d192d]">
                      <table className="min-w-full divide-y divide-slate-200 dark:divide-white/10 text-xs">
                        <thead className="bg-slate-50 dark:bg-[#111a2b] text-zinc-500 dark:text-zinc-400">
                          <tr>
                            {tbl.headers.map((h, i) => (
                              <th key={i} className="px-3 py-2 text-left font-medium">
                                {h}
                              </th>
                            ))}
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-200 dark:divide-white/10">
                          {tbl.rows.map((row, rIdx) => (
                            <tr key={rIdx} className="hover:bg-slate-100 dark:hover:bg-white/[0.04]">
                              {row.map((cell, cIdx) => (
                                <td key={cIdx} className="px-3 py-2">
                                  {cell}
                                </td>
                              ))}
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  </section>
                ))}

                <section className="space-y-2">
                  <h3 className="text-base font-display font-semibold text-zinc-900 dark:text-zinc-100">
                    Conclusion
                  </h3>
                  <p className="text-xs leading-relaxed">{activeReport.conclusion}</p>
                </section>

                {activeReport.references.length > 0 && (
                  <section className="space-y-2 pt-4 border-t border-slate-200 dark:border-white/10">
                    <h3 className="text-xs font-medium text-zinc-900 dark:text-zinc-100">References</h3>
                    <ol className="list-decimal pl-5 space-y-1 text-xs text-zinc-500 dark:text-zinc-400">
                      {activeReport.references.map((r, idx) => (
                        <li key={idx}>{r}</li>
                      ))}
                    </ol>
                  </section>
                )}
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
