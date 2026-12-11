import React, { useEffect, useMemo, useRef, useState } from 'react';
import { motion, AnimatePresence } from 'motion/react';
import {
  ArrowRight,
  BarChart3,
  BookOpenCheck,
  Database,
  FileSearch,
  FileSpreadsheet,
  FileText,
  FolderPlus,
  GitCompare,
  Image as ImageIcon,
  LayoutDashboard,
  MessageSquare,
  Moon,
  PanelRight,
  Search,
  Settings,
  Sun,
} from 'lucide-react';
import type { Conversation, DocumentRecord, NavPage } from '../types/documind';

interface CommandPaletteProps {
  open: boolean;
  onClose: () => void;
  documents: DocumentRecord[];
  conversations: Conversation[];
  theme: 'dark' | 'light';
  onNavigate: (page: NavPage) => void;
  onSelectDocument: (doc: DocumentRecord) => void;
  onSelectConversation: (convId: string) => void;
  onNewWorkspace: () => void;
  onToggleTheme: () => void;
  onToggleInspector: () => void;
  onQuickSearch: (query: string) => void;
}

interface PaletteItem {
  id: string;
  section: string;
  label: string;
  sublabel?: string;
  icon: React.ComponentType<{ className?: string }>;
  action: () => void;
}

export const CommandPalette: React.FC<CommandPaletteProps> = ({
  open,
  onClose,
  documents,
  conversations,
  theme,
  onNavigate,
  onSelectDocument,
  onSelectConversation,
  onNewWorkspace,
  onToggleTheme,
  onToggleInspector,
  onQuickSearch,
}) => {
  const [query, setQuery] = useState('');
  const [activeIndex, setActiveIndex] = useState(0);
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (open) {
      setQuery('');
      setActiveIndex(0);
      setTimeout(() => inputRef.current?.focus(), 20);
    }
  }, [open]);

  const items = useMemo<PaletteItem[]>(() => {
    const q = query.trim().toLowerCase();
    const list: PaletteItem[] = [];

    if (q.length >= 2) {
      list.push({
        id: 'semantic-search-run',
        section: 'Search Workspace',
        label: `Semantic search for "${query.trim()}"`,
        sublabel: 'Open hybrid vector & keyword results',
        icon: FileSearch,
        action: () => {
          onQuickSearch(query.trim());
          onClose();
        },
      });
    }

    const navRoutes: Array<{ id: NavPage; label: string; sub: string; icon: React.ComponentType<{ className?: string }> }> = [
      { id: 'dashboard', label: 'Dashboard', sub: 'Workspace overview & quick launcher', icon: LayoutDashboard },
      { id: 'documents', label: 'Document Library', sub: 'Upload, batch-manage & index files', icon: FileText },
      { id: 'assistant', label: 'AI Assistant', sub: 'Source-grounded Q&A with inline citations', icon: MessageSquare },
      { id: 'search', label: 'Semantic Search', sub: 'Hybrid vector & BM25 passage lookup', icon: FileSearch },
      { id: 'summarize', label: 'Summarization', sub: 'Short, executive, or hierarchical summaries', icon: BookOpenCheck },
      { id: 'compare', label: 'Compare Documents', sub: 'Cross-document matrix & contradictions', icon: GitCompare },
      { id: 'extract', label: 'Information Extraction', sub: 'Structured schemas & CSV/JSON export', icon: Database },
      { id: 'multimodal', label: 'Multimodal Analysis', sub: 'Charts, diagrams & scanned images', icon: ImageIcon },
      { id: 'reports', label: 'Report Studio', sub: 'Generate PDF, DOCX & Markdown briefs', icon: FileSpreadsheet },
      { id: 'analytics', label: 'AI Analytics', sub: 'Retrieval evaluation & latency metrics', icon: BarChart3 },
      { id: 'settings', label: 'Settings', sub: 'Models, chunk size & local persistence', icon: Settings },
    ];

    for (const r of navRoutes) {
      if (!q || r.label.toLowerCase().includes(q) || r.sub.toLowerCase().includes(q)) {
        list.push({
          id: `nav-${r.id}`,
          section: 'Navigation',
          label: r.label,
          sublabel: r.sub,
          icon: r.icon,
          action: () => {
            onNavigate(r.id);
            onClose();
          },
        });
      }
    }

    for (const doc of documents.slice(0, 12)) {
      if (!q || doc.name.toLowerCase().includes(q) || doc.category.toLowerCase().includes(q)) {
        list.push({
          id: `doc-${doc.id}`,
          section: 'Documents',
          label: doc.name,
          sublabel: `${doc.fileType.toUpperCase()} · ${doc.chunkCount} chunks · Inspect in panel`,
          icon: FileText,
          action: () => {
            onSelectDocument(doc);
            onClose();
          },
        });
      }
    }

    for (const conv of conversations.slice(0, 8)) {
      if (!q || conv.title.toLowerCase().includes(q)) {
        list.push({
          id: `conv-${conv.id}`,
          section: 'Recent Conversations',
          label: conv.title,
          sublabel: `${conv.messages.length} messages`,
          icon: MessageSquare,
          action: () => {
            onSelectConversation(conv.id);
            onClose();
          },
        });
      }
    }

    const actions: PaletteItem[] = [
      {
        id: 'act-new-ws',
        section: 'Workspace Actions',
        label: 'Create New Workspace',
        sublabel: 'Separate document corpus & chat history',
        icon: FolderPlus,
        action: () => {
          onNewWorkspace();
          onClose();
        },
      },
      {
        id: 'act-theme',
        section: 'Workspace Actions',
        label: theme === 'dark' ? 'Switch to Light Mode' : 'Switch to Dark Mode',
        sublabel: 'Toggle interface color theme',
        icon: theme === 'dark' ? Sun : Moon,
        action: () => {
          onToggleTheme();
          onClose();
        },
      },
      {
        id: 'act-inspector',
        section: 'Workspace Actions',
        label: 'Toggle Document Inspector Panel',
        sublabel: 'View citations, chunk explorer & preview',
        icon: PanelRight,
        action: () => {
          onToggleInspector();
          onClose();
        },
      },
    ];

    for (const a of actions) {
      if (!q || a.label.toLowerCase().includes(q) || (a.sublabel?.toLowerCase().includes(q) ?? false)) {
        list.push(a);
      }
    }

    return list;
  }, [
    query,
    documents,
    conversations,
    theme,
    onNavigate,
    onSelectDocument,
    onSelectConversation,
    onNewWorkspace,
    onToggleTheme,
    onToggleInspector,
    onQuickSearch,
    onClose,
  ]);

  useEffect(() => {
    setActiveIndex(0);
  }, [query]);

  const handleKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      setActiveIndex((prev) => (items.length ? (prev + 1) % items.length : 0));
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      setActiveIndex((prev) => (items.length ? (prev - 1 + items.length) % items.length : 0));
    } else if (e.key === 'Enter' && items[activeIndex]) {
      e.preventDefault();
      items[activeIndex].action();
    } else if (e.key === 'Escape') {
      e.preventDefault();
      onClose();
    }
  };

  return (
    <AnimatePresence>
      {open && (
        <div
          className="fixed inset-0 z-50 flex items-start justify-center pt-[12vh] px-4"
          role="dialog"
          aria-modal="true"
          aria-label="Command palette"
        >
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.14 }}
            className="fixed inset-0 bg-slate-900/35 dark:bg-black/55 "
            onClick={onClose}
          />
          <motion.div
            initial={{ opacity: 0, scale: 0.98, y: -6 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={{ opacity: 0, scale: 0.98, y: -6 }}
            transition={{ duration: 0.14, ease: [0.16, 1, 0.3, 1] }}
            onKeyDown={handleKeyDown}
            className="relative w-full max-w-xl workspace-panel overflow-hidden shadow-xl"
          >
            <div className="flex items-center gap-3 px-4 py-3 border-b border-slate-200 dark:border-white/10">
              <Search className="w-4 h-4 text-zinc-400 shrink-0" />
              <input
                ref={inputRef}
                type="text"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="Jump to a tool, open a document, or search..."
                className="flex-1 bg-transparent text-sm text-zinc-900 dark:text-zinc-100 placeholder:text-zinc-400 focus:outline-none"
              />
              <kbd className="hidden sm:inline-block px-1.5 py-0.5 text-[10px] font-mono text-zinc-500 dark:text-zinc-400 border border-slate-200 dark:border-white/10 bg-white dark:bg-[#111a2b] rounded-md">
                ESC
              </kbd>
            </div>

            <div className="max-h-[54vh] overflow-y-auto py-2 px-2">
              {items.length === 0 ? (
                <div className="py-10 text-center text-xs text-zinc-500">
                  No matching commands, documents, or conversations.
                </div>
              ) : (
                items.map((item, idx) => {
                  const Icon = item.icon;
                  const isSelected = idx === activeIndex;
                  const prevSection = idx > 0 ? items[idx - 1].section : null;
                  const showHeader = item.section !== prevSection;
                  return (
                    <React.Fragment key={item.id}>
                      {showHeader && (
                        <div className="px-2.5 pt-2.5 pb-1 text-[11px] font-medium text-zinc-400 dark:text-zinc-500">
                          {item.section}
                        </div>
                      )}
                      <button
                        type="button"
                        onMouseEnter={() => setActiveIndex(idx)}
                        onClick={item.action}
                        className={`w-full flex items-center justify-between gap-3 px-3 py-2 rounded-lg text-left transition-colors cursor-pointer ${
                          isSelected
                            ? 'bg-white dark:bg-white/[0.11] text-zinc-950 dark:text-zinc-50 border border-slate-200 dark:border-white/10 shadow-xs'
                            : 'text-zinc-600 dark:text-zinc-300 border border-transparent hover:bg-slate-100 dark:hover:bg-[#1a2740]'
                        }`}
                      >
                        <div className="flex items-center gap-3 min-w-0">
                          <Icon
                            className={`w-4 h-4 shrink-0 ${
                              isSelected ? 'text-zinc-900 dark:text-zinc-100' : 'text-zinc-400'
                            }`}
                          />
                          <div className="min-w-0">
                            <div className="text-xs font-medium truncate">{item.label}</div>
                            {item.sublabel && (
                              <div className="text-[11px] text-zinc-500 dark:text-zinc-400 truncate">
                                {item.sublabel}
                              </div>
                            )}
                          </div>
                        </div>
                        {isSelected && <ArrowRight className="w-3.5 h-3.5 text-zinc-500 shrink-0" />}
                      </button>
                    </React.Fragment>
                  );
                })
              )}
            </div>

            <div className="px-4 py-2 border-t border-slate-200 dark:border-white/10 bg-slate-50 dark:bg-[#0d192d] flex items-center justify-between text-[11px] text-zinc-500">
              <span>↑ ↓ to navigate · Enter to open</span>
              <span className="font-mono">⌘K</span>
            </div>
          </motion.div>
        </div>
      )}
    </AnimatePresence>
  );
};
