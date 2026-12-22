"use client";
import Link from "next/link";
import { useCallback, useEffect, useRef, useState } from "react";
import { LuArrowDownLeft, LuArrowUpRight, LuCircleAlert, LuPlus, LuReceipt, LuShieldCheck, LuSparkles, LuWallet } from "react-icons/lu";
import { money, sapi, useSapi } from "@/components/store/api";
import { useStore } from "@/components/store/provider";
import { loadRazorpay } from "@/components/store/razorpay";

const LABEL: Record<string, string> = {
  topup: "Money added", refund: "Refund to wallet", payment: "Paid for order", payment_reversal: "Order payment returned",
  admin_credit: "Credit from store", admin_debit: "Adjustment by store",
};
const when = (v: string) => new Date(v).toLocaleString("en-IN", { day: "numeric", month: "short", year: "numeric", hour: "numeric", minute: "2-digit" });
const PRESETS = [500, 1000, 2000, 5000]; // rupees

export default function Wallet() {
  const { settings, user, toast } = useStore();
  const cur = settings?.currency;
  const wallet = useSapi("/wallet");
  const [page, setPage] = useState(1);
  const [tab, setTab] = useState<"all" | "in" | "out">("all");
  const history = useSapi(`/wallet/transactions?limit=10&page=${page}&sort=createdAt:desc`);
  const [amount, setAmount] = useState("");
  const [err, setErr] = useState("");
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState("");
  const timers = useRef<ReturnType<typeof setTimeout>[]>([]);
  useEffect(() => () => timers.current.forEach(clearTimeout), []);

  const w = wallet.data;
  const min = w ? Math.round(w.topupMin / 100) : 0;
  const max = w ? Math.round(w.topupMax / 100) : 0;
  const refresh = useCallback(() => { wallet.reload(); history.reload(); }, [wallet, history]);

  function check(v: string) {
    const n = Number(v);
    if (v.trim() === "") return "Enter the amount you want to add.";
    if (!Number.isFinite(n) || !Number.isInteger(n)) return "Enter a whole number of rupees.";
    if (n < min) return `The minimum amount is ${money(min * 100, cur)}.`;
    if (n > max) return `The maximum amount is ${money(max * 100, cur)}.`;
    return "";
  }

  async function addMoney(e?: React.FormEvent) {
    e?.preventDefault();
    const problem = check(amount);
    if (problem) return setErr(problem);
    setBusy(true); setErr(""); setNote("");
    try {
      const t = await sapi("/wallet/topup", { method: "POST", body: { amount: Number(amount) * 100 } });
      if (!(await loadRazorpay())) throw new Error("Could not load the payment window. Check your connection and try again.");
      let done = false;
      const rz = new window.Razorpay({
        key: t.publicKey, amount: t.amount, currency: t.currency, order_id: t.providerOrderId, name: settings?.businessName, description: "Add money to wallet",
        image: settings?.logo || undefined, prefill: { name: user?.name, email: user?.email }, theme: { color: "#8a1c7c" },
        handler: async (r: any) => {
          done = true;
          try {
            const res = await sapi("/wallet/topup/verify", { method: "POST", body: { topupId: t.topupId, providerPaymentId: r.razorpay_payment_id, signature: r.razorpay_signature } });
            if (res.status === "credited") { toast(`${money(t.amount, cur)} added to your wallet`); setAmount(""); }
            else {
              setNote("Your payment is being confirmed by the bank. Your balance will update in a moment.");
              [4000, 12000, 30000].forEach((ms) => timers.current.push(setTimeout(refresh, ms)));
            }
          } catch (x: any) { toast(`${x.message} If money was deducted, it will be added to your wallet shortly.`, true); setNote("If money was deducted, it will be added to your wallet automatically within a few minutes."); }
          setBusy(false); setPage(1); refresh();
        },
        modal: { escape: false, confirm_close: true, ondismiss: () => { if (!done) { setBusy(false); toast("Payment not completed. No money was added.", true); } } },
      });
      rz.on?.("payment.failed", (resp: any) => toast(resp?.error?.description || "Payment failed. Please try another method.", true));
      rz.open();
    } catch (x: any) { setErr(x.message); setBusy(false); }
  }

  const rows: any[] = (history.data?.items ?? []).filter((t: any) => tab === "all" || (tab === "in" ? t.amount > 0 : t.amount < 0));
  const pages = history.data?.pagination?.pages ?? 1;

  return (
    <div className="ac-pg wl">
      <div className="ac-title"><div><h1>My wallet</h1><p>Store credit you can use at checkout</p></div></div>

      {!w ? <div className="sf-sk" style={{ height: 200, borderRadius: 24 }} /> : (
        <>
          <section className="wl-card">
            <span className="wl-orb" aria-hidden="true" />
            <div className="wl-bal">
              <small><LuWallet /> Available balance</small>
              <b>{money(w.balance, cur)}</b>
              <em><LuShieldCheck /> Safe store credit. Use it on any order.</em>
            </div>
            {w.topupEnabled && (
              <button className="wl-cta" onClick={() => document.getElementById("wl-amount")?.focus()}><LuPlus /> Add money</button>
            )}
          </section>

          {!w.enabled ? (
            <div className="wl-info"><LuCircleAlert /> The wallet isn&apos;t available right now. Please check back later.</div>
          ) : !w.topupEnabled ? (
            <div className="wl-info"><LuCircleAlert /> Adding money is not available at the moment. You can still use your balance at checkout.</div>
          ) : (
            <form className="wl-add" onSubmit={addMoney} noValidate>
              <h2>Add money</h2>
              <p className="sub">Choose an amount between {money(min * 100, cur)} and {money(max * 100, cur)}.</p>
              <div className="wl-chips" role="group" aria-label="Quick amounts">
                {PRESETS.filter((p) => p >= min && p <= max).map((p) => (
                  <button key={p} type="button" className={Number(amount) === p ? "on" : ""} onClick={() => { setAmount(String(p)); setErr(""); }}>+ {money(p * 100, cur)}</button>
                ))}
              </div>
              <label className="wl-in" data-req>
                <span>Amount ({cur === "INR" || !cur ? "₹" : cur})</span>
                <input id="wl-amount" inputMode="numeric" placeholder={`Enter amount, e.g. ${Math.max(min, 500)}`} value={amount} aria-invalid={!!err}
                  onChange={(e) => { setAmount(e.target.value.replace(/[^\d]/g, "").slice(0, 7)); setErr(""); }} />
              </label>
              {err && <p className="wl-err"><LuCircleAlert /> {err}</p>}
              {note && <p className="wl-note"><LuSparkles /> {note}</p>}
              <button className="ac-btn" disabled={busy}>{busy ? "Please wait…" : amount && !check(amount) ? `Add ${money(Number(amount) * 100, cur)}` : "Add money"}</button>
              <p className="wl-sec"><LuShieldCheck /> Payments are processed securely. Your card details are never stored by us.</p>
            </form>
          )}

          <section className="wl-hist">
            <div className="wl-hh">
              <h2>Transactions</h2>
              <div className="wl-tabs" role="tablist">
                {([["all", "All"], ["in", "Money in"], ["out", "Money out"]] as const).map(([k, t]) => (
                  <button key={k} role="tab" aria-selected={tab === k} className={tab === k ? "on" : ""} onClick={() => setTab(k)}>{t}</button>
                ))}
              </div>
            </div>
            {!history.data ? <div className="sf-sk" style={{ height: 120, borderRadius: 18 }} /> : !rows.length ? (
              <div className="wl-empty"><LuReceipt /><b>{tab === "all" ? "No transactions yet" : "Nothing here"}</b><small>{tab === "all" ? "Your wallet activity will show up here." : "Try another filter."}</small></div>
            ) : (
              <ul>
                {rows.map((t) => (
                  <li key={t._id}>
                    <span className={`ic ${t.amount > 0 ? "in" : "out"}`}>{t.amount > 0 ? <LuArrowDownLeft /> : <LuArrowUpRight />}</span>
                    <span className="tx">
                      <b>{LABEL[t.type] ?? "Wallet activity"}</b>
                      <small>{when(t.createdAt)}{t.order && <> · <Link href={`/account/orders/${t.order}`}>View order</Link></>}{t.reason && <> · {t.reason}</>}</small>
                    </span>
                    <span className="am"><b className={t.amount > 0 ? "in" : "out"}>{t.amount > 0 ? "+" : "−"}{money(Math.abs(t.amount), cur)}</b><small>Balance {money(t.balanceAfter, cur)}</small></span>
                  </li>
                ))}
              </ul>
            )}
            {pages > 1 && (
              <div className="wl-pg">
                <button disabled={page <= 1} onClick={() => setPage(page - 1)}>Previous</button>
                <span>Page {page} of {pages}</span>
                <button disabled={page >= pages} onClick={() => setPage(page + 1)}>Next</button>
              </div>
            )}
          </section>
        </>
      )}
    </div>
  );
}
