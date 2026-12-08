import { useEffect, useRef } from 'react';
import { Send, Loader2 } from 'lucide-react';

interface ChatComposerProps {
  value: string;
  onChange: (value: string) => void;
  onSend: () => void;
  sending?: boolean;
  disabled?: boolean;
  placeholder?: string;
}

export default function ChatComposer({
  value,
  onChange,
  onSend,
  sending = false,
  disabled = false,
  placeholder = 'Type a message...',
}: ChatComposerProps) {
  const textareaRef = useRef<HTMLTextAreaElement>(null);

  useEffect(() => {
    const el = textareaRef.current;
    if (!el) return;
    el.style.height = 'auto';
    el.style.height = `${Math.min(el.scrollHeight, 160)}px`;
  }, [value]);

  const canSend = !sending && !disabled && value.trim().length > 0;

  const submit = () => {
    if (!canSend) return;
    onSend();
  };

  return (
    <div className="flex-shrink-0 border-t border-slate-200 bg-white px-3 sm:px-4 pt-2.5 pb-3">
      <div className="max-w-2xl mx-auto w-full flex items-end gap-2">
        <textarea
          ref={textareaRef}
          value={value}
          onChange={(e) => onChange(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && !e.shiftKey) {
              e.preventDefault();
              submit();
            }
          }}
          placeholder={placeholder}
          rows={1}
          disabled={sending || disabled}
          className="flex-1 resize-none px-3.5 py-2.5 rounded-2xl border border-slate-200 focus:border-[#0a1f44] focus:ring-2 focus:ring-[#0a1f44]/10 outline-none text-base lg:text-sm text-slate-900 placeholder:text-slate-400 min-h-[44px] max-h-40 leading-snug"
        />
        <button
          onClick={submit}
          disabled={!canSend}
          aria-label="Send message"
          className="flex items-center justify-center w-11 h-11 rounded-full bg-[#0a1f44] text-white hover:bg-[#0f2956] disabled:opacity-40 flex-shrink-0 active:scale-95 transition-transform"
        >
          {sending ? <Loader2 className="w-4 h-4 animate-spin" /> : <Send className="w-4 h-4" />}
        </button>
      </div>
    </div>
  );
}
