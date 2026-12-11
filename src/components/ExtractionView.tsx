import React, { useState } from 'react';
import { Database, Download, FilePlus2, Loader2, Plus, Trash2 } from 'lucide-react';
import type {
  AnalyticsEvent,
  AppSettings,
  CitationReference,
  CustomExtractionField,
  DocumentChunk,
  DocumentRecord,
  ExtractedRecord,
  ExtractionPreset,
} from '../types/documind';
import { apiClient } from '../services/api';
import { dbService } from '../services/db';
import { exportExtractionCsv, exportExtractionJson, exportExtractionXlsx } from '../services/exporters';

interface ExtractionViewProps {
  workspaceId: string;
  documents: DocumentRecord[];
  settings: AppSettings;
  onInspectCitation: (cit: CitationReference, all: CitationReference[]) => void;
  onLogAnalytics: (evt: AnalyticsEvent) => Promise<void>;
  onCreateReportFromText: (title: string, sourceType: 'extraction', content: string, refs: string[]) => void;
}

const PRESETS: Array<{ id: ExtractionPreset; label: string; description: string }> = [
  { id: 'general_entities', label: 'Entities & Financials', description: 'Names, Organizations, Dates, Locations, Emails, Phones, Monetary Values' },
  { id: 'invoice', label: 'Invoice Schema', description: 'Vendor, Invoice #, Dates, Totals, Tax, Terms & Line Items' },
  { id: 'resume', label: 'Resume / CV Schema', description: 'Candidate, Contact, Skills, Experience, Education, Certifications' },
  { id: 'research_paper', label: 'Research Paper Schema', description: 'Title, Authors, Methodology, Datasets, Metrics & Citations' },
  { id: 'custom', label: 'Custom Schema Builder', description: 'Define your own structured fields & types' },
];

