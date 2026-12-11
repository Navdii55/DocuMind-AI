import React, { useState } from 'react';
import { BarChart3, Loader2, Play } from 'lucide-react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  Line,
  LineChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import type { AnalyticsEvent, DocumentChunk, DocumentRecord } from '../types/documind';
import { apiClient } from '../services/api';
import { cosineSimilarity, tokenizeKeywords } from '../services/vectorStore';

interface AnalyticsViewProps {
  documents: DocumentRecord[];
  analytics: AnalyticsEvent[];
}

interface BenchmarkCase {
  id: string;
  query: string;
  expectedDocId: string;
  passages: Array<{ id: string; text: string }>;
}

const REPRODUCIBLE_BENCHMARK: BenchmarkCase[] = [
  {
    id: 'case-1',
    query: 'What is the penalty fee for SLA-99.95-EU uptime breach?',
    expectedDocId: 'p1',
    passages: [
      { id: 'p1', text: 'Enterprise Agreement Clause 4.2: Under code SLA-99.95-EU, monthly uptime below 99.95% triggers a 15% service credit.' },
      { id: 'p2', text: 'Standard support hours cover Monday through Friday from 08:00 to 18:00 CET with 4-hour response targets.' },
      { id: 'p3', text: 'Quarterly infrastructure availability exceeded 99.99% across Frankfurt and Dublin availability zones.' },
    ],
  },
  {
    id: 'case-2',
    query: 'How is revenue recognized for multi-year software subscriptions?',
    expectedDocId: 'p2',
    passages: [
      { id: 'p1', text: 'Hardware equipment leases are depreciated linearly over a 36-month operational lifecycle.' },
      { id: 'p2', text: 'Under ASC-606 guidelines, multi-year SaaS subscription fees are recognized ratably over the contract term.' },
      { id: 'p3', text: 'Accounts receivable aging beyond 90 days requires finance controller sign-off.' },
    ],
  },
  {
    id: 'case-3',
    query: 'Which encryption cipher protects archival object storage?',
    expectedDocId: 'p3',
    passages: [
      { id: 'p1', text: 'Database backups are replicated asynchronously across two distinct geographic regions every 6 hours.' },
      { id: 'p2', text: 'Transport Layer Security 1.3 enforces forward secrecy for all inbound API gateway connections.' },
      { id: 'p3', text: 'Cold archival buckets apply AES-256-GCM envelope encryption managed via customer KMS keys.' },
    ],
  },
  {
    id: 'case-4',
    query: 'Exact identifier ERR-409-HASH collision recovery protocol',
    expectedDocId: 'p1',
    passages: [
      { id: 'p1', text: 'Ingestion runbook section 7: When ERR-409-HASH occurs, halt duplicate indexing and emit a content conflict notice.' },
      { id: 'p2', text: 'Hash functions map arbitrary binary streams to fixed-length 256-bit hexadecimal digests.' },
      { id: 'p3', text: 'Retry backoff doubles wait intervals starting at 600ms up to three consecutive attempts.' },
    ],
  },
];

interface EvalSummary {
  semanticTop1Hits: number;
  hybridTop1Hits: number;
  totalCases: number;
  semanticMrr: number;
  hybridMrr: number;
  durationMs: number;
  details: Array<{
    query: string;
    semanticRank: number;
    hybridRank: number;
  }>;
}

