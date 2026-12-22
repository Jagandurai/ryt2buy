"use client";
import { useCallback, useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";

type Item = { id: string; number: string; subject: string; from: string; preview: string; at: string };

/** Count of unread messages, for badges. */
export function useUnreadCount(key: string) {
  const [n, setN] = useState(0);
  useEffect(() => {
    const read = () => setN(Number(sessionStorage.getItem(`unread:${key}`) || 0));
    read();
    window.addEventListener(`unread:${key}`, read);
    return () => window.removeEventListener(`unread:${key}`, read);
  }, [key]);
  return n;
}

/**
 * Polls for new messages and shows a chat-style pop-up in the top-right corner.
 * Each message pops up once per browser session; clicking opens the conversation.
 */
export function MessageToasts({ storageKey, fetcher, hrefFor, label }: {
  storageKey: string; fetcher: () => Promise<{ count: number; items: Item[] }>; hrefFor: (id: string) => string; label: string;
}) {
  const router = useRouter();
  const [shown, setShown] = useState<(Item & { k: string })[]>([]);
  const seen = useRef<Set<string>>(new Set());
  const fetchRef = useRef(fetcher);
  fetchRef.current = fetcher;

  const dismiss = useCallback((k: string) => setShown((s) => s.filter((x) => x.k !== k)), []);

  useEffect(() => {
    try { seen.current = new Set(JSON.parse(sessionStorage.getItem(`seen:${storageKey}`) || "[]")); } catch { /* ignore */ }
    let live = true;
    const tick = async () => {
      if (document.hidden) return;
      try {
        const r = await fetchRef.current();
        if (!live) return;
        sessionStorage.setItem(`unread:${storageKey}`, String(r.count));
        window.dispatchEvent(new Event(`unread:${storageKey}`));
        const fresh = r.items.filter((i) => !seen.current.has(`${i.id}|${i.at}`));
        if (!fresh.length) return;
        fresh.forEach((i) => seen.current.add(`${i.id}|${i.at}`));
        sessionStorage.setItem(`seen:${storageKey}`, JSON.stringify([...seen.current].slice(-100)));
        setShown((s) => [...fresh.slice(0, 3).map((i) => ({ ...i, k: `${i.id}|${i.at}` })), ...s].slice(0, 4));
        fresh.slice(0, 3).forEach((i) => setTimeout(() => dismiss(`${i.id}|${i.at}`), 9000));
      } catch { /* offline or signed out: try again next time */ }
    };
    tick();
    const t = setInterval(tick, 20000);
    const vis = () => !document.hidden && tick();
    document.addEventListener("visibilitychange", vis);
    return () => { live = false; clearInterval(t); document.removeEventListener("visibilitychange", vis); };
  }, [storageKey, dismiss]);

  if (!shown.length) return null;
  return (
    <div className="msgt-wrap" aria-live="polite">
      {shown.map((m) => (
        <div key={m.k} className="msgt" role="button" tabIndex={0}
          onClick={() => { dismiss(m.k); router.push(hrefFor(m.id)); }}
          onKeyDown={(e) => e.key === "Enter" && (dismiss(m.k), router.push(hrefFor(m.id)))}>
          <span className="msgt-ic">{String(m.from || "?").charAt(0).toUpperCase()}</span>
          <span className="msgt-tx">
            <b>{m.from || label}</b>
            <i>{m.number} · {m.subject}</i>
            <em>{m.preview}</em>
          </span>
          <button type="button" aria-label="Dismiss" onClick={(e) => { e.stopPropagation(); dismiss(m.k); }}>×</button>
        </div>
      ))}
    </div>
  );
}
