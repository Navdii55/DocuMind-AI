import React, { useState, useRef, useEffect } from 'react';
import { motion } from 'motion/react';
import {
  Check,
  Copy,
  FilePlus2,
  Loader2,
  MessageSquarePlus,
  Pencil,
  RefreshCw,
  Send,
  Trash2,
  X,
} from 'lucide-react';
import type {
  AnalyticsEvent,
  AppSettings,
  ChatMessage,
  CitationReference,
  Conversation,
  DocumentChunk,
  DocumentRecord,
} from '../types/documind';
import { apiClient } from '../services/api';
import { vectorStore } from '../services/vectorStore';
import { dbService } from '../services/db';
import { SafeMarkdown } from './SafeMarkdown';

interface AssistantViewProps {
  workspaceId: string;
  documents: DocumentRecord[];
  conversations: Conversation[];
  activeConversationId: string | null;
  settings: AppSettings;
  queuedPrompt?: { id: string; text: string; docIds?: string[] } | null;
  onClearQueuedPrompt?: () => void;
  onSelectConversation: (id: string) => void;
  onCreateConversation: (docIds?: string[]) => Promise<Conversation>;
  onUpdateConversation: (conv: Conversation) => Promise<void>;
  onDeleteConversation: (id: string) => Promise<void>;
  onInspectCitation: (citation: CitationReference, allCitations: CitationReference[]) => void;
  onLogAnalytics: (evt: AnalyticsEvent) => Promise<void>;
  onCreateReportFromText: (title: string, sourceType: 'conversation', content: string, refs: string[]) => void;
}

const SUGGESTED_PROMPTS = [
  'Summarize the key findings and supporting metrics across the selected documents.',
  'What obligations, risks, or action items are explicitly mentioned in these documents?',
  'List all key dates, organizations, and monetary figures with their source citations.',
  'Are there any conflicting figures or gaps across the documents?',
];

const QUICK_FOLLOWUPS = [
  'Condense into 3 bullets',
  'Verify dates & numbers',
  'Highlight risks or gaps',
];

