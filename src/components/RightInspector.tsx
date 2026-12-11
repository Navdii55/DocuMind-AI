import React, { useEffect, useMemo, useState } from 'react';
import { motion, AnimatePresence } from 'motion/react';
import {
  Check,
  Copy,
  FileText,
  Info,
  Layers,
  MessageSquare,
  Quote,
  Search,
  X,
} from 'lucide-react';
import type { CitationReference, DocumentChunk, DocumentRecord } from '../types/documind';
import { dbService } from '../services/db';

interface RightInspectorProps {
  open: boolean;
  onClose: () => void;
  document: DocumentRecord | null;
  activeCitation: CitationReference | null;
  allCitations: CitationReference[];
  onSelectCitation: (citation: CitationReference) => void;
  onAskAboutPassage?: (passage: string, docId: string) => void;
}

export const RightInspector: React.FC<RightInspectorProps> = ({
  open,
  onClose,
  document,
  activeCitation,
  allCitations,
  onSelectCitation,
  onAskAboutPassage,
}) => {
  const [tab, setTab] = useState<'evidence' | 'chunks' | 'preview' | 'metadata'>('evidence');
  const [chunks, setChunks] = useState<DocumentChunk[]>([]);
  const [chunkFilter, setChunkFilter] = useState('');
  const [previewFilter, setPreviewFilter] = useState('');
  const [copiedKey, setCopiedKey] = useState<string | null>(null);

  useEffect(() => {
    if (activeCitation) {
      setTab('evidence');
    } else if (document && allCitations.length === 0) {
      setTab('preview');
    }
  }, [activeCitation, document, allCitations.length]);

  useEffect(() => {
    let active = true;
    if (!document) {
      setChunks([]);
      return;
    }
    dbService.getChunksByDocument(document.id).then((list) => {
      if (active) {
        setChunks(
          [...list].sort((a, b) => a.chunkId.localeCompare(b.chunkId, undefined, { numeric: true }))
        );
      }
    });
    return () => {
      active = false;
    };
  }, [document?.id, document?.chunkCount]);

  const filteredChunks = useMemo(() => {
    const q = chunkFilter.trim().toLowerCase();
    if (!q) return chunks;
    return chunks.filter(
      (c) =>
        c.text.toLowerCase().includes(q) ||
        c.chunkId.toLowerCase().includes(q) ||
        (c.sectionHeading?.toLowerCase().includes(q) ?? false)
    );
  }, [chunks, chunkFilter]);

  const previewLines = useMemo(() => {
    const text = document?.extractedFullText || '';
    if (!previewFilter.trim()) return text;
    const q = previewFilter.trim().toLowerCase();
    return text
      .split('\n')
      .filter((line) => line.toLowerCase().includes(q))
      .join('\n');
  }, [document?.extractedFullText, previewFilter]);

  const handleCopy = (key: string, text: string) => {
    navigator.clipboard.writeText(text);
    setCopiedKey(key);
    setTimeout(() => setCopiedKey(null), 1500);
  };

  const formatBytes = (bytes: number) => {
    if (bytes < 1024) return `${bytes} B`;
    if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
    return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
  };

  const tabs: Array<{ id: typeof tab; label: string; icon: React.ComponentType<{ className?: string }> }> = [
    { id: 'evidence', label: 'Citations', icon: Quote },
    { id: 'chunks', label: 'Chunks', icon: Layers },
    { id: 'preview', label: 'Preview', icon: FileText },
    { id: 'metadata', label: 'Metadata', icon: Info },
  ];

  return (
    <AnimatePresence>
      {open && (
        <motion.aside
          initial={{ opacity: 0, x: 12 }}
          animate={{ opacity: 1, x: 0 }}
          exit={{ opacity: 0, x: 20 }}
          transition={{ duration: 0.16, ease: 'easeOut' }}
          className="w-full sm:w-[380px] border-l border-slate-200 dark:border-white/10 bg-white dark:bg-[#111a2b] flex flex-col h-full shrink-0"
        >
          <div className="h-12 px-4 border-b border-slate-200 dark:border-white/10 flex items-center justify-between gap-2 shrink-0">
            <span className="text-xs font-medium text-zinc-900 dark:text-zinc-100 truncate">
              {document ? document.name : 'Inspector'}
            </span>
            <button
              type="button"
              onClick={onClose}
              className="workspace-icon-action text-zinc-400 hover:text-zinc-900 dark:hover:text-zinc-100 cursor-pointer transition-colors"
              aria-label="Close inspector"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          {/* Segmented tabs */}
          <div className="px-2.5 py-2 border-b border-slate-200 dark:border-white/10 grid grid-cols-4 gap-1 bg-slate-50 dark:bg-[#0d192d] shrink-0">
            {tabs.map((t) => {
              const Icon = t.icon;
              const isActive = tab === t.id;
              return (
                <button
                  key={t.id}
                  type="button"
                  onClick={() => setTab(t.id)}
                  aria-pressed={isActive}
                  className={`relative flex items-center justify-center gap-1 px-2 py-1.5 rounded-lg text-[11px] font-medium transition-colors cursor-pointer whitespace-nowrap ${
                    isActive
                      ? 'text-zinc-950 dark:text-zinc-50'
                      : 'text-zinc-500 hover:text-zinc-900 dark:hover:text-zinc-200'
                  }`}
                >
                  {isActive && (
                    <motion.span
                      layoutId="inspector-active-tab"
                      transition={{ duration: 0.16, ease: 'easeOut' }}
                      aria-hidden="true"
                      className="workspace-segment-indicator"
                    />
                  )}
                  <Icon className="relative z-10 w-3 h-3 shrink-0" />
                  <span className="relative z-10">{t.label}</span>
                </button>
              );
            })}
          </div>

          <div className="flex-1 overflow-y-auto p-4 text-xs">
            {tab === 'evidence' && (
              <div className="space-y-4">
                {activeCitation ? (
                  <div className="workspace-panel p-3.5 space-y-2.5">
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-medium text-zinc-900 dark:text-zinc-100 truncate">
                        {activeCitation.documentName}
                      </span>
                      <span className="font-mono text-[11px] text-zinc-500 shrink-0">
                        {activeCitation.chunkId}
                      </span>
                    </div>
                    <div className="text-[11px] text-zinc-500 dark:text-zinc-400">
                      {[
                        activeCitation.pageNumber ? `Page ${activeCitation.pageNumber}` : null,
                        activeCitation.sectionHeading ? activeCitation.sectionHeading : null,
                        activeCitation.sheetName ? `Sheet: ${activeCitation.sheetName}` : null,
                        activeCitation.rowReference ? activeCitation.rowReference : null,
                      ]
                        .filter(Boolean)
                        .join(' · ') || 'Document Excerpt'}
                    </div>
                    <p className="text-zinc-700 dark:text-zinc-200 leading-relaxed whitespace-pre-wrap pt-2 border-t border-slate-200 dark:border-white/10">
                      {activeCitation.excerpt}
                    </p>
                    <div className="pt-2 flex items-center justify-between gap-2 border-t border-slate-200 dark:border-white/10">
                      <button
                        type="button"
                        onClick={() => handleCopy('active-cit', activeCitation.excerpt)}
                        className="inline-flex items-center gap-1 text-[11px] text-zinc-500 hover:text-zinc-900 dark:hover:text-zinc-100 cursor-pointer"
                      >
                        {copiedKey === 'active-cit' ? (
                          <Check className="w-3 h-3 text-emerald-500" />
                        ) : (
                          <Copy className="w-3 h-3" />
                        )}
                        <span>{copiedKey === 'active-cit' ? 'Copied' : 'Copy excerpt'}</span>
                      </button>
                      {onAskAboutPassage && (
                        <button
                          type="button"
                          onClick={() => onAskAboutPassage(activeCitation.excerpt, activeCitation.documentId)}
                          className="inline-flex items-center gap-1 text-[11px] text-zinc-900 dark:text-zinc-100 hover:underline cursor-pointer"
                        >
                          <MessageSquare className="w-3 h-3" />
                          <span>Ask AI follow-up</span>
                        </button>
                      )}
                    </div>
                  </div>
                ) : (
                  <div className="py-8 text-center text-zinc-500">
                    Click any citation in an AI answer or search result to inspect the exact source passage.
                  </div>
                )}

                {allCitations.length > 0 && (
                  <div className="space-y-2 pt-2">
                    <div className="text-[11px] font-medium text-zinc-500">
                      Supporting Passages ({allCitations.length})
                    </div>
                    <div className="divide-y divide-slate-200 dark:divide-white/10">
                      {allCitations.map((cit) => {
                        const isCurrent = activeCitation?.chunkId === cit.chunkId;
                        return (
                          <button
                            key={cit.chunkId}
                            type="button"
                            onClick={() => onSelectCitation(cit)}
                            className={`w-full text-left py-2.5 px-2.5 rounded-lg transition-colors cursor-pointer ${
                              isCurrent
                                ? 'bg-white dark:bg-white/[0.1] border border-slate-200 dark:border-white/10'
                                : 'hover:bg-slate-100 dark:hover:bg-[#1a2740]'
                            }`}
                          >
                            <div className="flex items-center justify-between gap-2">
                              <span className="font-medium text-zinc-800 dark:text-zinc-200 truncate">
                                {cit.documentName}
                              </span>
                              <span className="font-mono text-[10px] text-zinc-400 shrink-0">{cit.chunkId}</span>
                            </div>
                            <p className="mt-1 text-zinc-500 dark:text-zinc-400 line-clamp-2">{cit.excerpt}</p>
                          </button>
                        );
                      })}
                    </div>
                  </div>
                )}
              </div>
            )}

            {tab === 'chunks' && (
              <div className="space-y-3">
                {!document ? (
                  <div className="py-12 text-center text-zinc-500">
                    Select a document to explore its indexed vector chunks.
                  </div>
                ) : (
                  <>
                    <div className="relative">
                      <Search className="w-3.5 h-3.5 text-zinc-400 absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                      <input
                        type="search"
                        value={chunkFilter}
                        onChange={(e) => setChunkFilter(e.target.value)}
                        placeholder={`Filter ${chunks.length} chunks...`}
                        className="workspace-field w-full pl-8 pr-3 py-1.5 text-zinc-900 dark:text-zinc-100 placeholder:text-zinc-400 focus:border-zinc-400/80 dark:focus:border-white/25"
                      />
                    </div>

                    {filteredChunks.length === 0 ? (
                      <div className="py-8 text-center text-zinc-500">
                        {chunks.length === 0 ? 'No chunks indexed for this document.' : 'No chunks match your filter.'}
                      </div>
                    ) : (
                      <div className="divide-y divide-slate-200 dark:divide-white/[0.07]">
                        {filteredChunks.map((chunk, idx) => (
                          <div key={chunk.chunkId} className="py-3 space-y-1.5">
                            <div className="flex items-center justify-between gap-2 text-[11px]">
                              <span className="font-mono text-zinc-700 dark:text-zinc-300">
                                #{idx + 1} · {chunk.chunkId}
                              </span>
                              <span className="font-mono text-zinc-400 tabular-nums">
                                {chunk.text.length} chars · {chunk.embedding.length}d
                              </span>
                            </div>
                            {(chunk.pageNumber || chunk.sectionHeading || chunk.sheetName) && (
                              <div className="text-[11px] text-zinc-500 truncate">
                                {[
                                  chunk.pageNumber ? `Page ${chunk.pageNumber}` : null,
                                  chunk.sectionHeading || null,
                                  chunk.sheetName ? `Sheet ${chunk.sheetName}` : null,
                                ]
                                  .filter(Boolean)
                                  .join(' · ')}
                              </div>
                            )}
                            <p className="text-zinc-700 dark:text-zinc-300 leading-relaxed whitespace-pre-wrap line-clamp-5">
                              {chunk.text}
                            </p>
                            <div className="flex items-center justify-between pt-1">
                              <button
                                type="button"
                                onClick={() => handleCopy(chunk.chunkId, chunk.text)}
                                className="inline-flex items-center gap-1 text-[11px] text-zinc-500 hover:text-zinc-900 dark:hover:text-zinc-200 cursor-pointer"
                              >
                                {copiedKey === chunk.chunkId ? (
                                  <Check className="w-3 h-3 text-emerald-500" />
                                ) : (
                                  <Copy className="w-3 h-3" />
                                )}
                                <span>{copiedKey === chunk.chunkId ? 'Copied' : 'Copy'}</span>
                              </button>
                              {onAskAboutPassage && (
                                <button
                                  type="button"
                                  onClick={() => onAskAboutPassage(chunk.text, chunk.documentId)}
                                  className="inline-flex items-center gap-1 text-[11px] text-zinc-800 dark:text-zinc-200 hover:underline cursor-pointer"
                                >
                                  <MessageSquare className="w-3 h-3" />
                                  <span>Ask AI</span>
                                </button>
                              )}
                            </div>
                          </div>
                        ))}
                      </div>
                    )}
                  </>
                )}
              </div>
            )}

            {tab === 'preview' && (
              <div>
                {!document ? (
                  <div className="py-12 text-center text-zinc-500">
                    Select a document or click a citation to preview its contents.
                  </div>
                ) : (
                  <div className="space-y-4">
                    {document.previewDataUrl && (
                      <div className="rounded-lg overflow-hidden border border-slate-200 dark:border-white/10 bg-slate-50 dark:bg-[#0d192d] ">
                        <img
                          src={document.previewDataUrl}
                          alt={`Preview of ${document.name}`}
                          referrerPolicy="no-referrer"
                          className="w-full h-auto max-h-64 object-contain"
                        />
                      </div>
                    )}

                    {document.sheetPreviews && document.sheetPreviews.length > 0 && (
                      <div className="space-y-3">
                        {document.sheetPreviews.slice(0, 2).map((sheet) => (
                          <div key={sheet.sheetName} className="space-y-1.5">
                            <div className="font-medium text-zinc-700 dark:text-zinc-300">
                              Sheet: {sheet.sheetName}
                            </div>
                            <div className="overflow-x-auto rounded-lg border border-slate-200 dark:border-white/10 bg-slate-50 dark:bg-[#111a2b] ">
                              <table className="min-w-full text-[11px] divide-y divide-slate-200 dark:divide-white/[0.07]">
                                <thead className="bg-white dark:bg-[#111a2b]">
                                  <tr>
                                    {sheet.headers.map((h, i) => (
                                      <th key={i} className="px-2 py-1.5 text-left font-medium whitespace-nowrap">
                                        {h || `Col ${i + 1}`}
                                      </th>
                                    ))}
                                  </tr>
                                </thead>
                                <tbody className="divide-y divide-white/40 dark:divide-white/[0.05]">
                                  {sheet.rows.slice(0, 12).map((row, rIdx) => (
                                    <tr key={rIdx}>
                                      {row.map((cell, cIdx) => (
                                        <td key={cIdx} className="px-2 py-1 whitespace-nowrap text-zinc-600 dark:text-zinc-300">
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

                    <div className="relative">
                      <Search className="w-3.5 h-3.5 text-zinc-400 absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                      <input
                        type="search"
                        value={previewFilter}
                        onChange={(e) => setPreviewFilter(e.target.value)}
                        placeholder="Filter lines inside preview..."
                        className="workspace-field w-full pl-8 pr-3 py-1.5 text-zinc-900 dark:text-zinc-100 placeholder:text-zinc-400 focus:border-zinc-400/80 dark:focus:border-white/25"
                      />
                    </div>

                    <div className="rounded-lg border border-slate-200 dark:border-white/10 p-3 bg-white dark:bg-[#0d192d] max-h-[480px] overflow-y-auto">
                      <pre className="whitespace-pre-wrap font-sans text-xs text-zinc-700 dark:text-zinc-300 leading-relaxed">
                        {previewLines || 'No matching text in document preview.'}
                      </pre>
                    </div>
                  </div>
                )}
              </div>
            )}

            {tab === 'metadata' && (
              <div>
                {!document ? (
                  <div className="py-12 text-center text-zinc-500">No document selected.</div>
                ) : (
                  <dl className="divide-y divide-slate-200 dark:divide-white/10">
                    {[
                      ['Document ID', document.id],
                      ['Status', document.status],
                      ['File Type', document.fileType.toUpperCase()],
                      ['Category', document.category],
                      ['Size', formatBytes(document.sizeBytes)],
                      ['Pages', document.pageCount ?? 'N/A'],
                      ['Indexed Chunks', String(document.chunkCount)],
                      ['Processing Time', document.processingTimeMs ? `${document.processingTimeMs} ms` : 'N/A'],
                      ['OCR Applied', document.ocrApplied ? 'Yes (Tesseract)' : 'No'],
                      ['SHA-256 Prefix', document.sha256.slice(0, 16)],
                      ['Added', new Date(document.createdAt).toLocaleString()],
                    ].map(([label, val]) => (
                      <div key={String(label)} className="py-2.5 flex items-center justify-between gap-4">
                        <dt className="text-zinc-500">{label}</dt>
                        <dd className="font-mono text-zinc-900 dark:text-zinc-100 text-right truncate max-w-[190px] tabular-nums">
                          {val}
                        </dd>
                      </div>
                    ))}
                  </dl>
                )}
              </div>
            )}
          </div>
        </motion.aside>
      )}
    </AnimatePresence>
  );
};
