"use client";
import { useCallback, useEffect, useRef, useState } from "react";
import { LuChevronDown, LuChevronUp } from "react-icons/lu";

/** A scrolling area with no scrollbar: soft fades and arrows show that there is more. */
export function ScrollArea({ children, className = "" }: { children: React.ReactNode; className?: string }) {
  const ref = useRef<HTMLElement>(null);
  const [more, setMore] = useState({ up: false, down: false });

  const measure = useCallback(() => {
    const el = ref.current;
    if (!el) return;
    const next = { up: el.scrollTop > 4, down: el.scrollTop + el.clientHeight < el.scrollHeight - 4 };
    setMore((now) => (now.up === next.up && now.down === next.down ? now : next));
  }, []);

  useEffect(() => {
    const el = ref.current!;
    const observer = new ResizeObserver(measure);
    observer.observe(el);
    // Keep the current page's menu item in view.
    el.querySelector("[aria-current='page']")?.scrollIntoView({ block: "nearest" });
    measure();
    return () => observer.disconnect();
  }, [measure]);

  const arrow = (direction: "up" | "down") => (
    <div className={`pointer-events-none absolute inset-x-0 z-10 flex h-12 justify-center from-brand-dark/95 to-transparent ${direction === "up" ? "top-0 items-start bg-gradient-to-b" : "bottom-0 items-end bg-gradient-to-t"}`}>
      <button type="button" tabIndex={-1} aria-label={`Scroll ${direction}`}
        className="pointer-events-auto mb-1 grid h-6 w-6 cursor-pointer place-items-center rounded-full border border-white/20 bg-white/15 text-white backdrop-blur hover:bg-white/30"
        onClick={() => ref.current?.scrollBy({ top: direction === "up" ? -200 : 200, behavior: "smooth" })}>
        {direction === "up" ? <LuChevronUp size={14} /> : <LuChevronDown size={14} className="animate-bounce" />}
      </button>
    </div>
  );

  return (
    <div className="relative min-h-0 flex-1">
      {more.up && arrow("up")}
      <nav ref={ref} onScroll={measure} className={`h-full overflow-y-auto [&_a]:scroll-my-14 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden ${className}`}>
        {children}
      </nav>
      {more.down && arrow("down")}
    </div>
  );
}