export const AssistantView: React.FC<AssistantViewProps> = ({
  workspaceId,
  documents,
  conversations,
  activeConversationId,
  settings,
  queuedPrompt,
  onClearQueuedPrompt,
  onSelectConversation,
  onCreateConversation,
  onUpdateConversation,
  onDeleteConversation,
  onInspectCitation,
  onLogAnalytics,
  onCreateReportFromText,
}) => {
  const readyDocs = documents.filter((d) => d.status === 'Ready');
  const activeConv = conversations.find((c) => c.id === activeConversationId) ?? conversations[0] ?? null;

  const [input, setInput] = useState('');
  const [streaming, setStreaming] = useState(false);
  const [ragStage, setRagStage] = useState<'embedding' | 'retrieving' | 'generating'>('embedding');
  const [streamingContent, setStreamingContent] = useState('');
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [renamingConv, setRenamingConv] = useState(false);
  const [renameDraft, setRenameDraft] = useState('');
  const [scopeOpen, setScopeOpen] = useState(false);
  const bottomRef = useRef<HTMLDivElement>(null);
  const handledQueuedId = useRef<string | null>(null);

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [activeConv?.messages.length, streamingContent]);

  const handleToggleDocScope = async (docId: string) => {
    if (!activeConv) return;
    const exists = activeConv.selectedDocumentIds.includes(docId);
    const nextIds = exists
      ? activeConv.selectedDocumentIds.filter((id) => id !== docId)
      : [...activeConv.selectedDocumentIds, docId];
    await onUpdateConversation({
      ...activeConv,
      selectedDocumentIds: nextIds,
      updatedAt: Date.now(),
    });
  };

  const runRagQuery = async (queryText: string, baseConv: Conversation, baseMessages: ChatMessage[]) => {
    setErrorMsg(null);
    setStreaming(true);
    setRagStage('embedding');
    setStreamingContent('');

    const totalStart = performance.now();
    let retrievalLatencyMs = 0;

    try {
      const targetDocIds =
        baseConv.selectedDocumentIds.length > 0
          ? baseConv.selectedDocumentIds
          : readyDocs.map((d) => d.id);

      const retrievalStart = performance.now();
      let retrievedChunks: DocumentChunk[] = [];

      if (targetDocIds.length > 0) {
        let queryVec: number[] | undefined;
        let searchMode: 'semantic' | 'keyword' | 'hybrid' = settings.hybridRetrieval ? 'hybrid' : 'semantic';
        try {
          const [vec] = await apiClient.generateEmbeddings([queryText]);
          queryVec = vec;
        } catch (embedErr) {
          const msg = embedErr instanceof Error ? embedErr.message.toLowerCase() : '';
          if (msg.includes('rate limit') || msg.includes('quota') || msg.includes('429')) {
            searchMode = 'keyword';
          } else {
            throw embedErr;
          }
        }
        setRagStage('retrieving');
        const hits = await vectorStore.search({
          workspaceId,
          query: queryText,
          queryEmbedding: queryVec,
          documentIds: targetDocIds,
          topK: settings.topK,
          mode: searchMode,
        });
        retrievedChunks = hits.map((h) => h.chunk);
      }
      retrievalLatencyMs = Math.round(performance.now() - retrievalStart);

      const chunkMap = new Map<string, DocumentChunk>();
      for (const c of retrievedChunks) {
        chunkMap.set(c.chunkId, c);
      }

      const scopeLabel =
        baseConv.selectedDocumentIds.length === 0
          ? `All Workspace Documents (${readyDocs.length})`
          : baseConv.selectedDocumentIds.length === 1
            ? readyDocs.find((d) => d.id === baseConv.selectedDocumentIds[0])?.name ?? 'Single Document'
            : `${baseConv.selectedDocumentIds.length} Selected Documents`;

      setRagStage('generating');
      let accumulated = '';
      const genStart = performance.now();

      const { citedChunkIds } = await apiClient.streamRagChat({
        model: settings.model,
        query: queryText,
        history: baseMessages.slice(-8).map((m) => ({ role: m.role, content: m.content })),
        chunks: retrievedChunks,
        scopeLabel,
        onChunk: (piece) => {
          accumulated += piece;
          setStreamingContent(accumulated);
        },
      });

      const generationLatencyMs = Math.round(performance.now() - genStart);
      const totalLatencyMs = Math.round(performance.now() - totalStart);

      const citations: CitationReference[] = citedChunkIds
        .map((id) => chunkMap.get(id))
        .filter((c): c is DocumentChunk => Boolean(c))
        .map((c) => ({
          chunkId: c.chunkId,
          documentId: c.documentId,
          documentName: c.documentName,
          pageNumber: c.pageNumber,
          sectionHeading: c.sectionHeading,
          sheetName: c.sheetName,
          rowReference: c.rowReference,
          excerpt: c.text,
        }));

      const assistantMsg: ChatMessage = {
        id: `msg-${crypto.randomUUID()}`,
        role: 'assistant',
        content: accumulated || 'No response generated.',
        citations,
        retrievalLatencyMs,
        generationLatencyMs,
        retrievedChunkCount: retrievedChunks.length,
        createdAt: Date.now(),
      };

      const updatedTitle =
        baseConv.title === 'New Conversation' && baseMessages.length === 1
          ? queryText.slice(0, 48) + (queryText.length > 48 ? '...' : '')
          : baseConv.title;

      await onUpdateConversation({
        ...baseConv,
        title: updatedTitle,
        messages: [...baseMessages, assistantMsg],
        updatedAt: Date.now(),
      });

      await onLogAnalytics({
        id: `evt-${crypto.randomUUID()}`,
        workspaceId,
        type: 'query',
        latencyMs: totalLatencyMs,
        retrievalLatencyMs,
        retrievedCount: retrievedChunks.length,
        citationCount: citations.length,
        success: true,
        detail: queryText.slice(0, 80),
        createdAt: Date.now(),
      });
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Failed to generate RAG response.';
      setErrorMsg(msg);
      await onLogAnalytics({
        id: `evt-${crypto.randomUUID()}`,
        workspaceId,
        type: 'error',
        latencyMs: Math.round(performance.now() - totalStart),
        retrievalLatencyMs,
        success: false,
        detail: msg,
        createdAt: Date.now(),
      });
    } finally {
      setStreaming(false);
      setStreamingContent('');
    }
  };

  const handleSend = async (promptOverride?: string, docIdsOverride?: string[]) => {
    const queryText = (promptOverride ?? input).trim();
    if (!queryText || streaming) return;

    let targetConv = activeConv;
    if (!targetConv || docIdsOverride) {
      targetConv = await onCreateConversation(docIdsOverride ?? []);
    }

    const userMsg: ChatMessage = {
      id: `msg-${crypto.randomUUID()}`,
      role: 'user',
      content: queryText,
      citations: [],
      createdAt: Date.now(),
    };

    const nextMessages = [...targetConv.messages, userMsg];
    const updatedConv: Conversation = {
      ...targetConv,
      messages: nextMessages,
      updatedAt: Date.now(),
    };
    await onUpdateConversation(updatedConv);
    if (!promptOverride) setInput('');
    await runRagQuery(queryText, updatedConv, nextMessages);
  };

  useEffect(() => {
    if (queuedPrompt && queuedPrompt.id !== handledQueuedId.current && !streaming) {
      handledQueuedId.current = queuedPrompt.id;
      const { text, docIds } = queuedPrompt;
      onClearQueuedPrompt?.();
      void handleSend(text, docIds);
    }
  }, [queuedPrompt]);

  const handleRegenerate = async () => {
    if (!activeConv || streaming || activeConv.messages.length === 0) return;
    const msgs = [...activeConv.messages];
    if (msgs[msgs.length - 1].role === 'assistant') {
      msgs.pop();
    }
    const lastUser = [...msgs].reverse().find((m) => m.role === 'user');
    if (!lastUser) return;

    const updatedConv = { ...activeConv, messages: msgs, updatedAt: Date.now() };
    await onUpdateConversation(updatedConv);
    await runRagQuery(lastUser.content, updatedConv, msgs);
  };

  const handleCopy = (id: string, text: string) => {
    navigator.clipboard.writeText(text);
    setCopiedId(id);
    setTimeout(() => setCopiedId(null), 1600);
  };

  const handleExportToReport = () => {
    if (!activeConv || activeConv.messages.length === 0) return;
    const transcript = activeConv.messages
      .map((m) => `### ${m.role === 'user' ? 'Question' : 'AI Answer'}\n${m.content}`)
      .join('\n\n');
    const docRefs = Array.from(
      new Set(activeConv.messages.flatMap((m) => m.citations.map((c) => c.documentName)))
    );
    onCreateReportFromText(
      `Intelligence Brief: ${activeConv.title}`,
      'conversation',
      transcript,
      docRefs.length > 0 ? docRefs : readyDocs.map((d) => d.name)
    );
  };

  const handleSelectChunkById = async (chunkId: string, msgCitations: CitationReference[]) => {
    const found = msgCitations.find((c) => c.chunkId === chunkId);
    if (found) {
      onInspectCitation(found, msgCitations);
      return;
    }
    const wsChunks = await dbService.getChunksByWorkspace(workspaceId);
    const fallback = wsChunks.find((c) => c.chunkId === chunkId);
    if (fallback) {
      const cit: CitationReference = {
        chunkId: fallback.chunkId,
        documentId: fallback.documentId,
        documentName: fallback.documentName,
        pageNumber: fallback.pageNumber,
        sectionHeading: fallback.sectionHeading,
        sheetName: fallback.sheetName,
        rowReference: fallback.rowReference,
        excerpt: fallback.text,
      };
      onInspectCitation(cit, [cit, ...msgCitations]);
    }
  };

  return (
    <div className="@container flex h-full min-h-0 flex-col">
      <h1 className="sr-only">Assistant</h1>
      {/* Sub-header */}
      <div className="px-6 py-2.5 border-b border-slate-200 dark:border-white/10 bg-slate-50 dark:bg-[#111a2b] flex flex-wrap items-center justify-between gap-3 shrink-0 z-20">
        <div className="flex items-center gap-2 min-w-0">
          {renamingConv && activeConv ? (
            <form
              className="flex items-center gap-1.5"
              onSubmit={async (e) => {
                e.preventDefault();
                if (renameDraft.trim()) {
                  await onUpdateConversation({ ...activeConv, title: renameDraft.trim() });
                }
                setRenamingConv(false);
              }}
            >
              <input
                value={renameDraft}
                onChange={(e) => setRenameDraft(e.target.value)}
                autoFocus
                className="workspace-field px-2.5 py-1 text-zinc-900 dark:text-zinc-100"
              />
              <button type="submit" className="workspace-icon-action text-emerald-500 cursor-pointer" aria-label="Save title">
                <Check className="w-3.5 h-3.5" />
              </button>
              <button
                type="button"
                onClick={() => setRenamingConv(false)}
                className="workspace-icon-action text-zinc-400 cursor-pointer"
                aria-label="Cancel rename"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </form>
          ) : (
            <div className="flex items-center gap-1.5 min-w-0">
              <select
                value={activeConv?.id ?? ''}
                onChange={(e) => onSelectConversation(e.target.value)}
                className="workspace-field px-2.5 py-1 font-medium text-zinc-900 dark:text-zinc-100 max-w-[240px]"
              >
                {conversations.length === 0 ? (
                  <option value="" className="bg-white dark:bg-zinc-900">New Conversation</option>
                ) : (
                  conversations.map((c) => (
                    <option key={c.id} value={c.id} className="bg-white dark:bg-zinc-900">
                      {c.title}
                    </option>
                  ))
                )}
              </select>
              {activeConv && (
                <>
                  <button
                    type="button"
                    onClick={() => {
                      setRenameDraft(activeConv.title);
                      setRenamingConv(true);
                    }}
                    className="workspace-icon-action text-zinc-400 hover:text-zinc-900 dark:hover:text-zinc-100 cursor-pointer transition-colors"
                    title="Rename conversation"
                    aria-label="Rename conversation"
                  >
                    <Pencil className="w-3.5 h-3.5" />
                  </button>
                  <button
                    type="button"
                    onClick={() => onDeleteConversation(activeConv.id)}
                    className="workspace-icon-action text-zinc-400 hover:text-rose-500 cursor-pointer transition-colors"
                    title="Delete conversation"
                    aria-label="Delete conversation"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </>
              )}
            </div>
          )}
        </div>

        <div className="flex items-center gap-2">
          <div className="relative">
            <button
              type="button"
              onClick={() => setScopeOpen((v) => !v)}
              className="px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-white/10 bg-white hover:bg-slate-100 dark:bg-[#111a2b] dark:hover:bg-[#1a2740] text-xs font-medium text-zinc-700 dark:text-zinc-200 transition-colors cursor-pointer whitespace-nowrap"
            >
              {!activeConv || activeConv.selectedDocumentIds.length === 0
                ? `Scope: All (${readyDocs.length})`
                : `Scope: ${activeConv.selectedDocumentIds.length}`}
            </button>

            {scopeOpen && (
              <div className="absolute right-0 mt-2 w-72 rounded-lg border border-slate-200 dark:border-white/10 bg-white dark:bg-[#111a2b] p-3.5 z-40 space-y-2">
                <div className="flex items-center justify-between text-xs font-medium text-zinc-900 dark:text-zinc-100">
                  <span>Document Scope</span>
                  {activeConv && activeConv.selectedDocumentIds.length > 0 && (
                    <button
                      type="button"
                      onClick={() =>
                        onUpdateConversation({
                          ...activeConv,
                          selectedDocumentIds: [],
                          updatedAt: Date.now(),
                        })
                      }
                      className="text-[11px] font-normal text-zinc-500 hover:text-zinc-900 dark:hover:text-zinc-100 hover:underline cursor-pointer"
                    >
                      Use all
                    </button>
                  )}
                </div>
                {readyDocs.length === 0 ? (
                  <p className="text-[11px] text-zinc-500 py-2">No ready documents available.</p>
                ) : (
                  <div className="max-h-56 overflow-y-auto space-y-1">
                    {readyDocs.map((doc) => {
                      const checked = activeConv?.selectedDocumentIds.includes(doc.id) ?? false;
                      return (
                        <label
                          key={doc.id}
                          className="flex items-center gap-2 px-2 py-1.5 rounded-lg hover:bg-slate-100 dark:hover:bg-[#1a2740] text-xs cursor-pointer"
                        >
                          <input
                            type="checkbox"
                            checked={checked}
                            onChange={() => handleToggleDocScope(doc.id)}
                            className="rounded border-zinc-300 text-zinc-900 focus:ring-zinc-500"
                          />
                          <span className="truncate text-zinc-700 dark:text-zinc-200">{doc.name}</span>
                        </label>
                      );
                    })}
                  </div>
                )}
              </div>
            )}
          </div>

          {activeConv && activeConv.messages.length > 0 && (
            <button
              type="button"
              onClick={handleExportToReport}
              className="workspace-action workspace-secondary inline-flex items-center gap-1.5 px-2.5 py-1.5 font-medium text-zinc-700 dark:text-zinc-200 cursor-pointer whitespace-nowrap"
            >
              <FilePlus2 className="w-3.5 h-3.5" />
              <span>Report</span>
            </button>
          )}

          <button
            type="button"
            onClick={() => onCreateConversation([])}
            className="workspace-action workspace-primary inline-flex items-center gap-1.5 px-3 py-1.5 font-medium cursor-pointer whitespace-nowrap"
          >
            <MessageSquarePlus className="w-3.5 h-3.5" />
            <span>New</span>
          </button>
        </div>
      </div>

      {/* Messages Area */}
      <div className="flex-1 overflow-y-auto px-4 sm:px-6 lg:px-8 py-8 space-y-6 max-w-3xl w-full mx-auto">
        {(!activeConv || activeConv.messages.length === 0) && !streaming ? (
          <div className="space-y-6 py-4">
            <div className="workspace-heading space-y-2">
              <h2>
                Document Assistant
              </h2>
              <p className="text-sm leading-relaxed">
                Ask questions across your indexed documents. Answers are retrieved via{' '}
                {settings.hybridRetrieval ? 'hybrid vector + keyword search' : 'semantic search'} and linked to source
                chunks.
              </p>
            </div>

            {readyDocs.length === 0 ? (
              <div className="rounded-lg border border-slate-200 dark:border-white/10 bg-white dark:bg-[#111a2b] p-6 text-center text-xs text-zinc-500 max-w-md mx-auto">
                Upload and index documents in the Documents tab before querying.
              </div>
            ) : (
              <div className="grid grid-cols-1 @min-[480px]:grid-cols-2 gap-2.5 max-w-2xl mx-auto">
                {SUGGESTED_PROMPTS.map((prompt) => (
                  <button
                    key={prompt}
                    type="button"
                    onClick={() => handleSend(prompt)}
                    className="text-left p-4 rounded-lg border border-slate-200 dark:border-white/10 bg-white hover:bg-slate-100 dark:bg-[#111a2b] dark:hover:bg-[#1a2740] text-xs text-zinc-700 dark:text-zinc-300 transition-colors cursor-pointer"
                  >
                    {prompt}
                  </button>
                ))}
              </div>
            )}
          </div>
        ) : (
          <>
            {activeConv?.messages.map((msg, idx) => {
              const validIds = new Set(msg.citations.map((c) => c.chunkId));
              const isLastAssistant = msg.role === 'assistant' && idx === activeConv.messages.length - 1;
              return (
                <motion.div
                  key={msg.id}
                  initial={{ opacity: 0, y: 4 }}
                  animate={{ opacity: 1, y: 0 }}
                  transition={{ duration: 0.14, ease: [0.16, 1, 0.3, 1] }}
                  className={`flex flex-col ${msg.role === 'user' ? 'items-end' : 'items-start'}`}
                >
                  <div
                    className={
                      msg.role === 'user'
                        ? 'max-w-[85%] rounded-lg px-4 py-2.5 bg-[#132038] text-white text-sm'
                        : 'w-full rounded-lg border border-slate-200 dark:border-white/10 bg-white dark:bg-[#111a2b] p-5 text-zinc-800 dark:text-zinc-100'
                    }
                  >
                    {msg.role === 'user' ? (
                      <p className="whitespace-pre-wrap leading-relaxed">{msg.content}</p>
                    ) : (
                      <div className="space-y-4">
                        <SafeMarkdown
                          content={msg.content}
                          validChunkIds={validIds}
                          onSelectChunkId={(id) => handleSelectChunkById(id, msg.citations)}
                        />

                        {msg.citations.length > 0 && (
                          <div className="pt-3 border-t border-slate-200 dark:border-white/10 space-y-2">
                            <div className="text-[11px] font-medium text-zinc-500">
                              Sources ({msg.citations.length})
                            </div>
                            <div className="grid grid-cols-1 @min-[480px]:grid-cols-2 gap-2">
                              {msg.citations.map((cit) => (
                                <button
                                  key={cit.chunkId}
                                  type="button"
                                  onClick={() => onInspectCitation(cit, msg.citations)}
                                  className="workspace-icon-action text-left border border-slate-200 dark:border-white/10 bg-white dark:bg-[#111a2b] transition-colors cursor-pointer"
                                >
                                  <div className="flex items-center justify-between gap-2">
                                    <span className="text-xs font-medium text-zinc-900 dark:text-zinc-100 truncate">
                                      {cit.documentName}
                                    </span>
                                    <span className="font-mono text-[10px] text-zinc-500 shrink-0">
                                      {cit.chunkId}
                                    </span>
                                  </div>
                                  <div className="mt-0.5 text-[11px] text-zinc-500 truncate">
                                    {[
                                      cit.pageNumber ? `Page ${cit.pageNumber}` : null,
                                      cit.sectionHeading ? cit.sectionHeading : null,
                                      cit.sheetName ? `Sheet: ${cit.sheetName}` : null,
                                      cit.rowReference ? cit.rowReference : null,
                                    ]
                                      .filter(Boolean)
                                      .join(' · ') || 'Source Excerpt'}
                                  </div>
                                </button>
                              ))}
                            </div>
                          </div>
                        )}

                        <div className="pt-2 flex flex-wrap items-center justify-between gap-2 text-[11px] text-zinc-500 dark:text-zinc-400">
                          <div className="tabular-nums font-mono">
                            {msg.retrievedChunkCount !== undefined && (
                              <span>
                                {msg.retrievedChunkCount} chunks · {msg.retrievalLatencyMs}ms retrieval ·{' '}
                                {msg.generationLatencyMs}ms gen
                              </span>
                            )}
                          </div>
                          <div className="flex items-center gap-3">
                            <button
                              type="button"
                              onClick={() => handleCopy(msg.id, msg.content)}
                              className="inline-flex items-center gap-1 hover:text-zinc-800 dark:hover:text-zinc-200 cursor-pointer"
                            >
                              {copiedId === msg.id ? <Check className="w-3 h-3 text-emerald-500" /> : <Copy className="w-3 h-3" />}
                              <span>{copiedId === msg.id ? 'Copied' : 'Copy'}</span>
                            </button>
                            {isLastAssistant && !streaming && (
                              <button
                                type="button"
                                onClick={handleRegenerate}
                                className="inline-flex items-center gap-1 hover:text-zinc-800 dark:hover:text-zinc-200 cursor-pointer"
                              >
                                <RefreshCw className="w-3 h-3" />
                                <span>Regenerate</span>
                              </button>
                            )}
                          </div>
                        </div>

                        {isLastAssistant && !streaming && readyDocs.length > 0 && (
                          <div className="pt-2.5 border-t border-slate-200 dark:border-white/10 flex flex-wrap items-center gap-2 text-[11px]">
                            <span className="text-zinc-500 dark:text-zinc-400">Follow up:</span>
                            {QUICK_FOLLOWUPS.map((fq) => (
                              <button
                                key={fq}
                                type="button"
                                onClick={() => handleSend(fq)}
                                className="px-2.5 py-1 rounded-lg border border-slate-200 dark:border-white/10 bg-white hover:bg-slate-100 dark:bg-[#111a2b] dark:hover:bg-[#1a2740] text-zinc-700 dark:text-zinc-300 transition-colors cursor-pointer"
                              >
                                {fq}
                              </button>
                            ))}
                          </div>
                        )}
                      </div>
                    )}
                  </div>
                </motion.div>
              );
            })}

            {streaming && (
              <div className="rounded-lg border border-slate-200 dark:border-white/10 bg-white dark:bg-[#111a2b] p-5 w-full space-y-2.5">
                {streamingContent ? (
                  <SafeMarkdown content={streamingContent} />
                ) : (
                  <div className="space-y-2">
                    <div className="flex items-center gap-2 text-xs text-zinc-600 dark:text-zinc-300">
                      <Loader2 className="w-3.5 h-3.5 animate-spin text-zinc-500" />
                      <span>
                        {ragStage === 'embedding'
                          ? 'Generating query vector...'
                          : ragStage === 'retrieving'
                            ? 'Ranking top passages...'
                            : 'Writing grounded answer...'}
                      </span>
                    </div>
                    <div className="grid grid-cols-3 gap-1.5 max-w-xs">
                      {(['embedding', 'retrieving', 'generating'] as const).map((step, i) => {
                        const activeIdx = ragStage === 'embedding' ? 0 : ragStage === 'retrieving' ? 1 : 2;
                        return (
                          <div
                            key={step}
                            className={`h-0.5 rounded-full transition-colors ${
                              i <= activeIdx ? 'bg-zinc-900 dark:bg-zinc-100' : 'bg-white dark:bg-white/10'
                            }`}
                          />
                        );
                      })}
                    </div>
                  </div>
                )}
              </div>
            )}
          </>
        )}

        {errorMsg && (
          <div className="rounded-lg border border-rose-500/40 bg-rose-500/10 px-4 py-3 text-xs text-rose-500">
            {errorMsg}
          </div>
        )}
        <div ref={bottomRef} />
      </div>

      {/* Input Composer */}
      <div className="p-4 border-t border-slate-200 dark:border-white/10 bg-slate-50 dark:bg-[#111a2b] shrink-0">
        <form
          onSubmit={(e) => {
            e.preventDefault();
            handleSend();
          }}
          className="max-w-3xl mx-auto flex items-end gap-2.5"
        >
          <textarea
            rows={2}
            value={input}
            onChange={(e) => setInput(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && !e.shiftKey) {
                e.preventDefault();
                handleSend();
              }
            }}
            placeholder="Ask a question grounded in your documents..."
            className="workspace-field flex-1 resize-none px-3.5 py-2 text-sm text-zinc-900 dark:text-zinc-100 placeholder:text-zinc-400 focus:border-zinc-400/80 dark:focus:border-white/25"
          />
          <button
            type="submit"
            disabled={!input.trim() || streaming}
            className="workspace-action workspace-primary px-4 py-2 disabled:opacity-40 font-medium inline-flex items-center gap-1.5 cursor-pointer shrink-0 h-10"
          >
            {streaming ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Send className="w-3.5 h-3.5" />}
            <span>Send</span>
          </button>
        </form>
      </div>
    </div>
  );
};
