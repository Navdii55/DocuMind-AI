import React from 'react';
import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';

interface SafeMarkdownProps {
  content: string;
  validChunkIds?: Set<string>;
  onSelectChunkId?: (chunkId: string) => void;
}

function sanitizeUrl(url?: string): string {
  if (!url) return '#';
  const trimmed = url.trim().toLowerCase();
  if (trimmed.startsWith('http://') || trimmed.startsWith('https://') || trimmed.startsWith('mailto:')) {
    return url;
  }
  return '#';
}

export const SafeMarkdown: React.FC<SafeMarkdownProps> = ({
  content,
  validChunkIds,
  onSelectChunkId,
}) => {
  const processedContent = React.useMemo(() => {
    if (!validChunkIds || validChunkIds.size === 0) return content;
    return content.replace(/\[([^\]]+)\]/g, (full, inner: string) => {
      const tokens = inner.split(/[\s,;]+/).map((t) => t.trim()).filter(Boolean);
      const allValid = tokens.length > 0 && tokens.every((t) => validChunkIds.has(t));
      if (!allValid) return full;
      return tokens.map((id) => `[${id}](#cite:${encodeURIComponent(id)})`).join(' ');
    });
  }, [content, validChunkIds]);

  return (
    <div className="prose prose-sm prose-zinc dark:prose-invert max-w-none prose-headings:font-display prose-headings:font-semibold prose-p:leading-relaxed prose-pre:bg-zinc-900/85 prose-pre:border prose-pre:border-white/10 prose-pre:text-zinc-100 prose-table:text-xs">
      <ReactMarkdown
        remarkPlugins={[remarkGfm]}
        urlTransform={(url) => (url.startsWith('#cite:') ? url : sanitizeUrl(url))}
        components={{
          a: ({ href, children }) => {
            if (href && href.startsWith('#cite:') && onSelectChunkId) {
              const chunkId = decodeURIComponent(href.slice(6));
              return (
                <button
                  type="button"
                  onClick={() => onSelectChunkId(chunkId)}
                  className="workspace-action workspace-secondary inline-flex items-center px-1.5 py-0.5 mx-0.5 text-[11px] font-mono font-medium rounded-md text-zinc-800 dark:text-zinc-100 cursor-pointer align-baseline"
                  title={`Open source evidence for ${chunkId}`}
                >
                  {children}
                </button>
              );
            }
            return (
              <a
                href={sanitizeUrl(href)}
                target="_blank"
                rel="noopener noreferrer"
                className="text-zinc-900 dark:text-zinc-100 underline underline-offset-2 decoration-zinc-400 hover:decoration-zinc-900 dark:hover:decoration-zinc-100"
              >
                {children}
              </a>
            );
          },
          table: ({ children }) => (
            <div className="my-3 overflow-x-auto rounded-lg border border-slate-200 dark:border-white/10 bg-slate-50 dark:bg-[#111a2b] ">
              <table className="min-w-full divide-y divide-zinc-200/70 dark:divide-white/10 text-left text-xs">
                {children}
              </table>
            </div>
          ),
          thead: ({ children }) => (
            <thead className="bg-white dark:bg-[#111a2b] text-zinc-600 dark:text-zinc-300">
              {children}
            </thead>
          ),
          th: ({ children }) => <th className="px-3 py-2 font-medium whitespace-nowrap">{children}</th>,
          td: ({ children }) => (
            <td className="px-3 py-2 border-t border-zinc-200/60 dark:border-white/10 align-top">
              {children}
            </td>
          ),
        }}
      >
        {processedContent}
      </ReactMarkdown>
    </div>
  );
};
