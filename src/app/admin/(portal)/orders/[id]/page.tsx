"use client";
import { useParams } from "next/navigation";
import { useEffect, useState } from "react";
import { LuBadgeCheck, LuBox, LuCheck, LuCopy, LuDownload, LuMail, LuMapPin, LuPackageCheck, LuPhone, LuTruck, LuX } from "react-icons/lu";
import { api, formatDate, formatMoney, label, toMajor, toMinor, useApi } from "@/components/admin/api";
import type { Field } from "@/components/admin/form";
import { EditorDialog, ViewLink } from "@/components/admin/list";
import { useMe } from "@/components/admin/shell";
import { Badge, ErrorNote, PageHeader, Skeleton, useUi } from "@/components/admin/ui";
import { ORDER_TRANSITIONS, type OrderStatus } from "@/shared/constants";

const shipmentFields: Field[] = [
  { name: "courier", label: "Courier", required: true },
  { name: "trackingNumber", label: "Tracking number", required: true },
  { name: "trackingUrl", label: "Tracking URL", wide: true },
  { name: "shippedAt", label: "Shipping date", type: "date" },
  { name: "estimatedDelivery", label: "Estimated delivery", type: "date" },
];

const STEPS = ["Placed", "Confirmed", "Packed", "Shipped", "Delivered"];
const STEP_OF: Record<string, number> = { placed: 0, accepted: 1, confirmed: 1, processing: 2, packed: 2, shipped: 3, in_transit: 3, delivered: 4 };
const ACTION: Record<string, string> = {
  accepted: "Accept order", confirmed: "Confirm order", processing: "Start processing", packed: "Mark as packed", shipped: "Mark as shipped",
  in_transit: "Mark in transit", delivered: "Mark as delivered",
};

const Section = ({ title, action, children }: { title: string; action?: React.ReactNode; children: React.ReactNode }) => (
  <section className="card space-y-3">
    <div className="flex items-center justify-between gap-2"><h2 className="text-base font-bold">{title}</h2>{action}</div>
    {children}
  </section>
);

