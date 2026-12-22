"use client";
import { useParams } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { api, formatDate, label, useApi } from "@/components/admin/api";
import { ViewLink } from "@/components/admin/list";
import { useMe } from "@/components/admin/shell";
import { ErrorNote, PageHeader, Skeleton, useUi } from "@/components/admin/ui";

export default function TicketDetail() {
  const { id } = useParams<{ id: string }>();
  const { data: t, error, reload } = useApi(`/admin/support/tickets/${id}`);
  const { can, id: myId, name: myName } = useMe();
  const admins = useApi(can("admins:view") ? "/admin/users?limit=100&status=active" : null);
  const { run } = useUi();
  const [message, setMessage] = useState("");
  const end = useRef<HTMLDivElement>(null);
  const count = t?.messages?.length ?? 0;
  const first = useRef(true);
  // Live chat: check for new messages every few seconds while this tab is visible.
  useEffect(() => { const i = setInterval(() => !document.hidden && reload(), 3000); return () => clearInterval(i); }, [reload]);
  useEffect(() => { if (first.current) { first.current = false; return; } end.current?.scrollIntoView({ behavior: "smooth", block: "center" }); }, [count]);
  if (!t) return error ? <ErrorNote message={error} /> : <Skeleton rows={6} />;

  const change = async (path: string, body: object) => {
    if (await run(() => api(`/admin/support/tickets/${id}/${path}`, { method: "PATCH", body }), "Updated")) reload();
  };
  const people: { _id: string; name: string }[] = admins.data?.items ?? [{ _id: myId, name: myName }];
  const select = (name: string, value: string, options: [string, string][], onChange: (v: string) => void) => (
    <label className="block text-sm font-medium">
      {name}
      <select className="input mt-1" value={value} disabled={!can("support:update")} onChange={(e) => onChange(e.target.value)}>
        {options.map(([v, text]) => <option key={v} value={v}>{text}</option>)}
      </select>
    </label>
  );

  const tone: Record<string, string> = { open: "bg-amber-100 text-amber-800", in_progress: "bg-blue-100 text-blue-800", resolved: "bg-green-100 text-green-800", high: "bg-red-100 text-red-700", medium: "bg-amber-100 text-amber-800", low: "bg-slate-100 text-slate-700" };
  const chip = (v: string) => <span className={`rounded-full px-2.5 py-0.5 text-xs font-semibold ${tone[v] ?? "bg-slate-100"}`}>{label(v)}</span>;
  const initial = (n?: string) => String(n || "?").trim().charAt(0).toUpperCase();
  const sendReply = async () => {
    const m = message.trim();
    if (m.length < 2) return;
    if (await run(() => api(`/admin/support/tickets/${id}/reply`, { method: "POST", body: { message: m } }), "Reply sent")) { setMessage(""); reload(); }
  };

  return (
    <>
      <PageHeader title={t.number} crumbs={[["Support Tickets", "/admin/support"], [t.number]]} />
      <div className="grid gap-5 lg:grid-cols-[1fr_320px]">
        <div className="space-y-4">
          <div className="card flex flex-wrap items-start justify-between gap-3">
            <div className="min-w-0">
              <h2 className="text-xl font-bold">{t.subject}</h2>
              <p className="mt-1 text-sm text-slate-500">Opened {formatDate(t.createdAt)} · {t.messages.length} message{t.messages.length === 1 ? "" : "s"}</p>
            </div>
            <div className="flex flex-wrap gap-2">{chip(t.status)}{chip(t.priority)}{t.category && <span className="rounded-full bg-slate-100 px-2.5 py-0.5 text-xs font-semibold text-slate-700">{label(t.category)}</span>}</div>
          </div>

          <div className="card space-y-5 !bg-slate-50">
            {t.messages.map((m: any) => {
              const mine = m.from === "admin";
              return (
                <div key={m._id} className={`flex items-end gap-3 ${mine ? "flex-row-reverse" : ""}`}>
                  <span className={`grid h-9 w-9 shrink-0 place-items-center rounded-full text-sm font-bold text-white ${mine ? "bg-brand" : "bg-emerald-500"}`}>{initial(m.authorName)}</span>
                  <div className={`max-w-[78%] rounded-2xl px-4 py-3 text-sm shadow-sm ${mine ? "rounded-br-sm bg-brand text-white" : "rounded-bl-sm border border-slate-200 bg-white"}`}>
                    <p className={`mb-1 text-xs ${mine ? "text-white/70" : "text-slate-500"}`}>{m.authorName} · {mine ? "Support" : "Customer"} · {formatDate(m.createdAt)}</p>
                    <p className="whitespace-pre-wrap break-words">{m.body}</p>
                    {m.attachments?.length > 0 && (
                      <div className="mt-2 flex gap-2">
                        {m.attachments.map((a: any) => (
                          // eslint-disable-next-line @next/next/no-img-element
                          <a key={a._id} href={a.url} target="_blank" rel="noreferrer"><img src={a.thumbnailUrl} alt="Attachment" className="h-20 w-20 rounded-lg object-cover" /></a>
                        ))}
                      </div>
                    )}
                  </div>
                </div>
              );
            })}
            <div ref={end} />
          </div>

          {can("support:update") && (
            <form className="card space-y-3" onSubmit={(e) => { e.preventDefault(); sendReply(); }}>
              <label className="block text-sm font-semibold">Reply to {t.name}</label>
              <textarea className="input" rows={4} required minLength={2} maxLength={4000} placeholder="Write a reply… (Ctrl + Enter to send)" value={message}
                onChange={(e) => setMessage(e.target.value)} onKeyDown={(e) => (e.ctrlKey || e.metaKey) && e.key === "Enter" && sendReply()} />
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-xs text-slate-500">The customer is notified by email and in their account.</span>
                <div className="flex gap-2">
                  {t.status !== "resolved" && <button type="button" className="btn" onClick={() => change("status", { status: "resolved" })}>Mark resolved</button>}
                  <button className="btn btn-primary" disabled={message.trim().length < 2}>Send reply</button>
                </div>
              </div>
            </form>
          )}
        </div>

        <aside className="space-y-4 lg:sticky lg:top-24 lg:self-start">
          <div className="card text-sm">
            <div className="flex items-center gap-3">
              <span className="grid h-11 w-11 place-items-center rounded-full bg-emerald-500 text-lg font-bold text-white">{initial(t.name)}</span>
              <div className="min-w-0"><p className="font-semibold">{t.name}</p><p className="truncate text-slate-500">{t.email}</p></div>
            </div>
            {t.phone && <p className="mt-3 text-slate-600">📞 {t.phone}</p>}
            {t.order && <p className="mt-2 text-slate-600">Order <ViewLink href={`/admin/orders/${t.order._id}`}>{t.order.number}</ViewLink></p>}
          </div>
          <div className="card space-y-3">
            <p className="text-xs font-semibold uppercase tracking-wide text-slate-500">Manage ticket</p>
            {select("Status", t.status, ["open", "in_progress", "resolved"].map((v) => [v, label(v)]), (status) => change("status", { status }))}
            {select("Priority", t.priority, ["low", "medium", "high"].map((v) => [v, label(v)]), (priority) => change("priority", { priority }))}
            {select("Assigned to", t.assignee?._id ?? "", [["", "Unassigned"], ...people.map((p) => [p._id, p.name] as [string, string])], (assignee) => change("assign", { assignee: assignee || null }))}
          </div>
        </aside>
      </div>
    </>
  );
}
