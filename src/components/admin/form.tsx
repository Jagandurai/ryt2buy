"use client";
import { useEffect, useRef, useState } from "react";
import type { MediaProfile } from "@/shared/constants";
import { toMajor, toMinor, useApi } from "./api";
import { ImageField, type Asset } from "./media";

export type Option = { value: string; label: string };
export type Field = {
  name: string;
  label: string;
  type?: "text" | "email" | "password" | "textarea" | "number" | "money" | "select" | "checkbox" | "date" | "richtext" | "image" | "remote" | "multi" | "lines";
  options?: Option[];
  from?: { path: string; text: string }; // remote options
  profile?: MediaProfile;
  profileFrom?: (values: Record<string, any>) => MediaProfile; // crop shape that depends on other fields
  required?: boolean;
  help?: string;
  wide?: boolean;
  placeholder?: string; // example shown inside the input itself
  pattern?: string; // browser-checked regular expression
  patternMessage?: string; // shown when the pattern is not met
  minLength?: number;
  maxLength?: number;
  scope?: { field: string; path: string; key: string }; // only offer options used by the rows picked in another field (nothing picked = everything)
  strip?: string; // regex source of characters removed while typing
  upper?: boolean; // store upper-case as typed
  step?: string; // wizard step this field belongs to, in long popup forms
};

export function RichText({ value, onChange }: { value: string; onChange: (html: string) => void }) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (ref.current && ref.current.innerHTML !== value) ref.current.innerHTML = value ?? "";
  }, [value]);
  const command = (name: string, argument?: string) => {
    ref.current?.focus();
    document.execCommand(name, false, argument);
    onChange(ref.current!.innerHTML);
  };
  const link = () => {
    const url = window.prompt("Link address (https://…)");
    if (url && /^(https?:|mailto:)/i.test(url)) command("createLink", url);
  };
  const tools: [string, string, string?][] = [
    ["B", "bold"], ["I", "italic"], ["H2", "formatBlock", "h2"], ["H3", "formatBlock", "h3"],
    ["¶", "formatBlock", "p"], ["• List", "insertUnorderedList"], ["1. List", "insertOrderedList"], ["Link", "link"],
  ];
  return (
    <div className="rounded-xl border border-slate-300 bg-white">
      <div className="flex flex-wrap gap-1.5 rounded-t-xl border-b border-slate-300 bg-slate-50 p-2">
        {tools.map(([text, name, argument]) => (
          <button key={text} type="button" className="min-w-8 cursor-pointer rounded-lg border border-slate-300 bg-white px-2.5 py-1 text-xs font-semibold shadow-xs hover:border-accent hover:text-accent"
            onMouseDown={(e) => e.preventDefault()} onClick={() => (name === "link" ? link() : command(name, argument))}>{text}</button>
        ))}
      </div>
      {/* The server sanitises this HTML before storing it. */}
      <div ref={ref} contentEditable role="textbox" aria-multiline="true" className="richtext min-h-40 p-3 text-sm outline-none"
        onInput={(e) => onChange(e.currentTarget.innerHTML)}
        onPaste={(e) => (e.preventDefault(), document.execCommand("insertText", false, e.clipboardData.getData("text/plain")))} />
    </div>
  );
}

