"use client";
import { useParams } from "next/navigation";
import { useState } from "react";
import { api, formatDate, formatMoney, label, toMajor, toMinor, useApi } from "@/components/admin/api";
import type { Field } from "@/components/admin/form";
import { EditorDialog, ViewLink } from "@/components/admin/list";
import { useMe } from "@/components/admin/shell";
import { Badge, ErrorNote, PageHeader, Skeleton, useUi } from "@/components/admin/ui";

const pickupFields: Field[] = [
  { name: "date", label: "Pickup date", type: "date", required: true },
  { name: "courier", label: "Courier" },
  { name: "reference", label: "Pickup reference" },
  { name: "note", label: "Note", type: "textarea" },
];

const STAGES = ["requested", "approved", "pickup_scheduled", "received", "inspected", "refunded"];

function Stepper({ status, timeline }: { status: string; timeline: any[] }) {
  if (status === "rejected") {
    return <div className="card mb-4 border-red-200 bg-red-50 text-sm text-red-800"><b>Return rejected.</b> {timeline.find((t) => t.status === "rejected")?.note}</div>;
  }
  const cur = STAGES.indexOf(status);
  return (
    <div className="card mb-4 overflow-x-auto">
      <ol className="flex min-w-[560px] items-center">
        {STAGES.map((s, i) => (
          <li key={s} className="flex flex-1 items-center last:flex-none">
            <div className="flex flex-col items-center gap-1">
              <span className={`grid h-8 w-8 place-items-center rounded-full text-xs font-bold ${i < cur ? "bg-emerald-500 text-white" : i === cur ? "bg-violet-600 text-white ring-4 ring-violet-100" : "bg-slate-100 text-slate-400"}`}>{i < cur ? "✓" : i + 1}</span>
              <span className={`text-xs ${i <= cur ? "font-semibold text-slate-800" : "text-slate-400"}`}>{label(s)}</span>
            </div>
            {i < STAGES.length - 1 && <span className={`mx-2 mb-5 h-0.5 flex-1 ${i < cur ? "bg-emerald-500" : "bg-slate-200"}`} />}
          </li>
        ))}
      </ol>
    </div>
  );
}

