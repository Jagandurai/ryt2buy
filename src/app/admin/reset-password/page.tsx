"use client";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { Suspense, useState } from "react";
import { api } from "@/components/admin/api";
import { AuthCard } from "@/components/admin/auth-card";

function ResetForm() {
  const token = useSearchParams().get("token") ?? "";
  const [message, setMessage] = useState("");
  return (
    <form
      className="space-y-3"
      onSubmit={async (e) => {
        e.preventDefault();
        const password = new FormData(e.currentTarget).get("password");
        const result = await api("/admin/auth/reset-password", { method: "POST", body: { token, password } }).catch((x) => ({ message: x.message }));
        setMessage(result.message);
      }}
    >
      {message && <p role="status" className="text-sm text-accent">{message}</p>}
      <label className="block text-sm font-medium">New password<input name="password" type="password" minLength={10} autoComplete="new-password" required className="input mt-1" /></label>
      <button className="btn btn-primary w-full" disabled={!token}>Set password</button>
      <Link href="/admin/login" className="block text-center text-sm text-accent hover:underline">Back to sign in</Link>
    </form>
  );
}

export default function Reset() {
  return (
    <AuthCard title="Choose a new password">
      <Suspense>
        <ResetForm />
      </Suspense>
    </AuthCard>
  );
}