export default function OrderDetail() {
  const { id } = useParams<{ id: string }>();
  const { data: o, error, reload } = useApi(`/admin/orders/${id}`);
  const { can } = useMe();
  const { ask, run, toast } = useUi();
  const [shipping, setShipping] = useState(false);
  const [go, setGo] = useState(false); // starts the progress animation after the first paint
  const loaded = Boolean(o);
  useEffect(() => { if (!loaded) return; const t = setTimeout(() => setGo(true), 250); return () => clearTimeout(t); }, [loaded]);
  if (!o) return error ? <ErrorNote message={error} /> : <Skeleton rows={6} />;

  const money = (v: number) => formatMoney(v, o.currency);
  const act = async (path: string, body: object = {}, method = "POST", message = "Updated") => {
    if (await run(() => api(`/admin/orders/${id}${path}`, { method, body }), message)) reload();
  };
  const transitions = ORDER_TRANSITIONS[o.status as OrderStatus];
  const next = transitions.filter((s) => s !== "cancelled");
  const canShip = ["accepted", "confirmed", "processing", "packed"].includes(o.status);
  const a = o.address;
  const stopped = ["cancelled", "returned", "return_requested"].includes(o.status);
  const step = STEP_OF[o.status] ?? -1;
  // How far the order had got before it was cancelled or returned.
  const lastReached = Math.max(0, ...(o.timeline ?? []).map((t: any) => STEP_OF[t.status] ?? -1));
  const totals: [string, number][] = [
    ["Items total", o.subtotal], [`Discount ${o.coupon?.code ?? ""}`.trim(), -o.discount], [`Tax${o.pricesIncludeTax ? " (included)" : ""}`, o.tax],
    ["Delivery", o.shippingCharge], ["COD charge", o.codCharge],
  ];
  const addressText = [a.name, a.line1, a.line2, `${a.city}, ${a.state} ${a.pincode}`, a.country, a.phone].filter(Boolean).join("\n");
  const itemCount = o.items.reduce((n: number, i: any) => n + i.quantity, 0);

  const cancel = async () => {
    const reason = await ask({ title: "Cancel this order?", input: "Reason", danger: true, confirm: "Cancel order" });
    if (reason) await act("/cancel", { reason });
  };
  const actions = can("orders:update") && next.length > 0 && (
    <>
      {next.map((s, i) => (
        <button key={s} className={`btn ${i === 0 ? "btn-primary" : ""}`} onClick={() => act("/status", { status: s }, "PATCH")}>
          {i === 0 && <LuCheck />}{ACTION[s] ?? `Mark ${label(s).toLowerCase()}`}
        </button>
      ))}
    </>
  );

  return (
    <>
      <PageHeader title={`Order ${o.number}`} crumbs={[["Orders", "/admin/orders"], [o.number]]}>
        {o.invoice?.number && <a className="btn" href={`/api/v1/admin/orders/${id}/invoice`} download><LuDownload /> Invoice</a>}
        {can("orders:update") && transitions.includes("cancelled") && <button className="btn btn-danger hidden sm:inline-flex" onClick={cancel}><LuX /> Cancel order</button>}
      </PageHeader>
      <ErrorNote message={o.needsAttention} />

      {/* Summary + progress */}
      <section className="card mb-4 overflow-hidden !p-0">
        <div className="space-y-5 p-4 sm:p-6">
          <div className="flex flex-wrap items-start justify-between gap-4">
            <div className="space-y-2">
              <div className="flex flex-wrap items-center gap-2"><Badge value={o.status} /><Badge value={o.paymentStatus} /></div>
              <p className="text-sm text-slate-500">Placed {formatDate(o.createdAt)}</p>
              <p className="text-sm text-slate-500">{itemCount} item{itemCount === 1 ? "" : "s"} · Paid by {o.paymentMethod === "cod" ? "cash on delivery" : o.paymentMethod}</p>
            </div>
            <div className="text-left sm:text-right"><p className="text-xs font-semibold tracking-wide text-slate-500 uppercase">Order total</p><p className="text-3xl font-extrabold tracking-tight sm:text-4xl">{money(o.total)}</p></div>
          </div>

          <div role="group" aria-label="Order progress">
            <ol className="flex items-start">
              {[...STEPS, ...(stopped ? ["__stop"] : [])].map((name, i) => {
                const isStop = name === "__stop";
                const done = !isStop && (stopped ? i <= lastReached : i < step || (i === step && o.status === "delivered"));
                const current = !isStop && !stopped && i === step && !done;
                const Icon = [LuCheck, LuBadgeCheck, LuBox, LuTruck, LuPackageCheck][i] ?? LuX;
                const reached = done || current || isStop;
                return (
                  <li key={name} className="relative flex min-w-0 flex-1 flex-col items-center">
                    {i > 0 && (
                      <span aria-hidden className="absolute top-6 right-1/2 h-1 w-full -translate-y-1/2 overflow-hidden rounded-full bg-slate-200">
                        <span className={`block h-full rounded-full ${isStop ? "bg-red-500" : "bg-brand"}`} style={{ width: go && reached ? "100%" : "0%", transition: "width .6s ease", transitionDelay: `${i * 140}ms` }} />
                      </span>
                    )}
                    <span className={`relative z-10 grid h-12 w-12 place-items-center rounded-full text-xl transition ${isStop ? "bg-red-500 text-white shadow-md" : done ? "bg-brand text-white shadow-md" : current ? "bg-white text-brand ring-4 ring-brand/20 ring-offset-0 outline-2 -outline-offset-2 outline-brand/30" : "bg-slate-100 text-slate-400"}`}>
                      {done && i === 0 ? <LuCheck /> : isStop ? <LuX /> : <Icon />}
                      {current && <span className="ot-live absolute inset-0 rounded-full ring-2 ring-brand/40" />}
                    </span>
                    <span className={`mt-2.5 text-center text-[11px] leading-tight font-bold sm:text-sm ${isStop ? "text-red-600" : done ? "text-slate-900" : current ? "text-brand" : "text-slate-400"}`}>{isStop ? label(o.status) : name}</span>
                  </li>
                );
              })}
            </ol>
            {stopped && <p className="mt-3 text-center text-sm text-slate-500">Stopped after <b className="text-slate-700">{STEPS[Math.max(lastReached, 0)]}</b></p>}
            {!stopped && step >= 5 && <p className="mt-3 text-center text-sm font-semibold text-emerald-700">Order completed</p>}
            {stopped && o.cancellationReason && <p className="mt-3 rounded-xl bg-red-50 px-4 py-2.5 text-sm text-red-800">Reason: {o.cancellationReason}</p>}
          </div>
        </div>
        {actions && (
          <div className="hidden items-center justify-between gap-3 border-t border-slate-200 bg-slate-50 px-6 py-3.5 sm:flex">
            <p className="text-sm text-slate-600">{step >= 0 && step < 5 ? <>Ready for the next step? <b className="text-slate-900">{STEPS[step + 1]}</b></> : "Update this order"}</p>
            <div className="flex flex-wrap gap-2">{actions}</div>
          </div>
        )}
      </section>

      <div className="grid gap-4 lg:grid-cols-3">
        <div className="space-y-4 lg:col-span-2">
          <Section title="Items ordered">
            <ul className="divide-y divide-slate-100">
              {o.items.map((i: any) => (
                <li key={i._id} className="flex gap-3 py-3 first:pt-0">
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  {i.image ? <img src={i.image} alt="" className="h-16 w-16 shrink-0 rounded-xl border border-slate-200 object-cover" /> : <div className="h-16 w-16 shrink-0 rounded-xl bg-slate-100" />}
                  <div className="min-w-0 flex-1">
                    <p className="font-semibold">{i.name}</p>
                    {i.variantLabel && <p className="text-sm text-slate-500">{i.variantLabel}</p>}
                    <p className="text-xs text-slate-400">{i.sku}</p>
                    <p className="mt-1 text-sm text-slate-600">{i.quantity} × {money(i.unitPrice)}{i.discount > 0 && <span className="text-emerald-700"> · saved {money(i.discount)}</span>}</p>
                  </div>
                  <p className="shrink-0 font-bold">{money(i.total)}</p>
                </li>
              ))}
            </ul>
            <dl className="ml-auto max-w-sm space-y-1.5 border-t border-slate-100 pt-3 text-sm">
              {totals.filter(([, v]) => v !== 0).map(([k, v]) => <div key={k} className="flex justify-between"><dt className="text-slate-500">{k}</dt><dd className={v < 0 ? "text-emerald-700" : ""}>{money(v)}</dd></div>)}
              <div className="flex justify-between border-t border-slate-200 pt-2 text-base font-extrabold"><dt>Total</dt><dd>{money(o.total)}</dd></div>
              {o.refundedAmount > 0 && <div className="flex justify-between text-red-700"><dt>Refunded</dt><dd>{money(o.refundedAmount)}</dd></div>}
            </dl>
          </Section>

          <Section title="Shipping" action={can("orders:update") && (canShip || o.shipment) && <button className="btn" onClick={() => setShipping(true)}><LuTruck /> {o.shipment ? "Edit tracking" : "Add tracking"}</button>}>
            {!o.shipment ? <p className="rounded-xl bg-slate-50 px-4 py-3 text-sm text-slate-500">No courier details yet. Add the courier and tracking number once the parcel is handed over.</p> : (
              <div className="grid gap-3 text-sm sm:grid-cols-3">
                <div><p className="text-xs text-slate-500">Courier</p><p className="font-semibold">{o.shipment.courier}</p></div>
                <div><p className="text-xs text-slate-500">Tracking number</p><p className="font-semibold break-all">{o.shipment.trackingNumber}{o.shipment.trackingUrl && <> · <a className="text-accent underline" href={o.shipment.trackingUrl} target="_blank" rel="noreferrer">Track</a></>}</p></div>
                <div><p className="text-xs text-slate-500">Shipped / expected</p><p className="font-semibold">{formatDate(o.shipment.shippedAt)}<br />{formatDate(o.shipment.estimatedDelivery)}</p></div>
              </div>
            )}
          </Section>

          <Section title="Payment" action={
            <div className="flex flex-wrap gap-2">
              {o.paymentMethod === "online" && ["pending", "failed"].includes(o.paymentStatus) && can("orders:update") && (
                <button className="btn" onClick={() => act("/payment/reconcile", {}, "POST", "Checked with the payment provider")}>Check payment</button>
              )}
              {o.paymentStatus === "cod_pending" && ["in_transit", "delivered"].includes(o.status) && can("orders:approve") && (
                <button className="btn btn-primary" onClick={() => act("/cod/collect")}>Record cash collected</button>
              )}
              {o.status === "cancelled" && ["paid", "partially_refunded"].includes(o.paymentStatus) && can("returns:approve") && (
                <button className="btn btn-danger" onClick={async () => {
                  const wallet = o.walletReversed ? 0 : o.walletAmount;
                  const toWallet = wallet > 0 && o.paymentMethod === "wallet";
                  const amount = await ask({ title: "Refund cancelled order", input: `Amount (maximum ${toMajor(o.total - (o.walletReversed ? o.walletAmount : 0) - o.refundedAmount)})`, confirm: "Refund", danger: true });
                  if (amount) await act("/refund", { amount: toMinor(amount), destination: toWallet ? "wallet" : "original", idempotencyKey: crypto.randomUUID() });
                }}>Refund</button>
              )}
            </div>
          }>
            <div className="grid gap-3 text-sm sm:grid-cols-3">
              <div><p className="text-xs text-slate-500">Method</p><p className="font-semibold">{o.paymentMethod.toUpperCase()}</p></div>
              <div><p className="text-xs text-slate-500">Status</p><Badge value={o.paymentStatus} /></div>
              <div><p className="text-xs text-slate-500">Stock</p><p className="font-semibold">{label(o.stockState)}</p></div>
            </div>
            {o.stockState === "reserved" && <p className="text-xs text-slate-500">Reserved since {formatDate(o.reservedAt)}{o.reservationExpiresAt ? `, expires ${formatDate(o.reservationExpiresAt)}` : ""}</p>}
            {o.reservationReleaseReason && o.stockState === "released" && <p className="text-xs text-slate-500">Released: {o.reservationReleaseReason}</p>}
            {o.walletAmount > 0 && <p className="text-sm">From wallet: {money(o.walletAmount)}{o.walletReversed && " (returned to the wallet)"}</p>}
            {o.walletRefundConsent && <p className="text-sm text-emerald-700">Customer accepts refunds as store credit.</p>}
            {o.payments.map((p: any) => (
              <p key={p._id} className="flex flex-wrap items-center gap-2 rounded-xl bg-slate-50 px-3 py-2 text-xs break-all"><Badge value={p.status} /> <b>{money(p.amount)}</b> · {p.provider} {p.providerPaymentId ?? p.providerOrderId ?? ""} · {formatDate(p.paidAt ?? p.createdAt)}</p>
            ))}
            {o.refunds.map((r: any) => (
              <p key={r._id} className="flex flex-wrap items-center gap-2 rounded-xl bg-amber-50 px-3 py-2 text-xs">
                Refund <Badge value={r.status} /> <b>{money(r.amount)}</b> · {r.method} {r.reference}
                {r.status === "failed" && can("returns:approve") && <button className="btn !py-1" onClick={() => act(`/refunds/${r._id}/retry`)}>Retry</button>}
              </p>
            ))}
            {o.walletAmount > 0 && !o.walletReversed && o.paymentMethod === "online" && o.status === "cancelled" && can("returns:approve") && (
              <button className="btn" onClick={async () => {
                const amount = await ask({ title: "Refund to wallet", input: `Amount (wallet share ${toMajor(o.walletAmount)})`, confirm: "Refund", danger: true });
                if (amount) await act("/refund", { amount: toMinor(amount), destination: "wallet", idempotencyKey: crypto.randomUUID() });
              }}>Refund wallet share</button>
            )}
            {o.returns.map((r: any) => <p key={r._id} className="text-sm">Return <ViewLink href={`/admin/returns/${r._id}`}>{r.number}</ViewLink> <Badge value={r.status} /></p>)}
          </Section>
        </div>

        <div className="space-y-4">
          <Section title="Customer">
            <div className="flex items-center gap-3">
              <span className="brand-panel grid h-11 w-11 shrink-0 place-items-center rounded-full font-bold text-white">{String(o.customerSnapshot.name ?? "?")[0]?.toUpperCase()}</span>
              <div className="min-w-0"><ViewLink href={`/admin/customers/${o.customer}`}>{o.customerSnapshot.name}</ViewLink><p className="truncate text-xs text-slate-500">{o.customerSnapshot.email}</p></div>
            </div>
            <div className="flex flex-wrap gap-2">
              {(a.phone || o.customerSnapshot.phone) && <a className="btn" href={`tel:${a.phone || o.customerSnapshot.phone}`}><LuPhone /> Call</a>}
              {o.customerSnapshot.email && <a className="btn" href={`mailto:${o.customerSnapshot.email}`}><LuMail /> Email</a>}
            </div>
          </Section>

          <Section title="Delivery address" action={<button className="btn !py-1.5" onClick={() => navigator.clipboard.writeText(addressText).then(() => toast("Address copied"))}><LuCopy /> Copy</button>}>
            <div className="flex gap-3 text-sm"><LuMapPin className="mt-0.5 shrink-0 text-slate-400" size={18} /><p className="leading-relaxed"><b>{a.name}</b><br />{a.line1} {a.line2}<br />{a.city}, {a.state} {a.pincode}<br />{a.country}<br />{a.phone}</p></div>
          </Section>

          <Section title="Order history">
            <ol className="space-y-3 border-l-2 border-slate-200 pl-4 text-sm">
              {[...o.timeline].reverse().map((t: any, i: number) => (
                <li key={i} className="relative">
                  <span className="absolute top-1.5 -left-[21px] h-2.5 w-2.5 rounded-full bg-brand ring-4 ring-white" />
                  <b>{label(t.status)}</b><p className="text-xs text-slate-500">{formatDate(t.at)} · {t.by}</p>{t.note && <p className="text-xs">{t.note}</p>}
                </li>
              ))}
            </ol>
          </Section>

          <Section title="Internal notes" action={can("orders:update") && (
            <button className="btn !py-1.5" onClick={async () => {
              const text = await ask({ title: "Add note", input: "Note", confirm: "Add" });
              if (text) await act("/notes", { text });
            }}>+ Add note</button>
          )}>
            {!o.notes.length && <p className="text-sm text-slate-500">Only your team can see notes.</p>}
            {o.notes.map((n: any) => <p key={n._id} className="rounded-xl bg-amber-50 px-3 py-2 text-sm">{n.text}<br /><span className="text-xs text-slate-500">{n.by} · {formatDate(n.at)}</span></p>)}
          </Section>
        </div>
      </div>

      {/* Phone: the next step is always one tap away, above the bottom bar. */}
      {(actions || (can("orders:update") && transitions.includes("cancelled"))) && (
        <div className="fixed inset-x-0 bottom-[60px] z-20 flex gap-2 border-t border-slate-200 bg-white/95 p-3 backdrop-blur sm:hidden">
          {actions && <div className="flex flex-1 flex-col gap-2 [&>button]:w-full">{actions}</div>}
          {can("orders:update") && transitions.includes("cancelled") && <button className="btn btn-danger" aria-label="Cancel order" onClick={cancel}><LuX /></button>}
        </div>
      )}

      {shipping && (
        <EditorDialog title="Courier and tracking" fields={shipmentFields} record={o.shipment ?? {}} onClose={() => setShipping(false)}
          onSave={async (body) => {
            await api(`/admin/orders/${id}/shipment`, { method: o.shipment ? "PATCH" : "POST", body });
            reload();
          }} />
      )}
    </>
  );
}
