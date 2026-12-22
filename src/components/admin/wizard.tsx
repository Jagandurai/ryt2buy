"use client";
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { LuArrowLeft, LuArrowRight, LuCheck } from "react-icons/lu";

export type Step = { title: string; content: React.ReactNode };

const invalidIn = (panel: HTMLElement | null) =>
  panel?.querySelector<HTMLInputElement>("input:invalid, select:invalid, textarea:invalid") ?? null;

/**
 * Horizontal multi-step form. Every step stays mounted, so nothing typed is lost,
 * and the browser's own validation rules decide whether a step may be left.
 */
export function Wizard({ steps, onSubmit, cancel, actions, fill }: {
  steps: Step[];
  onSubmit: (e: React.FormEvent<HTMLFormElement>) => void;
  cancel: React.ReactNode;
  actions: React.ReactNode; // the submit button(s), shown on the last step only
  fill?: boolean; // fill a fixed-height popup and scroll inside it
}) {
  const [current, setCurrent] = useState(0);
  const [skippable, setSkippable] = useState(false);
  const [report, setReport] = useState(0);
  const panels = useRef<(HTMLDivElement | null)[]>([]);
  const body = useRef<HTMLDivElement>(null);
  const last = current === steps.length - 1;

  // A step can be skipped only when it holds no mandatory field right now.
  useLayoutEffect(() => {
    setSkippable(!panels.current[current]?.querySelector("[required]"));
  });
  useEffect(() => {
    body.current?.scrollTo(0, 0);
  }, [current]);
  // Runs after the step is visible, which the browser needs to point at a field.
  useEffect(() => {
    if (report) invalidIn(panels.current[current])?.reportValidity();
  }, [report]); // eslint-disable-line react-hooks/exhaustive-deps

  /** Moves forward only past valid steps; going back is always allowed. */
  const go = (target: number) => {
    for (let i = current; i < target; i++) {
      if (invalidIn(panels.current[i])) {
        setCurrent(i);
        setReport((n) => n + 1);
        return;
      }
    }
    setCurrent(target);
  };

  return (
    <form
      noValidate
      className={fill ? "flex min-h-0 flex-1 flex-col" : ""}
      onSubmit={(e) => {
        e.preventDefault();
        if (!last) return go(current + 1);
        const bad = panels.current.findIndex((p) => invalidIn(p));
        if (bad >= 0) {
          setCurrent(bad);
          setReport((n) => n + 1);
          return;
        }
        onSubmit(e);
      }}
      onKeyDown={(e) => {
        const target = e.target as HTMLInputElement;
        if (e.key !== "Enter" || e.defaultPrevented || last || target.tagName !== "INPUT" || target.type === "file") return;
        e.preventDefault();
        go(current + 1);
      }}
    >
      <ol className="brand-panel mb-4 flex shrink-0 items-start rounded-2xl px-2 py-3 text-white sm:px-4" aria-label="Form progress">
        {steps.map((step, i) => (
          <li key={step.title} className="relative flex flex-1 justify-center">
            {i > 0 && <span aria-hidden className={`absolute top-4 right-1/2 h-0.5 w-full -translate-y-1/2 ${i <= current ? "bg-highlight" : "bg-white/20"}`} />}
            <button type="button" aria-label={`Step ${i + 1}: ${step.title}`} aria-current={i === current ? "step" : undefined}
              onClick={() => go(i)} className="relative z-10 flex cursor-pointer flex-col items-center gap-1.5">
              <span className={`grid h-8 w-8 place-items-center rounded-full text-sm font-bold transition ${i === current ? "bg-white text-brand ring-4 ring-highlight/50" : i < current ? "bg-highlight text-white" : "bg-brand-dark text-white/70 ring-1 ring-white/30"}`}>
                {i < current ? <LuCheck /> : i + 1}
              </span>
              <span className={`hidden text-center text-xs sm:block ${i === current ? "font-semibold" : "text-white/65"}`}>{step.title}</span>
            </button>
          </li>
        ))}
      </ol>
      <p className="mb-3 text-sm font-semibold sm:hidden">{steps[current].title}</p>

      <div ref={body} className={fill ? "min-h-0 flex-1 overflow-y-auto px-1 pb-1" : ""}>
        {steps.map((step, i) => (
          <div key={step.title} ref={(el) => void (panels.current[i] = el)} hidden={i !== current} role="group" aria-label={step.title}>
            {step.content}
          </div>
        ))}
      </div>

      <div className={`flex shrink-0 flex-wrap items-center gap-2 border-t border-slate-200 pt-3 ${fill ? "mt-3" : "sticky bottom-0 z-10 mt-4 rounded-2xl border bg-white/95 p-3"}`}>
        {cancel}
        <span className="mr-auto text-xs text-slate-500">Step {current + 1} of {steps.length}</span>
        {current > 0 && <button key="back" type="button" className="btn" onClick={() => setCurrent(current - 1)}><LuArrowLeft /> Back</button>}
        {!last && skippable && <button key="skip" type="button" className="btn" onClick={() => setCurrent(current + 1)}>Skip</button>}
        {/* Distinct keys stop a click on Next from landing on the submit button that replaces it. */}
        {last ? <div key="submit" className="flex gap-2">{actions}</div>
          : <button key="next" type="button" className="btn btn-primary" onClick={() => go(current + 1)}>Next <LuArrowRight /></button>}
      </div>
    </form>
  );
}
