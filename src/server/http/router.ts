import mongoose from "mongoose";
import { ZodError, type ZodType } from "zod";
import { connectDb } from "../db";
import { env } from "../env";
import { authenticate, can, rateLimit, type AuthUser } from "../auth/session";
import { AppError, forbidden, unauthorized } from "./errors";
import { log } from "../log";
import { cached, invalidateCache } from "../redis";
import { sha256 } from "../auth/crypto";
import { traced } from "../monitoring";
import { getSettings } from "../services/common";

export type Ctx = {
  req: Request;
  params: Record<string, string>;
  query: URLSearchParams;
  body: any;
  ip: string;
  userAgent: string;
  headers: Headers; // added to the response (cookies)
  user: AuthUser; // only set when the route requires authentication
};

export type Route = {
  method: "GET" | "POST" | "PATCH" | "DELETE";
  path: string;
  summary?: string;
  auth?: "admin" | "customer";
  permission?: string;
  body?: ZodType;
  multipart?: boolean;
  raw?: boolean; // handler reads the body itself (webhooks)
  status?: number;
  limit?: [max: number, windowSeconds: number];
  cache?: "PRODUCTS" | "CATEGORIES" | "SETTINGS" | "CONTENT" | "DASHBOARD";
  sensitive?: boolean; // needs a recent password confirmation
  handler: (ctx: Ctx) => unknown;
};

export const routes: Route[] = [];
let sorted = false;

/** Registering the same method and path again replaces it, so a hot reload never leaves the old handler answering. */
export function route(r: Route) {
  const at = routes.findIndex((x) => x.method === r.method && x.path === r.path);
  if (at >= 0) routes[at] = r;
  else {
    routes.push(r);
    sorted = false;
  }
}

function match(method: string, path: string) {
  if (!sorted) {
    // Static segments win over ":param" segments.
    const score = (p: string) => p.split("/").map((s) => (s.startsWith(":") ? "1" : "0")).join("");
    routes.sort((a, b) => score(a.path).localeCompare(score(b.path)));
    sorted = true;
  }
  const parts = path.split("/").filter(Boolean);
  let pathExists = false;
  for (const r of routes) {
    const segments = r.path.split("/").filter(Boolean);
    if (segments.length !== parts.length) continue;
    const params: Record<string, string> = {};
    if (!segments.every((s, i) => (s.startsWith(":") ? Boolean((params[s.slice(1)] = decodeURIComponent(parts[i]))) : s === parts[i]))) continue;
    pathExists = true;
    if (r.method === method) return { route: r, params };
  }
  throw new AppError(pathExists ? 405 : 404, "NOT_FOUND", "Endpoint not found.");
}

const json = (status: number, body: unknown, headers: Headers) => {
  headers.set("Cache-Control", "no-store");
  return Response.json(body, { status, headers });
};

/** Blocks cross-site state changes made with the browser's cookies. */
function checkOrigin(req: Request) {
  const origin = req.headers.get("origin");
  if (!origin) return;
  if (origin !== new URL(env().APP_URL).origin && new URL(origin).host !== req.headers.get("host")) {
    throw forbidden("Cross-site request blocked.");
  }
}

function assertSafeKeys(value: unknown, depth = 0) {
  if (depth > 12) throw new AppError(400, "BAD_REQUEST", "Request body is nested too deeply.");
  if (value && typeof value === "object") {
    for (const [k, v] of Object.entries(value)) {
      if (k.startsWith("$") || k === "__proto__") throw new AppError(400, "BAD_REQUEST", "Invalid field name.");
      assertSafeKeys(v, depth + 1);
    }
  }
}

/** Customer features a store can switch off. Admin routes are never affected. */
const FEATURES: [feature: string, path: RegExp, method?: string][] = [
  ["coupons", /^\/(coupons\/|cart\/apply-coupon)/],
  ["reviews", /^\/(reviews\/|products\/[^/]+\/reviews)/],
  ["wishlist", /^\/wishlist/],
  ["blog", /^\/blogs?(\/|$)/],
  ["support", /^\/(support|contact)(\/|$)/],
  ["returns", /^\/returns$/, "POST"],
];

export async function handle(req: Request): Promise<Response> {
  const started = Date.now();
  const supplied = req.headers.get("x-request-id") ?? "";
  const requestId = /^[\w-]{8,64}$/.test(supplied) ? supplied : crypto.randomUUID();
  const url = new URL(req.url);
  const name = `${req.method} ${url.pathname.replace(/[a-f\d]{24}/g, ":id")}`;
  const response = await traced(name, () => dispatch(req, url, requestId));
  response.headers.set("X-Request-Id", requestId);
  log("info", "request", { requestId, method: req.method, path: url.pathname, status: response.status, ms: Date.now() - started });
  return response;
}

