import { useEffect, useRef, useState, type ReactNode } from 'react';

interface AnimatedNumberProps {
  value: number;
  duration?: number;
  className?: string;
}

export function AnimatedNumber({ value, duration = 900, className }: AnimatedNumberProps) {
  const [displayValue, setDisplayValue] = useState(value);
  const previousValue = useRef(value);

  useEffect(() => {
    const startValue = previousValue.current;
    previousValue.current = value;

    if (startValue === value || window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
      setDisplayValue(value);
      return;
    }

    const startTime = performance.now();
    let frameId = 0;
    const animate = (now: number) => {
      const progress = Math.min((now - startTime) / duration, 1);
      const eased = 1 - Math.pow(1 - progress, 3);
      setDisplayValue(Math.round(startValue + (value - startValue) * eased));
      if (progress < 1) frameId = requestAnimationFrame(animate);
    };

    frameId = requestAnimationFrame(animate);
    return () => cancelAnimationFrame(frameId);
  }, [duration, value]);

  return <span className={className}>{displayValue.toLocaleString('en-IN')}</span>;
}

export function PageTransition({ pageKey, children }: { pageKey: string; children: ReactNode }) {
  return <div key={pageKey} className="animate-page-enter h-full">{children}</div>;
}

export function ButtonSpinner() {
  return <span className="animate-spinner inline-block w-4 h-4 rounded-full border-2 border-current border-r-transparent" aria-label="Loading" />;
}

export function AiThinkingIndicator() {
  return (
    <div className="flex items-center gap-2 text-xs text-slate-500" role="status" aria-label="AI is thinking">
      <span className="flex gap-1">
        <span className="w-1.5 h-1.5 rounded-full bg-teal-500 animate-thinking-dot" />
        <span className="w-1.5 h-1.5 rounded-full bg-teal-500 animate-thinking-dot [animation-delay:120ms]" />
        <span className="w-1.5 h-1.5 rounded-full bg-teal-500 animate-thinking-dot [animation-delay:240ms]" />
      </span>
      Thinking...
    </div>
  );
}

export function LoadingSkeleton({ className = '' }: { className?: string }) {
  return <div className={`animate-shimmer rounded-lg bg-slate-200/80 ${className}`} aria-hidden="true" />;
}
