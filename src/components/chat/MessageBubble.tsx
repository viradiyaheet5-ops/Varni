import { useState } from 'react';
import { Copy, Check, ThumbsUp, ThumbsDown, BookOpen } from 'lucide-react';
import MarkdownMessage from './MarkdownMessage';
import type { AiFeedback } from '@/types';

interface MessageBubbleProps {
  role: 'user' | 'assistant';
  content: string;
  citations?: string[];
  onFeedback?: (rating: AiFeedback['rating']) => void;
}

export default function MessageBubble({ role, content, citations, onFeedback }: MessageBubbleProps) {
  const [copied, setCopied] = useState(false);
  const [rated, setRated] = useState<AiFeedback['rating'] | null>(null);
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

  const handleRate = (rating: AiFeedback['rating']) => {
    setRated(rating);
    onFeedback?.(rating);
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
        <div className="mt-1 flex items-center gap-1 flex-wrap px-1">
          <button
            onClick={handleCopy}
            aria-label="Copy response"
            className="inline-flex items-center gap-1 text-[11px] font-medium text-slate-400 hover:text-slate-600 px-1.5 py-1.5 rounded-lg hover:bg-slate-100 transition-colors min-h-[32px]"
          >
            {copied ? <Check className="w-3 h-3 text-emerald-600" /> : <Copy className="w-3 h-3" />}
            {copied ? 'Copied' : 'Copy'}
          </button>
          {onFeedback && (
            <>
              <button
                onClick={() => !rated && handleRate('helpful')}
                disabled={rated !== null}
                aria-label="Helpful response"
                className={`inline-flex items-center gap-1 text-[11px] font-medium px-1.5 py-1.5 rounded-lg transition-colors min-h-[32px] disabled:cursor-default ${
                  rated === 'helpful' ? 'text-emerald-600 bg-emerald-50' : 'text-slate-400 hover:text-slate-600 hover:bg-slate-100'
                }`}
              >
                <ThumbsUp className="w-3 h-3" /> Helpful
              </button>
              <button
                onClick={() => !rated && handleRate('not_helpful')}
                disabled={rated !== null}
                aria-label="Not helpful response"
                className={`inline-flex items-center gap-1 text-[11px] font-medium px-1.5 py-1.5 rounded-lg transition-colors min-h-[32px] disabled:cursor-default ${
                  rated === 'not_helpful' ? 'text-rose-600 bg-rose-50' : 'text-slate-400 hover:text-slate-600 hover:bg-slate-100'
                }`}
              >
                <ThumbsDown className="w-3 h-3" /> Not helpful
              </button>
            </>
          )}
        </div>
      )}

      {!isUser && citations && citations.length > 0 && (
        <p className="mt-0.5 px-1 flex items-start gap-1 text-[11px] text-slate-400">
          <BookOpen className="w-3 h-3 flex-shrink-0 mt-0.5" />
          <span>Sources: {citations.join(' · ')}</span>
        </p>
      )}
    </div>
  );
}
