"use client";
import Link from "next/link";
import { useState } from "react";
import { LuArrowRight, LuBadgePercent, LuCircleAlert, LuHeart, LuLock, LuMinus, LuPlus, LuRotateCcw, LuShieldCheck, LuShoppingBag, LuTag, LuTrash2, LuTruck, LuX } from "react-icons/lu";
import { money, sapi } from "@/components/store/api";
import { EmptyState } from "@/components/store/product-card";
import { useStore } from "@/components/store/provider";

export default function Cart() {
  const { cart, ready, user, settings, setQty, removeLine, reloadCart, toggleSaved, toast } = useStore();
  const [code, setCode] = useState("");
  const [cErr, setCErr] = useState("");
  const [busy, setBusy] = useState(false);
  const [gone, setGone] = useState<string | null>(null);
  const cur = settings?.currency;
  if (!ready) return <div className="sf-sk" style={{ height: 300, borderRadius: 24 }} />;
  if (!user) return <EmptyState icon="🔒" title="Sign in to see your cart" text="Your cart is saved to your account." href="/login?next=/cart" cta="Sign in" />;
  const items: any[] = cart?.items ?? [];
  if (!items.length) return <EmptyState icon="🛒" title="Your cart is empty" text="Add something you love and it will show up here." href="/products" cta="Continue shopping" />;

  const free: number = settings?.shipping?.freeThreshold ?? 0;
  const after = cart.subtotal - cart.discount;
  const units = items.reduce((a, l) => a + l.quantity, 0);
  const mrpSave = items.reduce((a, l) => a + Math.max(0, (l.mrp - l.unitPrice) * l.quantity), 0);
  const totalSave = mrpSave + (cart.discount || 0);

  async function apply(e: React.FormEvent) {
    e.preventDefault();
    const c = code.trim();
    if (c.length < 3) return setCErr("Enter a valid coupon code.");
    setBusy(true); setCErr("");
    try { await sapi("/cart/apply-coupon", { method: "POST", body: { code: c } }); await reloadCart(); setCode(""); toast("Coupon applied"); } catch (e: any) { setCErr(e.message); }
    setBusy(false);
  }
  const removeCoupon = async () => { await sapi("/cart/coupon", { method: "DELETE" }).catch(() => null); await reloadCart(); };

  return (
    <div className="ca">
      <div className="ca-head">
        <div><h1>Shopping cart</h1><p>{items.length} product{items.length > 1 ? "s" : ""} · {units} item{units > 1 ? "s" : ""}</p></div>
        <ol className="ca-steps" aria-label="Checkout progress"><li className="on"><i>1</i>Cart</li><li><i>2</i>Checkout</li><li><i>3</i>Done</li></ol>
      </div>

      <div className="ca-g">
        <section className="ca-list">
          {free > 0 && (
            <div className={`ca-free ${after >= free ? "ok" : ""}`}>
              <LuTruck />
              <div>{after >= free ? <b>You’ve unlocked free delivery!</b> : <>Add <b>{money(free - after, cur)}</b> more to get <b>free delivery</b></>}
                <i><u style={{ width: `${Math.min(100, (after / free) * 100)}%` }} /></i></div>
            </div>
          )}
          {items.map((l) => {
            const off = l.mrp > l.unitPrice ? Math.round(((l.mrp - l.unitPrice) / l.mrp) * 100) : 0;
            const low = l.available !== undefined && l.available > 0 && l.available <= 5;
            return (
              <article key={l.id} className={`ca-item ${l.problem ? "bad" : ""}`}>
                {l.slug ? <Link href={`/products/${l.slug}`} className="img">{l.image ? /* eslint-disable-next-line @next/next/no-img-element */ <img src={l.image} alt="" /> : <span className="sf-sk" />}</Link> : <div className="img">{l.image && /* eslint-disable-next-line @next/next/no-img-element */ <img src={l.image} alt="" />}</div>}
                <div className="in">
                  {l.slug ? <Link href={`/products/${l.slug}`} className="nm">{l.name}</Link> : <b className="nm">{l.name}</b>}
                  {l.variantLabel && <small className="vr">{l.variantLabel}</small>}
                  <div className="pr"><b>{money(l.unitPrice, cur)}</b>{off > 0 && <><s>{money(l.mrp, cur)}</s><em>{off}% off</em></>}</div>
                  {l.problem && <p className="pb"><LuCircleAlert /> {l.problem}</p>}
                  {!l.problem && low && <p className="lw">Only {l.available} left in stock</p>}
                  <div className="ac">
                    <div className="pd-qty" aria-label="Quantity">
                      <button type="button" aria-label="Decrease quantity" disabled={l.quantity <= 1} onClick={() => setQty(l.id, l.quantity - 1)}><LuMinus /></button>
                      <span className="qv">{l.quantity}</span>
                      <button type="button" aria-label="Increase quantity" disabled={l.quantity >= Math.min(100, l.available)} onClick={() => setQty(l.id, l.quantity + 1)}><LuPlus /></button>
                    </div>
                    <button className="lk" onClick={async () => { await toggleSaved(String(l.product), true); removeLine(l.id); }}><LuHeart /> Save for later</button>
                    <button className="lk rm" onClick={() => setGone(l.id)}><LuTrash2 /> Remove</button>
                  </div>
                </div>
                <div className="tt"><small>Total</small><b>{money(l.lineTotal, cur)}</b></div>
              </article>
            );
          })}
          <Link href="/products" className="ca-cont"><LuArrowRight style={{ transform: "rotate(180deg)" }} /> Continue shopping</Link>
        </section>

        <aside className="ca-sum">
          <h2>Order summary</h2>
          {settings && (cart.couponCode ? (
            <div className="ca-cp on"><LuBadgePercent /><div><b>{cart.couponCode}</b><small>Coupon applied</small></div><button onClick={removeCoupon} aria-label="Remove coupon"><LuX /></button></div>
          ) : (
            <form className="ca-cp" onSubmit={apply} noValidate>
              <LuTag />
              <input placeholder="Have a coupon code?" aria-label="Coupon code" value={code} onChange={(e) => (setCode(e.target.value.toUpperCase()), setCErr(""))} />
              <button disabled={busy || !code}>{busy ? "…" : "Apply"}</button>
            </form>
          ))}
          {(cErr || cart.couponError) && <p className="ca-err"><LuCircleAlert /> {cErr || cart.couponError}</p>}
          <div className="rw"><span>Subtotal ({units} item{units > 1 ? "s" : ""})</span><span>{money(cart.subtotal, cur)}</span></div>
          {cart.discount > 0 && <div className="rw g"><span>Coupon discount</span><span>−{money(cart.discount, cur)}</span></div>}
          <div className="rw"><span>Delivery</span><span className="mu">Calculated at checkout</span></div>
          <div className="rw t"><span>Total</span><span>{money(after, cur)}</span></div>
          {totalSave > 0 && <div className="ca-save">🎉 You’re saving <b>{money(totalSave, cur)}</b> on this order</div>}
          <Link href="/checkout" aria-disabled={!cart.valid} className="ca-go" style={cart.valid ? undefined : { opacity: 0.5, pointerEvents: "none" }}><LuLock /> Proceed to checkout</Link>
          {!cart.valid && <p className="ca-err"><LuCircleAlert /> Fix the items marked in red to continue.</p>}
          <ul className="ca-trust">
            <li><LuShieldCheck /> Secure payments</li><li><LuRotateCcw /> Easy returns</li><li><LuShoppingBag /> 100% genuine</li>
          </ul>
        </aside>
      </div>

      {gone && (
        <div className="ac-modal" role="dialog" aria-modal="true" aria-label="Remove item" onClick={() => setGone(null)}>
          <div className="box" onClick={(e) => e.stopPropagation()}>
            <h2>Remove this item?</h2><p>{items.find((x) => x.id === gone)?.name}</p>
            <div className="row"><button className="ac-btn ghost" onClick={() => setGone(null)}>Keep it</button><button className="ac-btn danger-fill" onClick={() => { removeLine(gone); setGone(null); }}>Remove</button></div>
          </div>
        </div>
      )}
    </div>
  );
}