export default function ReturnDetail() {
  const { id } = useParams<{ id: string }>();
  const { data: r, error, reload } = useApi(`/admin/returns/${id}`);
  const { can } = useMe();
  const { ask, run } = useUi();
  const [pickup, setPickup] = useState(false);
  const [restock, setRestock] = useState<Record<string, boolean>>({});
  const [note, setNote] = useState("");
  if (!r) return error ? <ErrorNote message={error} /> : <Skeleton rows={6} />;

  const money = (v: number) => formatMoney(v, r.order.currency);
  const act = async (path: string, body: object, method = "POST") => {
    if (await run(() => api(`/admin/returns/${id}${path}`, { method, body }), "Updated")) reload();
  };
  const decide = async (approve: boolean) => {
    const text = await ask({ title: approve ? "Approve return?" : "Reject return?", input: approve ? undefined : "Reason", danger: !approve });
    if (text !== null) await act(approve ? "/approve" : "/reject", { note: text });
  };
  const inspectable = ["approved", "pickup_scheduled", "received"].includes(r.status);
  const remaining = r.refundableAmount - r.refundedAmount;

  return (
    <>
      <PageHeader title={r.number} crumbs={[["Returns", "/admin/returns"], [r.number]]}>
        {r.status === "requested" && can("returns:approve") && (
          <>
            <button className="btn btn-primary" onClick={() => decide(true)}>Approve</button>
            <button className="btn btn-danger" onClick={() => decide(false)}>Reject</button>
          </>
        )}
        {["approved", "pickup_scheduled"].includes(r.status) && can("returns:update") && (
          <>
            <button className="btn" onClick={() => setPickup(true)}>Pickup details</button>
            <button className="btn" onClick={() => act("/inspection", { received: true, note: "Parcel received" }, "PATCH")}>Mark received</button>
          </>
        )}
        {["inspected", "refunded"].includes(r.status) && remaining > 0 && can("returns:approve") && (
          <button className="btn btn-primary" onClick={async () => {
            const amount = await ask({ title: "Issue refund", input: `Amount (maximum ${toMajor(remaining)})`, confirm: "Continue" });
            if (!amount) return;
            let reference: string | undefined;
            if (r.order.paymentMethod === "cod") {
              reference = (await ask({ title: "Cash on Delivery refund", input: "Bank or UPI transaction reference", confirm: "Record refund" })) ?? undefined;
              if (!reference) return;
            }
            await act("/refund", { amount: toMinor(amount), reference, idempotencyKey: crypto.randomUUID() });
          }}>Refund</button>
        )}
      </PageHeader>

      <Stepper status={r.status} timeline={r.timeline} />

      <div className="grid gap-4 lg:grid-cols-3">
        <div className="space-y-4 lg:col-span-2">
          <div className="card space-y-4 text-sm">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-3">
                <span className="grid h-10 w-10 place-items-center rounded-full bg-violet-100 font-bold text-violet-700">{(r.customer.name || "?")[0].toUpperCase()}</span>
                <div><p className="font-semibold">{r.customer.name}</p><p className="text-xs text-slate-500">{r.customer.email}</p></div>
              </div>
              <div className="text-right"><Badge value={r.status} /><p className="mt-1 text-xs text-slate-500">Order <ViewLink href={`/admin/orders/${r.order._id}`}>{r.order.number}</ViewLink></p></div>
            </div>
            <div className="rounded-lg bg-amber-50 p-3 text-amber-900"><p className="text-xs font-semibold uppercase tracking-wide">Customer’s reason</p><p className="mt-1">{r.reason}</p></div>
            {r.images.length > 0 && (
              <div><p className="mb-2 text-xs font-semibold uppercase tracking-wide text-slate-500">Photos from customer</p>
                <div className="flex flex-wrap gap-2">
                  {r.images.map((i: any) => (
                    // eslint-disable-next-line @next/next/no-img-element
                    <a key={i._id} href={i.url} target="_blank" rel="noreferrer"><img src={i.thumbnailUrl} alt="Evidence" className="h-24 w-24 rounded-lg border border-slate-200 object-cover transition hover:scale-105" /></a>
                  ))}
                </div></div>
            )}
            <div><p className="mb-2 text-xs font-semibold uppercase tracking-wide text-slate-500">Items being returned</p>
              <ul className="divide-y divide-slate-100 rounded-lg border border-slate-200">
                {r.items.map((i: any) => (
                  <li key={i.itemId} className="flex flex-wrap items-center justify-between gap-2 p-3">
                    <span className="font-medium">{i.name} <span className="text-slate-500">× {i.quantity}</span></span>
                    <span className="flex items-center gap-3">
                      {inspectable ? (
                        <label className="flex cursor-pointer items-center gap-2 rounded-full border border-slate-200 px-3 py-1 text-xs">
                          <input type="checkbox" checked={Boolean(restock[i.itemId])} onChange={(e) => setRestock({ ...restock, [i.itemId]: e.target.checked })} /> Fit for resale
                        </label>
                      ) : ["inspected", "refunded"].includes(r.status) && <span className={`rounded-full px-2 py-0.5 text-xs ${i.restocked ? "bg-emerald-100 text-emerald-700" : "bg-slate-100 text-slate-600"}`}>{i.restocked ? "Restocked" : "Not restocked"}</span>}
                      <b>{money(i.amount)}</b>
                    </span>
                  </li>
                ))}
              </ul></div>
            <div className="rounded-lg bg-slate-50 p-3">
              <div className="flex justify-between"><span className="text-slate-500">Refundable</span><b>{money(r.refundableAmount)}</b></div>
              <div className="flex justify-between"><span className="text-slate-500">Refunded</span><b className="text-emerald-700">{money(r.refundedAmount)}</b></div>
              <div className="mt-2 h-2 overflow-hidden rounded-full bg-slate-200"><div className="h-full rounded-full bg-emerald-500" style={{ width: `${r.refundableAmount ? Math.min(100, (r.refundedAmount / r.refundableAmount) * 100) : 0}%` }} /></div>
            </div>
          </div>
          {inspectable && can("returns:update") && (
            <form className="card space-y-2" onSubmit={(e) => {
              e.preventDefault();
              act("/inspection", { note, items: r.items.map((i: any) => ({ itemId: i.itemId, restock: Boolean(restock[i.itemId]) })) }, "PATCH");
            }}>
              <h2 className="font-semibold">Inspect returned items</h2>
              <p className="text-xs text-slate-500">Tick “Fit for resale” above for items that can go back to stock, then describe their condition.</p>
              <textarea className="input" required placeholder="Condition of the returned items" value={note} onChange={(e) => setNote(e.target.value)} />
              <button className="btn btn-primary">Complete inspection</button>
            </form>
          )}
        </div>
        <div className="space-y-4">
          {r.pickup && (
            <div className="card text-sm">
              <h2 className="mb-2 font-semibold">Pickup</h2>
              {Object.entries(r.pickup).map(([k, v]) => (v ? <p key={k} className="flex justify-between gap-3 py-0.5"><span className="text-slate-500">{label(k)}</span><span className="text-right">{String(v)}</span></p> : null))}
            </div>
          )}
          {r.refunds.length > 0 && (
            <div className="card text-sm">
              <h2 className="mb-2 font-semibold">Refunds</h2>
              {r.refunds.map((x: any) => <p key={x._id} className="flex items-center justify-between gap-2 py-0.5"><span><Badge value={x.status} /> <span className="text-xs text-slate-500">{x.reference}</span></span><b>{money(x.amount)}</b></p>)}
            </div>
          )}
          <div className="card text-sm">
            <h2 className="mb-3 font-semibold">History</h2>
            <ol className="relative ml-2 space-y-4 border-l-2 border-violet-100 pl-4">
              {[...r.timeline].reverse().map((t: any, i: number) => (
                <li key={i} className="relative">
                  <span className="absolute -left-[23px] top-1 h-3 w-3 rounded-full border-2 border-white bg-violet-500" />
                  <b>{label(t.status)}</b>
                  <p className="text-xs text-slate-500">{formatDate(t.at)} · {t.by}</p>
                  {t.note && <p className="mt-1 text-slate-700">{t.note}</p>}
                </li>
              ))}
            </ol>
          </div>
        </div>
      </div>
      {pickup && (
        <EditorDialog title="Pickup details" fields={pickupFields} record={r.pickup ?? {}} onClose={() => setPickup(false)}
          onSave={async (body) => {
            await api(`/admin/returns/${id}/pickup`, { method: "PATCH", body: { ...body, date: body.date ?? "" } });
            reload();
          }} />
      )}
    </>
  );
}
