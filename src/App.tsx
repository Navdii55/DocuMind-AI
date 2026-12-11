import React, { useEffect, useState, useCallback } from 'react';
import { motion, AnimatePresence } from 'motion/react';
import { X } from 'lucide-react';
import type {
  AnalyticsEvent,
  AppSettings,
  CitationReference,
  Conversation,
  DocumentCategory,
  DocumentRecord,
  GeneratedReport,
  NavPage,
  NotificationItem,
  Workspace,
} from './types/documind';
import { DEFAULT_SETTINGS, dbService } from './services/db';
import { apiClient } from './services/api';
import { ingestUploadedFile, reindexDocuments } from './services/ingestion';
import { vectorStore } from './services/vectorStore';
import { Sidebar } from './components/Sidebar';
import { TopBar } from './components/TopBar';
import { RightInspector } from './components/RightInspector';
import { CommandPalette } from './components/CommandPalette';
import { DashboardView } from './components/DashboardView';
import { DocumentsView } from './components/DocumentsView';
import { AssistantView } from './components/AssistantView';
import { SemanticSearchView } from './components/SemanticSearchView';
import { SummarizationView } from './components/SummarizationView';
import { ComparisonView } from './components/ComparisonView';
import { ExtractionView } from './components/ExtractionView';
import { MultimodalView } from './components/MultimodalView';
import { ReportsView } from './components/ReportsView';
import { AnalyticsView } from './components/AnalyticsView';
import { SettingsView } from './components/SettingsView';

