import React, { useMemo, useRef, useState } from 'react';
import { motion, AnimatePresence } from 'motion/react';
import {
  Check,
  Eye,
  FileWarning,
  MessageSquare,
  Pencil,
  RefreshCw,
  Search,
  Trash2,
  UploadCloud,
  X,
} from 'lucide-react';
import type { DocumentCategory, DocumentRecord } from '../types/documind';

interface DocumentsViewProps {
  documents: DocumentRecord[];
  onUploadFiles: (files: FileList | File[], category: DocumentCategory) => void;
  onRenameDocument: (docId: string, newName: string) => void;
  onChangeCategory: (docId: string, category: DocumentCategory) => void;
  onDeleteDocument: (docId: string) => void;
  onPreviewDocument: (doc: DocumentRecord) => void;
  onReindexSingle: (doc: DocumentRecord) => void;
  onReindexBatch: (docs: DocumentRecord[]) => void;
  onAskDocuments: (docIds: string[]) => void;
}

const CATEGORIES: DocumentCategory[] = [
  'General',
  'Financial',
  'Legal',
  'Research',
  'Technical',
  'Operations',
  'Visual / Scan',
];

const FORMAT_GROUPS = [
  { id: 'ALL', label: 'All' },
  { id: 'pdf', label: 'PDF' },
  { id: 'docx', label: 'DOCX' },
  { id: 'sheets', label: 'Spreadsheets' },
  { id: 'text', label: 'Text / MD' },
  { id: 'images', label: 'Images' },
] as const;

const PIPELINE_STEPS = ['Processing', 'Chunking', 'Embedding', 'Ready'] as const;

function getStepIndex(status: DocumentRecord['status']): number {
  if (status === 'Uploaded' || status === 'Processing') return 0;
  if (status === 'Chunking') return 1;
  if (status === 'Embedding' || status === 'Indexed') return 2;
  if (status === 'Ready') return 3;
  return -1;
}

