import { useEffect, useRef, type ReactNode } from 'react';

interface ChatShellProps {
  /** Fixed content rendered above the message list (title bar, banners, stats). */
  header?: ReactNode;
  /** Fixed composer rendered below the message list. */
  composer?: ReactNode;
  /** Values whose change should auto-scroll to the newest message (only when already near the bottom). */
  scrollDeps: unknown[];
  children: ReactNode;
}

/**
 * Full-viewport chat surface: sits between the app header and the mobile
 * bottom nav, scrolls messages independently, and keeps the composer pinned.
 */
export default function ChatShell({ header, composer, scrollDeps, children }: ChatShellProps) {
  const scrollRef = useRef<HTMLDivElement>(null);
  const stickToBottomRef = useRef(true);
  const firstScrollRef = useRef(true);
  const prevDepsKeyRef = useRef<string | null>(null);

  const depsKey = JSON.stringify(scrollDeps);

  useEffect(() => {
    const depsChanged = prevDepsKeyRef.current !== depsKey;
    prevDepsKeyRef.current = depsKey;

    const el = scrollRef.current;
    if (!el) return;

    if (!firstScrollRef.current && (!depsChanged || !stickToBottomRef.current)) return;

    el.scrollTo({ top: el.scrollHeight, behavior: firstScrollRef.current ? 'auto' : 'smooth' });
    firstScrollRef.current = false;
  }, [depsKey]);

  const handleScroll = () => {
    const el = scrollRef.current;
    if (!el) return;
    stickToBottomRef.current = el.scrollHeight - el.scrollTop - el.clientHeight < 96;
  };

  return (
    <div className="fixed inset-0 z-10 flex flex-col pointer-events-none bg-[#f7f9f6] pt-[calc(env(safe-area-inset-top)+3.25rem)] sm:pt-[calc(env(safe-area-inset-top)+3.5rem)] pb-[calc(env(safe-area-inset-bottom)+3.25rem)] lg:pb-0 lg:pl-64">
      <div className="pointer-events-auto flex flex-col flex-1 min-h-0 max-w-full">
        {header}
        <div
          ref={scrollRef}
          onScroll={handleScroll}
          className="flex-1 min-h-0 overflow-y-auto overscroll-contain px-3 sm:px-4 py-4"
        >
          <div className="max-w-2xl mx-auto w-full space-y-3">{children}</div>
        </div>
        {composer}
      </div>
    </div>
  );
}
