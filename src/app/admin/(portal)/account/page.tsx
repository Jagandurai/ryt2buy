"use client";
import { useState } from "react";
import { LuKeyRound, LuMonitorSmartphone, LuShieldCheck, LuUserRound } from "react-icons/lu";
import { api, formatDate, useApi } from "@/components/admin/api";
import { CardTitle, PageHero } from "@/components/admin/page-hero";
import { useMe } from "@/components/admin/shell";
import { Badge, useUi } from "@/components/admin/ui";

export default function Account() {
  const me = useMe();
  const { run, ask } = useUi();
  const sessions = useApi("/admin/auth/sessions");
  const [setup, setSetup] = useState<any>(null);
  const [code, setCode] = useState("");
  const [recovery, setRecovery] = useState<string[]>([]);

  const submit = (path: string, success: string, after?: () => void) => async (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const form = e.currentTarget;
    const body = Object.fromEntries(new FormData(form));
    if (await run(() => api(path, { method: "PATCH", body }), success)) after ? after() : form.reset();
  };
  const twoFactor = async (action: "verify" | "disable", value: string) => {
    if (await run(async () => setRecovery((await api(`/admin/auth/2fa/${action}`, { method: "POST", body: { code: value } })).recoveryCodes), action === "verify" ? "Two-factor enabled" : "Two-factor disabled")) {
      setSetup(null);
      setCode("");
      me.reload();
    }
  };

  return (
    <>
      <PageHero title="My Account" subtitle={`${me.name} · ${me.email} · ${me.roleName}`} icon={LuShieldCheck}>
        <span className="rounded-full bg-white/12 px-3 py-1.5 text-xs font-semibold ring-1 ring-white/20">Two-factor {me.twoFactorEnabled ? "on" : "off"}</span>
      </PageHero>
      <div className="grid gap-4 lg:grid-cols-2">
        <form className="card space-y-3" onSubmit={submit("/admin/auth/profile", "Profile saved", me.reload)}>
          <CardTitle icon={LuUserRound} title="Profile" note="How your name appears in the panel" />
          <label className="block text-sm font-medium">Name<input name="name" required className="input mt-1" defaultValue={me.name} /></label>
          <p className="text-sm text-slate-500">{me.email} · {me.roleName}</p>
          <button className="btn btn-primary">Save</button>
        </form>
        <form className="card space-y-3" onSubmit={submit("/admin/auth/change-password", "Password changed. Other sessions were signed out.", undefined)}>
          <CardTitle icon={LuKeyRound} title="Change password" note="At least 10 characters" />
          <label className="block text-sm font-medium">Current password<input name="currentPassword" type="password" autoComplete="current-password" required className="input mt-1" /></label>
          <label className="block text-sm font-medium">New password<input name="newPassword" type="password" autoComplete="new-password" minLength={10} required className="input mt-1" /></label>
          <button className="btn btn-primary">Change password</button>
        </form>
        <div className="card space-y-3 text-sm">
          <CardTitle icon={LuShieldCheck} title="Two-factor authentication" note="A code from your phone at sign-in" />
          <Badge value={me.twoFactorEnabled ? "active" : "inactive"} />
          {recovery.length > 0 && (
            <div className="rounded-lg bg-amber-50 p-3">
              <p className="mb-1 font-medium">Save these recovery codes now. Each works once and they are not shown again.</p>
              <code className="grid grid-cols-2 gap-1">{recovery.map((c) => <span key={c}>{c}</span>)}</code>
            </div>
          )}
          {me.twoFactorEnabled ? (
            <div><button className="btn btn-danger" onClick={async () => {
              const value = await ask({ title: "Disable two-factor authentication", input: "Code from your authenticator app", danger: true, confirm: "Disable" });
              if (value) await twoFactor("disable", value);
            }}>Disable</button></div>
          ) : !setup ? (
            <div><button className="btn btn-primary" onClick={() => run(async () => setSetup(await api("/admin/auth/2fa/setup", { method: "POST" })))}>Set up</button></div>
          ) : (
            <form className="space-y-2" onSubmit={(e) => (e.preventDefault(), twoFactor("verify", code))}>
              <p>Scan with an authenticator app, then enter the 6-digit code.</p>
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={setup.qr} alt="Authenticator QR code" width={180} height={180} />
              <p className="break-all">Manual key: <code>{setup.secret}</code></p>
              <input className="input" inputMode="numeric" pattern="\d{6}" required aria-label="Authentication code" value={code} onChange={(e) => setCode(e.target.value)} />
              <button className="btn btn-primary">Verify and enable</button>
            </form>
          )}
        </div>
        <div className="card text-sm">
          <CardTitle icon={LuMonitorSmartphone} title="Active sessions" note="Devices signed in to your account" />
          {sessions.data?.map((s: any) => (
            <div key={s._id} className="flex items-center justify-between gap-2 border-b border-slate-100 py-2">
              <div className="min-w-0"><p className="truncate">{s.userAgent || "Unknown device"}</p><p className="text-xs text-slate-500">{s.ip} · signed in {formatDate(s.createdAt)}</p></div>
              {s.current ? <span className="text-xs text-emerald-700">This device</span> : (
                <button className="btn btn-danger" onClick={async () => (await run(() => api(`/admin/auth/sessions/${s._id}`, { method: "DELETE" }), "Session revoked")) && sessions.reload()}>Revoke</button>
              )}
            </div>
          ))}
        </div>
      </div>
    </>
  );
}
