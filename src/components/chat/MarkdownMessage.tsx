import { memo } from 'react';
import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';

function MarkdownMessage({ content }: { content: string }) {
  return (
    <div className="space-y-2 break-words">
      <ReactMarkdown
        remarkPlugins={[remarkGfm]}
        components={{
          p: ({ children }) => <p className="leading-relaxed">{children}</p>,
          h1: ({ children }) => <h1 className="text-base font-bold text-slate-900 leading-snug">{children}</h1>,
          h2: ({ children }) => <h2 className="text-base font-bold text-slate-900 leading-snug">{children}</h2>,
          h3: ({ children }) => <h3 className="text-sm font-bold text-slate-900 leading-snug">{children}</h3>,
          strong: ({ children }) => <strong className="font-semibold text-slate-900">{children}</strong>,
          em: ({ children }) => <em className="italic">{children}</em>,
          a: ({ children, href }) => (
            <a href={href} target="_blank" rel="noopener noreferrer" className="underline text-[#0a1f44] break-words">
              {children}
            </a>
          ),
          ul: ({ children }) => <ul className="list-disc pl-5 space-y-1">{children}</ul>,
          ol: ({ children }) => <ol className="list-decimal pl-5 space-y-1">{children}</ol>,
          li: ({ children }) => <li className="leading-relaxed">{children}</li>,
          blockquote: ({ children }) => (
            <blockquote className="border-l-2 border-slate-300 pl-3 text-slate-500">{children}</blockquote>
          ),
          hr: () => <hr className="border-slate-200 my-3" />,
          code: ({ className, children }) => {
            const isBlock = /language-/.test(className ?? '') || String(children).includes('\n');
            if (isBlock) {
              return (
                <code className="block font-mono text-xs bg-slate-900 text-slate-100 rounded-xl p-3 overflow-x-auto whitespace-pre">
                  {children}
                </code>
              );
            }
            return <code className="font-mono text-xs bg-slate-100 text-slate-800 rounded px-1 py-0.5">{children}</code>;
          },
          pre: ({ children }) => <div className="overflow-x-auto rounded-xl my-1">{children}</div>,
          table: ({ children }) => (
            <div className="overflow-x-auto my-2 rounded-xl border border-slate-200">
              <table className="min-w-full text-xs border-collapse">{children}</table>
            </div>
          ),
          thead: ({ children }) => <thead className="bg-slate-50">{children}</thead>,
          th: ({ children }) => (
            <th className="px-3 py-2 text-left font-semibold text-slate-700 border-b border-slate-200 whitespace-nowrap">
              {children}
            </th>
          ),
          td: ({ children }) => <td className="px-3 py-2 border-b border-slate-100 align-top">{children}</td>,
        }}
      >
        {content}
      </ReactMarkdown>
    </div>
  );
}

export default memo(MarkdownMessage);
