"use client";
import Link from "next/link";
import { useState } from "react";
import { api } from "@/components/admin/api";
import { AuthCard } from "@/components/admin/auth-card";

export default function Forgot() {
  const [message, setMessage] = useState("");
  return (
    <AuthCard title="Reset password">
      <form
        className="space-y-3"
        onSubmit={async (e) => {
          e.preventDefault();
          const body = Object.fromEntries(new FormData(e.currentTarget));
          const result = await api("/admin/auth/forgot-password", { method: "POST", body }).catch((x) => ({ message: x.message }));
          setMessage(result.message);
        }}
      >
        {message && <p role="status" className="text-sm text-accent">{message}</p>}
        <label className="block text-sm font-medium">Email<input name="email" type="email" required className="input mt-1" /></label>
        <button className="btn btn-primary w-full">Send reset link</button>
        <Link href="/admin/login" className="block text-center text-sm text-accent hover:underline">Back to sign in</Link>
      </form>
    </AuthCard>
  );
}
