"use client";
import { createContext, useCallback, useContext, useEffect, useRef, useState } from "react";
import { LuInbox, LuX } from "react-icons/lu";
import { label } from "./api";

type Toast = { id: number; text: string; bad: boolean };
type Ask = { title: string; message?: string; danger?: boolean; input?: string; confirm?: string };
type Ui = {
  toast: (text: string, bad?: boolean) => void;
  ask: (options: Ask) => Promise<string | null>;
  /** Runs an action, showing its result as a toast. Returns false if it failed. */
  run: (action: () => Promise<unknown>, success?: string) => Promise<boolean>;
};
const Context = createContext<Ui>(null!);
export const useUi = () => useContext(Context);

export function UiProvider({ children }: { children: React.ReactNode }) {
  const [toasts, setToasts] = useState<Toast[]>([]);
  const [dialog, setDialog] = useState<(Ask & { done: (v: string | null) => void }) | null>(null);
  const [value, setValue] = useState("");

  const toast = useCallback((text: string, bad = false) => {
    const id = Date.now() + Math.random();
    setToasts((t) => [...t, { id, text, bad }]);
    setTimeout(() => setToasts((t) => t.filter((x) => x.id !== id)), bad ? 7000 : 3500);
  }, []);
  const ask = useCallback((options: Ask) => new Promise<string | null>((done) => (setValue(""), setDialog({ ...options, done }))), []);
  const run = useCallback(async (action: () => Promise<unknown>, success?: string) => {
    try {
      await action();
      if (success) toast(success);
      return true;
    } catch (error: any) {
      toast(error.message, true);
      return false;
    }
  }, [toast]);
  const close = (result: string | null) => {
    dialog?.done(result);
    setDialog(null);
  };

  return (
    <Context.Provider value={{ toast, ask, run }}>
      {children}
      {dialog && (
        <Modal title={dialog.title} onClose={() => close(null)}>
          <form onSubmit={(e) => (e.preventDefault(), close(value))}>
            {dialog.message && <p className="text-sm text-slate-600">{dialog.message}</p>}
            {dialog.input && (
              <label className="mt-3 block text-sm font-medium">
                {dialog.input}
                <input className="input mt-1" required autoFocus value={value} onChange={(e) => setValue(e.target.value)} />
              </label>
            )}
            <div className="mt-5 flex justify-end gap-2">
              <button type="button" className="btn" onClick={() => close(null)}>Cancel</button>
              <button className={`btn ${dialog.danger ? "btn-danger" : "btn-primary"}`}>{dialog.confirm ?? "Confirm"}</button>
            </div>
          </form>
        </Modal>
      )}
      <div aria-live="polite" className="fixed right-4 bottom-4 z-[60] space-y-2">
        {toasts.map((t) => (
          <div key={t.id} className={`max-w-sm rounded-lg px-4 py-3 text-sm text-white shadow-lg ${t.bad ? "bg-red-600" : "bg-brand"}`}>{t.text}</div>
        ))}
      </div>
    </Context.Provider>
  );
}

/**
 * Ref for a dropdown placed inside a `relative` wrapper: opens it upward when there is
 * not enough room below, so it never stretches the page.
 */
export function fitPopup(el: HTMLElement | null) {
  if (!el?.parentElement) return;
  el.style.maxHeight = "";
  const anchor = el.parentElement.getBoundingClientRect();
  const below = window.innerHeight - anchor.bottom - 12;
  const above = anchor.top - 84; // clear of the sticky page header
  const up = el.scrollHeight > below && above > below;
  Object.assign(el.style, {
    top: up ? "auto" : "100%", bottom: up ? "100%" : "auto", marginBottom: up ? "0.25rem" : "",
    maxHeight: `${Math.max(120, up ? above : below)}px`, overflowY: "auto",
  });
}

const openModals: object[] = [];

