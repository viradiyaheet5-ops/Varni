import { useState } from 'react';
import { Copy, Check } from 'lucide-react';
import MarkdownMessage from './MarkdownMessage';

interface MessageBubbleProps {
  role: 'user' | 'assistant';
  content: string;
}

export default function MessageBubble({ role, content }: MessageBubbleProps) {
  const [copied, setCopied] = useState(false);
  const isUser = role === 'user';

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(content);
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    } catch {
      /* clipboard unavailable (insecure context) — button is a no-op */
    }
  };

  return (
    <div className={`flex flex-col animate-page-enter ${isUser ? 'items-end' : 'items-start'}`}>
      <div
        className={`max-w-[88%] sm:max-w-[80%] rounded-2xl px-4 py-2.5 text-sm ${
          isUser
            ? 'bg-[#0a1f44] text-white rounded-br-md'
            : 'bg-white border border-slate-200 text-slate-800 rounded-bl-md shadow-[0_2px_8px_rgba(30,63,49,0.06)]'
        }`}
      >
        {isUser ? (
          <p className="whitespace-pre-wrap break-words leading-relaxed">{content}</p>
        ) : (
          <MarkdownMessage content={content} />
        )}
      </div>
      {!isUser && (
        <button
          onClick={handleCopy}
          aria-label="Copy response"
          className="mt-1 inline-flex items-center gap-1 text-[11px] font-medium text-slate-400 hover:text-slate-600 px-2 py-1 rounded-lg hover:bg-slate-100 transition-colors min-h-[32px]"
        >
          {copied ? <Check className="w-3 h-3 text-emerald-600" /> : <Copy className="w-3 h-3" />}
          {copied ? 'Copied' : 'Copy'}
        </button>
      )}
    </div>
  );
}
