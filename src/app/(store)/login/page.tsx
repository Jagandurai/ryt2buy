"use client";
import { useRouter, useSearchParams } from "next/navigation";
import { Suspense, useState } from "react";
import { FcGoogle } from "react-icons/fc";
import { LuEye, LuEyeOff, LuHeart, LuLock, LuMail, LuPhone, LuRotateCcw, LuShieldCheck, LuSparkles, LuTruck, LuUser, LuZap } from "react-icons/lu";
import { sapi } from "@/components/store/api";
import { useStore } from "@/components/store/provider";

const PERKS: [React.ReactNode, string, string][] = [
  [<LuTruck key="a" />, "Track every order", "Live updates from dispatch to delivery"],
  [<LuHeart key="b" />, "Wishlist", "Save favourites and come back anytime"],
  [<LuZap key="c" />, "Faster checkout", "Saved addresses, one-tap ordering"],
  [<LuRotateCcw key="d" />, "Easy returns & support", "We are here whenever you need us"],
];

function LoginForm() {
  const router = useRouter();
  const sp = useSearchParams();
  const { refreshUser, settings } = useStore();
  const raw = sp.get("next") ?? "/";
  const next = raw.startsWith("/") && !raw.startsWith("//") ? raw : "/";
  const [mode, setMode] = useState<"in" | "up">("in");
  const [f, setF] = useState({ name: "", email: "", phone: "", password: "" });
  const [err, setErr] = useState(sp.get("error") ? "Sign-in failed. Please try again." : "");
  const [busy, setBusy] = useState(false);
  const set = (k: string) => (e: React.ChangeEvent<HTMLInputElement>) => setF({ ...f, [k]: e.target.value });

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true); setErr("");
    try {
      if (mode === "in") await sapi("/auth/login", { method: "POST", body: { email: f.email, password: f.password } });
      else await sapi("/auth/register", { method: "POST", body: { name: f.name, email: f.email, password: f.password, ...(f.phone && { phone: f.phone }) } });
      await refreshUser();
      router.push(next);
    } catch (e: any) {
      const fields = e.details?.fieldErrors ?? e.details;
      setErr(fields && typeof fields === "object" && !Array.isArray(fields) ? Object.values(fields).flat().join(" ") || e.message : e.message);
    }
    setBusy(false);
  }

  const [show, setShow] = useState(false);
  return (
    <div className="sl-page">
      <span className="sl-orb sl-o1" /><span className="sl-orb sl-o2" />
      <div className="sl-card">
        <aside className="sl-side">
          <div className="sl-badge"><LuSparkles /> Member benefits</div>
          <h2>Everything you need, one account.</h2>
          <p>Shop faster and keep everything about your orders in one safe place.</p>
          <ul>
            {PERKS.map(([ic, t, d]) => <li key={t}><span>{ic}</span><div><b>{t}</b><small>{d}</small></div></li>)}
          </ul>
          <small className="sl-copy">© {new Date().getFullYear()} {settings?.businessName ?? "Ryt2Buy"}</small>
        </aside>
        <section className="sl-form">
          {settings?.logo && /* eslint-disable-next-line @next/next/no-img-element */ <img src={settings.logo} alt={settings?.businessName ?? ""} className="sl-logo" />}
          <h1>{mode === "in" ? "Welcome back" : "Create your account"}</h1>
          <p className="sl-sub">{mode === "in" ? `Sign in to continue shopping at ${settings?.businessName ?? "our store"}.` : "It takes less than a minute."}</p>
          <div className="sl-tabs" role="tablist"><button type="button" role="tab" aria-selected={mode === "in"} className={mode === "in" ? "on" : ""} onClick={() => setMode("in")}>Sign in</button><button type="button" role="tab" aria-selected={mode === "up"} className={mode === "up" ? "on" : ""} onClick={() => setMode("up")}>Sign up</button></div>
          {err && <div className="sf-err" role="alert">{err}</div>}
          <form onSubmit={submit}>
            {mode === "up" && <label className="sl-field">Full name<span className="sl-in"><LuUser /><input required value={f.name} onChange={set("name")} autoComplete="name" placeholder="Your name" /></span></label>}
            <label className="sl-field">Email address<span className="sl-in"><LuMail /><input type="email" required value={f.email} onChange={set("email")} autoComplete="email" placeholder="you@example.com" /></span></label>
            {mode === "up" && <label className="sl-field">Mobile (optional)<span className="sl-in"><LuPhone /><input inputMode="tel" value={f.phone} onChange={set("phone")} autoComplete="tel" placeholder="10-digit number" /></span></label>}
            <label className="sl-field">Password
              <span className="sl-in"><LuLock /><input type={show ? "text" : "password"} required minLength={mode === "up" ? 10 : 1} value={f.password} onChange={set("password")} autoComplete={mode === "in" ? "current-password" : "new-password"} placeholder={mode === "in" ? "Enter your password" : "Create a password"} style={{ paddingRight: 46 }} />
                <button type="button" className="sl-eye" onClick={() => setShow((v) => !v)} aria-label={show ? "Hide password" : "Show password"}>{show ? <LuEyeOff /> : <LuEye />}</button></span>
              {mode === "up" && <span className="sl-hint">At least 10 characters with a letter and a number.</span>}
            </label>
            <button className="sl-btn" disabled={busy}>{busy ? "Please wait…" : mode === "in" ? "Sign in" : "Create account"}</button>
          </form>
          {settings?.googleSignIn && (
            <>
              <div className="sl-or">or continue with</div>
              {/* eslint-disable-next-line @next/next/no-html-link-for-pages */}
              <a className="sl-g" href="/api/v1/auth/google"><FcGoogle size={20} /> Continue with Google</a>
            </>
          )}
          <p className="sl-foot"><LuShieldCheck /> Secured, encrypted connection</p>
        </section>
      </div>
    </div>
  );
}

export default function Login() {
  return <Suspense><LoginForm /></Suspense>;
}