export default function App() {
  const [hydrated, setHydrated] = useState(false);
  const [activePage, setActivePage] = useState<NavPage>('dashboard');
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [inspectorOpen, setInspectorOpen] = useState(false);

  const [workspaces, setWorkspaces] = useState<Workspace[]>([]);
  const [activeWorkspaceId, setActiveWorkspaceId] = useState<string>('ws-default');
  const [documents, setDocuments] = useState<DocumentRecord[]>([]);
  const [conversations, setConversations] = useState<Conversation[]>([]);
  const [activeConversationId, setActiveConversationId] = useState<string | null>(null);
  const [reports, setReports] = useState<GeneratedReport[]>([]);
  const [analytics, setAnalytics] = useState<AnalyticsEvent[]>([]);
  const [settings, setSettings] = useState<AppSettings>(DEFAULT_SETTINGS);

  const [inspectedDoc, setInspectedDoc] = useState<DocumentRecord | null>(null);
  const [activeCitation, setActiveCitation] = useState<CitationReference | null>(null);
  const [allCitations, setAllCitations] = useState<CitationReference[]>([]);
  const [globalSearchQuery, setGlobalSearchQuery] = useState('');
  const [notifications, setNotifications] = useState<NotificationItem[]>([]);
  const [geminiConfigured, setGeminiConfigured] = useState(true);

  const [newWsModalOpen, setNewWsModalOpen] = useState(false);
  const [newWsName, setNewWsName] = useState('');
  const [newWsDesc, setNewWsDesc] = useState('');
  const [cmdPaletteOpen, setCmdPaletteOpen] = useState(false);
  const [queuedPrompt, setQueuedPrompt] = useState<{
    id: string;
    text: string;
    docIds?: string[];
  } | null>(null);

  const [reportDraft, setReportDraft] = useState<{
    title: string;
    sourceType: 'conversation' | 'summary' | 'comparison' | 'extraction' | 'custom';
    content: string;
    refs: string[];
  } | null>(null);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setCmdPaletteOpen((v) => !v);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  const pushNotification = useCallback(
    (title: string, message: string, kind: NotificationItem['kind'] = 'info') => {
      setNotifications((prev) => [
        {
          id: `notif-${crypto.randomUUID()}`,
          title,
          message,
          kind,
          createdAt: Date.now(),
          read: false,
        },
        ...prev.slice(0, 29),
      ]);
    },
    []
  );

  const loadWorkspaceData = useCallback(async (wsId: string, saveHistoryFlag: boolean) => {
    const [docs, convs, reps, ana] = await Promise.all([
      dbService.getDocuments(wsId),
      saveHistoryFlag ? dbService.getConversations(wsId) : Promise.resolve([]),
      dbService.getReports(wsId),
      dbService.getAnalytics(wsId),
    ]);
    setDocuments(docs);
    setConversations(convs);
    setActiveConversationId(convs[0]?.id ?? null);
    setReports(reps);
    setAnalytics(ana);
    setInspectedDoc(docs[0] ?? null);
    setActiveCitation(null);
    setAllCitations([]);
  }, []);

  useEffect(() => {
    const init = async () => {
      const [wsList, savedWsId, loadedSettings] = await Promise.all([
        dbService.getWorkspaces(),
        dbService.getActiveWorkspaceId(),
        dbService.getSettings(),
      ]);
      const validWs = wsList.find((w) => w.id === savedWsId) ?? wsList[0];
      setWorkspaces(wsList);
      setActiveWorkspaceId(validWs.id);
      setSettings(loadedSettings);
      await loadWorkspaceData(validWs.id, loadedSettings.saveHistory);
      setHydrated(true);

      apiClient
        .getHealth()
        .then((h) => setGeminiConfigured(h.geminiConfigured))
        .catch(() => setGeminiConfigured(false));
    };
    void init();
  }, [loadWorkspaceData]);

  useEffect(() => {
    document.documentElement.classList.toggle('dark', settings.theme === 'dark');
  }, [settings.theme]);

  const activeWorkspace =
    workspaces.find((w) => w.id === activeWorkspaceId) ??
    workspaces[0] ?? {
      id: 'ws-default',
      name: 'Primary Intelligence Workspace',
      description: '',
      createdAt: Date.now(),
      updatedAt: Date.now(),
    };

  const handleSelectWorkspace = async (wsId: string) => {
    setActiveWorkspaceId(wsId);
    await dbService.saveActiveWorkspaceId(wsId);
    await loadWorkspaceData(wsId, settings.saveHistory);
  };

  const handleCreateWorkspace = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newWsName.trim()) return;
    const ws: Workspace = {
      id: `ws-${crypto.randomUUID()}`,
      name: newWsName.trim(),
      description: newWsDesc.trim(),
      createdAt: Date.now(),
      updatedAt: Date.now(),
    };
    await dbService.saveWorkspace(ws);
    setWorkspaces((prev) => [...prev, ws]);
    setNewWsName('');
    setNewWsDesc('');
    setNewWsModalOpen(false);
    await handleSelectWorkspace(ws.id);
    pushNotification('Workspace Created', `Switched to "${ws.name}".`, 'success');
  };

  const handleRenameWorkspace = async (id: string, newName: string) => {
    const target = workspaces.find((w) => w.id === id);
    if (!target) return;
    const updated = { ...target, name: newName, updatedAt: Date.now() };
    await dbService.saveWorkspace(updated);
    setWorkspaces((prev) => prev.map((w) => (w.id === id ? updated : w)));
  };

  const handleDeleteWorkspace = async (id: string) => {
    if (workspaces.length <= 1) return;
    await dbService.deleteWorkspace(id);
    const remaining = workspaces.filter((w) => w.id !== id);
    setWorkspaces(remaining);
    if (activeWorkspaceId === id && remaining[0]) {
      await handleSelectWorkspace(remaining[0].id);
    }
  };

  const handleUploadFiles = async (fileList: FileList | File[], category: DocumentCategory) => {
    const files = Array.from(fileList);
    for (const file of files) {
      await ingestUploadedFile({
        file,
        workspaceId: activeWorkspaceId,
        category,
        existingDocs: documents,
        settings,
        callbacks: {
          onDocumentUpdate: (doc) => {
            setDocuments((prev) => {
              const exists = prev.some((d) => d.id === doc.id);
              if (exists) return prev.map((d) => (d.id === doc.id ? doc : d));
              return [doc, ...prev];
            });
          },
          onNotify: pushNotification,
        },
      });
    }
    const freshAnalytics = await dbService.getAnalytics(activeWorkspaceId);
    setAnalytics(freshAnalytics);
  };

  const handleRenameDocument = async (docId: string, newName: string) => {
    const target = documents.find((d) => d.id === docId);
    if (!target) return;
    const updated = { ...target, name: newName, updatedAt: Date.now() };
    await dbService.saveDocument(updated);
    setDocuments((prev) => prev.map((d) => (d.id === docId ? updated : d)));
    // Update chunk documentName references as well
    const chunks = await dbService.getChunksByDocument(docId);
    if (chunks.length > 0) {
      await dbService.saveChunks(chunks.map((c) => ({ ...c, documentName: newName })));
    }
  };

  const handleChangeCategory = async (docId: string, category: DocumentCategory) => {
    const target = documents.find((d) => d.id === docId);
    if (!target) return;
    const updated = { ...target, category, updatedAt: Date.now() };
    await dbService.saveDocument(updated);
    setDocuments((prev) => prev.map((d) => (d.id === docId ? updated : d)));
  };

  const handleDeleteDocument = async (docId: string) => {
    await vectorStore.deleteDocumentChunks(docId);
    await dbService.deleteDocument(docId);
    setDocuments((prev) => prev.filter((d) => d.id !== docId));
    if (inspectedDoc?.id === docId) setInspectedDoc(null);
  };

  const handleReindexDocs = async (targetDocs: DocumentRecord[]) => {
    await reindexDocuments({
      docs: targetDocs,
      settings,
      callbacks: {
        onDocumentUpdate: (doc) => {
          setDocuments((prev) => prev.map((d) => (d.id === doc.id ? doc : d)));
        },
        onNotify: pushNotification,
      },
    });
    const updatedSettings = { ...settings, needsReindex: false };
    setSettings(updatedSettings);
    await dbService.saveSettings(updatedSettings);
    pushNotification('Reindex Complete', `Reindexed ${targetDocs.length} documents.`, 'success');
  };

  const handleInspectCitation = (cit: CitationReference, all: CitationReference[]) => {
    const matchingDoc = documents.find((d) => d.id === cit.documentId) ?? null;
    setInspectedDoc(matchingDoc);
    setActiveCitation(cit);
    setAllCitations(all);
    setInspectorOpen(true);
  };

  const handlePreviewDocument = (doc: DocumentRecord) => {
    setInspectedDoc(doc);
    setActiveCitation(null);
    setAllCitations([]);
    setInspectorOpen(true);
  };

  const handleCreateConversation = async (docIds: string[] = []): Promise<Conversation> => {
    const conv: Conversation = {
      id: `conv-${crypto.randomUUID()}`,
      workspaceId: activeWorkspaceId,
      title: 'New Conversation',
      selectedDocumentIds: docIds,
      messages: [],
      createdAt: Date.now(),
      updatedAt: Date.now(),
    };
    if (settings.saveHistory) {
      await dbService.saveConversation(conv);
    }
    setConversations((prev) => [conv, ...prev]);
    setActiveConversationId(conv.id);
    setActivePage('assistant');
    return conv;
  };

  const handleUpdateConversation = async (conv: Conversation) => {
    if (settings.saveHistory) {
      await dbService.saveConversation(conv);
    }
    setConversations((prev) => {
      const exists = prev.some((c) => c.id === conv.id);
      if (exists) return prev.map((c) => (c.id === conv.id ? conv : c));
      return [conv, ...prev];
    });
  };

  const handleDeleteConversation = async (id: string) => {
    await dbService.deleteConversation(id);
    const remaining = conversations.filter((c) => c.id !== id);
    setConversations(remaining);
    if (activeConversationId === id) {
      setActiveConversationId(remaining[0]?.id ?? null);
    }
  };

  const handleLogAnalytics = async (evt: AnalyticsEvent) => {
    await dbService.logAnalyticsEvent(evt);
    setAnalytics((prev) => [...prev, evt]);
  };

  const handleUpdateSettings = async (next: AppSettings) => {
    setSettings(next);
    await dbService.saveSettings(next);
  };

  const handleClearAllData = async () => {
    await dbService.clearAllLocalData();
    const wsList = await dbService.getWorkspaces();
    setWorkspaces(wsList);
    setActiveWorkspaceId(wsList[0].id);
    setSettings(DEFAULT_SETTINGS);
    await loadWorkspaceData(wsList[0].id, true);
    pushNotification('Local Storage Cleared', 'All workspaces, documents, vectors, and history removed.', 'info');
  };

  const handleCreateReportFromText = (
    title: string,
    sourceType: 'conversation' | 'summary' | 'comparison' | 'extraction' | 'custom',
    content: string,
    refs: string[]
  ) => {
    setReportDraft({ title, sourceType, content, refs });
    setActivePage('reports');
  };

  const handleQuickAsk = (text: string, docIds?: string[]) => {
    setQueuedPrompt({ id: `qp-${crypto.randomUUID()}`, text, docIds });
    setActivePage('assistant');
  };

  const processingCount = documents.filter((d) =>
    ['Uploaded', 'Processing', 'Chunking', 'Embedding', 'Indexed'].includes(d.status)
  ).length;
  const readyDocCount = documents.filter((d) => d.status === 'Ready').length;

  if (!hydrated) {
    return (
      <div className="workspace-shell flex h-screen w-screen items-center justify-center text-sm text-slate-600 dark:text-slate-300">
        Initializing workspace...
      </div>
    );
  }

  return (
    <div className="workspace-shell flex h-screen w-screen overflow-hidden text-slate-950 dark:text-slate-100">
      <Sidebar
        activePage={activePage}
        onNavigate={setActivePage}
        onNewWorkspace={() => setNewWsModalOpen(true)}
        recentConversations={conversations}
        activeConversationId={activeConversationId}
        onSelectConversation={(id) => {
          setActiveConversationId(id);
          setActivePage('assistant');
        }}
        mobileOpen={mobileMenuOpen}
        onCloseMobile={() => setMobileMenuOpen(false)}
        documentCount={documents.length}
        reportCount={reports.length}
      />

      <div className="flex-1 flex flex-col min-w-0 h-full overflow-hidden">
        <TopBar
          workspaces={workspaces}
          activeWorkspace={activeWorkspace}
          onSelectWorkspace={handleSelectWorkspace}
          onRenameWorkspace={handleRenameWorkspace}
          onDeleteWorkspace={handleDeleteWorkspace}
          globalSearchQuery={globalSearchQuery}
          onGlobalSearchSubmit={(q) => {
            setGlobalSearchQuery(q);
            setActivePage('search');
          }}
          onOpenCommandPalette={() => setCmdPaletteOpen(true)}
          notifications={notifications}
          onMarkNotificationsRead={() =>
            setNotifications((prev) => prev.map((n) => ({ ...n, read: true })))
          }
          processingCount={processingCount}
          readyDocCount={readyDocCount}
          theme={settings.theme}
          onToggleTheme={() =>
            void handleUpdateSettings({
              ...settings,
              theme: settings.theme === 'dark' ? 'light' : 'dark',
            })
          }
          inspectorOpen={inspectorOpen}
          onToggleInspector={() => setInspectorOpen((v) => !v)}
          onOpenMobileMenu={() => setMobileMenuOpen(true)}
          geminiConfigured={geminiConfigured}
        />

        <div className="flex-1 flex min-h-0 overflow-hidden">
          <main className="flex-1 overflow-y-auto min-w-0">
            <AnimatePresence mode="wait">
              <motion.div
                key={activePage}
                initial={{ opacity: 0, y: 4 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -4 }}
                transition={{ duration: 0.14, ease: 'easeOut' }}
                className="h-full"
              >
                {activePage === 'dashboard' && (
                  <DashboardView
                    workspace={activeWorkspace}
                    documents={documents}
                    conversations={conversations}
                    analytics={analytics}
                    onNavigate={setActivePage}
                    onSelectDocument={handlePreviewDocument}
                    onSelectConversation={(id) => {
                      setActiveConversationId(id);
                      setActivePage('assistant');
                    }}
                    onQuickAsk={handleQuickAsk}
                  />
                )}

                {activePage === 'documents' && (
                  <DocumentsView
                    documents={documents}
                    onUploadFiles={handleUploadFiles}
                    onRenameDocument={handleRenameDocument}
                    onChangeCategory={handleChangeCategory}
                    onDeleteDocument={handleDeleteDocument}
                    onPreviewDocument={handlePreviewDocument}
                    onReindexSingle={(doc) => void handleReindexDocs([doc])}
                    onReindexBatch={(docs) => void handleReindexDocs(docs)}
                    onAskDocuments={(docIds) => void handleCreateConversation(docIds)}
                  />
                )}

                {activePage === 'assistant' && (
                  <AssistantView
                    workspaceId={activeWorkspaceId}
                    documents={documents}
                    conversations={conversations}
                    activeConversationId={activeConversationId}
                    settings={settings}
                    queuedPrompt={queuedPrompt}
                    onClearQueuedPrompt={() => setQueuedPrompt(null)}
                    onSelectConversation={setActiveConversationId}
                    onCreateConversation={handleCreateConversation}
                    onUpdateConversation={handleUpdateConversation}
                    onDeleteConversation={handleDeleteConversation}
                    onInspectCitation={handleInspectCitation}
                    onLogAnalytics={handleLogAnalytics}
                    onCreateReportFromText={handleCreateReportFromText}
                  />
                )}

                {activePage === 'search' && (
                  <SemanticSearchView
                    workspaceId={activeWorkspaceId}
                    workspaceName={activeWorkspace.name}
                    documents={documents}
                    initialQuery={globalSearchQuery}
                    onInspectCitation={handleInspectCitation}
                    onLogAnalytics={handleLogAnalytics}
                  />
                )}

                {activePage === 'summarize' && (
                  <SummarizationView
                    workspaceId={activeWorkspaceId}
                    documents={documents}
                    settings={settings}
                    onInspectCitation={handleInspectCitation}
                    onLogAnalytics={handleLogAnalytics}
                    onCreateReportFromText={handleCreateReportFromText}
                  />
                )}

                {activePage === 'compare' && (
                  <ComparisonView
                    workspaceId={activeWorkspaceId}
                    documents={documents}
                    settings={settings}
                    onInspectCitation={handleInspectCitation}
                    onLogAnalytics={handleLogAnalytics}
                    onCreateReportFromText={handleCreateReportFromText}
                  />
                )}

                {activePage === 'extract' && (
                  <ExtractionView
                    workspaceId={activeWorkspaceId}
                    documents={documents}
                    settings={settings}
                    onInspectCitation={handleInspectCitation}
                    onLogAnalytics={handleLogAnalytics}
                    onCreateReportFromText={handleCreateReportFromText}
                  />
                )}

                {activePage === 'multimodal' && (
                  <MultimodalView
                    workspaceId={activeWorkspaceId}
                    documents={documents}
                    settings={settings}
                    onLogAnalytics={handleLogAnalytics}
                  />
                )}

                {activePage === 'reports' && (
                  <ReportsView
                    workspaceId={activeWorkspaceId}
                    documents={documents}
                    conversations={conversations}
                    reports={reports}
                    settings={settings}
                    draftSource={reportDraft}
                    onClearDraft={() => setReportDraft(null)}
                    onSaveReport={async (rep) => {
                      await dbService.saveReport(rep);
                      setReports((prev) => [rep, ...prev]);
                    }}
                    onDeleteReport={async (id) => {
                      await dbService.deleteReport(id);
                      setReports((prev) => prev.filter((r) => r.id !== id));
                    }}
                    onLogAnalytics={handleLogAnalytics}
                  />
                )}

                {activePage === 'analytics' && (
                  <AnalyticsView documents={documents} analytics={analytics} />
                )}

                {activePage === 'settings' && (
                  <SettingsView
                    settings={settings}
                    documentCount={documents.length}
                    onUpdateSettings={handleUpdateSettings}
                    onReindexAll={() => handleReindexDocs(documents)}
                    onClearAllData={handleClearAllData}
                    geminiConfigured={geminiConfigured}
                  />
                )}
              </motion.div>
            </AnimatePresence>
          </main>

          <RightInspector
            open={inspectorOpen}
            onClose={() => setInspectorOpen(false)}
            document={inspectedDoc}
            activeCitation={activeCitation}
            allCitations={allCitations}
            onSelectCitation={(cit) => {
              setActiveCitation(cit);
              const matchingDoc = documents.find((d) => d.id === cit.documentId) ?? inspectedDoc;
              setInspectedDoc(matchingDoc);
            }}
            onAskAboutPassage={(passage, docId) => {
              handleQuickAsk(`Explain and analyze this passage:\n\n"${passage.slice(0, 600)}"`, [docId]);
            }}
          />
        </div>
      </div>

      <CommandPalette
        open={cmdPaletteOpen}
        onClose={() => setCmdPaletteOpen(false)}
        documents={documents}
        conversations={conversations}
        theme={settings.theme}
        onNavigate={setActivePage}
        onSelectDocument={handlePreviewDocument}
        onSelectConversation={(id) => {
          setActiveConversationId(id);
          setActivePage('assistant');
        }}
        onNewWorkspace={() => setNewWsModalOpen(true)}
        onToggleTheme={() =>
          void handleUpdateSettings({
            ...settings,
            theme: settings.theme === 'dark' ? 'light' : 'dark',
          })
        }
        onToggleInspector={() => setInspectorOpen((v) => !v)}
        onQuickSearch={(q) => {
          setGlobalSearchQuery(q);
          setActivePage('search');
        }}
      />

      {/* New Workspace Modal */}
      {newWsModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/55 p-4">
          <form
            onSubmit={handleCreateWorkspace}
            role="dialog"
            aria-modal="true"
            aria-labelledby="new-workspace-heading"
            className="workspace-panel index-enter w-full max-w-md space-y-4 p-6 shadow-xl"
          >
            <div className="flex items-center justify-between">
              <h2 id="new-workspace-heading" className="text-base font-semibold">
                New Workspace
              </h2>
              <button
                type="button"
                onClick={() => setNewWsModalOpen(false)}
                className="workspace-icon-action cursor-pointer text-slate-600 dark:text-slate-300"
                aria-label="Close modal"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="space-y-1.5">
              <label htmlFor="new-workspace-name" className="block text-sm font-medium">
                Workspace Name
              </label>
              <input
                id="new-workspace-name"
                type="text"
                required
                value={newWsName}
                onChange={(e) => setNewWsName(e.target.value)}
                placeholder="e.g., Q4 Legal Review"
                autoFocus
                className="workspace-field w-full px-3 py-2"
              />
            </div>
            <div className="space-y-1.5">
              <label htmlFor="new-workspace-description" className="block text-sm font-medium">
                Description (Optional)
              </label>
              <textarea
                id="new-workspace-description"
                rows={2}
                value={newWsDesc}
                onChange={(e) => setNewWsDesc(e.target.value)}
                placeholder="Scope of this document collection..."
                className="workspace-field w-full px-3 py-2"
              />
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setNewWsModalOpen(false)}
                className="workspace-action workspace-secondary cursor-pointer px-4"
              >
                Cancel
              </button>
              <button
                type="submit"
                className="workspace-action workspace-primary cursor-pointer px-4"
              >
                Create
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
