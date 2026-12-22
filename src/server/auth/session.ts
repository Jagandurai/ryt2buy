import { Admin, Customer, Role, Session } from "../models";
import { AppError } from "../http/errors";
import { env } from "../env";
import { limitExceeded } from "../redis";
import { randomToken, sha256 } from "./crypto";

export type Kind = "admin" | "customer";
export const COOKIE: Record<Kind, string> = { admin: "admin_session", customer: "session" };
const ttlHours = (kind: Kind) => (kind === "admin" ? env().ADMIN_SESSION_HOURS : env().SESSION_TTL_HOURS);
const REAUTH_MINUTES = 15;

export function cookie(name: string, value: string, maxAgeSeconds: number) {
  const secure = env().APP_URL.startsWith("https") ? "; Secure" : "";
  return `${name}=${value}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${maxAgeSeconds}${secure}`;
}

export function readCookie(req: Request, name: string) {
  return req.headers.get("cookie")?.split(/;\s*/).find((c) => c.startsWith(`${name}=`))?.slice(name.length + 1);
}

export async function createSession(kind: Kind, userId: unknown, meta: { ip: string; userAgent: string }) {
  const token = randomToken();
  const seconds = Math.round(ttlHours(kind) * 3600);
  await Session.create({ tokenHash: sha256(token), kind, userId, ...meta, lastSeenAt: new Date(), expiresAt: new Date(Date.now() + seconds * 1000) });
  return cookie(COOKIE[kind], token, seconds);
}

export type AuthUser = {
  id: string;
  kind: Kind;
  name: string;
  email: string;
  sessionId: string;
  roleName: string;
  permissions: string[];
  twoFactorEnabled: boolean;
  recentlyConfirmed: boolean;
};

export async function authenticate(req: Request, kind: Kind): Promise<AuthUser | null> {
  const token = readCookie(req, COOKIE[kind]);
  if (!token) return null;
  const session = await Session.findOne({ tokenHash: sha256(token), kind, expiresAt: { $gt: new Date() } }).lean<any>();
  if (!session) return null;
  if (kind === "admin") {
    const seen = new Date(session.lastSeenAt ?? session.createdAt).getTime();
    if (Date.now() - seen > env().ADMIN_IDLE_MINUTES * 60000) {
      await Session.deleteOne({ _id: session._id });
      return null;
    }
    if (Date.now() - seen > 30000) await Session.updateOne({ _id: session._id }, { lastSeenAt: new Date() });
  }
  const user = await (kind === "admin" ? Admin : Customer).findOne({ _id: session.userId, status: "active" }).lean<any>();
  if (!user) return null;
  const role = kind === "admin" ? await Role.findById(user.role).lean<any>() : null;
  return {
    id: String(user._id),
    kind,
    name: user.name,
    email: user.email,
    sessionId: String(session._id),
    roleName: role?.name ?? "",
    permissions: role?.permissions ?? [],
    twoFactorEnabled: Boolean(user.twoFactorEnabled),
    recentlyConfirmed: Date.now() - new Date(session.reauthAt ?? session.createdAt).getTime() < REAUTH_MINUTES * 60000,
  };
}

export const can = (user: AuthUser, permission: string) =>
  user.permissions.includes("*") || user.permissions.includes(permission);

export async function rateLimit(key: string, max: number, windowSeconds: number) {
  const retryAfter = await limitExceeded(key, max, windowSeconds);
  if (retryAfter) throw new AppError(429, "RATE_LIMITED", "Too many attempts. Please wait and try again.", { retryAfter });
}
