"use client";
import Link from "next/link";
import { useParams } from "next/navigation";
import { useEffect } from "react";
import { LuCheck, LuClock, LuMapPin, LuPackageCheck, LuReceipt, LuShoppingBag, LuTruck } from "react-icons/lu";
import { money, nice, useSapi, when } from "@/components/store/api";
import { EmptyState } from "@/components/store/product-card";
import { useStore } from "@/components/store/provider";

export default function Confirmed() {
  const { id } = useParams<{ id: string }>();
  const { user, ready } = useStore();
  const { data: o, error, reload } = useSapi(user ? `/orders/${id}` : null);
  const paid = !!o && (o.paymentMethod === "cod" || ["paid", "cod_collected"].includes(o.paymentStatus));
  // A webhook may confirm the payment a few seconds after we land here, so keep checking until it does.
  useEffect(() => {
    if (!o || paid) return;
    let n = 0;
    const t = setInterval(() => { if (++n > 10) clearInterval(t); else reload?.(); }, 3000);
    return () => clearInterval(t);
  }, [o, paid]); // eslint-disable-line react-hooks/exhaustive-deps
  if (!ready) return null;
  if (!user) return <EmptyState icon="🔒" title="Sign in to view your order" href={`/login?next=/order-confirmed/${id}`} cta="Sign in" />;
  if (error) return <EmptyState icon="⚠️" title="We couldn’t load this order" text={error} href="/account/orders" cta="My orders" />;
  if (!o) return <div className="sf-sk" style={{ height: 300 }} />;
  const a = o.shippingAddress || o.address;
  return (
    <div className="oc">
      <div className={`oc-hero ${paid ? "ok" : "wait"}`}>
        <span className="oc-badge">{paid ? <LuCheck /> : <LuClock />}</span>
        <h1>{paid ? "Thank you! Your order is confirmed" : "Order placed — confirming your payment"}</h1>
        <p>{paid ? <>We’ve received your order and will start packing it right away.</> : <>We’ll update the status as soon as the payment is confirmed. This page refreshes automatically.</>}</p>
        <div className="oc-pill"><LuReceipt /> Order <b>{o.number}</b>{o.createdAt && <span>· {when(o.createdAt)}</span>}</div>
      </div>

      <ol className="oc-track">
        <li className="done"><span><LuCheck /></span>Order placed</li>
        <li className={paid ? "done" : "now"}><span>{paid ? <LuCheck /> : <LuClock />}</span>{o.paymentMethod === "cod" ? "Confirmed" : "Payment"}</li>
        <li><span><LuPackageCheck /></span>Packed</li>
        <li><span><LuTruck /></span>Delivered</li>
      </ol>

      <div className="oc-grid">
        <section className="oc-card">
          <h2><LuShoppingBag /> Items</h2>
          {o.items.map((l: any, i: number) => (
            <div key={i} className="oc-it">
              <span className="im">{l.image && /* eslint-disable-next-line @next/next/no-img-element */ <img src={l.image} alt="" />}</span>
              <div><b>{l.name}</b><small>{l.variantLabel ? `${l.variantLabel} · ` : ""}Qty {l.quantity}</small></div>
              <strong>{money(l.unitPrice * l.quantity, o.currency)}</strong>
            </div>
          ))}
        </section>
        <aside className="oc-card">
          <h2><LuReceipt /> Payment summary</h2>
          {o.discount > 0 && <div className="r g"><span>Discount</span><span>−{money(o.discount, o.currency)}</span></div>}
          <div className="r"><span>Delivery</span><span>{o.shippingCharge ? money(o.shippingCharge, o.currency) : "Free"}</span></div>
          <div className="r t"><span>Total</span><span>{money(o.total, o.currency)}</span></div>
          <p className="oc-m">Paid via <b>{nice(o.paymentMethod)}</b></p>
          {a && <div className="oc-addr"><h3><LuMapPin /> Delivering to</h3><b>{a.name}</b><span>{[a.line1, a.line2, a.city, a.state].filter(Boolean).join(", ")} – {a.pincode}</span></div>}
        </aside>
      </div>

      <div className="oc-cta">
        <Link href={`/account/orders/${id}`} className="ck-pay sm">Track order</Link>
        <Link href="/products" className="ck-ghost">Continue shopping</Link>
      </div>
    </div>
  );
}