async function dispatch(req: Request, url: URL, requestId: string): Promise<Response> {
  const headers = new Headers();
  try {
    const path = url.pathname.replace(/^\/api\/v1/, "");
    const { route: r, params } = match(req.method, path);
    await connectDb();

    const ip = req.headers.get("x-forwarded-for")?.split(",")[0].trim() || "local";
    // Only unauthenticated raw routes (signed webhooks) are exempt.
    if (r.method !== "GET" && (!r.raw || r.auth)) checkOrigin(req);
    if (r.limit) await rateLimit(`${r.method}${r.path}:${ip}`, ...r.limit);

    const feature = FEATURES.find(([, pattern, method]) => pattern.test(path) && (!method || method === r.method));
    if (feature && !(await getSettings()).features[feature[0]]) throw new AppError(403, "FEATURE_DISABLED", "This feature is not available.");

    let user: AuthUser | null = null;
    if (r.auth) {
      user = await authenticate(req, r.auth);
      if (!user) throw unauthorized();
      if (r.permission && !can(user, r.permission)) throw forbidden();
      if (r.auth === "admin" && env().ADMIN_REQUIRE_MFA && !user.twoFactorEnabled && !r.path.startsWith("/admin/auth/")) {
        throw new AppError(403, "MFA_REQUIRED", "Turn on two-factor authentication under Account & Security to continue.");
      }
      if (r.sensitive && !user.recentlyConfirmed) throw new AppError(403, "REAUTH_REQUIRED", "Confirm your password to continue.");
    }
    for (const [key, value] of Object.entries(params)) {
      if (/(^id$|Id$)/.test(key) && !mongoose.isValidObjectId(value)) throw new AppError(404, "NOT_FOUND", "Record not found.");
    }

    let body: any;
    if (r.multipart) {
      body = await req.formData().catch(() => {
        throw new AppError(400, "BAD_REQUEST", "Expected multipart form data.");
      });
    } else if (!r.raw && r.method !== "GET") {
      const text = await req.text();
      if (text.length > 2_000_000) throw new AppError(413, "TOO_LARGE", "Request body is too large.");
      try {
        body = text ? JSON.parse(text) : {};
      } catch {
        throw new AppError(400, "BAD_REQUEST", "Invalid JSON.");
      }
      assertSafeKeys(body);
      if (r.body) body = r.body.parse(body);
    }
    // Sign-in style endpoints are also limited per account, not only per address.
    if (r.limit && typeof body?.email === "string") await rateLimit(`${r.path}:account:${sha256(body.email.toLowerCase())}`, ...r.limit);

    const run = () =>
      Promise.resolve(r.handler({
        req, params, query: url.searchParams, body, ip, headers, user: user!,
        userAgent: req.headers.get("user-agent")?.slice(0, 300) ?? "",
      }));
    const result: any = r.cache ? await cached(`${path}?${url.searchParams}`, env()[`CACHE_${r.cache}_TTL_SECONDS`], run) : await run();
    // Anything that changes data makes cached responses stale. Sign-in traffic does not.
    if (r.method !== "GET" && !/\/(auth|cart|wishlist)(\/|$)/.test(r.path)) await invalidateCache();
    if (result instanceof Response) {
      headers.forEach((value, key) => result.headers.append(key, value));
      return result;
    }
    return json(r.status ?? 200, { success: true, data: result ?? null }, headers);
  } catch (error: any) {
    const fail = (status: number, code: string, message: string, details?: unknown) =>
      json(status, { success: false, error: { code, message, details } }, headers);
    if (error instanceof AppError) {
      const wait = (error.details as any)?.retryAfter;
      if (wait) headers.set("Retry-After", String(wait));
      return fail(error.status, error.code, error.message, error.details);
    }
    if (error instanceof ZodError) {
      const details = error.issues.map((i) => ({ field: i.path.join("."), message: i.message }));
      return fail(422, "VALIDATION_ERROR", details.map((d) => `${d.field || "body"}: ${d.message}`).join("; "), details);
    }
    if (error?.code === 11000) {
      return fail(409, "DUPLICATE", `A record with this ${Object.keys(error.keyPattern ?? {}).join(", ") || "value"} already exists.`);
    }
    if (error?.name === "ValidationError" || error?.name === "CastError") return fail(422, "VALIDATION_ERROR", error.message);
    // Never log request bodies: they may contain credentials.
    log("error", "unhandled_error", { requestId, method: req.method, path: url.pathname, message: error?.message, stack: error?.stack });
    return fail(500, "INTERNAL_ERROR", "Something went wrong.");
  }
}
