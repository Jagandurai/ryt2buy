"use client";
import Link from "next/link";
import { useParams } from "next/navigation";
import { useState } from "react";
import { LuArrowLeft, LuBadgeCheck, LuBox, LuCheck, LuClipboardCheck, LuCreditCard, LuMapPin, LuPackageCheck, LuTruck, LuX } from "react-icons/lu";
import { money, nice, sapi, useSapi, when } from "@/components/store/api";
import { EmptyState } from "@/components/store/product-card";
import { useStore } from "@/components/store/provider";
import { tone } from "../page";

const STEPS: [string, string, React.ReactNode][] = [
  ["placed", "Placed", <LuClipboardCheck key="a" />], ["confirmed", "Confirmed", <LuBadgeCheck key="b" />], ["packed", "Packed", <LuBox key="c" />],
  ["shipped", "Shipped", <LuTruck key="d" />], ["delivered", "Delivered", <LuPackageCheck key="e" />],
];
const CANCELLABLE = ["placed", "accepted", "confirmed", "processing"];

export default function OrderDetail() {
  const { id } = useParams<{ id: string }>();
  const { toast } = useStore();
  const { data: o, error, reload } = useSapi(`/orders/${id}`);
  const track = useSapi(`/orders/${id}/tracking`);
  const [busy, setBusy] = useState(false);
  const [ask, setAsk] = useState(false);
  const [reason, setReason] = useState("");
  const [rErr, setRErr] = useState("");
  if (error) return <EmptyState icon="⚠️" title="Order not found" text={error} href="/account/orders" cta="My orders" />;
  if (!o) return <div className="sf-sk" style={{ height: 300, borderRadius: 24 }} />;
  const reached = new Set<string>((track.data?.timeline ?? []).map((t: any) => t.status));
  if (reached.has("accepted")) reached.add("confirmed");
  const stopped = ["cancelled", "returned"].includes(o.status);
  const shipment = track.data?.shipment;
  const doneIdx = STEPS.reduce((n, [k], i) => (reached.has(k) ? i : n), -1);

  async function cancel(e: React.FormEvent) {
    e.preventDefault();
    if (reason.trim().length < 3) return setRErr("Please tell us why you are cancelling (at least 3 characters).");
    setBusy(true);
    try { await sapi(`/orders/${id}/cancel`, { method: "POST", body: { reason: reason.trim() } }); toast("Order cancelled"); setAsk(false); setReason(""); reload(); track.reload(); } catch (e: any) { toast(e.message, true); }
    setBusy(false);
  }
  async function retry() {
    setBusy(true);
    try {
      const pay = await sapi("/payments/create", { method: "POST", body: { orderId: id } });
      await new Promise<void>((res) => { if ((window as any).Razorpay) return res(); const s = document.createElement("script"); s.src = "https://checkout.razorpay.com/v1/checkout.js"; s.onload = () => res(); document.body.append(s); });
      new (window as any).Razorpay({ key: pay.publicKey, amount: pay.amount, currency: pay.currency, order_id: pay.providerOrderId, theme: { color: "#8a1c7c" },
        handler: async (r: any) => { await sapi("/payments/verify", { method: "POST", body: { paymentId: pay.paymentId, providerPaymentId: r.razorpay_payment_id, signature: r.razorpay_signature } }).catch((e) => toast(e.message, true)); reload(); } }).open();
    } catch (e: any) { toast(e.message, true); }
    setBusy(false);
  }

  return (
    <div className="ac-pg">
      <Link href="/account/orders" className="ac-back"><LuArrowLeft /> All orders</Link>
      <section className="ac-card">
        <div className="ac-od-h">
          <div><small>Order</small><h1>{o.number}</h1><span>Placed on {when(o.createdAt)}</span></div>
          <span className={`sf-badge big ${tone(o.status)}`}>{nice(o.status)}</span>
        </div>
        {stopped ? (
          <div className="ac-stop"><LuX /><div><b>This order was {o.status}.</b><span>{o.paymentStatus === "refunded" ? "Your refund has been issued." : "If you paid online, your refund is on its way."}</span></div></div>
        ) : (
          <ol className="ac-steps">{STEPS.map(([k, l, ic], i) => <li key={k} className={i <= doneIdx ? "done" : i === doneIdx + 1 ? "next" : ""}><span>{i <= doneIdx ? <LuCheck /> : ic}</span><b>{l}</b></li>)}</ol>
        )}
        {shipment && <p className="ac-ship"><LuTruck /> Shipped via <b>{shipment.courier}</b> · Tracking {shipment.trackingUrl ? <a href={shipment.trackingUrl} target="_blank" rel="noopener noreferrer">{shipment.trackingNumber}</a> : <b>{shipment.trackingNumber}</b>}</p>}
        <div className="ac-acts">
          {o.paymentMethod === "online" && ["pending", "failed"].includes(o.paymentStatus) && !stopped && <button className="ac-btn" disabled={busy} onClick={retry}><LuCreditCard /> Pay now</button>}
          {CANCELLABLE.includes(o.status) && <button className="ac-btn ghost danger" disabled={busy} onClick={() => setAsk(true)}>Cancel order</button>}
        </div>
      </section>

      <div className="ac-od-g">
        <section className="ac-card">
          <div className="ac-ch"><h2>Items ({o.items.length})</h2></div>
          {o.items.map((l: any, i: number) => (
            <div key={i} className="ac-line">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              {l.image ? <img src={l.image} alt="" /> : <span className="ph" />}
              <div><b>{l.name}</b><small>{[l.variantLabel, `Qty ${l.quantity}`].filter(Boolean).join(" · ")}</small></div>
              <b>{money(l.total, o.currency)}</b>
            </div>
          ))}
        </section>
        <aside className="ac-card ac-sum">
          <div className="ac-ch"><h2>Order summary</h2></div>
          <div><span>Subtotal</span><span>{money(o.subtotal, o.currency)}</span></div>
          {o.discount > 0 && <div className="g"><span>Discount</span><span>−{money(o.discount, o.currency)}</span></div>}
          <div><span>Delivery</span><span>{o.shippingCharge ? money(o.shippingCharge, o.currency) : "Free"}</span></div>
          {o.codCharge > 0 && <div><span>COD fee</span><span>{money(o.codCharge, o.currency)}</span></div>}
          <div className="t"><span>Total</span><span>{money(o.total, o.currency)}</span></div>
        </aside>
      </div>

      <div className="ac-two">
        <section className="ac-card ac-info"><span className="ic"><LuMapPin /></span><div><h3>Delivery address</h3><p>{o.address?.name}<br />{[o.address?.line1, o.address?.line2, o.address?.city, o.address?.state].filter(Boolean).join(", ")} – {o.address?.pincode}<br />{o.address?.phone}</p></div></section>
        <section className="ac-card ac-info"><span className="ic"><LuCreditCard /></span><div><h3>Payment</h3><p>{nice(o.paymentMethod)}<br /><span className={`sf-badge ${o.paymentStatus === "paid" ? "" : "warn"}`}>{nice(o.paymentStatus)}</span></p></div></section>
      </div>

      {ask && (
        <div className="ac-modal" role="dialog" aria-modal="true" aria-label="Cancel order" onClick={() => setAsk(false)}>
          <form onSubmit={cancel} noValidate onClick={(e) => e.stopPropagation()}>
            <h2>Cancel this order?</h2><p>Tell us why, so we can improve. You can’t undo this.</p>
            <label className="ac-f">Reason<textarea data-req rows={3} maxLength={300} value={reason} onChange={(e) => (setReason(e.target.value), setRErr(""))} placeholder="e.g. Ordered by mistake" className={rErr ? "bad" : ""} />{rErr && <em className="ac-err">{rErr}</em>}</label>
            <div className="row"><button type="button" className="ac-btn ghost" onClick={() => setAsk(false)}>Keep order</button><button className="ac-btn danger-fill" disabled={busy}>{busy ? "Cancelling…" : "Cancel order"}</button></div>
          </form>
        </div>
      )}
    </div>
  );
}
