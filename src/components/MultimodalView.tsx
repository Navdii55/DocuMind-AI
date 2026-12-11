import React, { useState, useRef } from 'react';
import { Eye, Image as ImageIcon, Loader2, Upload } from 'lucide-react';
import type {
  AnalyticsEvent,
  AppSettings,
  DocumentRecord,
  MultimodalResult,
} from '../types/documind';
import { apiClient } from '../services/api';

interface MultimodalViewProps {
  workspaceId: string;
  documents: DocumentRecord[];
  settings: AppSettings;
  onLogAnalytics: (evt: AnalyticsEvent) => Promise<void>;
}

export const MultimodalView: React.FC<MultimodalViewProps> = ({
  workspaceId,
  documents,
  settings,
  onLogAnalytics,
}) => {
  const visualDocs = documents.filter((d) => Boolean(d.previewDataUrl));
  const [selectedDocId, setSelectedDocId] = useState<string>('');
  const [uploadedPreview, setUploadedPreview] = useState<{
    name: string;
    mimeType: 'image/png' | 'image/jpeg' | 'image/webp';
    dataUrl: string;
  } | null>(null);
  const [prompt, setPrompt] = useState(
    'Analyze this visual document. Extract all literal text, identify chart axes/metrics or diagram components, and summarize the key takeaway.'
  );
  const [loading, setLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [result, setResult] = useState<MultimodalResult | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);

  const selectedDoc = visualDocs.find((d) => d.id === selectedDocId);
  const activeDataUrl = uploadedPreview?.dataUrl ?? selectedDoc?.previewDataUrl ?? null;
  const activeName = uploadedPreview?.name ?? selectedDoc?.name ?? 'Visual Document';

  const handleFilePick = (file: File) => {
    const mime =
      file.type === 'image/png' || file.type === 'image/webp' ? file.type : 'image/jpeg';
    const reader = new FileReader();
    reader.onload = () => {
      setUploadedPreview({
        name: file.name,
        mimeType: mime,
        dataUrl: String(reader.result),
      });
      setSelectedDocId('');
      setResult(null);
    };
    reader.readAsDataURL(file);
  };

  const handleAnalyze = async () => {
    if (!activeDataUrl || !prompt.trim() || loading) return;
    setLoading(true);
    setErrorMsg(null);
    const start = performance.now();

    try {
      const [header, base64] = activeDataUrl.split(',');
      const mimeMatch = header.match(/data:([^;]+);/);
      const detectedMime = mimeMatch?.[1];
      const mimeType: 'image/png' | 'image/jpeg' | 'image/webp' =
        detectedMime === 'image/png' || detectedMime === 'image/webp' ? detectedMime : 'image/jpeg';

      const res = await apiClient.analyzeMultimodal({
        model: settings.model,
        mimeType,
        imageBase64: base64,
        prompt: prompt.trim(),
        documentName: activeName,
      });

      setResult(res);

      await onLogAnalytics({
        id: `evt-${crypto.randomUUID()}`,
        workspaceId,
        type: 'multimodal',
        latencyMs: Math.round(performance.now() - start),
        success: true,
        detail: activeName,
        createdAt: Date.now(),
      });
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Multimodal analysis failed.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="workspace-page space-y-6">
      <header className="workspace-heading">
        <h1>
          Multimodal Document Intelligence
        </h1>
        <p className="mt-2 text-sm leading-5">
          Analyze charts, graphs, diagrams, tables, and scanned pages with Gemini Vision — separating literal extracted
          text from AI visual interpretation.
        </p>
      </header>

      <div className="grid grid-cols-1 @min-[860px]:grid-cols-2 gap-6 items-start">
        {/* Left: Visual Source & Prompt */}
        <div className="workspace-panel p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <select
              value={selectedDocId}
              onChange={(e) => {
                setSelectedDocId(e.target.value);
                setUploadedPreview(null);
                setResult(null);
              }}
              className="workspace-field flex-1 min-w-[180px] px-3 py-2 text-zinc-900 dark:text-zinc-100 focus:border-zinc-400/80 dark:focus:border-white/25"
            >
              <option value="" className="bg-white dark:bg-zinc-900">
                Select workspace image or PDF page 1...
              </option>
              {visualDocs.map((d) => (
                <option key={d.id} value={d.id} className="bg-white dark:bg-zinc-900">
                  {d.name} ({d.fileType.toUpperCase()})
                </option>
              ))}
            </select>

            <input
              ref={fileRef}
              type="file"
              accept="image/png,image/jpeg,image/webp"
              className="hidden"
              onChange={(e) => {
                const file = e.target.files?.[0];
                if (file) handleFilePick(file);
              }}
            />
            <button
              type="button"
              onClick={() => fileRef.current?.click()}
              className="workspace-action workspace-secondary inline-flex items-center gap-1.5 px-3 py-2 font-medium text-zinc-700 dark:text-zinc-200 cursor-pointer whitespace-nowrap"
            >
              <Upload className="w-3.5 h-3.5" />
              <span>Upload Image</span>
            </button>
          </div>

          <div className="rounded-lg border border-slate-200 dark:border-white/10 bg-slate-50 dark:bg-[#0d192d] min-h-[260px] flex items-center justify-center overflow-hidden p-3">
            {activeDataUrl ? (
              <img
                src={activeDataUrl}
                alt={activeName}
                referrerPolicy="no-referrer"
                className="max-h-80 w-auto object-contain rounded-lg"
              />
            ) : (
              <div className="text-center text-xs text-zinc-500 dark:text-zinc-400 space-y-2">
                <ImageIcon className="w-7 h-7 mx-auto text-zinc-400" />
                <p>Select an image/PDF preview from your workspace or upload a chart/scan.</p>
              </div>
            )}
          </div>

          <div className="space-y-2">
            <label className="text-xs font-medium text-zinc-700 dark:text-zinc-300 block">
              Visual Analysis Question
            </label>
            <textarea
              rows={3}
              value={prompt}
              onChange={(e) => setPrompt(e.target.value)}
              className="workspace-field w-full px-3 py-2 text-zinc-900 dark:text-zinc-100 placeholder:text-zinc-400 focus:border-zinc-400/80 dark:focus:border-white/25"
            />
          </div>

          <button
            type="button"
            onClick={handleAnalyze}
            disabled={!activeDataUrl || loading}
            className="workspace-action workspace-primary w-full py-2.5 px-4 disabled:opacity-40 font-medium inline-flex items-center justify-center gap-2 cursor-pointer"
          >
            {loading ? <Loader2 className="w-4 h-4 animate-spin" /> : <Eye className="w-4 h-4" />}
            <span>{loading ? 'Analyzing Visual Content...' : 'Analyze with Gemini Vision'}</span>
          </button>
        </div>

        {/* Right: Structured Output separating Extracted Text vs AI Interpretation */}
        <div className="workspace-panel p-5 space-y-5">
          {errorMsg && (
            <div className="rounded-lg border border-rose-500/30 bg-rose-500/10 p-3 text-xs text-rose-600 dark:text-rose-400">
              {errorMsg}
            </div>
          )}

          {!result && !loading ? (
            <div className="h-full min-h-[360px] flex flex-col items-center justify-center text-center text-xs text-zinc-500 dark:text-zinc-400">
              <Eye className="w-7 h-7 text-zinc-400 mb-2" />
              <p className="font-medium text-zinc-700 dark:text-zinc-300">Visual Analysis Output</p>
              <p className="mt-1 max-w-xs">
                Results strictly distinguish literal OCR/text found on the image from AI-generated interpretation.
              </p>
            </div>
          ) : loading ? (
            <div className="h-full min-h-[360px] flex items-center justify-center gap-2 text-xs text-zinc-500 dark:text-zinc-400">
              <Loader2 className="w-5 h-5 animate-spin text-zinc-400" />
              <span>Inspecting image pixels and structure...</span>
            </div>
          ) : result ? (
            <div className="space-y-5 text-xs">
              <div className="flex items-center justify-between border-b border-slate-200 dark:border-white/10 pb-2.5">
                <span className="font-medium text-zinc-900 dark:text-zinc-100">
                  Detected Visual Type: {result.contentType}
                </span>
              </div>

              <div className="space-y-1.5">
                <div className="font-medium text-zinc-900 dark:text-zinc-100">Direct Answer</div>
                <p className="text-zinc-700 dark:text-zinc-300 leading-relaxed">{result.answer}</p>
              </div>

              <div className="space-y-1.5 rounded-lg border border-slate-200 dark:border-white/10 bg-slate-50 dark:bg-[#0d192d] p-3.5">
                <div className="font-medium text-zinc-900 dark:text-zinc-100">
                  Literal Extracted Text (Verbatim)
                </div>
                <pre className="whitespace-pre-wrap font-mono text-[11px] text-zinc-600 dark:text-zinc-300 leading-relaxed">
                  {result.extractedText || 'No literal text detected in image.'}
                </pre>
              </div>

              <div className="space-y-1.5 rounded-lg border border-slate-200 dark:border-white/10 bg-slate-50 dark:bg-[#0d192d] p-3.5">
                <div className="font-medium text-zinc-900 dark:text-zinc-100">
                  AI Visual Interpretation
                </div>
                <p className="text-zinc-600 dark:text-zinc-300 leading-relaxed">{result.visualInterpretation}</p>
              </div>

              {result.structuredTables.length > 0 && (
                <div className="space-y-3">
                  <div className="font-medium text-zinc-900 dark:text-zinc-100">Extracted Visual Tables</div>
                  {result.structuredTables.map((tbl, idx) => (
                    <div key={idx} className="space-y-1.5">
                      <div className="font-medium text-zinc-600 dark:text-zinc-300">{tbl.caption}</div>
                      <div className="overflow-x-auto rounded-lg border border-slate-200 dark:border-white/10 bg-slate-50 dark:bg-[#0d192d]">
                        <table className="min-w-full divide-y divide-slate-200 dark:divide-white/10 text-[11px]">
                          <thead className="bg-slate-50 dark:bg-[#111a2b] text-zinc-500 dark:text-zinc-400">
                            <tr>
                              {tbl.headers.map((h, i) => (
                                <th key={i} className="px-2.5 py-1.5 text-left font-medium">
                                  {h}
                                </th>
                              ))}
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-slate-200 dark:divide-white/10">
                            {tbl.rows.map((row, rIdx) => (
                              <tr key={rIdx} className="hover:bg-slate-100 dark:hover:bg-white/[0.04]">
                                {row.map((cell, cIdx) => (
                                  <td key={cIdx} className="px-2.5 py-1.5 text-zinc-700 dark:text-zinc-300">
                                    {cell}
                                  </td>
                                ))}
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          ) : null}
        </div>
      </div>
    </div>
  );
};