/** Searchable checklist with chips: a friendlier replacement for a Ctrl-click multi select. */
function MultiPick({ options, value, onChange, placeholder, id }: { options: Option[]; value: string[]; onChange: (v: string[]) => void; placeholder?: string; id: string }) {
  const [q, setQ] = useState("");
  const chosen = new Set(value);
  const shown = options.filter((o) => o.label.toLowerCase().includes(q.trim().toLowerCase()));
  const toggle = (v: string) => onChange(chosen.has(v) ? value.filter((x) => x !== v) : [...value, v]);
  return (
    <div className="rounded-xl border border-slate-200 bg-white">
      <div className="flex items-center gap-2 border-b border-slate-100 p-2">
        <input id={id} type="search" className="input !mb-0 !h-9" placeholder={placeholder ?? "Search…"} value={q} onChange={(e) => setQ(e.target.value)} />
        {value.length > 0 && <button type="button" className="shrink-0 text-xs font-semibold text-accent hover:underline" onClick={() => onChange([])}>Clear</button>}
      </div>
      {value.length > 0 && (
        <div className="flex flex-wrap gap-1.5 border-b border-slate-100 p-2">
          {options.filter((o) => chosen.has(o.value)).map((o) => (
            <button type="button" key={o.value} onClick={() => toggle(o.value)} className="inline-flex items-center gap-1 rounded-full bg-accent/10 px-2.5 py-1 text-xs font-semibold text-accent hover:bg-accent/20">{o.label} <span aria-hidden>×</span></button>
          ))}
        </div>
      )}
      <ul className="max-h-44 overflow-y-auto p-1">
        {shown.map((o) => (
          <li key={o.value}>
            <label className="flex cursor-pointer items-center gap-2.5 rounded-lg px-2.5 py-2 text-sm hover:bg-slate-50">
              <input type="checkbox" className="h-4 w-4 accent-[var(--color-accent)]" checked={chosen.has(o.value)} onChange={() => toggle(o.value)} />
              <span className="min-w-0 flex-1 truncate">{o.label}</span>
            </label>
          </li>
        ))}
        {!shown.length && <li className="px-3 py-4 text-center text-xs text-slate-500">{options.length ? "No matches." : "Nothing to choose from yet."}</li>}
      </ul>
      <p className="border-t border-slate-100 px-3 py-1.5 text-xs text-slate-500">{value.length ? `${value.length} selected` : "None selected"}</p>
    </div>
  );
}

