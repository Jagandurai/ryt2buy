"use client";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { Suspense, useState } from "react";
import { FcGoogle } from "react-icons/fc";
import { LuEye, LuEyeOff, LuKeyRound, LuLock, LuMail } from "react-icons/lu";
import { api, useApi } from "@/components/admin/api";
import { AuthCard } from "@/components/admin/auth-card";
import { ErrorNote } from "@/components/admin/ui";

const GOOGLE_ERRORS: Record<string, string> = {
  google_unavailable: "Google sign-in is not set up yet.", google_expired: "Sign-in expired. Please try again.", google_failed: "Google sign-in failed. Please try again.",
  google_denied: "This Google account is not an active administrator.", google_2fa: "This account uses two-step verification. Sign in with your password and code.",
};

function LoginForm() {
  const fromGoogle = GOOGLE_ERRORS[useSearchParams().get("error") ?? ""] ?? "";
  const settings = useApi("/settings/public");
  const [error, setError] = useState(fromGoogle);
  const [needsCode, setNeedsCode] = useState(false);
  const [busy, setBusy] = useState(false);
  const [show, setShow] = useState(false);

  async function submit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const form = Object.fromEntries(new FormData(e.currentTarget));
    if (!form.code) delete form.code;
    setBusy(true);
    setError("");
    try {
      const result = await api("/admin/auth/login", { method: "POST", body: form });
      if (result.twoFactorRequired) setNeedsCode(true);
      else return window.location.assign("/admin/dashboard");
    } catch (x: any) {
      setError(x.message);
    }
    setBusy(false);
  }

  return (
    <AuthCard title="Admin sign in" subtitle="Welcome back. Sign in to manage your store.">
      <form onSubmit={submit} method="post" className="space-y-4">
        <ErrorNote message={error} />
        <label className="al-field">Email address
          <span className="al-in"><LuMail /><input name="email" type="email" autoComplete="username" placeholder="admin@yourstore.com" required className="input" /></span>
        </label>
        <label className="al-field">Password
          <span className="al-in"><LuLock /><input name="password" type={show ? "text" : "password"} autoComplete="current-password" placeholder="Enter your password" required className="input" style={{ paddingRight: 44 }} />
            <button type="button" className="al-eye" onClick={() => setShow((v) => !v)} aria-label={show ? "Hide password" : "Show password"}>{show ? <LuEyeOff /> : <LuEye />}</button>
          </span>
        </label>
        {needsCode && (
          <label className="al-field">Authentication code
            <span className="al-in"><LuKeyRound /><input name="code" autoComplete="one-time-code" placeholder="6-digit code or recovery code" required autoFocus className="input" /></span>
          </label>
        )}
        <div className="al-row"><Link href="/admin/forgot-password">Forgot password?</Link></div>
        <button className="al-btn" disabled={busy}>{busy ? "Signing in…" : "Sign in"}</button>
      </form>
      {settings.data?.googleSignIn && (
        <>
          <div className="al-or">or continue with</div>
          {/* eslint-disable-next-line @next/next/no-html-link-for-pages */}
          <a href="/api/v1/admin/auth/google" className="al-g"><FcGoogle size={20} /> Sign in with Google</a>
        </>
      )}
    </AuthCard>
  );
}

export default function Login() {
  return <Suspense><LoginForm /></Suspense>;
}
