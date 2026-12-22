"use client";
import { useCallback, useEffect, useState } from "react";

export class ApiError extends Error {
  constructor(message: string, public status: number, public details?: any) {
    super(message);
  }
}

/** Calls the store API. Resolves with `data`, throws ApiError otherwise. */
export async function sapi<T = any>(path: string, options: { method?: string; body?: unknown } = {}): Promise<T> {
  const response = await fetch(`/api/v1${path}`, {
    method: options.method ?? "GET",
    headers: options.body ? { "Content-Type": "application/json" } : undefined,
    body: options.body ? JSON.stringify(options.body) : undefined,
  });
  const json = await response.json().catch(() => null);
  if (!response.ok || !json?.success) throw new ApiError(json?.error?.message ?? "Something went wrong. Please try again.", response.status, json?.error?.details);
  return json.data;
}

/** Loads data for a path; pass null to skip. A new path shows the loading state. */
export function useSapi<T = any>(path: string | null) {
  const [state, setState] = useState<{ path: string | null; data?: T; error?: string }>({ path: null });
  const [version, setVersion] = useState(0);
  useEffect(() => {
    if (!path) return;
    let live = true;
    sapi<T>(path).then((data) => live && setState({ path, data }), (e) => live && setState({ path, error: e.message }));
    return () => { live = false; };
  }, [path, version]);
  const reload = useCallback(() => setVersion((v) => v + 1), []);
  const stale = state.path !== path;
  return { data: stale ? undefined : state.data, error: stale ? undefined : state.error, loading: Boolean(path) && stale, reload };
}

export const money = (minor: number | null | undefined, currency = "INR") =>
  new Intl.NumberFormat("en-IN", { style: "currency", currency, maximumFractionDigits: 2 }).format((minor ?? 0) / 100).replace(/\.00$/, "");
export const pct = (mrp: number, price: number) => (mrp > price ? Math.round(((mrp - price) / mrp) * 100) : 0);
export const when = (v?: string) => (v ? new Date(v).toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric" }) : "");
export const nice = (v?: string) => (v ?? "").replace(/_/g, " ").replace(/^\w/, (c) => c.toUpperCase());
export const imgOf = (a: any) => a?.url ?? a?.thumbnailUrl ?? "";