export function FieldInput({ field, value, onChange, values }: { field: Field; value: any; onChange: (v: any) => void; values?: Record<string, any> }) {
  const { data } = useApi(field.from ? field.from.path : null);
  const scoped = useApi(field.scope ? field.scope.path : null);
  const rows: any[] = Array.isArray(data) ? data : (data?.items ?? []);
  let options = field.from ? rows.map((r) => ({ value: r._id as string, label: r[field.from!.text] as string })) : (field.options ?? []);
  // Narrow to what the chosen rows (e.g. the selected products) actually use; nothing chosen shows everything.
  const picked: string[] = field.scope ? (values?.[field.scope.field] ?? []) : [];
  if (field.scope && picked.length) {
    const src: any[] = Array.isArray(scoped.data) ? scoped.data : (scoped.data?.items ?? []);
    const allowed = new Set(src.filter((r) => picked.includes(String(r._id))).map((r) => String(r[field.scope!.key] && typeof r[field.scope!.key] === "object" ? r[field.scope!.key]._id : r[field.scope!.key])));
    if (scoped.data) options = options.filter((o) => allowed.has(String(o.value)));
  }
  const optionKey = options.map((o) => o.value).join(",");
  useEffect(() => { // drop earlier picks that are no longer on offer
    if (field.scope && picked.length && Array.isArray(value) && value.some((v: string) => !options.some((o) => o.value === v)) && options.length) onChange(value.filter((v: string) => options.some((o) => o.value === v)));
  }, [optionKey]); // eslint-disable-line react-hooks/exhaustive-deps
  const type = field.type ?? "text";
  const common = { id: field.name, className: "input", required: field.required };
  const numeric = type === "money" || type === "number";

  if (type === "checkbox") {
    return (
      <div className="py-2 text-sm">
        <label className="flex items-center gap-2 font-medium">
          <input type="checkbox" className="h-4 w-4 accent-[var(--color-accent)]" checked={Boolean(value)} onChange={(e) => onChange(e.target.checked)} />
          {field.label}
        </label>
        {field.help && <p className="mt-1 text-xs text-slate-500">{field.help}</p>}
      </div>
    );
  }
  let control: React.ReactNode;
  if (type === "textarea" || type === "lines") {
    control = <textarea {...common} placeholder={field.placeholder} rows={type === "lines" ? 4 : 3} value={value ?? ""} onChange={(e) => onChange(e.target.value)} />;
  } else if (type === "richtext") control = <RichText value={value ?? ""} onChange={onChange} />;
  else if (type === "image") control = <ImageField profile={(field.profileFrom?.(values ?? {}) ?? field.profile)!} value={value ? [value] : []} onChange={(a: Asset[]) => onChange(a[0] ?? null)} />;
  else if (type === "select" || type === "remote") {
    control = (
      <select {...common} value={value ?? ""} onChange={(e) => onChange(e.target.value)}>
        <option value="">{field.required ? "Select…" : "None"}</option>
        {options.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
      </select>
    );
  } else if (type === "multi") {
    control = <MultiPick id={field.name} options={options} value={value ?? []} onChange={onChange} placeholder={field.placeholder} />;
  } else {
    control = (
      <input {...common} type={numeric ? "number" : type} min={numeric ? 0 : undefined} step={type === "money" ? "0.01" : type === "number" ? "any" : undefined}
        placeholder={field.placeholder} pattern={field.pattern} minLength={field.minLength} maxLength={field.maxLength} title={field.patternMessage}
        style={field.upper ? { textTransform: "uppercase" } : undefined}
        onInvalid={field.patternMessage ? (e) => (e.currentTarget.validity.valueMissing ? e.currentTarget.setCustomValidity("") : e.currentTarget.setCustomValidity(field.patternMessage!)) : undefined}
        autoComplete={type === "password" ? "new-password" : undefined} value={value ?? ""}
        onChange={(e) => { e.currentTarget.setCustomValidity(""); { let v = e.target.value; if (field.strip) v = v.replace(new RegExp(field.strip, "g"), ""); onChange(field.upper ? v.toUpperCase() : v); } }} />
    );
  }
  return (
    <div className="text-sm">
      <label htmlFor={field.name} className="mb-1 block font-medium">{field.label}{field.required && <span className="text-red-600"> *</span>}</label>
      {control}
      {field.help && <p className="mt-1 text-xs text-slate-500">{field.help}</p>}
    </div>
  );
}

const idOf = (v: any) => (v && typeof v === "object" ? v._id : v);

/** Database record to editable form values. */
export function toForm(fields: Field[], record: any = {}) {
  return Object.fromEntries(
    fields.map((f) => {
      const v = record?.[f.name];
      if (f.type === "money") return [f.name, toMajor(v)];
      if (f.type === "date") return [f.name, v ? String(v).slice(0, 10) : ""];
      if (f.type === "multi") return [f.name, (v ?? []).map(idOf)];
      if (f.type === "lines") return [f.name, (v ?? []).join("\n")];
      if (f.type === "checkbox") return [f.name, Boolean(v)];
      if (f.type === "image") return [f.name, v && typeof v === "object" ? v : null];
      return [f.name, idOf(v) ?? ""];
    }),
  );
}

/** Editable form values to the API payload. */
export function fromForm(fields: Field[], values: Record<string, any>) {
  const out: Record<string, any> = {};
  for (const f of fields) {
    const v = values[f.name];
    if (f.type === "money") out[f.name] = toMinor(v);
    else if (f.type === "number") out[f.name] = Number(v || 0);
    else if (f.type === "date") out[f.name] = v || null;
    else if (f.type === "image") out[f.name] = v?._id ?? null;
    else if (f.type === "remote") out[f.name] = v || null;
    else if (f.type === "lines") out[f.name] = String(v ?? "").split(/[\n,]+/).map((s) => s.trim()).filter(Boolean);
    else if ((f.type === "password" || f.type === "select") && !v) continue;
    else out[f.name] = v;
  }
  return out;
}

export function FormFields({ fields, values, set }: { fields: Field[]; values: Record<string, any>; set: (name: string, v: any) => void }) {
  return (
    <div className="grid gap-4 sm:grid-cols-2">
      {fields.map((f) => (
        <div key={f.name} className={f.wide || ["textarea", "richtext", "image", "lines"].includes(f.type ?? "") ? "sm:col-span-2" : ""}>
          <FieldInput field={f} value={values[f.name]} values={values} onChange={(v) => set(f.name, v)} />
        </div>
      ))}
    </div>
  );
}

export function useForm(initial: Record<string, any>) {
  const [values, setValues] = useState(initial);
  const [dirty, setDirty] = useState(false);
  const set = (name: string, value: any) => (setValues((v) => ({ ...v, [name]: value })), setDirty(true));
  const reset = (next: Record<string, any>) => (setValues(next), setDirty(false));
  return { values, set, dirty, reset };
}
