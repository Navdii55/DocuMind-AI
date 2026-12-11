import React, { useState } from 'react';
import { AlertTriangle, Loader2, RefreshCw, Trash2 } from 'lucide-react';
import type { AppSettings } from '../types/documind';

interface SettingsViewProps {
  settings: AppSettings;
  documentCount: number;
  onUpdateSettings: (next: AppSettings) => Promise<void>;
  onReindexAll: () => Promise<void>;
  onClearAllData: () => Promise<void>;
  geminiConfigured: boolean;
}

export const SettingsView: React.FC<SettingsViewProps> = ({
  settings,
  documentCount,
  onUpdateSettings,
  onReindexAll,
  onClearAllData,
  geminiConfigured,
}) => {
  const [reindexing, setReindexing] = useState(false);
  const [confirmClear, setConfirmClear] = useState(false);

  const updateChunkSetting = (patch: Partial<AppSettings>) => {
    void onUpdateSettings({
      ...settings,
      ...patch,
      needsReindex: documentCount > 0 ? true : settings.needsReindex,
    });
  };

  const handleReindex = async () => {
    setReindexing(true);
    try {
      await onReindexAll();
    } finally {
      setReindexing(false);
    }
  };

  return (
    <div className="workspace-page space-y-6">
      <header className="workspace-heading">
        <h1>
          Workspace &amp; Engine Settings
        </h1>
        <p className="mt-2 text-sm leading-5">
          Configure appearance, Gemini model selection, chunking geometry, RAG retrieval parameters, and local storage.
        </p>
      </header>

      {settings.needsReindex && documentCount > 0 && (
        <div className="rounded-lg border border-amber-500/35 bg-amber-500/12 p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3 shadow-xs">
          <div className="flex items-start gap-2.5 text-xs text-amber-800 dark:text-amber-300">
            <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
            <div>
              <div className="font-medium">Reindexing Recommended</div>
              <p className="mt-0.5">
                Chunk size or overlap changed. Reindex your {documentCount} workspace documents so vector chunks reflect
                the new settings.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={handleReindex}
            disabled={reindexing}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-amber-600/90 hover:bg-amber-600 text-white text-xs font-medium cursor-pointer shrink-0 whitespace-nowrap shadow-xs transition-colors"
          >
            {reindexing ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <RefreshCw className="w-3.5 h-3.5" />}
            <span>{reindexing ? 'Reindexing...' : 'Reindex Documents'}</span>
          </button>
        </div>
      )}

      {/* Appearance & Model */}
      <div className="workspace-panel p-5 space-y-5">
        <h2 className="text-base font-display font-semibold text-zinc-900 dark:text-zinc-100">
          Appearance &amp; AI Model
        </h2>

        <div className="grid grid-cols-1 @min-[480px]:grid-cols-2 gap-4 text-xs">
          <div className="space-y-1.5">
            <label className="font-medium text-zinc-700 dark:text-zinc-300 block">Theme Mode</label>
            <select
              value={settings.theme}
              onChange={(e) => onUpdateSettings({ ...settings, theme: e.target.value as 'dark' | 'light' })}
              className="workspace-field w-full px-3 py-2 text-zinc-900 dark:text-zinc-100 focus:border-zinc-400/80 dark:focus:border-white/25"
            >
              <option value="dark" className="bg-white dark:bg-zinc-900">
                Dark
              </option>
              <option value="light" className="bg-white dark:bg-zinc-900">
                Light
              </option>
            </select>
          </div>

          <div className="space-y-1.5">
            <label className="font-medium text-zinc-700 dark:text-zinc-300 block">
              Gemini Generation Model
            </label>
            <select
              value={settings.model}
              onChange={(e) =>
                onUpdateSettings({
                  ...settings,
                  model: e.target.value as AppSettings['model'],
                })
              }
              className="workspace-field w-full px-3 py-2 text-zinc-900 dark:text-zinc-100 focus:border-zinc-400/80 dark:focus:border-white/25"
            >
              <option value="gemini-4-hydrogen" className="bg-white dark:bg-zinc-900">
                Gemini 4 Flash (Balanced Intelligence &amp; Speed)
              </option>
              <option value="gemini-3.5-flash-lite" className="bg-white dark:bg-zinc-900">
                Gemini Flash Lite (Ultra-Low Latency)
              </option>
            </select>
            <p className="text-[11px] text-zinc-500 dark:text-zinc-400">
              Embeddings use <span className="font-mono">gemini-embedding-2</span>. Server API key:{' '}
              {geminiConfigured ? 'Configured' : 'Not configured in Secrets'}.
            </p>
          </div>
        </div>
      </div>

      {/* Chunking & Retrieval */}
      <div className="workspace-panel p-5 space-y-5">
        <h2 className="text-base font-display font-semibold text-zinc-900 dark:text-zinc-100">
          Chunking &amp; Retrieval Pipeline
        </h2>

        <div className="grid grid-cols-1 @min-[480px]:grid-cols-3 gap-4 text-xs">
          <div className="space-y-1.5">
            <label className="font-medium text-zinc-700 dark:text-zinc-300 block">
              Chunk Size (chars): <span className="font-mono tabular-nums">{settings.chunkSize}</span>
            </label>
            <input
              type="range"
              min={400}
              max={2000}
              step={100}
              value={settings.chunkSize}
              onChange={(e) => updateChunkSetting({ chunkSize: Number(e.target.value) })}
              className="w-full accent-zinc-900 dark:accent-zinc-100"
            />
            <span className="text-[11px] text-zinc-500 dark:text-zinc-400 block">Requires reindexing existing documents</span>
          </div>

          <div className="space-y-1.5">
            <label className="font-medium text-zinc-700 dark:text-zinc-300 block">
              Chunk Overlap (chars): <span className="font-mono tabular-nums">{settings.chunkOverlap}</span>
            </label>
            <input
              type="range"
              min={0}
              max={450}
              step={30}
              value={settings.chunkOverlap}
              onChange={(e) => updateChunkSetting({ chunkOverlap: Number(e.target.value) })}
              className="w-full accent-zinc-900 dark:accent-zinc-100"
            />
            <span className="text-[11px] text-zinc-500 dark:text-zinc-400 block">Requires reindexing existing documents</span>
          </div>

          <div className="space-y-1.5">
            <label className="font-medium text-zinc-700 dark:text-zinc-300 block">
              Retrieval Top-K: <span className="font-mono tabular-nums">{settings.topK}</span>
            </label>
            <input
              type="range"
              min={2}
              max={15}
              step={1}
              value={settings.topK}
              onChange={(e) => onUpdateSettings({ ...settings, topK: Number(e.target.value) })}
              className="w-full accent-zinc-900 dark:accent-zinc-100"
            />
            <span className="text-[11px] text-zinc-500 dark:text-zinc-400 block">Takes effect immediately on next query</span>
          </div>
        </div>

        <div className="space-y-3 pt-3 border-t border-slate-200 dark:border-white/10 text-xs">
          <label className="flex items-center justify-between gap-4 cursor-pointer">
            <div>
              <div className="font-medium text-zinc-800 dark:text-zinc-200">Hybrid Retrieval (Vector + BM25)</div>
              <div className="text-[11px] text-zinc-500 dark:text-zinc-400">
                Combines cosine vector similarity with exact keyword ranking via Reciprocal Rank Fusion
              </div>
            </div>
            <input
              type="checkbox"
              checked={settings.hybridRetrieval}
              onChange={(e) => onUpdateSettings({ ...settings, hybridRetrieval: e.target.checked })}
              className="rounded border-zinc-300 dark:border-zinc-700 accent-zinc-900 dark:accent-zinc-100 h-4 w-4"
            />
          </label>

          <label className="flex items-center justify-between gap-4 cursor-pointer">
            <div>
              <div className="font-medium text-zinc-800 dark:text-zinc-200">Automatic Scanned Document OCR</div>
              <div className="text-[11px] text-zinc-500 dark:text-zinc-400">
                Run Tesseract.js OCR on uploaded PNG/JPG files and image-based PDF pages
              </div>
            </div>
            <input
              type="checkbox"
              checked={settings.ocrEnabled}
              onChange={(e) => onUpdateSettings({ ...settings, ocrEnabled: e.target.checked })}
              className="rounded border-zinc-300 dark:border-zinc-700 accent-zinc-900 dark:accent-zinc-100 h-4 w-4"
            />
          </label>

          <label className="flex items-center justify-between gap-4 cursor-pointer">
            <div>
              <div className="font-medium text-zinc-800 dark:text-zinc-200">Persist Conversation History</div>
              <div className="text-[11px] text-zinc-500 dark:text-zinc-400">
                Store AI Assistant conversations in local browser IndexedDB across reloads
              </div>
            </div>
            <input
              type="checkbox"
              checked={settings.saveHistory}
              onChange={(e) => onUpdateSettings({ ...settings, saveHistory: e.target.checked })}
              className="rounded border-zinc-300 dark:border-zinc-700 accent-zinc-900 dark:accent-zinc-100 h-4 w-4"
            />
          </label>
        </div>
      </div>

      {/* Data Privacy & Management */}
      <div className="workspace-panel p-5 space-y-4 text-xs">
        <h2 className="text-base font-display font-semibold text-zinc-900 dark:text-zinc-100">
          Data Privacy &amp; Local Storage
        </h2>
        <p className="text-zinc-600 dark:text-zinc-400 leading-relaxed">
          Documents, embeddings, conversations, and reports are stored locally in your browser&apos;s IndexedDB. When
          you trigger indexing, Q&amp;A, summarization, comparison, extraction, or vision analysis, relevant text or
          image excerpts are transmitted over HTTPS through this server to the Google Gemini API.
        </p>

        <div className="flex flex-wrap items-center gap-3 pt-2">
          {documentCount > 0 && (
            <button
              type="button"
              onClick={handleReindex}
              disabled={reindexing}
              className="workspace-action workspace-secondary inline-flex items-center gap-1.5 px-3.5 py-2 text-zinc-700 dark:text-zinc-200 font-medium cursor-pointer whitespace-nowrap"
            >
              {reindexing ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <RefreshCw className="w-3.5 h-3.5" />}
              <span>Reindex All Workspace Documents</span>
            </button>
          )}

          {!confirmClear ? (
            <button
              type="button"
              onClick={() => setConfirmClear(true)}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg border border-rose-500/30 bg-rose-500/[0.06] hover:bg-rose-500/15 text-rose-600 dark:text-rose-400 font-medium cursor-pointer whitespace-nowrap transition-colors"
            >
              <Trash2 className="w-3.5 h-3.5" />
              <span>Delete All Local Data</span>
            </button>
          ) : (
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-rose-600 dark:text-rose-400 font-medium">Confirm deleting all workspaces, docs, and chats?</span>
              <button
                type="button"
                onClick={async () => {
                  await onClearAllData();
                  setConfirmClear(false);
                }}
                className="px-3 py-1.5 rounded-lg bg-rose-600 hover:bg-rose-500 text-white font-medium cursor-pointer whitespace-nowrap transition-colors"
              >
                Yes, Delete Everything
              </button>
              <button
                type="button"
                onClick={() => setConfirmClear(false)}
                className="px-3 py-1.5 rounded-lg border border-slate-200 dark:border-white/10 bg-white hover:bg-slate-100 dark:bg-[#111a2b] dark:hover:bg-[#1a2740] text-zinc-700 dark:text-zinc-200 cursor-pointer whitespace-nowrap transition-colors"
              >
                Cancel
              </button>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