export const AnalyticsView: React.FC<AnalyticsViewProps> = ({ documents, analytics }) => {
  const [evalRunning, setEvalRunning] = useState(false);
  const [evalError, setEvalError] = useState<string | null>(null);
  const [evalResult, setEvalResult] = useState<EvalSummary | null>(null);

  const queryEvents = analytics.filter((e) => e.type === 'query');
  const ingestEvents = analytics.filter((e) => e.type === 'ingest');
  const failedEvents = analytics.filter((e) => !e.success);

  const totalChunks = documents.reduce((acc, d) => acc + d.chunkCount, 0);
  const avgResponseMs =
    queryEvents.length > 0
      ? Math.round(queryEvents.reduce((acc, e) => acc + e.latencyMs, 0) / queryEvents.length)
      : 0;
  const retrievalSamples = queryEvents.filter((e) => typeof e.retrievalLatencyMs === 'number');
  const avgRetrievalMs =
    retrievalSamples.length > 0
      ? Math.round(retrievalSamples.reduce((acc, e) => acc + (e.retrievalLatencyMs ?? 0), 0) / retrievalSamples.length)
      : 0;
  const avgDocTimeMs =
    ingestEvents.length > 0
      ? Math.round(ingestEvents.reduce((acc, e) => acc + e.latencyMs, 0) / ingestEvents.length)
      : 0;
  const avgRetrievedPassages =
    queryEvents.length > 0
      ? (queryEvents.reduce((acc, e) => acc + (e.retrievedCount ?? 0), 0) / queryEvents.length).toFixed(1)
      : '0';
  const queriesWithCitations = queryEvents.filter((e) => (e.citationCount ?? 0) > 0).length;
  const citationCoveragePct =
    queryEvents.length > 0 ? Math.round((queriesWithCitations / queryEvents.length) * 100) : 0;

  const latencySeries = queryEvents.slice(-15).map((e, idx) => ({
    index: `#${idx + 1}`,
    totalMs: e.latencyMs,
    retrievalMs: e.retrievalLatencyMs ?? 0,
  }));

  const runLiveEvaluation = async () => {
    setEvalRunning(true);
    setEvalError(null);
    const start = performance.now();

    try {
      const details: EvalSummary['details'] = [];
      let semanticTop1 = 0;
      let hybridTop1 = 0;
      let semMrrSum = 0;
      let hybMrrSum = 0;

      for (const tc of REPRODUCIBLE_BENCHMARK) {
        const texts = [tc.query, ...tc.passages.map((p) => p.text)];
        const vectors = await apiClient.generateEmbeddings(texts);
        const qVec = vectors[0];
        const passageVecs = vectors.slice(1);

        const qTokens = new Set(tokenizeKeywords(tc.query));
        const scored = tc.passages.map((p, idx) => {
          const sem = cosineSimilarity(qVec, passageVecs[idx]);
          const pTokens = tokenizeKeywords(p.text);
          const overlap = pTokens.filter((t) => qTokens.has(t)).length;
          const kw = qTokens.size > 0 ? overlap / qTokens.size : 0;
          return { id: p.id, sem, kw };
        });

        const semSorted = [...scored].sort((a, b) => b.sem - a.sem);
        const hybSorted = [...scored].sort((a, b) => (0.65 * b.sem + 0.35 * b.kw) - (0.65 * a.sem + 0.35 * a.kw));

        const semRank = semSorted.findIndex((x) => x.id === tc.expectedDocId) + 1;
        const hybRank = hybSorted.findIndex((x) => x.id === tc.expectedDocId) + 1;

        if (semRank === 1) semanticTop1++;
        if (hybRank === 1) hybridTop1++;
        semMrrSum += semRank > 0 ? 1 / semRank : 0;
        hybMrrSum += hybRank > 0 ? 1 / hybRank : 0;

        details.push({
          query: tc.query,
          semanticRank: semRank,
          hybridRank: hybRank,
        });
      }

      setEvalResult({
        semanticTop1Hits: semanticTop1,
        hybridTop1Hits: hybridTop1,
        totalCases: REPRODUCIBLE_BENCHMARK.length,
        semanticMrr: Number((semMrrSum / REPRODUCIBLE_BENCHMARK.length).toFixed(3)),
        hybridMrr: Number((hybMrrSum / REPRODUCIBLE_BENCHMARK.length).toFixed(3)),
        durationMs: Math.round(performance.now() - start),
        details,
      });
    } catch (err) {
      setEvalError(err instanceof Error ? err.message : 'Evaluation failed.');
    } finally {
      setEvalRunning(false);
    }
  };

  const kpis = [
    { label: 'Total AI Queries', value: queryEvents.length.toLocaleString() },
    { label: 'Avg Response Latency', value: avgResponseMs ? `${avgResponseMs} ms` : '—' },
    { label: 'Avg Retrieval Latency', value: avgRetrievalMs ? `${avgRetrievalMs} ms` : '—' },
    { label: 'Avg Doc Processing', value: avgDocTimeMs ? `${avgDocTimeMs} ms` : '—' },
    { label: 'Indexed Chunks', value: totalChunks.toLocaleString() },
    { label: 'Avg Retrieved Passages', value: avgRetrievedPassages },
    { label: 'Citation Coverage', value: queryEvents.length > 0 ? `${citationCoveragePct}%` : '—' },
    { label: 'Failed Requests', value: failedEvents.length.toLocaleString() },
  ];

  return (
    <div className="workspace-page space-y-6">
      <header className="workspace-heading">
        <h1>
          AI Analytics &amp; Retrieval Evaluation
        </h1>
        <p className="mt-2 text-sm leading-5">
          Live operational telemetry recorded from real workspace operations, plus a reproducible retrieval benchmark.
        </p>
      </header>

      {/* Real KPI Grid */}
      <div className="grid grid-cols-2 @min-[480px]:grid-cols-4 workspace-panel divide-y sm:divide-y-0 divide-x divide-slate-200 dark:divide-white/10 overflow-hidden">
        {kpis.map((k, idx) => (
          <div
            key={k.label}
            className={`p-4 ${idx >= 4 ? 'sm:border-t sm:border-slate-200 sm:dark:border-white/10' : ''}`}
          >
            <div className="text-[11px] font-medium text-zinc-500 dark:text-zinc-400">{k.label}</div>
            <div className="mt-1.5 text-xl font-display font-semibold text-zinc-900 dark:text-zinc-100 font-mono tabular-nums">
              {k.value}
            </div>
          </div>
        ))}
      </div>

      {/* Latency Chart */}
      <div className="workspace-panel p-5 space-y-4">
        <div className="flex items-center justify-between">
          <h2 className="text-base font-display font-semibold text-zinc-900 dark:text-zinc-100">
            Observed Query &amp; Retrieval Latency (Last 15 Queries)
          </h2>
          <span className="text-[11px] text-zinc-500 dark:text-zinc-400 tabular-nums">{queryEvents.length} recorded</span>
        </div>

        {latencySeries.length === 0 ? (
          <div className="h-52 flex flex-col items-center justify-center text-center text-xs text-zinc-500 dark:text-zinc-400">
            <BarChart3 className="w-7 h-7 text-zinc-400 mb-2" />
            <p>No queries logged yet. Ask questions in AI Assistant or Semantic Search to measure real latency.</p>
          </div>
        ) : (
          <div className="h-56">
            <ResponsiveContainer width="100%" height="100%">
              <LineChart data={latencySeries}>
                <CartesianGrid strokeDasharray="3 3" stroke="var(--workspace-border)" />
                <XAxis dataKey="index" tick={{ fontSize: 11, fill: 'var(--workspace-muted)', fontFamily: 'var(--font-mono)' }} />
                <YAxis tick={{ fontSize: 11, fill: 'var(--workspace-muted)', fontFamily: 'var(--font-mono)' }} unit="ms" />
                <Tooltip
                  contentStyle={{
                    backgroundColor: 'var(--workspace-surface)',
                    borderColor: 'var(--workspace-border)',
                    borderRadius: '10px',
                    fontSize: '12px',
                    color: 'var(--workspace-muted)',
                  }}
                />
                <Line type="monotone" isAnimationActive={false} dataKey="totalMs" stroke="#38BDF8" strokeWidth={2} name="Total Latency (ms)" />
                <Line type="monotone" isAnimationActive={false} dataKey="retrievalMs" stroke="#818CF8" strokeWidth={1.75} strokeDasharray="4 4" name="Retrieval (ms)" />
              </LineChart>
            </ResponsiveContainer>
          </div>
        )}
      </div>

      {/* Reproducible Semantic vs Hybrid Evaluation */}
      <div className="workspace-panel p-5 space-y-5">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <h2 className="text-base font-display font-semibold text-zinc-900 dark:text-zinc-100">
              Semantic vs. Hybrid Retrieval Benchmark
            </h2>
            <p className="mt-0.5 text-xs text-zinc-500 dark:text-zinc-400">
              Runs live against a 4-case reproducible benchmark dataset using Gemini embeddings and keyword matching.
            </p>
          </div>
          <button
            type="button"
            onClick={runLiveEvaluation}
            disabled={evalRunning}
            className="workspace-action workspace-primary inline-flex items-center gap-2 px-4 py-2 disabled:opacity-40 font-medium cursor-pointer shrink-0 whitespace-nowrap"
          >
            {evalRunning ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Play className="w-3.5 h-3.5" />}
            <span>{evalRunning ? 'Running Live Benchmark...' : 'Run Benchmark'}</span>
          </button>
        </div>

        {evalError && (
          <div className="rounded-lg border border-rose-500/30 bg-rose-500/10 p-3 text-xs text-rose-600 dark:text-rose-400">
            {evalError}
          </div>
        )}

        {evalResult && (
          <div className="space-y-5">
            <div className="grid grid-cols-1 @min-[640px]:grid-cols-3 gap-4">
              <div className="rounded-lg border border-slate-200 dark:border-white/10 bg-slate-50 dark:bg-[#0d192d] p-4">
                <div className="text-[11px] text-zinc-500 dark:text-zinc-400">Semantic-Only Top-1 / MRR</div>
                <div className="mt-1 text-lg font-mono font-semibold text-zinc-900 dark:text-zinc-100 tabular-nums">
                  {evalResult.semanticTop1Hits}/{evalResult.totalCases} · MRR {evalResult.semanticMrr}
                </div>
              </div>
              <div className="rounded-lg border border-slate-200 dark:border-white/10 bg-slate-50 dark:bg-[#0d192d] p-4">
                <div className="text-[11px] text-zinc-500 dark:text-zinc-400">Hybrid Top-1 / MRR</div>
                <div className="mt-1 text-lg font-mono font-semibold text-zinc-900 dark:text-zinc-100 tabular-nums">
                  {evalResult.hybridTop1Hits}/{evalResult.totalCases} · MRR {evalResult.hybridMrr}
                </div>
              </div>
              <div className="rounded-lg border border-slate-200 dark:border-white/10 bg-slate-50 dark:bg-[#0d192d] p-4">
                <div className="text-[11px] text-zinc-500 dark:text-zinc-400">Total Live Eval Duration</div>
                <div className="mt-1 text-lg font-mono font-semibold text-zinc-900 dark:text-zinc-100 tabular-nums">
                  {evalResult.durationMs} ms
                </div>
              </div>
            </div>

            <div className="h-44">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart
                  data={[
                    { metric: 'Top-1 Accuracy', Semantic: evalResult.semanticTop1Hits / evalResult.totalCases, Hybrid: evalResult.hybridTop1Hits / evalResult.totalCases },
                    { metric: 'Mean Reciprocal Rank', Semantic: evalResult.semanticMrr, Hybrid: evalResult.hybridMrr },
                  ]}
                >
                  <CartesianGrid strokeDasharray="3 3" stroke="var(--workspace-border)" />
                  <XAxis dataKey="metric" tick={{ fontSize: 11, fill: 'var(--workspace-muted)', fontFamily: 'var(--font-mono)' }} />
                  <YAxis domain={[0, 1]} tick={{ fontSize: 11, fill: 'var(--workspace-muted)', fontFamily: 'var(--font-mono)' }} />
                  <Tooltip
                    contentStyle={{
                      backgroundColor: 'var(--workspace-surface)',
                      borderColor: 'var(--workspace-border)',
                      borderRadius: '10px',
                      fontSize: '12px',
                      color: 'var(--workspace-muted)',
                    }}
                  />
                  <Bar isAnimationActive={false} dataKey="Semantic" fill="#818CF8" radius={[2, 2, 0, 0]} />
                  <Bar isAnimationActive={false} dataKey="Hybrid" fill="#38BDF8" radius={[2, 2, 0, 0]} />
                </BarChart>
              </ResponsiveContainer>
            </div>

            <div className="overflow-x-auto rounded-lg border border-slate-200 dark:border-white/10 bg-slate-50 dark:bg-[#0d192d]">
              <table className="min-w-full divide-y divide-slate-200 dark:divide-white/10 text-xs">
                <thead className="bg-slate-50 dark:bg-[#111a2b] text-zinc-500 dark:text-zinc-400">
                  <tr>
                    <th className="px-3 py-2 text-left font-medium">Benchmark Query</th>
                    <th className="px-3 py-2 text-right font-medium">Semantic Rank</th>
                    <th className="px-3 py-2 text-right font-medium">Hybrid Rank</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200 dark:divide-white/10">
                  {evalResult.details.map((d) => (
                    <tr key={d.query} className="hover:bg-slate-100 dark:hover:bg-white/[0.04]">
                      <td className="px-3 py-2 text-zinc-700 dark:text-zinc-300">{d.query}</td>
                      <td className="px-3 py-2 text-right font-mono tabular-nums text-zinc-500 dark:text-zinc-400">#{d.semanticRank}</td>
                      <td className="px-3 py-2 text-right font-mono tabular-nums text-zinc-900 dark:text-zinc-100 font-medium">
                        #{d.hybridRank}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