export const ExtractionView: React.FC<ExtractionViewProps> = ({
  workspaceId,
  documents,
  settings,
  onInspectCitation,
  onLogAnalytics,
  onCreateReportFromText,
}) => {
  const readyDocs = documents.filter((d) => d.status === 'Ready');
  const [selectedDocIds, setSelectedDocIds] = useState<string[]>([]);
  const [preset, setPreset] = useState<ExtractionPreset>('general_entities');
  const [customFields, setCustomFields] = useState<CustomExtractionField[]>([
    { id: 'f1', name: 'Contract Party', description: 'Legal entity signing the agreement', type: 'string' },
    { id: 'f2', name: 'Effective Date', description: 'Start date of agreement', type: 'date' },
  ]);
  const [loading, setLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [schemaName, setSchemaName] = useState('Extracted Records');
  const [records, setRecords] = useState<ExtractedRecord[]>([]);
  const [notes, setNotes] = useState<string | undefined>();
  const [chunkLookup, setChunkLookup] = useState<Map<string, DocumentChunk>>(new Map());

  const toggleDoc = (id: string) => {
    setSelectedDocIds((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]));
  };

  const addCustomField = () => {
    setCustomFields((prev) => [
      ...prev,
      { id: `f-${Date.now()}`, name: '', description: '', type: 'string' },
    ]);
  };

  const handleExtract = async () => {
    if (selectedDocIds.length === 0 || loading) return;
    setLoading(true);
    setErrorMsg(null);
    const start = performance.now();

    try {
      const chunkLists = await Promise.all(selectedDocIds.map((id) => dbService.getChunksByDocument(id)));
      const allChunks = chunkLists.flat().slice(0, 60);
      if (allChunks.length === 0) throw new Error('No indexed chunks found for selected documents.');

      const map = new Map<string, DocumentChunk>();
      for (const c of allChunks) map.set(c.chunkId, c);
      setChunkLookup(map);

      const res = await apiClient.extractInformation({
        model: settings.model,
        preset,
        customFields: preset === 'custom' ? customFields.filter((f) => f.name.trim()) : undefined,
        chunks: allChunks,
      });

      setSchemaName(res.schemaName);
      setNotes(res.notes);
      setRecords(
        res.records.map((r) => ({
          ...r,
          id: `rec-${crypto.randomUUID()}`,
        }))
      );

      await onLogAnalytics({
        id: `evt-${crypto.randomUUID()}`,
        workspaceId,
        type: 'extract',
        latencyMs: Math.round(performance.now() - start),
        retrievedCount: allChunks.length,
        citationCount: res.records.length,
        success: true,
        detail: `${preset}: ${res.records.length} records`,
        createdAt: Date.now(),
      });
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Structured extraction failed.');
    } finally {
      setLoading(false);
    }
  };

  const updateCell = (id: string, key: keyof ExtractedRecord, value: string) => {
    setRecords((prev) => prev.map((r) => (r.id === id ? { ...r, [key]: value } : r)));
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
    if (records.length === 0) return;
    const tableMd = [
      `| Category | Field | Value | Source | Chunk |`,
      `| --- | --- | --- | --- | --- |`,
      ...records.map((r) => `| ${r.category} | ${r.field} | ${r.value} | ${r.sourceDocument} | ${r.chunkId} |`),
    ].join('\n');
    const refs = Array.from(new Set(records.map((r) => r.sourceDocument)));
    onCreateReportFromText(`Structured Extraction: ${schemaName}`, 'extraction', tableMd, refs);
  };

  return (
    <div className="workspace-page space-y-6">
      <header className="workspace-heading">
        <h1>
          Structured Information Extraction
        </h1>
        <p className="mt-2 text-sm leading-5">
          Extract Zod-validated entities, invoices, resumes, research metadata, or custom schemas into editable tables.
        </p>
      </header>

      <div className="grid grid-cols-1 @min-[860px]:grid-cols-3 gap-6 items-start">
        {/* Configuration */}
        <div className="rounded-lg border border-slate-200 dark:border-white/10 bg-white dark:bg-[#111a2b] p-5 space-y-5">
          <div className="space-y-2">
            <label className="text-xs font-medium text-zinc-900 dark:text-zinc-100 block">
              1. Source Documents ({selectedDocIds.length})
            </label>
            {readyDocs.length === 0 ? (
              <p className="text-xs text-zinc-500">Upload and index documents first.</p>
            ) : (
              <div className="max-h-44 overflow-y-auto space-y-1 border border-slate-200 dark:border-white/10 rounded-lg p-2 bg-slate-50 dark:bg-[#0d192d]">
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
              2. Extraction Schema
            </label>
            <div className="space-y-1.5">
              {PRESETS.map((p) => (
                <button
                  key={p.id}
                  type="button"
                  onClick={() => setPreset(p.id)}
                  className={`w-full text-left px-3 py-2 rounded-lg border text-xs transition-colors cursor-pointer ${
                    preset === p.id
                      ? 'border-white/90 dark:border-white/25 bg-white dark:bg-white/[0.12] text-zinc-950 dark:text-zinc-50 shadow-xs'
                      : 'border-slate-200 dark:border-white/10 bg-slate-50 dark:bg-[#111a2b] text-zinc-700 dark:text-zinc-300 hover:bg-slate-100 dark:hover:bg-[#1a2740]'
                  }`}
                >
                  <div className="font-medium">{p.label}</div>
                  <div className="text-[11px] text-zinc-500 dark:text-zinc-400">{p.description}</div>
                </button>
              ))}
            </div>
          </div>

          {preset === 'custom' && (
            <div className="space-y-2.5 pt-3 border-t border-slate-200 dark:border-white/10">
              <div className="flex items-center justify-between">
                <span className="text-xs font-medium text-zinc-800 dark:text-zinc-200">Custom Fields</span>
                <button
                  type="button"
                  onClick={addCustomField}
                  className="inline-flex items-center gap-1 text-xs text-zinc-600 dark:text-zinc-300 hover:underline cursor-pointer"
                >
                  <Plus className="w-3.5 h-3.5" />
                  <span>Add Field</span>
                </button>
              </div>
              {customFields.map((f) => (
                <div key={f.id} className="space-y-1.5 p-2.5 rounded-lg border border-slate-200 dark:border-white/10 bg-slate-50 dark:bg-[#0d192d]">
                  <div className="flex items-center gap-1.5">
                    <input
                      value={f.name}
                      onChange={(e) =>
                        setCustomFields((prev) =>
                          prev.map((x) => (x.id === f.id ? { ...x, name: e.target.value } : x))
                        )
                      }
                      placeholder="Field name"
                      className="workspace-field flex-1 px-2 py-1 text-zinc-900 dark:text-zinc-100 focus:border-zinc-400/80 dark:focus:border-white/25"
                    />
                    <select
                      value={f.type}
                      onChange={(e) =>
                        setCustomFields((prev) =>
                          prev.map((x) =>
                            x.id === f.id ? { ...x, type: e.target.value as CustomExtractionField['type'] } : x
                          )
                        )
                      }
                      className="workspace-field px-2 py-1 text-zinc-900 dark:text-zinc-100"
                    >
                      <option value="string" className="bg-white dark:bg-zinc-900">Text</option>
                      <option value="number" className="bg-white dark:bg-zinc-900">Number</option>
                      <option value="date" className="bg-white dark:bg-zinc-900">Date</option>
                      <option value="array" className="bg-white dark:bg-zinc-900">List</option>
                    </select>
                    <button
                      type="button"
                      onClick={() => setCustomFields((prev) => prev.filter((x) => x.id !== f.id))}
                      className="workspace-icon-action text-zinc-400 hover:text-rose-500 cursor-pointer"
                      aria-label="Remove custom field"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                  <input
                    value={f.description}
                    onChange={(e) =>
                      setCustomFields((prev) =>
                        prev.map((x) => (x.id === f.id ? { ...x, description: e.target.value } : x))
                      )
                    }
                    placeholder="Description / extraction hint"
                    className="workspace-field w-full px-2 py-1 text-[11px] text-zinc-800 dark:text-zinc-200 focus:border-zinc-400/80 dark:focus:border-white/25"
                  />
                </div>
              ))}
            </div>
          )}

          <button
            type="button"
            onClick={handleExtract}
            disabled={selectedDocIds.length === 0 || loading}
            className="workspace-action workspace-primary w-full py-2.5 px-4 disabled:opacity-40 font-medium inline-flex items-center justify-center gap-2 cursor-pointer"
          >
            {loading ? <Loader2 className="w-4 h-4 animate-spin" /> : <Database className="w-4 h-4" />}
            <span>{loading ? 'Extracting Schema...' : 'Run Extraction'}</span>
          </button>
        </div>

        {/* Editable Results Table */}
        <div className="@min-[860px]:col-span-2 workspace-panel flex flex-col overflow-hidden">
          <div className="px-5 py-3.5 border-b border-slate-200 dark:border-white/10 flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="text-base font-display font-semibold text-zinc-900 dark:text-zinc-100">
                {schemaName}
              </h2>
              <p className="text-[11px] text-zinc-500 tabular-nums">
                {records.length} extracted records · click any cell to edit
              </p>
            </div>

            {records.length > 0 && (
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() => exportExtractionCsv(records, schemaName)}
                  className="workspace-action workspace-secondary inline-flex items-center gap-1 px-2.5 py-1.5 text-zinc-700 dark:text-zinc-300 cursor-pointer whitespace-nowrap"
                >
                  <Download className="w-3 h-3" />
                  <span>CSV</span>
                </button>
                <button
                  type="button"
                  onClick={() => exportExtractionJson(records, schemaName)}
                  className="workspace-action workspace-secondary inline-flex items-center gap-1 px-2.5 py-1.5 text-zinc-700 dark:text-zinc-300 cursor-pointer whitespace-nowrap"
                >
                  <Download className="w-3 h-3" />
                  <span>JSON</span>
                </button>
                <button
                  type="button"
                  onClick={() => exportExtractionXlsx(records, schemaName)}
                  className="workspace-action workspace-secondary inline-flex items-center gap-1 px-2.5 py-1.5 text-zinc-700 dark:text-zinc-300 cursor-pointer whitespace-nowrap"
                >
                  <Download className="w-3 h-3" />
                  <span>XLSX</span>
                </button>
                <button
                  type="button"
                  onClick={handleSendToReport}
                  className="workspace-action workspace-primary inline-flex items-center gap-1 px-3 py-1.5 font-medium cursor-pointer whitespace-nowrap"
                >
                  <FilePlus2 className="w-3 h-3" />
                  <span>Report</span>
                </button>
              </div>
            )}
          </div>

          {errorMsg && (
            <div className="m-4 rounded-lg border border-rose-500/30 bg-rose-500/10 p-3 text-xs text-rose-600 dark:text-rose-400">
              {errorMsg}
            </div>
          )}

          {records.length === 0 && !loading ? (
            <div className="flex-1 min-h-[380px] flex flex-col items-center justify-center text-center p-6">
              <Database className="w-7 h-7 text-zinc-400 mb-3" />
              <p className="text-sm font-medium text-zinc-700 dark:text-zinc-300">
                No extracted records yet
              </p>
              <p className="mt-1 text-xs text-zinc-500 max-w-sm">
                Choose documents and a schema preset on the left to populate an editable, exportable extraction table.
              </p>
            </div>
          ) : loading ? (
            <div className="flex-1 min-h-[380px] flex items-center justify-center gap-2 text-xs text-zinc-500">
              <Loader2 className="w-5 h-5 animate-spin text-zinc-400" />
              <span>Running structured Gemini extraction with Zod validation...</span>
            </div>
          ) : (
            <div className="flex-1 overflow-x-auto">
              {notes && (
                <div className="px-5 py-2.5 bg-slate-50 dark:bg-[#111a2b] border-b border-slate-200 dark:border-white/10 text-xs text-zinc-600 dark:text-zinc-400">
                  {notes}
                </div>
              )}
              <table className="min-w-full divide-y divide-slate-200 dark:divide-white/10 text-xs">
                <thead className="bg-slate-50 dark:bg-[#111a2b] text-zinc-500 dark:text-zinc-400">
                  <tr>
                    <th className="px-3 py-2.5 text-left font-medium">Category</th>
                    <th className="px-3 py-2.5 text-left font-medium">Field</th>
                    <th className="px-3 py-2.5 text-left font-medium">Value (Editable)</th>
                    <th className="px-3 py-2.5 text-left font-medium">Source</th>
                    <th className="px-3 py-2.5 text-right font-medium">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200 dark:divide-white/10">
                  {records.map((rec) => (
                    <tr key={rec.id} className="hover:bg-slate-100 dark:hover:bg-white/[0.04] transition-colors">
                      <td className="px-3 py-2">
                        <input
                          value={rec.category}
                          onChange={(e) => updateCell(rec.id, 'category', e.target.value)}
                          className="workspace-field w-28 bg-transparent px-1.5 py-1 border-transparent focus:border-slate-200 dark:focus:border-white/25 focus:bg-white/50 dark:focus:bg-black/25 text-zinc-600 dark:text-zinc-300"
                        />
                      </td>
                      <td className="px-3 py-2">
                        <input
                          value={rec.field}
                          onChange={(e) => updateCell(rec.id, 'field', e.target.value)}
                          className="workspace-field w-36 bg-transparent px-1.5 py-1 border-transparent focus:border-slate-200 dark:focus:border-white/25 focus:bg-white/50 dark:focus:bg-black/25 font-medium text-zinc-900 dark:text-zinc-100"
                        />
                      </td>
                      <td className="px-3 py-2">
                        <input
                          value={rec.value}
                          onChange={(e) => updateCell(rec.id, 'value', e.target.value)}
                          className="workspace-field w-full min-w-[180px] bg-transparent px-1.5 py-1 border-transparent focus:border-slate-200 dark:focus:border-white/25 focus:bg-white/50 dark:focus:bg-black/25 text-zinc-800 dark:text-zinc-200"
                        />
                      </td>
                      <td className="px-3 py-2 whitespace-nowrap">
                        <button
                          type="button"
                          onClick={() => inspectChunk(rec.chunkId)}
                          className="font-mono text-[11px] text-zinc-700 dark:text-zinc-300 hover:text-zinc-950 dark:hover:text-white underline underline-offset-2 cursor-pointer"
                          title={rec.sourceDocument}
                        >
                          {rec.chunkId}
                        </button>
                      </td>
                      <td className="px-3 py-2 text-right">
                        <button
                          type="button"
                          onClick={() => setRecords((prev) => prev.filter((x) => x.id !== rec.id))}
                          className="workspace-icon-action text-zinc-400 hover:text-rose-500 cursor-pointer"
                          aria-label="Delete row"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