export function Modal({ title, children, onClose, wide, tall, full }: { title: string; children: React.ReactNode; onClose: () => void; wide?: boolean; tall?: boolean; full?: boolean }) {
  const close = useRef(onClose);
  useEffect(() => {
    close.current = onClose;
  });
  useEffect(() => {
    // With popups stacked, Escape closes only the one on top.
    const self = {};
    openModals.push(self);
    const key = (e: KeyboardEvent) => e.key === "Escape" && openModals.at(-1) === self && close.current();
    window.addEventListener("keydown", key);
    return () => {
      openModals.splice(openModals.indexOf(self), 1);
      window.removeEventListener("keydown", key);
    };
  }, []);
  return (
    <div className={`fixed inset-0 z-50 flex justify-center overflow-y-auto bg-black/50 p-3 sm:p-8 ${tall ? "items-center" : "items-start"}`}>
      <div role="dialog" aria-modal="true" aria-label={title} className={`w-full rounded-xl bg-white p-5 shadow-xl ${full ? "max-w-6xl" : wide ? "max-w-3xl" : "max-w-md"} ${tall ? "flex h-[min(42rem,calc(100dvh-1.5rem))] flex-col" : ""}`}>
        <div className="mb-4 flex items-center justify-between">
          <h2 className="text-lg font-semibold">{title}</h2>
          <button type="button" aria-label="Close" className="cursor-pointer rounded p-1 hover:bg-slate-100" onClick={onClose}><LuX /></button>
        </div>
        {children}
      </div>
    </div>
  );
}

const TONES: Record<string, string> = {
  green: "bg-emerald-100 text-emerald-800",
  amber: "bg-amber-100 text-amber-800",
  red: "bg-red-100 text-red-800",
  grey: "bg-slate-100 text-slate-700",
};
const GREEN = ["active", "published", "approved", "paid", "delivered", "resolved", "cod_collected", "processed", "ready", "sent"];
const RED = ["cancelled", "rejected", "failed", "archived", "high"];
const AMBER = ["pending", "placed", "open", "requested", "in_progress", "cod_pending", "draft", "processing"];

export function Badge({ value }: { value?: string }) {
  if (!value) return null;
  const tone = GREEN.includes(value) ? "green" : RED.includes(value) ? "red" : AMBER.includes(value) ? "amber" : "grey";
  return <span className={`inline-block rounded-full px-2 py-0.5 text-xs font-medium whitespace-nowrap ${TONES[tone]}`}>{label(value)}</span>;
}

export const Skeleton = ({ rows = 4 }: { rows?: number }) => (
  <div aria-busy="true" className="animate-pulse space-y-3">
    {Array.from({ length: rows }, (_, i) => <div key={i} className="h-10 rounded-lg bg-slate-200" />)}
  </div>
);

export const Empty = ({ text = "Nothing here yet." }: { text?: string }) => (
  <div className="py-12 text-center text-slate-500">
    <LuInbox size={36} className="mx-auto mb-2 opacity-50" />
    <p className="text-sm">{text}</p>
  </div>
);

export const ErrorNote = ({ message }: { message?: string }) =>
  message ? <p role="alert" className="mb-3 rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700">{message}</p> : null;

export function PageHeader({ title, crumbs, children }: { title: string; crumbs?: [string, string?][]; children?: React.ReactNode }) {
  return (
    <div className="mb-5 flex flex-wrap items-center justify-between gap-3">
      <div>
        {crumbs && (
          <nav aria-label="Breadcrumb" className="mb-1 text-xs text-slate-500">
            {crumbs.map(([text, href], i) => (
              <span key={text}>{i > 0 && " / "}{href ? <a className="hover:underline" href={href}>{text}</a> : text}</span>
            ))}
          </nav>
        )}
        <h1 className="text-2xl font-bold">{title}</h1>
      </div>
      <div className="flex flex-wrap gap-2">{children}</div>
    </div>
  );
}

export function Tabs({ tabs, value, onChange }: { tabs: string[]; value: string; onChange: (tab: string) => void }) {
  return (
    <div role="tablist" className="mb-4 flex gap-1 overflow-x-auto border-b border-slate-200">
      {tabs.map((tab) => (
        <button key={tab} type="button" role="tab" aria-selected={tab === value} onClick={() => onChange(tab)}
          className={`cursor-pointer border-b-2 px-3 py-2 text-sm font-medium whitespace-nowrap ${tab === value ? "border-accent text-accent" : "border-transparent text-slate-500"}`}>
          {tab}
        </button>
      ))}
    </div>
  );
}

/** Warns before leaving the page with unsaved edits. */
export function useUnsavedWarning(dirty: boolean) {
  useEffect(() => {
    if (!dirty) return;
    const warn = (e: BeforeUnloadEvent) => e.preventDefault();
    const click = (e: MouseEvent) => {
      const link = (e.target as HTMLElement).closest("a[href]");
      if (link && link.getAttribute("target") !== "_blank" && !window.confirm("Discard unsaved changes?")) {
        e.preventDefault();
        e.stopPropagation();
      }
    };
    window.addEventListener("beforeunload", warn);
    document.addEventListener("click", click, true);
    return () => {
      window.removeEventListener("beforeunload", warn);
      document.removeEventListener("click", click, true);
    };
  }, [dirty]);
}
