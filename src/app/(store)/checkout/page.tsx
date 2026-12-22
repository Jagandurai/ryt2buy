"use client";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { LuBadgePercent, LuBanknote, LuCheck, LuCircleAlert, LuTag, LuX, LuCreditCard, LuLock, LuMapPin, LuPackageCheck, LuPencil, LuPlus, LuShieldCheck, LuSmartphone, LuTruck, LuUndo2, LuWallet } from "react-icons/lu";
import { AddressForm } from "@/components/store/address-form";
import { money, sapi, useSapi } from "@/components/store/api";
import { loadRazorpay } from "@/components/store/razorpay";
import { EmptyState } from "@/components/store/product-card";
import { useStore } from "@/components/store/provider";

function Steps({ at }: { at: 1 | 2 | 3 }) {
  const items = ["Cart", "Checkout", "Confirmation"];
  return (
    <ol className="ck-steps" aria-label="Progress">
      {items.map((t, i) => <li key={t} className={i + 1 < at ? "done" : i + 1 === at ? "now" : ""}><span>{i + 1 < at ? <LuCheck /> : i + 1}</span>{t}</li>)}
    </ol>
  );
}

export default function Checkout() {
  const router = useRouter();
  const { cart, user, ready, settings, reloadCart, toast } = useStore();
  const addresses = useSapi(user ? "/account/addresses" : null);
  const [picked, setAddressId] = useState("");
  const [adding, setAdding] = useState(false);
  const walletInfo = useSapi(user ? "/wallet" : null);
  const [useWallet, setUseWallet] = useState(false);
  const [method, setMethod] = useState<"online" | "cod">("online");
  const [methods, setMethods] = useState<any>(null);
  const [summary, setSummary] = useState<any>(null);
  const [err, setErr] = useState("");
  const [busy, setBusy] = useState(false);
  const [stage, setStage] = useState(""); // overlay text while we talk to the bank / redirect
  const [orderKey, setOrderKey] = useState(() => crypto.randomUUID());
  const [code, setCode] = useState("");
  const [cErr, setCErr] = useState("");
  const [cBusy, setCBusy] = useState(false);
  const [cNote, setCNote] = useState(""); // why a coupon was removed (expired / deactivated / limit reached by the admin)
  const live = useRef(true); // false while paying, so background refreshes never disturb the payment window
  const finished = useRef(false); // guards against double redirects (handler + dismiss + failed)
  const cur = settings?.currency;
  const list: any[] = addresses.data ?? [];
  const free: number = settings?.shipping?.freeThreshold ?? 0;

  const addressId = picked || (list.length ? String((list.find((a) => a.isDefault) ?? list[0])._id) : "");

  useEffect(() => {
    if (!addressId || !cart?.items?.length) return;
    let live = true;
    (async () => {
      try {
        const pm = await sapi("/checkout/payment-methods", { method: "POST", body: { addressId } });
        if (!live) return;
        setMethods(pm);
        const chosen = method === "online" && !pm.online ? "cod" : method === "cod" && !pm.cod ? "online" : method;
        if (chosen !== method) setMethod(chosen);
        setSummary(await sapi("/checkout/summary", { method: "POST", body: { addressId, paymentMethod: chosen } }));
        setErr("");
      } catch (e: any) { if (live) { setSummary(null); setErr(e.message); } }
    })();
    return () => { live = false; };
  }, [addressId, method, cart]);

  useEffect(() => { live.current = !busy && !stage; });
  // Real time: re-read the cart (which re-validates the coupon on the server) on focus and every 15 s,
  // so changes the admin makes (deactivate, expire, edit value, limit) show up while the customer is here.
  useEffect(() => {
    if (!user) return;
    const refresh = () => { if (live.current && document.visibilityState === "visible") reloadCart(); };
    const t = setInterval(refresh, 15000);
    document.addEventListener("visibilitychange", refresh);
    window.addEventListener("focus", refresh);
    return () => { clearInterval(t); document.removeEventListener("visibilitychange", refresh); window.removeEventListener("focus", refresh); };
  }, [user]); // eslint-disable-line react-hooks/exhaustive-deps
  // A coupon that has stopped being valid is dropped automatically and the totals recalculate.
  useEffect(() => {
    if (!cart?.couponCode || !cart?.couponError) return;
    setCNote(`Coupon ${cart.couponCode} was removed: ${cart.couponError}`);
    sapi("/cart/coupon", { method: "DELETE" }).catch(() => null).then(() => reloadCart());
  }, [cart?.couponCode, cart?.couponError]); // eslint-disable-line react-hooks/exhaustive-deps

  if (!ready) return <div className="sf-sk" style={{ height: 300 }} />;
  if (!user) return <EmptyState icon="🔒" title="Sign in to checkout" href="/login?next=/checkout" cta="Sign in" />;
  if (!cart?.items?.length && !stage) return <EmptyState icon="🛒" title="Your cart is empty" href="/products" cta="Continue shopping" />;

  async function applyCoupon(e: React.FormEvent) {
    e.preventDefault();
    const c = code.trim();
    if (c.length < 3) return setCErr("Enter a valid coupon code.");
    setCBusy(true); setCErr("");
    try { await sapi("/cart/apply-coupon", { method: "POST", body: { code: c } }); setCNote(""); await reloadCart(); setCode(""); toast("Coupon applied"); } catch (e: any) { setCErr(e.message); }
    setCBusy(false);
  }
  const removeCoupon = async () => { setCNote(""); await sapi("/cart/coupon", { method: "DELETE" }).catch(() => null); await reloadCart(); };
  const go = (path: string) => { if (finished.current) return; finished.current = true; router.push(path); };

  async function place() {
    setBusy(true); setErr(""); finished.current = false;
    try {
      // Last-second check: the coupon may have been changed by the admin since the page loaded.
      const fresh = await sapi("/cart").catch(() => null);
      if (fresh?.couponCode && fresh?.couponError) {
        await sapi("/cart/coupon", { method: "DELETE" }).catch(() => null);
        await reloadCart();
        setCNote(`Coupon ${fresh.couponCode} was removed: ${fresh.couponError}`);
        setStage(""); setBusy(false);
        return toast("Your coupon is no longer valid. Please review the updated total.", true);
      }
      setStage("Placing your order…");
      const order = await sapi("/checkout/create-order", { method: "POST", body: { addressId, paymentMethod: covers ? "wallet" : method, useWallet: walletUsed > 0, idempotencyKey: orderKey } });
      if (order.paymentMethod === "wallet" || order.paymentStatus === "paid") { setStage("Paid from your wallet! Redirecting…"); await reloadCart(); walletInfo.reload(); return go(`/order-confirmed/${order._id}`); }
      if (method === "cod") { setStage("Order placed! Redirecting…"); await reloadCart(); return go(`/order-confirmed/${order._id}`); }

      setStage("Connecting to secure payment…");
      const pay = await sapi("/payments/create", { method: "POST", body: { orderId: order._id } });
      if (!(await loadRazorpay())) { setStage(""); setBusy(false); toast("Could not load the payment window. Retry from My orders.", true); return go(`/account/orders/${order._id}`); }

      const rz = new window.Razorpay({
        key: pay.publicKey, amount: pay.amount, currency: pay.currency, order_id: pay.providerOrderId, name: settings?.businessName, description: `Order ${order.number}`,
        image: settings?.logo || undefined,
        prefill: { name: user!.name, email: user!.email, contact: list.find((a) => String(a._id) === addressId)?.phone },
        notes: { orderNumber: order.number }, theme: { color: "#8a1c7c" },
        handler: async (r: any) => {
          setStage("Payment received. Confirming with your bank…");
          let verified = true;
          try { await sapi("/payments/verify", { method: "POST", body: { paymentId: pay.paymentId, providerPaymentId: r.razorpay_payment_id, signature: r.razorpay_signature } }); }
          catch (e: any) { verified = false; toast(`${e.message} If money was deducted it will be reflected in your order shortly.`, true); }
          await reloadCart();
          go(verified ? `/order-confirmed/${order._id}` : `/account/orders/${order._id}`);
        },
        modal: {
          escape: false, confirm_close: true,
          ondismiss: () => { if (finished.current) return; setStage(""); setBusy(false); toast("Payment not completed. You can retry from My orders.", true); reloadCart(); go(`/account/orders/${order._id}`); },
        },
      });
      // Declined card / failed UPI: the window stays open so the customer can try another method; nothing to do but inform.
      rz.on?.("payment.failed", (resp: any) => toast(resp?.error?.description || "Payment failed. Please try another method.", true));
      setStage("");
      rz.open();
    } catch (e: any) {
      setErr(e.message); setStage(""); setBusy(false); reloadCart();
      if (e.status === 409) setOrderKey(crypto.randomUUID());
    }
  }

  const items: any[] = cart?.items ?? [];
  const count = items.reduce((a, l) => a + l.quantity, 0);
  const mrpTotal = items.reduce((a: number, l: any) => a + Math.max(l.mrp || 0, l.unitPrice || 0) * l.quantity, 0);
  const totalSave = Math.max(0, mrpTotal - (summary?.subtotal || 0)) + (summary?.discount || 0);
  const wBal: number = walletInfo.data?.enabled ? walletInfo.data.balance ?? 0 : 0;
  const canWallet = wBal > 0 && method === "online";
  const walletUsed = useWallet && canWallet && summary ? Math.min(wBal, summary.total) : 0;
  const covers = walletUsed > 0 && summary && walletUsed >= summary.total;
  const payable = summary ? summary.total - walletUsed : 0;
  const toFree = free > 0 && summary ? Math.max(0, free - (summary.subtotal - (summary.discount || 0))) : 0;
  const offOnline = methods && !methods.online;
  const offCod = methods && !methods.cod;

  return (
    <div className="ck">
      {stage && <div className="ck-over" role="status" aria-live="polite"><div><i /><b>{stage}</b><small>Please don’t close or refresh this page.</small></div></div>}
      <div className="ck-top">
        <div><h1>Secure checkout</h1><p><LuLock /> Your information is encrypted and safe</p></div>
        <Steps at={2} />
      </div>

      <div className="ck-grid">
        <div className="ck-main">
          {/* 1. Address */}
          <section className="ck-card">
            <header><span className="n">1</span><div><h2>Delivery address</h2><p>Where should we send your order?</p></div></header>
            <div className="ck-addrs">
              {list.map((a) => {
                const on = addressId === String(a._id);
                return (
                  <label key={a._id} className={`ck-opt ${on ? "on" : ""}`}>
                    <input type="radio" name="addr" checked={on} onChange={() => setAddressId(String(a._id))} />
                    <span className="ck-ic"><LuMapPin /></span>
                    <span className="ck-tx">
                      <b>{a.name}{a.isDefault && <em>Default</em>}</b>
                      <small>{[a.line1, a.line2, a.city, a.state].filter(Boolean).join(", ")} – {a.pincode}</small>
                      <small><LuSmartphone /> {a.phone}</small>
                    </span>
                    <span className="ck-tick"><LuCheck /></span>
                  </label>
                );
              })}
            </div>
            {adding || !list.length
              ? <AddressForm onCancel={list.length ? () => setAdding(false) : undefined} onSaved={(a) => { setAdding(false); setAddressId(String(a._id)); addresses.reload(); }} />
              : <button type="button" className="ck-add" onClick={() => setAdding(true)}><LuPlus /> Add a new address</button>}
          </section>

          {/* 2. Items */}
          <section className="ck-card">
            <header><span className="n">2</span><div><h2>Review items</h2><p>{count} item{count > 1 ? "s" : ""} in your order</p></div><Link href="/cart" className="ck-edit"><LuPencil /> Edit cart</Link></header>
            <ul className="ck-items">
              {items.map((l: any) => (
                <li key={l.id}>
                  <span className="im">{l.image && /* eslint-disable-next-line @next/next/no-img-element */ <img src={l.image} alt="" />}</span>
                  <div className="in">
                    <b>{l.name}</b>
                    {l.variantLabel && <small className="vr">{l.variantLabel}</small>}
                    <span className="meta"><i>Qty {l.quantity}</i><i>{money(l.unitPrice ?? l.lineTotal / l.quantity, cur)} each</i>{l.mrp > (l.unitPrice ?? 0) && <i className="ck-off"><s>{money(l.mrp, cur)}</s> <em>{Math.round(((l.mrp - l.unitPrice) / l.mrp) * 100)}% off</em></i>}<i className="ok"><LuPackageCheck /> In stock</i></span>
                    {l.problem && <small className="bad">{l.problem}</small>}
                  </div>
                  <strong>{l.mrp > (l.unitPrice ?? 0) && <s className="ck-mrp">{money(l.mrp * l.quantity, cur)}</s>}{money(l.lineTotal, cur)}</strong>
                </li>
              ))}
            </ul>
            <div className="ck-itf"><span><LuTruck /> Carefully packed & delivered to your door</span><b>{money(cart?.subtotal ?? 0, cur)}</b></div>
          </section>

          {/* 3. Payment */}
          <section className="ck-card">
            <header><span className="n">3</span><div><h2>Payment method</h2><p>Choose how you’d like to pay</p></div></header>
            <div className="ck-pays">
              <label className={`ck-opt ${method === "online" ? "on" : ""} ${offOnline ? "off" : ""}`}>
                <input type="radio" name="pay" disabled={offOnline} checked={method === "online"} onChange={() => setMethod("online")} />
                <span className="ck-ic"><LuCreditCard /></span>
                <span className="ck-tx">
                  <b>Pay online <em className="rec">Recommended</em></b>
                  <small>UPI, debit/credit cards, net banking & wallets</small>
                  {offOnline ? <small className="bad">Currently unavailable</small> : <span className="chips"><i>UPI</i><i>Visa</i><i>Mastercard</i><i>RuPay</i></span>}
                </span>
                <span className="ck-tick"><LuCheck /></span>
              </label>
              <label className={`ck-opt ${method === "cod" ? "on" : ""} ${offCod ? "off" : ""}`}>
                <input type="radio" name="pay" disabled={offCod} checked={method === "cod"} onChange={() => setMethod("cod")} />
                <span className="ck-ic"><LuBanknote /></span>
                <span className="ck-tx">
                  <b>Cash on delivery</b>
                  <small>Pay in cash when your order arrives{methods?.codCharge > 0 ? ` (+${money(methods.codCharge, cur)} fee)` : ""}</small>
                  {offCod && <small className="bad">{methods.codReasons?.[0] ?? "Not available for this order"}</small>}
                </span>
                <span className="ck-tick"><LuCheck /></span>
              </label>
            </div>
            {walletInfo.data?.enabled && wBal > 0 && (
              <label className={`ck-wallet ${useWallet && canWallet ? "on" : ""} ${canWallet ? "" : "off"}`}>
                <input type="checkbox" checked={useWallet && canWallet} disabled={!canWallet} onChange={(e) => setUseWallet(e.target.checked)} />
                <span className="ck-ic"><LuWallet /></span>
                <span className="ck-tx">
                  <b>Use wallet balance <em>{money(wBal, cur)} available</em></b>
                  <small>{!canWallet ? "Wallet can be used together with online payment." : useWallet && summary ? (covers ? "Your wallet covers the full amount. Nothing else to pay." : `${money(walletUsed, cur)} from wallet · ${money(payable, cur)} to pay online`) : "Pay part or all of your order with store credit."}</small>
                </span>
                <span className="ck-tick"><LuCheck /></span>
              </label>
            )}
            {method === "online" && !covers && <p className="ck-note"><LuShieldCheck /> You’ll be taken to a secure payment window. Your card details are never stored on our servers.</p>}
          </section>
        </div>

        <aside className="ck-sum">
          <h3>Order summary</h3>
          {err && <div className="sf-err">{err}</div>}
          {settings?.features?.coupons !== false && (cart?.couponCode ? (
            <div className="ck-cp on"><span className="ic"><LuBadgePercent /></span><div><b>{cart.couponCode}</b><small>Coupon applied{summary?.discount > 0 ? ` · you save ${money(summary.discount, cur)}` : ""}</small></div><button type="button" onClick={removeCoupon} aria-label="Remove coupon"><LuX /></button></div>
          ) : (
            <form className="ck-cp" onSubmit={applyCoupon} noValidate>
              <span className="ic"><LuTag /></span>
              <input placeholder="Have a coupon code?" aria-label="Coupon code" value={code} onChange={(e) => (setCode(e.target.value.toUpperCase()), setCErr(""))} />
              <button disabled={cBusy || !code}>{cBusy ? "…" : "Apply"}</button>
            </form>
          ))}
          {cNote && !cart?.couponCode && <p className="ck-cpnote"><LuCircleAlert /> {cNote}</p>}
          {(cErr || cart?.couponError) && <p className="ck-cperr"><LuCircleAlert /> {cErr || cart.couponError}</p>}
          {summary ? (
            <>
              {free > 0 && (toFree > 0
                ? <div className="ck-free">Add <b>{money(toFree, cur)}</b> more for <b>free delivery</b><i><u style={{ width: `${Math.min(100, ((summary.subtotal - (summary.discount || 0)) / free) * 100)}%` }} /></i></div>
                : <div className="ck-free ok"><LuTruck /> You’ve unlocked free delivery!</div>)}
              {mrpTotal > summary.subtotal && <div className="r"><span>MRP total</span><s>{money(mrpTotal, cur)}</s></div>}
              {mrpTotal > summary.subtotal && <div className="r g"><span>Offer discount</span><span>−{money(mrpTotal - summary.subtotal, cur)}</span></div>}
              <div className="r"><span>Subtotal ({count} item{count > 1 ? "s" : ""})</span><span>{money(summary.subtotal, cur)}</span></div>
              {summary.discount > 0 && <div className="r g"><span>Coupon discount {summary.coupon && `(${summary.coupon})`}</span><span>−{money(summary.discount, cur)}</span></div>}
              <div className="r"><span>Delivery</span><span>{summary.shippingCharge ? money(summary.shippingCharge, cur) : <b className="gr">Free</b>}</span></div>
              {summary.codCharge > 0 && <div className="r"><span>COD fee</span><span>{money(summary.codCharge, cur)}</span></div>}
              {summary.tax > 0 && <div className="r m"><span>{summary.pricesIncludeTax ? "Includes tax" : "Tax"}</span><span>{money(summary.tax, cur)}</span></div>}
              <div className="r t"><span>Total</span><span>{money(summary.total, cur)}</span></div>
              {walletUsed > 0 && <div className="r g"><span>Paid from wallet</span><span>−{money(walletUsed, cur)}</span></div>}
              {walletUsed > 0 && <div className="r t"><span>{covers ? "Left to pay" : "To pay now"}</span><span>{money(payable, cur)}</span></div>}
              {(summary.discount > 0 || mrpTotal > summary.subtotal) && <div className="ck-save">🎉 You’re saving {money(totalSave, cur)} on this order</div>}
            </>
          ) : <div className="sf-sk" style={{ height: 140 }} />}
          <button className="ck-pay" disabled={!addressId || !summary || busy} onClick={place}>
            <LuLock /> {busy ? "Please wait…" : method === "cod" ? "Place order" : covers ? `Pay ${money(summary.total, cur)} from wallet` : `Pay ${summary ? money(payable, cur) : ""}`}
          </button>
          {!addressId && <p className="ck-hint">Add a delivery address to continue.</p>}
          <ul className="ck-trust">
            <li><LuShieldCheck /> 100% secure payments</li>
            <li><LuUndo2 /> Easy returns</li>
            <li><LuPackageCheck /> Quality checked & carefully packed</li>
          </ul>
        </aside>
      </div>
    </div>
  );
}
