"use client";
import { useCallback, useEffect, useState } from "react";

export class ApiError extends Error {
  constructor(message: string, public status: number, public details?: any) {
    super(message);
  }
}

/** A small password dialog for actions that need the sign-in confirmed again. */
function askPassword(): Promise<string | null> {
  return new Promise((resolve) => {
    const dialog = document.createElement("dialog");
    dialog.className = "card m-auto w-full max-w-sm backdrop:bg-black/50";
    dialog.innerHTML = `<form method="dialog" class="space-y-3"><label class="block text-sm font-medium">Confirm your password to continue
      <input type="password" autocomplete="current-password" required class="input mt-1"></label>
      <div class="flex justify-end gap-2"><button class="btn" value="cancel" formnovalidate>Cancel</button><button class="btn btn-primary" value="ok">Confirm</button></div></form>`;
    dialog.addEventListener("close", () => {
      const value = dialog.querySelector("input")!.value;
      dialog.remove();
      resolve(dialog.returnValue === "ok" ? value : null);
    });
    document.body.append(dialog);
    dialog.showModal();
  });
}

export async function api<T = any>(path: string, options: { method?: string; body?: unknown } = {}): Promise<T> {
  const form = options.body instanceof FormData;
  const response = await fetch(`/api/v1${path}`, {
    method: options.method ?? "GET",
    headers: options.body && !form ? { "Content-Type": "application/json" } : undefined,
    body: form ? (options.body as FormData) : options.body ? JSON.stringify(options.body) : undefined,
  });
  const json = await response.json().catch(() => null);
  if (response.status === 401 && !path.startsWith("/admin/auth/login")) window.location.assign("/admin/login");
  if (json?.error?.code === "REAUTH_REQUIRED") {
    const password = await askPassword();
    if (password) {
      await api("/admin/auth/reauth", { method: "POST", body: { password } });
      return api<T>(path, options);
    }
  }
  if (json?.error?.code === "MFA_REQUIRED" && window.location.pathname !== "/admin/account") window.location.assign("/admin/account");
  if (!response.ok || !json?.success) throw new ApiError(json?.error?.message ?? "The request failed.", response.status, json?.error?.details);
  return json.data;
}

/** Loads data for a path; pass null to skip. */
export function useApi<T = any>(path: string | null) {
  const [state, setState] = useState<{ path: string | null; data?: T; error?: string }>({ path: null });
  const [version, setVersion] = useState(0);
  useEffect(() => {
    if (!path) return;
    let live = true;
    api<T>(path).then(
      (data) => live && setState({ path, data }),
      (error) => live && setState({ path, error: error.message }),
    );
    return () => {
      live = false;
    };
  }, [path, version]);
  const reload = useCallback(() => setVersion((v) => v + 1), []);
  const stale = state.path !== path;
  // A reload keeps the previous data on screen; a new path shows the loading state.
  return { data: stale ? undefined : state.data, error: stale ? undefined : state.error, loading: Boolean(path) && stale, reload };
}

export function formatMoney(minor: number | null | undefined, currency = "INR") {
  return new Intl.NumberFormat("en-IN", { style: "currency", currency }).format((minor ?? 0) / 100);
}
export const toMinor = (value: string | number) => Math.round(Number(value || 0) * 100);
export const toMajor = (minor: number | null | undefined) => (minor == null ? "" : String(minor / 100));
export const formatDate = (value?: string) => (value ? new Date(value).toLocaleString("en-IN", { dateStyle: "medium", timeStyle: "short" }) : "—");
export const label = (value?: string) => (value ?? "").replace(/[_.]/g, " ").replace(/^\w/, (c) => c.toUpperCase()).replace(/\bcod\b/gi, "COD");
