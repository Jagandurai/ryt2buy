"use client";
import Link from "next/link";
import { useState } from "react";
import { LuArrowRight, LuCircleAlert, LuHeart, LuMapPin, LuPackage, LuSave, LuShoppingBag } from "react-icons/lu";
import { money, nice, sapi, useSapi, when } from "@/components/store/api";
import { useStore } from "@/components/store/provider";
import { tone } from "./orders/page";

export default function Profile() {
  const { user, refreshUser, toast, wishlist, cartCount } = useStore();
  const orders = useSapi("/orders?limit=3&sort=createdAt:desc");
  const addrs = useSapi("/account/addresses");
  const [name, setName] = useState(user.name ?? "");
  const [phone, setPhone] = useState(user.phone ?? "");
  const [errs, setErrs] = useState<{ name?: string; phone?: string }>({});
  const [busy, setBusy] = useState(false);
  const dirty = name !== (user.name ?? "") || phone !== (user.phone ?? "");
  const first = String(user.name || "there").split(" ")[0];

  async function save(e: React.FormEvent) {
    e.preventDefault();
    const next: typeof errs = {};
    if (name.trim().length < 2) next.name = "Please enter your full name.";
    if (phone && !/^\d{7,15}$/.test(phone.replace(/[\s()+-]/g, ""))) next.phone = "Enter a valid phone number (7 to 15 digits).";
    setErrs(next);
    if (Object.keys(next).length) return;
    setBusy(true);
    try { await sapi("/account/profile", { method: "PATCH", body: { name: name.trim(), phone: phone.trim() } }); await refreshUser(); toast("Profile updated"); } catch (e: any) { toast(e.message, true); }
    setBusy(false);
  }

  const stats: [React.ReactNode, string, string | number, string][] = [
    [<LuPackage key="a" />, "Orders", orders.data ? orders.data.pagination.total : "–", "/account/orders"],
    [<LuHeart key="b" />, "Wishlist", wishlist.length, "/wishlist"],
    [<LuShoppingBag key="c" />, "In cart", cartCount, "/cart"],
    [<LuMapPin key="d" />, "Addresses", addrs.data ? addrs.data.length : "–", "/account/addresses"],
  ];

  return (
    <div className="ac-pg">
      <section className="ac-hero">
        <span className="o1" /><span className="o2" />
        <small>My account</small>
        <h1>Hi, {first}! 👋</h1>
        <p>Track orders, manage addresses and keep your details up to date for faster checkout.</p>
      </section>

      <section className="ac-stats">
        {stats.map(([ic, t, n, href]) => <Link key={t} href={href}><span className="ic">{ic}</span><div><b>{n}</b><small>{t}</small></div><LuArrowRight className="go" /></Link>)}
      </section>

      <section className="ac-card">
        <div className="ac-ch"><h2>Recent orders</h2><Link href="/account/orders">View all <LuArrowRight /></Link></div>
        {!orders.data ? <div className="sf-sk" style={{ height: 90, borderRadius: 16 }} /> : !orders.data.items.length ? (
          <div className="ac-none"><LuPackage /><b>No orders yet</b><Link href="/products" className="ac-btn">Start shopping <LuArrowRight /></Link></div>
        ) : orders.data.items.map((o: any) => (
          <Link key={o._id} href={`/account/orders/${o._id}`} className="ac-mini">
            <div className="th">{o.items.slice(0, 3).map((l: any, i: number) => /* eslint-disable-next-line @next/next/no-img-element */ l.image ? <img key={i} src={l.image} alt="" /> : null)}</div>
            <div className="in"><b>{o.number}</b><small>{when(o.createdAt)} · {o.items.length} item{o.items.length > 1 ? "s" : ""}</small></div>
            <div className="rt"><b>{money(o.total, o.currency)}</b><span className={`sf-badge ${tone(o.status)}`}>{nice(o.status)}</span></div>
          </Link>
        ))}
      </section>

      <section className="ac-card">
        <div className="ac-ch"><h2>Personal details</h2></div>
        <form onSubmit={save} noValidate className="ac-form">
          <label className="ac-f">Full name<input data-req className={errs.name ? "bad" : ""} value={name} onChange={(e) => (setName(e.target.value), setErrs({ ...errs, name: undefined }))} autoComplete="name" />
            {errs.name && <em className="ac-err"><LuCircleAlert /> {errs.name}</em>}</label>
          <label className="ac-f">Email address<input value={user.email} disabled /><small>Your email can’t be changed here.</small></label>
          <label className="ac-f">Mobile number<input inputMode="tel" className={errs.phone ? "bad" : ""} value={phone} onChange={(e) => (setPhone(e.target.value), setErrs({ ...errs, phone: undefined }))} placeholder="e.g. 9876543210" autoComplete="tel" />
            {errs.phone && <em className="ac-err"><LuCircleAlert /> {errs.phone}</em>}</label>
          <div><button className="ac-btn" disabled={busy || !dirty}><LuSave /> {busy ? "Saving…" : "Save changes"}</button></div>
        </form>
      </section>
    </div>
  );
}
