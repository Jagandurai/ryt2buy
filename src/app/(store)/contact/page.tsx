"use client";
import Link from "next/link";
import { useEffect, useState } from "react";
import { LuArrowRight, LuCircleAlert, LuClock, LuLock, LuMail, LuMapPin, LuPackageSearch, LuPhone, LuRotateCcw, LuSend, LuShieldCheck, LuTruck, LuWallet } from "react-icons/lu";
import { sapi } from "@/components/store/api";
import { useStore } from "@/components/store/provider";

const TOPICS = ["Order issue", "Payment", "Refund / return", "Product question", "Other"];
type Errs = { phone?: string; subject?: string; message?: string };

export default function Contact() {
  const { settings, user, ready, toast } = useStore();
  const [f, setF] = useState({ phone: "", topic: TOPICS[0], subject: "", message: "" });
  const [ticket, setTicket] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [errs, setErrs] = useState<Errs>({});
  const set = (k: keyof Errs) => (e: React.ChangeEvent<any>) => { setF({ ...f, [k]: e.target.value }); if (errs[k]) setErrs({ ...errs, [k]: undefined }); };

  // Contacting support requires an account: send guests to sign in, then bring them back here.
  useEffect(() => {
    if (ready && !user) window.location.replace(`/login?next=${encodeURIComponent("/contact")}`);
  }, [ready, user]);

  async function send(e: React.FormEvent) {
    e.preventDefault();
    const next: Errs = {};
    const digits = f.phone.replace(/[\s()+-]/g, "");
    if (f.phone && !/^\d{7,15}$/.test(digits)) next.phone = "Enter a valid phone number (7 to 15 digits).";
    if (f.subject.trim().length < 3) next.subject = "Please add a short subject.";
    if (f.message.trim().length < 10) next.message = "Tell us a little more (at least 10 characters).";
    setErrs(next);
    if (Object.keys(next).length) return;
    setBusy(true);
    try {
      const res = await sapi("/contact", {
        method: "POST",
        body: { subject: `[${f.topic}] ${f.subject.trim()}`.slice(0, 200), message: f.message.trim(), ...(f.phone && { phone: f.phone.trim() }) },
      });
      setTicket(res?.number ?? "");
    } catch (err: any) { toast(err.message, true); }
    setBusy(false);
  }

  const info: [React.ReactNode, string, string | undefined, string?][] = [
    [<LuMail key="m" />, "Email us", settings?.supportEmail, settings?.supportEmail && `mailto:${settings.supportEmail}`],
    [<LuPhone key="p" />, "Call us", settings?.phone, settings?.phone && `tel:${settings.phone}`],
    [<LuMapPin key="a" />, "Visit us", settings?.address],
    [<LuClock key="c" />, "Response time", "Within one working day"],
  ];

  const HELP: [React.ReactNode, string, string, string][] = [
    [<LuPackageSearch key="a" />, "Track my order", "See live status of your orders", "/account/orders"],
    [<LuTruck key="b" />, "Shipping information", "Delivery times and charges", "/page/shipping"],
    [<LuRotateCcw key="c" />, "Returns & refunds", "How to return a product", "/page/returns"],
    [<LuWallet key="d" />, "Payments", "UPI, cards and cash on delivery", "/page/terms"],
  ];
  const social: any[] = settings?.website?.social ?? [];

  return (
    <div className="ct">
      <section className="ct-hero">
        <span className="ct-orb o1" /><span className="ct-orb o2" />
        <span className="ct-eye">Contact us</span>
        <h1>How can we <em>help?</em></h1>
        <p>Send us a message and our team will get back to you by email.</p>
      </section>

      <section className="ct-info" aria-label="Contact details">
        {info.filter(([, , v]) => v).map(([ic, t, v, href]) => (
          <div key={t} className="ct-tile"><span>{ic}</span><small>{t}</small>{href ? <a href={href}>{v}</a> : <b>{v}</b>}</div>
        ))}
      </section>

      <section className="ct-split">
      <aside className="ct-side">
        <h2>We’re here for you</h2>
        <p>Most questions are answered in minutes. Try these quick links, or send us a message.</p>
        <ul>{HELP.map(([ic, t, s, href]) => <li key={t}><Link href={href}><span>{ic}</span><div><b>{t}</b><small>{s}</small></div><LuArrowRight /></Link></li>)}</ul>
        <div className="ct-promise"><LuShieldCheck /> Real people reply to every message, usually within one working day.</div>
        {social.length > 0 && <div className="ct-soc"><small>Follow us</small><div>{social.map((s) => <a key={s.url} href={s.url} target="_blank" rel="noopener noreferrer">{s.label}</a>)}</div></div>}
      </aside>
      <div className="ct-card">
        {!ready || !user ? (
          <div className="ct-gate"><LuLock /><h2>Sign in to contact us</h2><p>Redirecting you to sign in…</p><Link className="ct-btn" href="/login?next=/contact">Sign in <LuArrowRight /></Link></div>
        ) : ticket !== null ? (
          <div className="ct-gate">
            <div className="ok">✓</div><h2>Message sent!</h2>
            <p>{ticket && <>Your ticket number is <b>{ticket}</b>. </>}We’ll reply to <b>{user.email}</b> soon.</p>
            <button className="ct-btn ghost" onClick={() => { setTicket(null); setF({ phone: "", topic: TOPICS[0], subject: "", message: "" }); }}>Send another message</button>
          </div>
        ) : (
          <form onSubmit={send} noValidate>
            <div className="ct-head"><h2>Send us a message</h2><p>We usually reply within one working day.</p></div>
            <div className="ct-who">
              <div className="av">{(user.name || user.email || "?")[0].toUpperCase()}</div>
              <div><b>{user.name}</b><small>{user.email}</small></div>
              <span><LuLock /> Signed in</span>
            </div>
            <div className="ct-g2">
              <label className="ct-f">Email<input type="email" value={user.email} readOnly disabled aria-readonly /></label>
              <label className="ct-f">Phone (optional)<input inputMode="tel" className={errs.phone ? "bad" : ""} value={f.phone} onChange={set("phone")} maxLength={20} placeholder="e.g. 9876543210" />
                {errs.phone && <em className="ct-err"><LuCircleAlert /> {errs.phone}</em>}</label>
            </div>
            <div className="ct-f rq">What is this about?
              <div className="ct-topics" role="radiogroup" aria-label="Topic">{TOPICS.map((t) => <button type="button" role="radio" aria-checked={f.topic === t} key={t} className={f.topic === t ? "on" : ""} onClick={() => setF({ ...f, topic: t })}>{t}</button>)}</div>
            </div>
            <label className="ct-f">Subject<input data-req className={errs.subject ? "bad" : ""} maxLength={180} value={f.subject} onChange={set("subject")} placeholder="Briefly, what is this about?" />
              {errs.subject && <em className="ct-err"><LuCircleAlert /> {errs.subject}</em>}</label>
            <label className="ct-f">Message<textarea data-req className={errs.message ? "bad" : ""} rows={6} maxLength={4000} value={f.message} onChange={set("message")} placeholder="Share as many details as you can (order number, product, etc.)" />
              {errs.message && <em className="ct-err"><LuCircleAlert /> {errs.message}</em>}</label>
            <div className="ct-foot"><small>{f.message.length}/4000</small><button className="ct-btn" disabled={busy}><LuSend /> {busy ? "Sending…" : "Send message"}</button></div>
          </form>
        )}
      </div>
      </section>
    </div>
  );
}
