"use client";
import Link from "next/link";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { LuArrowDown, LuArrowUp, LuDownload, LuPencil, LuPlus, LuTrash2 } from "react-icons/lu";
import { api, label, useApi } from "./api";
import { FormFields, fromForm, toForm, useForm, type Field } from "./form";
import { PageHero, type Hero } from "./page-hero";
import { useMe } from "./shell";
import { Wizard } from "./wizard";
import { Empty, ErrorNote, Modal, PageHeader, Skeleton, useUi, useUnsavedWarning } from "./ui";

export type Column = { header: string; cell: (row: any) => React.ReactNode; sort?: string };
export type Filter = { key: string; label: string; options: readonly string[] | { value: string; label: string }[] };

/** Search, filters, sorting and pagination live in the URL so views can be linked and refreshed. */
export function useQuery() {
  const router = useRouter();
  const pathname = usePathname();
  const params = useSearchParams();
  const set = (changes: Record<string, string>) => {
    const next = new URLSearchParams(params);
    for (const [key, value] of Object.entries(changes)) {
      if (value) next.set(key, value);
      else next.delete(key);
    }
    if (!("page" in changes)) next.delete("page");
    router.replace(`${pathname}?${next}`, { scroll: false });
  };
  return { params, set };
}

export function ResourceList({ endpoint, columns, filters = [], search = true, dates, actions, reloadKey = 0 }: {
  endpoint: string; columns: Column[]; filters?: Filter[]; search?: boolean; dates?: boolean;
  actions?: (row: any, reload: () => void) => React.ReactNode; reloadKey?: number;
}) {
  const { params, set } = useQuery();
  const { data, error, loading, reload } = useApi(`${endpoint}?${params}`);
  const [term, setTerm] = useState(params.get("q") ?? "");
  // Keeps the current rows on screen while the next search loads, so the table does not flash.
  const [last, setLast] = useState<any>();
  if (data && data !== last) setLast(data);
  const view = data ?? (loading ? last : undefined);

  // Search as the user types, after a 300ms pause. An emptied box resets at once.
  const apply = useRef(() => {});
  useEffect(() => {
    apply.current = () => {
      if (term.trim() !== (params.get("q") ?? "")) set({ q: term.trim() });
    };
  });
  useEffect(() => {
    const timer = setTimeout(() => apply.current(), term.trim() ? 300 : 0);
    return () => clearTimeout(timer);
  }, [term]);
  const [sortField, direction] = (params.get("sort") ?? "").split(":");

  useEffect(() => {
    if (reloadKey) reload();
  }, [reloadKey, reload]);

  return (
    <div className="card">
      <div className="mb-4 flex flex-wrap gap-2">
        {search && (
          <form className="flex min-w-48 flex-1" role="search" onSubmit={(e) => (e.preventDefault(), apply.current())}>
            <input className="input" type="search" placeholder="Search…" aria-label="Search" value={term} onChange={(e) => setTerm(e.target.value)} />
          </form>
        )}
        {filters.map((f) => (
          <select key={f.key} aria-label={f.label} className="input !w-auto" value={params.get(f.key) ?? ""} onChange={(e) => set({ [f.key]: e.target.value })}>
            <option value="">{f.label}: all</option>
            {f.options.map((o) => {
              const option = typeof o === "string" ? { value: o, label: label(o) } : o;
              return <option key={option.value} value={option.value}>{option.label}</option>;
            })}
          </select>
        ))}
        {dates && ["from", "to"].map((key) => (
          <label key={key} className="flex items-center gap-1 text-sm">
            {label(key)}
            <input type="date" className="input !w-auto" value={params.get(key) ?? ""} onChange={(e) => set({ [key]: e.target.value })} />
          </label>
        ))}
        {params.size > 0 && (
          <button type="button" className="btn" onClick={() => (setTerm(""), set(Object.fromEntries([...params.keys()].map((k) => [k, ""]))))}>Clear</button>
        )}
      </div>
      <ErrorNote message={error} />
      {!view && loading ? (
        <Skeleton />
      ) : !view?.items.length ? (
        <Empty text={params.size ? "Nothing matches these filters." : "No records yet."} />
      ) : (
        <>
          <div className="overflow-x-auto">
            <table className="rl w-full text-left text-sm">
              <thead className="border-b border-slate-200 text-xs text-slate-500 uppercase">
                <tr>
                  {columns.map((c) => (
                    <th key={c.header} className="px-2 py-2 font-semibold whitespace-nowrap">
                      {c.sort ? (
                        <button type="button" className="inline-flex cursor-pointer items-center gap-1 uppercase"
                          onClick={() => set({ sort: `${c.sort}:${sortField === c.sort && direction === "asc" ? "desc" : "asc"}` })}>
                          {c.header}{sortField === c.sort && (direction === "asc" ? <LuArrowUp /> : <LuArrowDown />)}
                        </button>
                      ) : c.header}
                    </th>
                  ))}
                  {actions && <th className="px-2 py-2 text-right">Actions</th>}
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {view.items.map((row: any) => (
                  <tr key={row._id} className="hover:bg-slate-50">
                    {columns.map((c) => <td key={c.header} data-label={c.header} className="px-2 py-2.5 align-middle">{c.cell(row)}</td>)}
                    {actions && <td className="rl-actions px-2 py-2"><div className="flex flex-wrap justify-end gap-1">{actions(row, reload)}</div></td>}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <div className="mt-4 flex items-center justify-between text-sm text-slate-500">
            <span>{view.pagination.total} record{view.pagination.total === 1 ? "" : "s"}</span>
            <div className="flex items-center gap-2">
              <button className="btn" disabled={view.pagination.page <= 1} onClick={() => set({ page: String(view.pagination.page - 1) })}>Previous</button>
              <span>{view.pagination.page} / {Math.max(1, view.pagination.pages)}</span>
              <button className="btn" disabled={view.pagination.page >= view.pagination.pages} onClick={() => set({ page: String(view.pagination.page + 1) })}>Next</button>
            </div>
          </div>
        </>
      )}
    </div>
  );
}

export const ExportButton = ({ path }: { path: string }) => <a className="btn" href={`/api/v1${path}`} download><LuDownload /> Export CSV</a>;
export const ViewLink = ({ href, children }: { href: string; children: React.ReactNode }) => <Link className="font-medium text-accent hover:underline" href={href}>{children}</Link>;

/** Popups with more fields than this are split into steps. */
const SHORT_FORM = 5;

/** Uses each field's `step`; fields without one are sorted by kind, so new forms are covered too. */
function toSteps(fields: Field[]) {
  const steps = new Map<string, Field[]>();
  for (const f of fields) {
    const title = f.step ?? (f.name.startsWith("seo") ? "SEO" : ["image", "richtext", "textarea"].includes(f.type ?? "") ? "Content and media" : "Details");
    steps.set(title, [...(steps.get(title) ?? []), f]);
  }
  return [...steps];
}

export function EditorDialog({ title, fields, record, onClose, onSave }: {
  title: string; fields: Field[]; record: any; onClose: () => void; onSave: (payload: any) => Promise<unknown>;
}) {
  const form = useForm(toForm(fields, record));
  const { run, ask } = useUi();
  const [saving, setSaving] = useState(false);
  useUnsavedWarning(form.dirty);
  const close = async () => {
    if (!form.dirty || (await ask({ title: "Discard changes?", danger: true, confirm: "Discard" })) !== null) onClose();
  };
  async function save(e: React.FormEvent) {
    e.preventDefault();
    setSaving(true);
    if (await run(() => onSave(fromForm(fields, form.values)), "Saved")) onClose();
    setSaving(false);
  }
  const steps = fields.length > SHORT_FORM ? toSteps(fields) : [];
  const cancel = <button type="button" className="btn" onClick={close}>Cancel</button>;
  const submit = <button className="btn btn-primary" disabled={saving}>{saving ? "Saving…" : "Save"}</button>;

  return (
    <Modal wide tall={steps.length > 1} title={title} onClose={close}>
      {steps.length > 1 ? (
        <Wizard fill cancel={cancel} actions={submit} onSubmit={save}
          steps={steps.map(([name, group]) => ({ title: name, content: <FormFields fields={group} values={form.values} set={form.set} /> }))} />
      ) : (
        <form onSubmit={save}>
          <FormFields fields={fields} values={form.values} set={form.set} />
          <div className="mt-5 flex justify-end gap-2">{cancel}{submit}</div>
        </form>
      )}
    </Modal>
  );
}

/** List page with create, edit and delete dialogs. */
export function CrudPage({ title, endpoint, module, fields, columns, filters, search, noun, exportPath, extra, defaults, toRecord, toPayload, hero }: {
  hero?: Hero;
  title: string; endpoint: string; module: string; fields: Field[] | ((record: any) => Field[]); columns: Column[]; filters?: Filter[];
  search?: boolean; noun: string; exportPath?: string; extra?: (row: any, reload: () => void) => React.ReactNode; defaults?: Record<string, unknown>;
  toRecord?: (row: any) => any; toPayload?: (payload: any) => any;
}) {
  const { can } = useMe();
  const { ask, run } = useUi();
  const [editing, setEditing] = useState<any>(null);
  const [version, setVersion] = useState(0);
  const changed = () => setVersion((v) => v + 1);

  return (
    <>
      {(() => {
        const buttons = (
          <>
        {exportPath && can(`${module}:export`) && <ExportButton path={exportPath} />}
        {can(`${module}:create`) && <button className="btn btn-primary" onClick={() => setEditing(defaults ?? {})}><LuPlus /> Add {noun}</button>}
          </>
        );
        return hero ? <PageHero {...hero} version={version}>{buttons}</PageHero> : <PageHeader title={title}>{buttons}</PageHeader>;
      })()}
      <ResourceList
        endpoint={endpoint} columns={columns} filters={filters} search={search} reloadKey={version}
        actions={(row, reload) => (
          <>
            {extra?.(row, reload)}
            {can(`${module}:update`) && <button className="btn" title="Edit" onClick={() => setEditing(row)}><LuPencil /></button>}
            {can(`${module}:delete`) && (
              <button className="btn btn-danger" title="Delete" onClick={async () => {
                if ((await ask({ title: `Delete this ${noun}?`, message: "This cannot be undone.", danger: true, confirm: "Delete" })) === null) return;
                if (await run(() => api(`${endpoint}/${row._id}`, { method: "DELETE" }), "Deleted")) reload();
              }}><LuTrash2 /></button>
            )}
          </>
        )}
      />
      {editing && (
        <EditorDialog
          title={`${editing._id ? "Edit" : "Add"} ${noun}`}
          fields={typeof fields === "function" ? fields(editing) : fields}
          record={toRecord ? toRecord(editing) : editing}
          onClose={() => setEditing(null)}
          onSave={async (payload) => {
            await api(editing._id ? `${endpoint}/${editing._id}` : endpoint, { method: editing._id ? "PATCH" : "POST", body: toPayload ? toPayload(payload) : payload });
            changed();
          }}
        />
      )}
    </>
  );
}
