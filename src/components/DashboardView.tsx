import React, { useId, useState } from 'react';
import type { LucideIcon } from 'lucide-react';
import {
  ArrowUpRight,
  BookOpenCheck,
  Database,
  Eye,
  FileSearch,
  FileText,
  GitCompare,
  MessageSquare,
  Send,
  Upload,
} from 'lucide-react';
import {
  Area,
  AreaChart,
  Bar,
  BarChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import type {
  AnalyticsEvent,
  Conversation,
  DocumentRecord,
  NavPage,
  Workspace,
} from '../types/documind';

interface DashboardViewProps {
  workspace: Workspace;
  documents: DocumentRecord[];
  conversations: Conversation[];
  analytics: AnalyticsEvent[];
  onNavigate: (page: NavPage) => void;
  onSelectDocument: (doc: DocumentRecord) => void;
  onSelectConversation: (convId: string) => void;
  onQuickAsk: (prompt: string, docIds?: string[]) => void;
}

const STARTER_PROMPTS = [
  'Summarize key findings across files',
  'Extract dates, entities, and metrics',
  'Highlight risks and open questions',
];

const SECTION_HEADING = 'text-base font-semibold text-slate-950 dark:text-slate-100';
const META = 'text-xs leading-5 text-slate-500 dark:text-slate-400';
const ICON = 'size-4 shrink-0';
const FOCUS = 'focus-visible:outline-sky-600! dark:focus-visible:outline-sky-400!';
const BUTTON = `inline-flex min-h-10 cursor-pointer items-center justify-center gap-2 rounded-md px-3 text-sm font-medium ${FOCUS}`;
const TEXT_ACTION = `${BUTTON} border border-slate-300 hover:bg-slate-100 dark:border-white/15 dark:hover:bg-white/10`;
const ICON_BUTTON = `grid size-10 cursor-pointer place-items-center rounded-lg text-slate-500 transition-colors hover:bg-slate-100 hover:text-slate-950 dark:text-slate-400 dark:hover:bg-[#1a1e28] dark:hover:text-slate-100 ${FOCUS}`;
const CHART_TICK = { fontSize: 11, fontFamily: 'var(--font-mono)', fill: 'var(--dashboard-chart-text)' };
const CHART_GRID = 'var(--dashboard-chart-grid)';
const CHART_TOOLTIP = {
  backgroundColor: 'var(--dashboard-chart-surface)',
  border: '1px solid var(--dashboard-chart-grid)',
  borderRadius: 8,
  fontSize: 12,
};
const CHART_TOOLTIP_TEXT = { color: 'var(--dashboard-chart-text)' };
const TABLE_HEADER = 'bg-slate-100 text-left text-xs font-medium text-slate-600 dark:bg-slate-900 dark:text-slate-300';
const TABLE_ROW = 'border-b border-slate-200 hover:bg-slate-50 dark:border-white/10 dark:hover:bg-slate-900/70';
const ACTIVITY_SERIES = [
  { key: 'ingestions', name: 'Indexed', color: '#38BDF8' },
  { key: 'queries', name: 'Queries', color: '#818CF8' },
] as const;

export const DashboardView: React.FC<DashboardViewProps> = ({
  workspace,
  documents,
  conversations,
  analytics,
  onNavigate,
  onSelectDocument,
  onSelectConversation,
  onQuickAsk,
}) => {
  const [quickPrompt, setQuickPrompt] = useState('');
  const [activityChartType, setActivityChartType] = useState<'bar' | 'area'>('bar');
  const promptId = useId();
  const promptHelpId = useId();

  const readyCount = documents.filter((d) => d.status === 'Ready').length;
  const readyLabel = `${readyCount.toLocaleString()} ${readyCount === 1 ? 'document' : 'documents'} ready to ask`;
  const totalChunks = documents.reduce((acc, d) => acc + d.chunkCount, 0);
  const queryEvents = analytics.filter((e) => e.type === 'query');

  const typeDistribution = React.useMemo(() => {
    const counts = new Map<string, number>();
    for (const d of documents) {
      const label = d.fileType.toUpperCase();
      counts.set(label, (counts.get(label) ?? 0) + 1);
    }
    return Array.from(counts.entries()).map(([type, count]) => ({ type, count }));
  }, [documents]);

  const activitySeries = React.useMemo(() => {
    const byDate = new Map<string, { date: string; ingestions: number; queries: number }>();
    for (const evt of analytics) {
      const dateStr = new Date(evt.createdAt).toLocaleDateString([], { month: 'short', day: 'numeric' });
      const row = byDate.get(dateStr) ?? { date: dateStr, ingestions: 0, queries: 0 };
      if (evt.type === 'ingest') row.ingestions += 1;
      if (evt.type === 'query') row.queries += 1;
      byDate.set(dateStr, row);
    }
    return Array.from(byDate.values()).slice(-10);
  }, [analytics]);

  const metrics: Array<{
    label: string;
    value: number;
    detail: string;
    targetPage: NavPage;
  }> = [
    { label: 'Documents', value: documents.length, detail: 'In workspace', targetPage: 'documents' },
    {
      label: 'Ready to ask',
      value: readyCount,
      detail: `${documents.filter((d) => d.status === 'Failed').length.toLocaleString()} failed`,
      targetPage: 'documents',
    },
    { label: 'Indexed chunks', value: totalChunks, detail: 'Vector + BM25', targetPage: 'search' },
    { label: 'AI queries', value: queryEvents.length, detail: 'Grounded runs', targetPage: 'analytics' },
  ];

  const workflows: Array<{
    label: string;
    page: NavPage;
    icon: LucideIcon;
  }> = [
    { label: 'Upload documents', page: 'documents', icon: Upload },
    { label: 'AI assistant', page: 'assistant', icon: MessageSquare },
    { label: 'Semantic search', page: 'search', icon: FileSearch },
    { label: 'Summarize', page: 'summarize', icon: BookOpenCheck },
    { label: 'Compare', page: 'compare', icon: GitCompare },
    { label: 'Extract data', page: 'extract', icon: Database },
  ];

  const submitQuickAsk = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = quickPrompt.trim();
    if (!readyCount || !trimmed) return;
    setQuickPrompt('');
    onQuickAsk(trimmed);
  };

  return (
    <div className="document-index min-h-full bg-white text-slate-950 [--dashboard-chart-grid:#e2e8f0] [--dashboard-chart-surface:#fff] [--dashboard-chart-text:#475569] [--dashboard-format-bar:#64748b] dark:bg-[#0b111e] dark:text-slate-100 dark:[--dashboard-chart-grid:#273449] dark:[--dashboard-chart-surface:#111a2b] dark:[--dashboard-chart-text:#aab8cd] dark:[--dashboard-format-bar:#94a3b8]">
      <div className="@container mx-auto max-w-[1440px] space-y-6 px-4 py-4 sm:px-6 lg:px-8 lg:py-6">
        <div className="rounded-xl bg-[#132038] text-white">
          <header className="grid gap-5 p-5 sm:grid-cols-[minmax(0,1fr)_auto] sm:items-end sm:p-6 lg:px-8">
            <div className="min-w-0 border-l-2 border-sky-400 pl-4">
              <h1 className="max-w-3xl break-words text-[1.75rem] leading-tight font-medium tracking-tight sm:text-4xl">
                {workspace.name}
              </h1>
              <p className="mt-2 text-sm leading-5 text-slate-300">
                {workspace.description || 'Track your documents, indexing, and questions'}
              </p>
            </div>
            <button type="button" onClick={() => onNavigate('documents')} className={BUTTON + ' justify-self-start border border-slate-500 bg-[#1d2d48] hover:bg-[#2a3d5d]'}>
              <Upload aria-hidden="true" strokeWidth={1.5} className={ICON} />
              Upload documents
            </button>
          </header>

          <div className="border-t border-white/15 px-5 py-4 sm:px-6 lg:px-8">
            <form onSubmit={submitQuickAsk} className="grid gap-2 @min-[760px]:grid-cols-[minmax(0,1fr)_minmax(0,2fr)] @min-[760px]:items-center @min-[760px]:gap-4">
              <div>
                <label htmlFor={promptId} className="text-sm font-medium">Ask your documents</label>
                <p id={promptHelpId} className="mt-1 text-xs leading-5 text-slate-300 tabular-nums">
                  {readyCount ? readyLabel : 'Upload and index a document to start asking questions'}
                </p>
              </div>
              <div className="flex min-w-0 flex-wrap gap-2 sm:flex-nowrap">
                <input
                  id={promptId}
                  aria-describedby={promptHelpId}
                  type="text"
                  value={quickPrompt}
                  onChange={(e) => setQuickPrompt(e.target.value)}
                  disabled={!readyCount}
                  placeholder={readyCount ? 'Enter a question' : undefined}
                  className={'min-h-10 min-w-32 flex-1 rounded-md border border-slate-500 bg-[#0d192d] px-3 text-sm text-white placeholder:text-slate-400 disabled:cursor-not-allowed disabled:opacity-60 ' + FOCUS}
                />
                {readyCount ? (
                  <button type="submit" disabled={!quickPrompt.trim()} className={BUTTON + ' bg-sky-400 text-slate-950 hover:bg-sky-300 disabled:cursor-not-allowed disabled:bg-slate-700 disabled:text-slate-200'}>
                    <Send aria-hidden="true" strokeWidth={1.5} className={ICON} />
                    Ask
                  </button>
                ) : (
                  <button type="button" onClick={() => onNavigate('documents')} className={BUTTON + ' bg-sky-400 text-slate-950 hover:bg-sky-300'}>
                    <Upload aria-hidden="true" strokeWidth={1.5} className={ICON} />
                    Upload files
                  </button>
                )}
              </div>
            </form>
            {readyCount > 0 && (
              <div className="mt-3 flex flex-wrap gap-x-4 gap-y-1 text-xs">
                <span className="py-1 text-slate-300">Try asking</span>
                {STARTER_PROMPTS.map((prompt) => (
                  <button key={prompt} type="button" onClick={() => onQuickAsk(prompt)} className={'cursor-pointer rounded-sm py-1 text-sky-200 underline-offset-4 hover:underline ' + FOCUS}>
                    {prompt}
                  </button>
                ))}
              </div>
            )}
          </div>
        </div>

        <section aria-label="Workspace metrics" className="grid grid-cols-2 gap-px overflow-hidden rounded-lg border border-slate-200 bg-slate-200 @min-[640px]:grid-cols-4 dark:border-white/10 dark:bg-white/10">
          {metrics.map((metric) => (
            <button
              key={metric.label}
              type="button"
              onClick={() => onNavigate(metric.targetPage)}
              className={'group flex min-w-0 cursor-pointer items-center gap-3 bg-white px-3 py-3 text-left hover:bg-slate-50 focus-visible:outline-offset-[-2px] sm:px-4 dark:bg-[#111a2b] dark:hover:bg-[#1a2740] ' + FOCUS}
            >
              <span className="font-mono text-xl font-medium tabular-nums sm:text-2xl">{metric.value.toLocaleString()}</span>
              <span className="min-w-0 flex-1">
                <span className="block text-xs font-medium sm:text-sm">{metric.label}</span>
                <span className={META + ' block tabular-nums'}>{metric.detail}</span>
              </span>
              <ArrowUpRight aria-hidden="true" strokeWidth={1.5} className={ICON + ' hidden text-slate-500 transition-transform motion-safe:group-hover:-translate-y-0.5 motion-safe:group-hover:translate-x-0.5 sm:block dark:text-slate-400'} />
            </button>
          ))}
        </section>

        <section className="flex flex-wrap items-center gap-x-5 gap-y-2 border-y border-slate-200 py-2 dark:border-white/10">
          <h2 className={SECTION_HEADING}>Workflows</h2>
          <div className="grid w-full grid-cols-2 gap-1 @min-[480px]:grid-cols-3 @min-[900px]:flex @min-[900px]:w-auto @min-[900px]:flex-1 @min-[900px]:justify-between">
            {workflows.map(({ label, page, icon: Icon }) => (
              <button
                key={page}
                type="button"
                onClick={() => onNavigate(page)}
                className={'flex min-h-10 cursor-pointer items-center gap-2 rounded-md px-2 text-left text-sm font-medium hover:bg-slate-100 dark:hover:bg-slate-800 ' + FOCUS}
              >
                <Icon aria-hidden="true" strokeWidth={1.5} className={ICON + ' text-slate-500 dark:text-slate-400'} />
                {label}
              </button>
            ))}
          </div>
        </section>

        <div className="grid divide-y divide-slate-200 rounded-lg border border-slate-200 @min-[760px]:grid-cols-[minmax(0,1fr)_minmax(0,2fr)] @min-[760px]:divide-x @min-[760px]:divide-y-0 dark:divide-white/10 dark:border-white/10">
          <section className="min-w-0 p-4 sm:p-5">
            <div className="flex min-h-8 flex-wrap items-baseline justify-between gap-x-3">
              <h2 className={SECTION_HEADING}>Document formats</h2>
              <span className={META + ' tabular-nums'}>{documents.length.toLocaleString()} total</span>
            </div>
            {typeDistribution.length === 0 ? (
              <div className="mt-3 flex h-28 items-center justify-center gap-2 rounded-md border border-dashed border-slate-200 px-4 text-center text-sm text-slate-600 dark:border-white/10 dark:text-slate-300">
                <FileText aria-hidden="true" strokeWidth={1.5} className={ICON} />
                No documents uploaded yet
              </div>
            ) : (
              <div className="mt-4 h-48">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={typeDistribution} layout="vertical" margin={{ top: 4, right: 12, bottom: 0, left: 0 }}>
                    <CartesianGrid stroke={CHART_GRID} horizontal={false} />
                    <XAxis type="number" domain={[0, 'dataMax']} allowDecimals={false} tick={CHART_TICK} axisLine={false} tickLine={false} />
                    <YAxis type="category" dataKey="type" width={48} tick={CHART_TICK} axisLine={false} tickLine={false} />
                    <Tooltip contentStyle={CHART_TOOLTIP} labelStyle={CHART_TOOLTIP_TEXT} itemStyle={CHART_TOOLTIP_TEXT} cursor={false} />
                    <Bar
                      dataKey="count"
                      fill="var(--dashboard-format-bar)"
                      maxBarSize={16}
                      radius={[0, 2, 2, 0]}
                      name="Documents"
                      isAnimationActive={false}
                      className="cursor-pointer"
                      onClick={() => onNavigate('documents')}
                    />
                  </BarChart>
                </ResponsiveContainer>
              </div>
            )}
          </section>

          <section className="min-w-0 p-4 sm:p-5">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div>
                <h2 className={SECTION_HEADING}>Activity</h2>
                <p className={META + ' tabular-nums'}>{analytics.length.toLocaleString()} {analytics.length === 1 ? 'event' : 'events'}</p>
              </div>
              <div role="group" aria-label="Activity chart type" className="flex gap-1 rounded-md border border-slate-200 p-1 dark:border-white/10">
                {(['bar', 'area'] as const).map((type) => (
                  <button
                    key={type}
                    type="button"
                    aria-pressed={activityChartType === type}
                    onClick={() => setActivityChartType(type)}
                    className={'min-h-8 cursor-pointer rounded-md px-3 text-xs font-medium transition-colors ' + FOCUS + ' ' + (
                      activityChartType === type
                        ? 'bg-[#132038] text-white dark:bg-sky-400 dark:text-slate-950'
                        : 'text-slate-600 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-[#1a1e28]'
                    )}
                  >
                    {type === 'bar' ? 'Bar' : 'Area'}
                  </button>
                ))}
              </div>
            </div>

            {activitySeries.length === 0 ? (
              <div className="mt-3 flex h-28 items-center justify-center gap-2 rounded-md border border-dashed border-slate-200 px-4 text-center text-sm text-slate-600 dark:border-white/10 dark:text-slate-300">
                <MessageSquare aria-hidden="true" strokeWidth={1.5} className={ICON} />
                Activity appears as you index and query documents
              </div>
            ) : (
              <>
                <ul className={META + ' mt-2 flex flex-wrap gap-x-4 gap-y-1'} aria-label="Activity series">
                  {ACTIVITY_SERIES.map(({ key, name, color }) => (
                    <li key={key} className="flex items-center gap-2">
                      <span aria-hidden="true" className="size-2 rounded-sm" style={{ backgroundColor: color }} />
                      {name}
                    </li>
                  ))}
                </ul>
                <div key={activityChartType} className="index-enter mt-2 h-48">
                  <ResponsiveContainer width="100%" height="100%">
                    {activityChartType === 'bar' ? (
                      <BarChart data={activitySeries} margin={{ top: 4, right: 12, bottom: 0, left: 0 }}>
                        <CartesianGrid stroke={CHART_GRID} vertical={false} />
                        <XAxis dataKey="date" tick={CHART_TICK} axisLine={false} tickLine={false} minTickGap={16} padding={{ left: 8, right: 8 }} />
                        <YAxis allowDecimals={false} width={36} tick={CHART_TICK} axisLine={false} tickLine={false} />
                        <Tooltip contentStyle={CHART_TOOLTIP} labelStyle={CHART_TOOLTIP_TEXT} itemStyle={CHART_TOOLTIP_TEXT} cursor={false} />
                        {ACTIVITY_SERIES.map(({ key, name, color }) => (
                          <Bar key={key} dataKey={key} name={name} fill={color} maxBarSize={20} radius={[2, 2, 0, 0]} isAnimationActive={false} />
                        ))}
                      </BarChart>
                    ) : (
                      <AreaChart data={activitySeries} margin={{ top: 4, right: 12, bottom: 0, left: 0 }}>
                        <CartesianGrid stroke={CHART_GRID} vertical={false} />
                        <XAxis dataKey="date" tick={CHART_TICK} axisLine={false} tickLine={false} minTickGap={16} padding={{ left: 8, right: 8 }} />
                        <YAxis allowDecimals={false} width={36} tick={CHART_TICK} axisLine={false} tickLine={false} />
                        <Tooltip contentStyle={CHART_TOOLTIP} labelStyle={CHART_TOOLTIP_TEXT} itemStyle={CHART_TOOLTIP_TEXT} />
                        {ACTIVITY_SERIES.map(({ key, name, color }) => (
                          <Area key={key} type="monotone" dataKey={key} name={name} stroke={color} strokeWidth={2} fill={color} fillOpacity={0.16} dot={activitySeries.length === 1} isAnimationActive={false} />
                        ))}
                      </AreaChart>
                    )}
                  </ResponsiveContainer>
                </div>
              </>
            )}
          </section>
        </div>

        <section>
          <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
            <h2 className={SECTION_HEADING}>Recent documents</h2>
            <button type="button" onClick={() => onNavigate('documents')} className={TEXT_ACTION}>
              View all documents
              <ArrowUpRight aria-hidden="true" strokeWidth={1.5} className={ICON} />
            </button>
          </div>
          {documents.length === 0 ? (
            <p className="border-y border-slate-200 py-4 text-sm text-slate-600 dark:border-white/10 dark:text-slate-300">No documents in this workspace yet</p>
          ) : (
            <table aria-label="Recent documents" className="w-full table-fixed border-collapse">
              <thead className={TABLE_HEADER}>
                <tr>
                  <th scope="col" className="px-2 py-2 sm:px-3">Document</th>
                  <th scope="col" className="hidden w-20 px-2 py-2 @min-[560px]:table-cell">Format</th>
                  <th scope="col" className="hidden w-20 px-2 py-2 text-right @min-[560px]:table-cell">Chunks</th>
                  <th scope="col" className="hidden w-28 px-3 py-2 @min-[560px]:table-cell">Readiness</th>
                  <th scope="col" className="w-24 px-2 py-2 text-right">Actions</th>
                </tr>
              </thead>
              <tbody>
                {documents.slice(0, 5).map((doc) => {
                  const status = doc.status === 'Ready' ? 'Ready to ask' : doc.status;
                  const statusColor = doc.status === 'Ready'
                    ? 'text-sky-800 dark:text-sky-300'
                    : doc.status === 'Failed' ? 'text-red-700 dark:text-red-300' : 'text-slate-600 dark:text-slate-300';
                  return (
                    <tr key={doc.id} className={TABLE_ROW}>
                      <th scope="row" className="px-2 py-2 text-left font-normal sm:px-3">
                        <button type="button" onClick={() => onSelectDocument(doc)} className={'group block max-w-full cursor-pointer rounded-sm text-left ' + FOCUS}>
                          <span className="block truncate text-sm font-medium underline-offset-4 group-hover:underline" title={doc.name}>{doc.name}</span>
                          <span className={META + ' block'}>{doc.category}</span>
                          <span className={'block text-xs leading-5 tabular-nums @min-[560px]:hidden ' + statusColor}>
                            {doc.fileType.toUpperCase()} · {doc.chunkCount.toLocaleString()} {doc.chunkCount === 1 ? 'chunk' : 'chunks'} · {status}
                          </span>
                        </button>
                      </th>
                      <td className="hidden px-2 py-2 font-mono text-xs @min-[560px]:table-cell">{doc.fileType.toUpperCase()}</td>
                      <td className="hidden px-2 py-2 text-right font-mono text-xs tabular-nums @min-[560px]:table-cell">{doc.chunkCount.toLocaleString()}</td>
                      <td className={'hidden px-3 py-2 text-xs font-medium @min-[560px]:table-cell ' + statusColor}>{status}</td>
                      <td className="px-1 py-2">
                        <div className="grid grid-cols-2 gap-1">
                          <button type="button" onClick={() => onSelectDocument(doc)} title="Inspect" aria-label={'Inspect ' + doc.name} className={ICON_BUTTON}>
                            <Eye aria-hidden="true" strokeWidth={1.5} className={ICON} />
                          </button>
                          {doc.status === 'Ready' && (
                            <button type="button" onClick={() => onQuickAsk('Summarize key points from ' + doc.name, [doc.id])} title="Ask AI" aria-label={'Ask AI about ' + doc.name} className={ICON_BUTTON}>
                              <MessageSquare aria-hidden="true" strokeWidth={1.5} className={ICON} />
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          )}
        </section>

        <section>
          <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
            <h2 className={SECTION_HEADING}>Recent conversations</h2>
            <button type="button" onClick={() => onNavigate('assistant')} className={TEXT_ACTION}>
              Open assistant
              <ArrowUpRight aria-hidden="true" strokeWidth={1.5} className={ICON} />
            </button>
          </div>
          {conversations.length === 0 ? (
            <p className="border-y border-slate-200 py-4 text-sm text-slate-600 dark:border-white/10 dark:text-slate-300">Start a conversation once your documents are ready to ask</p>
          ) : (
            <ul className="border-t border-slate-200 dark:border-white/10">
              {conversations.slice(0, 5).map((conversation) => (
                <li key={conversation.id} className={TABLE_ROW}>
                  <button type="button" onClick={() => onSelectConversation(conversation.id)} className={'group grid min-h-12 w-full cursor-pointer grid-cols-[minmax(0,1fr)_auto] items-center gap-x-3 rounded-sm px-2 py-2 text-left sm:grid-cols-[minmax(0,1fr)_8rem_8rem_auto] sm:px-3 ' + FOCUS}>
                    <span className="truncate text-sm font-medium underline-offset-4 group-hover:underline" title={conversation.title}>{conversation.title}</span>
                    <span className={META + ' row-start-2 tabular-nums sm:row-start-auto'}>{conversation.messages.length.toLocaleString()} {conversation.messages.length === 1 ? 'message' : 'messages'}</span>
                    <span className={META + ' col-start-1 row-start-3 tabular-nums sm:col-start-auto sm:row-start-auto'}>{new Date(conversation.updatedAt).toLocaleDateString()}</span>
                    <ArrowUpRight aria-hidden="true" strokeWidth={1.5} className={ICON + ' col-start-2 row-span-3 row-start-1 text-slate-500 sm:col-start-auto sm:row-span-1 sm:row-start-auto dark:text-slate-400'} />
                  </button>
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>
    </div>
  );
};