export const DocumentsView: React.FC<DocumentsViewProps> = ({
  documents,
  onUploadFiles,
  onRenameDocument,
  onChangeCategory,
  onDeleteDocument,
  onPreviewDocument,
  onReindexSingle,
  onReindexBatch,
  onAskDocuments,
}) => {
  const [dragActive, setDragActive] = useState(false);
  const [uploadCategory, setUploadCategory] = useState<DocumentCategory>('General');
  const [searchTerm, setSearchTerm] = useState('');
  const [filterCategory, setFilterCategory] = useState<string>('ALL');
  const [formatGroup, setFormatGroup] = useState<(typeof FORMAT_GROUPS)[number]['id']>('ALL');
  const [sortBy, setSortBy] = useState<'newest' | 'name' | 'size' | 'chunks'>('newest');
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editName, setEditName] = useState('');
  const fileInputRef = useRef<HTMLInputElement>(null);

  const filteredDocs = useMemo(() => {
    const q = searchTerm.trim().toLowerCase();
    const list = documents.filter((d) => {
      if (filterCategory !== 'ALL' && d.category !== filterCategory) return false;
      if (formatGroup === 'pdf' && d.fileType !== 'pdf') return false;
      if (formatGroup === 'docx' && d.fileType !== 'docx') return false;
      if (formatGroup === 'sheets' && !['csv', 'xlsx'].includes(d.fileType)) return false;
      if (formatGroup === 'text' && !['txt', 'md'].includes(d.fileType)) return false;
      if (formatGroup === 'images' && !['png', 'jpg'].includes(d.fileType)) return false;
      if (q && !d.name.toLowerCase().includes(q) && !d.extractedFullText.toLowerCase().includes(q)) {
        return false;
      }
      return true;
    });

    return [...list].sort((a, b) => {
      if (sortBy === 'name') return a.name.localeCompare(b.name);
      if (sortBy === 'size') return b.sizeBytes - a.sizeBytes;
      if (sortBy === 'chunks') return b.chunkCount - a.chunkCount;
      return b.createdAt - a.createdAt;
    });
  }, [documents, searchTerm, filterCategory, formatGroup, sortBy]);

  const visibleSelectedIds = useMemo(
    () => selectedIds.filter((id) => filteredDocs.some((d) => d.id === id)),
    [selectedIds, filteredDocs]
  );

  const allVisibleSelected =
    filteredDocs.length > 0 && visibleSelectedIds.length === filteredDocs.length;

  const toggleSelect = (id: string) => {
    setSelectedIds((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]));
  };

  const toggleSelectAll = () => {
    if (allVisibleSelected) {
      setSelectedIds([]);
    } else {
      setSelectedIds(filteredDocs.map((d) => d.id));
    }
  };

  const formatBytes = (bytes: number) => {
    if (bytes < 1024) return `${bytes} B`;
    if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
    return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
  };

  return (
    <div className="workspace-page space-y-6">
      <header className="workspace-heading flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div>
          <h1>
            Documents
          </h1>
          <p className="mt-2 text-sm leading-5">
            Upload, parse, categorize, and index multi-format files up to 25 MB each.
          </p>
        </div>
        <div className="flex items-center gap-2 shrink-0">
          <label className="text-xs text-zinc-500">Default Category</label>
          <select
            value={uploadCategory}
            onChange={(e) => setUploadCategory(e.target.value as DocumentCategory)}
            className="workspace-field px-2.5 py-1.5 text-zinc-800 dark:text-zinc-100 focus:border-zinc-400/80 dark:focus:border-white/25"
          >
            {CATEGORIES.map((c) => (
              <option key={c} value={c} className="bg-white dark:bg-zinc-900">
                {c}
              </option>
            ))}
          </select>
        </div>
      </header>

      {/* Drag & Drop Zone */}
      <motion.div
        animate={{ scale: dragActive ? 1.005 : 1 }}
        transition={{ duration: 0.14 }}
        onDragOver={(e) => {
          e.preventDefault();
          setDragActive(true);
        }}
        onDragLeave={() => setDragActive(false)}
        onDrop={(e) => {
          e.preventDefault();
          setDragActive(false);
          if (e.dataTransfer.files.length > 0) {
            onUploadFiles(e.dataTransfer.files, uploadCategory);
          }
        }}
        role="button"
        aria-label="Browse files to upload"
        tabIndex={0}
        onClick={() => fileInputRef.current?.click()}
        onKeyDown={(event) => {
          if (event.key === 'Enter' || event.key === ' ') {
            event.preventDefault();
            fileInputRef.current?.click();
          }
        }}
        className={`rounded-lg border border-dashed py-6 px-5 text-center transition-colors cursor-pointer ${
          dragActive
            ? 'border-zinc-900 dark:border-white/50 bg-white dark:bg-white/[0.1] shadow-lg'
            : 'border-slate-200 dark:border-white/10 bg-slate-50 dark:bg-[#111a2b] hover:bg-slate-100 dark:hover:bg-[#1a2740] '
        }`}
      >
        <input
          ref={fileInputRef}
          type="file"
          multiple
          accept=".pdf,.docx,.txt,.md,.markdown,.csv,.xlsx,.xls,.png,.jpg,.jpeg"
          onChange={(e) => {
            if (e.target.files && e.target.files.length > 0) {
              onUploadFiles(e.target.files, uploadCategory);
              e.target.value = '';
            }
          }}
          className="hidden"
        />
        <UploadCloud className="w-6 h-6 text-zinc-500 dark:text-zinc-400 mx-auto mb-2" />
        <p className="text-xs font-medium text-zinc-900 dark:text-zinc-100">
          {dragActive ? 'Release to index files' : 'Drop files here or click to browse'}
        </p>
        <p className="mt-1 text-[11px] text-zinc-500 dark:text-zinc-400">
          PDF, DOCX, TXT, MD, CSV, XLSX, PNG, JPG · Max 25 MB · SHA-256 deduplicated
        </p>
      </motion.div>

      {/* Filters & Search */}
      <div className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-1 p-0.5 rounded-lg bg-slate-50 dark:bg-[#111a2b] border border-slate-200 dark:border-white/10">
            {FORMAT_GROUPS.map((fg) => {
              const active = formatGroup === fg.id;
              return (
                <button
                  key={fg.id}
                  type="button"
                  onClick={() => setFormatGroup(fg.id)}
                  aria-pressed={active}
                  className={`relative px-2.5 py-1 rounded-lg text-xs font-medium transition-colors cursor-pointer whitespace-nowrap ${
                    active
                      ? 'text-zinc-950 dark:text-zinc-50'
                      : 'text-zinc-600 dark:text-zinc-400 hover:text-zinc-900 dark:hover:text-zinc-200'
                  }`}
                >
                  {active && (
                    <motion.span
                      layoutId="docs-format-tab"
                      transition={{ duration: 0.16, ease: 'easeOut' }}
                      aria-hidden="true"
                      className="workspace-segment-indicator"
                    />
                  )}
                  <span className="relative z-10">{fg.label}</span>
                </button>
              );
            })}
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <select
              value={filterCategory}
              onChange={(e) => setFilterCategory(e.target.value)}
              className="workspace-field px-2.5 py-1.5 text-zinc-700 dark:text-zinc-200"
            >
              <option value="ALL" className="bg-white dark:bg-zinc-900">All Categories</option>
              {CATEGORIES.map((c) => (
                <option key={c} value={c} className="bg-white dark:bg-zinc-900">
                  {c}
                </option>
              ))}
            </select>
            <select
              value={sortBy}
              onChange={(e) => setSortBy(e.target.value as typeof sortBy)}
              className="workspace-field px-2.5 py-1.5 text-zinc-700 dark:text-zinc-200"
            >
              <option value="newest" className="bg-white dark:bg-zinc-900">Newest</option>
              <option value="name" className="bg-white dark:bg-zinc-900">Name</option>
              <option value="size" className="bg-white dark:bg-zinc-900">Size</option>
              <option value="chunks" className="bg-white dark:bg-zinc-900">Chunks</option>
            </select>
          </div>
        </div>

        <div className="relative">
          <Search className="w-3.5 h-3.5 text-zinc-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input
            type="search"
            value={searchTerm}
            onChange={(e) => setSearchTerm(e.target.value)}
            placeholder="Filter by filename or text content..."
            className="workspace-field w-full pl-8 pr-3 py-2 text-zinc-900 dark:text-zinc-100 placeholder:text-zinc-400 focus:border-zinc-400/80 dark:focus:border-white/25"
          />
        </div>
      </div>

      {/* Batch Selection Toolbar */}
      <AnimatePresence>
        {visibleSelectedIds.length > 0 && (
          <motion.div
            initial={{ opacity: 0, y: -4 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -4 }}
            transition={{ duration: 0.14 }}
            className="rounded-lg border border-slate-200 dark:border-white/10 bg-white dark:bg-white/[0.08] shadow-lg px-4 py-2.5 flex flex-wrap items-center justify-between gap-3 text-xs"
          >
            <span className="font-medium text-zinc-900 dark:text-zinc-100 tabular-nums">
              {visibleSelectedIds.length} selected
            </span>
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => onAskDocuments(visibleSelectedIds)}
                className="workspace-action workspace-primary inline-flex items-center gap-1.5 px-3 py-1 font-medium cursor-pointer whitespace-nowrap"
              >
                <MessageSquare className="w-3.5 h-3.5" />
                <span>Ask AI</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  const targets = documents.filter((d) => visibleSelectedIds.includes(d.id));
                  onReindexBatch(targets);
                }}
                className="workspace-action workspace-secondary inline-flex items-center gap-1.5 px-3 py-1 text-zinc-700 dark:text-zinc-200 font-medium cursor-pointer whitespace-nowrap"
              >
                <RefreshCw className="w-3.5 h-3.5" />
                <span>Reindex</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  for (const id of visibleSelectedIds) onDeleteDocument(id);
                  setSelectedIds([]);
                }}
                className="inline-flex items-center gap-1.5 px-3 py-1 rounded-lg border border-rose-500/40 text-rose-500 hover:bg-rose-500/10 font-medium cursor-pointer whitespace-nowrap"
              >
                <Trash2 className="w-3.5 h-3.5" />
                <span>Delete</span>
              </button>
              <button
                type="button"
                onClick={() => setSelectedIds([])}
                className="px-2 py-1 text-zinc-500 hover:text-zinc-900 dark:hover:text-zinc-100 cursor-pointer"
              >
                Clear
              </button>
            </div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Table */}
      <div className="workspace-panel overflow-hidden">
        {filteredDocs.length === 0 ? (
          <div className="py-14 px-4 text-center">
            <p className="text-sm font-medium text-zinc-700 dark:text-zinc-300">
              {documents.length === 0 ? 'No documents in this workspace' : 'No matching documents'}
            </p>
            <p className="mt-1 text-xs text-zinc-500">
              {documents.length === 0
                ? 'Drop files above to parse, chunk, and embed them.'
                : 'Try adjusting your search or filter criteria.'}
            </p>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="min-w-full divide-y divide-slate-200 dark:divide-white/10 text-xs">
              <thead className="bg-slate-50 dark:bg-[#111a2b] text-zinc-500 dark:text-zinc-400">
                <tr>
                  <th className="pl-4 pr-2 py-2.5 text-left w-8">
                    <input
                      type="checkbox"
                      checked={allVisibleSelected}
                      onChange={toggleSelectAll}
                      aria-label="Select all visible documents"
                      className="rounded border-zinc-300 text-zinc-900 focus:ring-zinc-500 cursor-pointer"
                    />
                  </th>
                  <th className="px-3 py-2.5 text-left font-medium">Document</th>
                  <th className="px-4 py-2.5 text-left font-medium">Category</th>
                  <th className="px-4 py-2.5 text-right font-medium">Size</th>
                  <th className="px-4 py-2.5 text-right font-medium">Chunks</th>
                  <th className="px-4 py-2.5 text-left font-medium">Status</th>
                  <th className="pr-4 pl-4 py-2.5 text-right font-medium">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200 dark:divide-white/10">
                {filteredDocs.map((doc) => {
                  const isBusy = ['Uploaded', 'Processing', 'Chunking', 'Embedding', 'Indexed'].includes(doc.status);
                  const stepIdx = getStepIndex(doc.status);
                  const isChecked = selectedIds.includes(doc.id);
                  return (
                    <tr
                      key={doc.id}
                      className={`transition-colors ${
                        isChecked
                          ? 'bg-white dark:bg-white/[0.08]'
                          : 'hover:bg-slate-100 dark:hover:bg-white/[0.04]'
                      }`}
                    >
                      <td className="pl-4 pr-2 py-3">
                        <input
                          type="checkbox"
                          checked={isChecked}
                          onChange={() => toggleSelect(doc.id)}
                          aria-label={`Select ${doc.name}`}
                          className="rounded border-zinc-300 text-zinc-900 focus:ring-zinc-500 cursor-pointer"
                        />
                      </td>
                      <td className="px-3 py-3 max-w-xs">
                        {editingId === doc.id ? (
                          <form
                            className="flex items-center gap-1.5"
                            onSubmit={(e) => {
                              e.preventDefault();
                              if (editName.trim()) {
                                onRenameDocument(doc.id, editName.trim());
                              }
                              setEditingId(null);
                            }}
                          >
                            <input
                              value={editName}
                              onChange={(e) => setEditName(e.target.value)}
                              autoFocus
                              className="workspace-field w-full px-2 py-1 text-zinc-900 dark:text-zinc-100"
                            />
                            <button type="submit" className="workspace-icon-action text-emerald-500 cursor-pointer" aria-label="Save name">
                              <Check className="w-3.5 h-3.5" />
                            </button>
                            <button
                              type="button"
                              onClick={() => setEditingId(null)}
                              className="workspace-icon-action text-zinc-400 cursor-pointer"
                              aria-label="Cancel rename"
                            >
                              <X className="w-3.5 h-3.5" />
                            </button>
                          </form>
                        ) : (
                          <div>
                            <button
                              type="button"
                              onClick={() => onPreviewDocument(doc)}
                              className="font-medium text-zinc-900 dark:text-zinc-100 hover:underline underline-offset-4 truncate block max-w-full text-left cursor-pointer"
                            >
                              {doc.name}
                            </button>
                            <div className="mt-0.5 text-[11px] text-zinc-500 tabular-nums">
                              {doc.fileType.toUpperCase()}
                              {doc.pageCount ? ` · ${doc.pageCount} pages` : ''}
                              {doc.ocrApplied ? ' · OCR' : ''}
                              {doc.processingTimeMs ? ` · ${(doc.processingTimeMs / 1000).toFixed(1)}s` : ''}
                            </div>
                          </div>
                        )}
                      </td>

                      <td className="px-4 py-3">
                        <select
                          value={doc.category}
                          onChange={(e) => onChangeCategory(doc.id, e.target.value as DocumentCategory)}
                          className="workspace-field px-2 py-1 text-zinc-700 dark:text-zinc-300 focus:border-zinc-400"
                        >
                          {CATEGORIES.map((c) => (
                            <option key={c} value={c} className="bg-white dark:bg-zinc-900">
                              {c}
                            </option>
                          ))}
                        </select>
                      </td>

                      <td className="px-4 py-3 text-right font-mono tabular-nums text-zinc-500 dark:text-zinc-400 whitespace-nowrap">
                        {formatBytes(doc.sizeBytes)}
                      </td>

                      <td className="px-4 py-3 text-right font-mono tabular-nums text-zinc-500 dark:text-zinc-400">
                        {doc.chunkCount}
                      </td>

                      <td className="px-4 py-3">
                        <div className="space-y-1.5 min-w-[155px]">
                          <div className="flex items-center justify-between gap-2">
                            <span
                              className={`font-medium ${
                                doc.status === 'Ready'
                                  ? 'text-emerald-600 dark:text-emerald-400'
                                  : doc.status === 'Failed'
                                    ? 'text-rose-500'
                                    : 'text-zinc-700 dark:text-zinc-300'
                              }`}
                            >
                              {doc.status}
                            </span>
                            {isBusy && (
                              <span className="font-mono text-[10px] text-zinc-400 tabular-nums">
                                {doc.progressPercent}%
                              </span>
                            )}
                          </div>
                          {isBusy && (
                            <div className="grid grid-cols-4 gap-1">
                              {PIPELINE_STEPS.map((st, idx) => (
                                <div
                                  key={st}
                                  title={st}
                                  className={`h-1 rounded-full transition-colors ${
                                    idx <= stepIdx ? 'bg-zinc-900 dark:bg-zinc-100' : 'bg-zinc-200 dark:bg-zinc-800'
                                  }`}
                                />
                              ))}
                            </div>
                          )}
                          {doc.status === 'Failed' && doc.errorMessage && (
                            <div
                              className="flex items-start gap-1 text-[11px] text-rose-500 max-w-xs"
                              title={doc.errorMessage}
                            >
                              <FileWarning className="w-3.5 h-3.5 shrink-0 mt-0.5" />
                              <span className="break-words">{doc.errorMessage}</span>
                            </div>
                          )}
                        </div>
                      </td>

                      <td className="pr-2 pl-4 py-3 text-right whitespace-nowrap">
                        <div className="inline-flex items-center gap-0.5">
                          {doc.status === 'Ready' && (
                            <button
                              type="button"
                              onClick={() => onAskDocuments([doc.id])}
                              className="workspace-icon-action rounded text-zinc-400 hover:text-zinc-900 dark:hover:text-zinc-100 cursor-pointer"
                              title="Ask AI"
                              aria-label="Ask AI about document"
                            >
                              <MessageSquare className="w-3.5 h-3.5" />
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={() => onPreviewDocument(doc)}
                            className="workspace-icon-action rounded text-zinc-400 hover:text-zinc-900 dark:hover:text-zinc-100 cursor-pointer"
                            title="Inspect"
                            aria-label="Preview document"
                          >
                            <Eye className="w-3.5 h-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              setEditingId(doc.id);
                              setEditName(doc.name);
                            }}
                            className="workspace-icon-action rounded text-zinc-400 hover:text-zinc-900 dark:hover:text-zinc-100 cursor-pointer"
                            title="Rename"
                            aria-label="Rename document"
                          >
                            <Pencil className="w-3.5 h-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() => onReindexSingle(doc)}
                            disabled={isBusy}
                            className="workspace-icon-action rounded text-zinc-400 hover:text-zinc-900 dark:hover:text-zinc-100 disabled:opacity-40 cursor-pointer"
                            title="Reindex"
                            aria-label="Reindex document"
                          >
                            <RefreshCw className="w-3.5 h-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() => onDeleteDocument(doc.id)}
                            className="workspace-icon-action rounded text-zinc-400 hover:text-rose-500 cursor-pointer"
                            title="Delete"
                            aria-label="Delete document"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
};
