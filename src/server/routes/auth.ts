import { z } from "zod";
import QRCode from "qrcode";
import { randomBytes } from "node:crypto";
import { route, type Ctx } from "../http/router";
import { Admin, Customer, PasswordResetToken, Session } from "../models";
import { AppError, bad, unauthorized } from "../http/errors";
import { decrypt, encrypt, hashPassword, hmac, newTotpSecret, randomToken, safeEqual, sha256, verifyPassword, verifyTotp } from "../auth/crypto";
import { COOKIE, cookie, createSession, readCookie, type Kind } from "../auth/session";
import { alertOwner, audit, link, notify } from "../services/common";
import { env } from "../env";
import { email, password, required, text, found } from "./shared";

const meta = (ctx: Ctx) => ({ ip: ctx.ip, userAgent: ctx.userAgent });
const models = { admin: Admin, customer: Customer };
const signInLimit: [number, number] = [10, 900];

/** Checks the password with lockout after repeated failures. */
async function checkCredentials(kind: Kind, mail: string, plain: string) {
  const user = await models[kind].findOne({ email: mail }).select("+passwordHash +twoFactorSecret");
  if (user?.lockedUntil && user.lockedUntil > new Date()) throw new AppError(429, "LOCKED", "Account temporarily locked. Try again later.");
  const ok = await verifyPassword(plain, user?.passwordHash);
  if (!user || !ok || user.status !== "active") {
    if (user && !ok) {
      user.failedLogins += 1;
      if (user.failedLogins >= 5) {
        user.lockedUntil = new Date(Date.now() + 15 * 60000);
        user.failedLogins = 0;
        if (kind === "admin") {
          await audit({ ip: "", user: { id: user.id, name: user.name } as any }, "auth.locked", "admin", user._id);
          await alertOwner("suspicious_login", `${user.id}:${user.lockedUntil.getTime()}`, `Repeated failed sign-ins locked the administrator account ${user.email}.`);
        }
      }
      await user.save();
    }
    throw unauthorized("Incorrect email or password.");
  }
  user.failedLogins = 0;
  user.lockedUntil = undefined;
  return user;
}

async function sendToken(kind: Kind, user: any, purpose: "reset" | "verify") {
  const token = randomToken();
  await PasswordResetToken.create({ tokenHash: sha256(token), purpose, kind, userId: user._id, expiresAt: new Date(Date.now() + (purpose === "reset" ? 1 : 48) * 3600000) });
  const path = purpose === "verify" ? `/verify-email?token=${token}` : `${kind === "admin" ? "/admin" : ""}/reset-password?token=${token}`;
  await notify(purpose === "reset" ? "password_reset" : "verify_email", user.email, sha256(token), { link: link(path), name: user.name });
}

async function consumeToken(token: string, kind: Kind, purpose: "reset" | "verify") {
  const record = await PasswordResetToken.findOneAndUpdate(
    { tokenHash: sha256(token), kind, purpose, usedAt: null, expiresAt: { $gt: new Date() } },
    { usedAt: new Date() },
  );
  if (!record) throw bad("This link is invalid or has expired.");
  return found<any>(models[kind].findById(record.userId).select("+passwordHash"), "Account");
}

function passwordRoutes(kind: Kind, prefix: string) {
  route({
    method: "POST", path: `${prefix}/forgot-password`, body: z.object({ email }), limit: [5, 900],
    handler: async (ctx) => {
      const user = await models[kind].findOne({ email: ctx.body.email, status: "active" });
      if (user) await sendToken(kind, user, "reset");
      return { message: "If that email has an account, a reset link has been sent." };
    },
  });
  route({
    method: "POST", path: `${prefix}/reset-password`, body: z.object({ token: required(100), password }), limit: signInLimit,
    handler: async (ctx) => {
      const user = await consumeToken(ctx.body.token, kind, "reset");
      user.passwordHash = await hashPassword(ctx.body.password);
      user.lockedUntil = undefined;
      if (kind === "customer") user.emailVerified = true;
      await user.save();
      await Session.deleteMany({ userId: user._id });
      return { message: "Password updated. Please sign in." };
    },
  });
}

async function logout(ctx: Ctx, kind: Kind) {
  const token = readCookie(ctx.req, COOKIE[kind]);
  if (token) await Session.deleteOne({ tokenHash: sha256(token) });
  ctx.headers.append("Set-Cookie", cookie(COOKIE[kind], "", 0));
  return { loggedOut: true };
}

// ---------- Admin ----------
route({
  method: "POST", path: "/admin/auth/login", limit: signInLimit,
  body: z.object({ email, password: z.string().max(128), code: z.string().trim().max(20).optional() }),
  handler: async (ctx) => {
    const admin = await checkCredentials("admin", ctx.body.email, ctx.body.password);
    if (admin.twoFactorEnabled) {
      if (!ctx.body.code) return { twoFactorRequired: true };
      const recovery = ctx.body.code.length > 6 && (await Admin.findOneAndUpdate(
        { _id: admin._id, recoveryCodes: sha256(ctx.body.code.toUpperCase()) },
        { $pull: { recoveryCodes: sha256(ctx.body.code.toUpperCase()) } },
      ));
      if (!recovery && !verifyTotp(decrypt(admin.twoFactorSecret), ctx.body.code)) throw unauthorized("Incorrect authentication code.");
    }
    admin.lastLoginAt = new Date();
    await admin.save();
    ctx.headers.append("Set-Cookie", await createSession("admin", admin._id, meta(ctx)));
    await audit({ ip: ctx.ip, user: { id: admin.id, name: admin.name } as any }, "auth.login", "admin", admin._id);
    return { id: admin.id, name: admin.name, email: admin.email };
  },
});
// ---------- Admin Google sign-in: only for existing, active administrators ----------
const adminCallback = () => link("/api/v1/admin/auth/google/callback");
const toLogin = (error: string, headers = new Headers()) => (headers.set("Location", link(`/admin/login?error=${error}`)), headers.append("Set-Cookie", cookie("oauth_state", "", 0)), new Response(null, { status: 302, headers }));

route({
  method: "GET", path: "/admin/auth/google", limit: signInLimit,
  handler: () => {
    const clientId = env().GOOGLE_CLIENT_ID;
    if (!clientId || !env().GOOGLE_CLIENT_SECRET) return toLogin("google_unavailable");
    const nonce = randomToken();
    const state = `${nonce}.${hmac(nonce)}`;
    const url = new URL("https://accounts.google.com/o/oauth2/v2/auth");
    url.search = String(new URLSearchParams({ client_id: clientId, redirect_uri: adminCallback(), response_type: "code", scope: "openid email profile", state, prompt: "select_account" }));
    return new Response(null, { status: 302, headers: { Location: url.toString(), "Set-Cookie": cookie("oauth_state", state, 600) } });
  },
});

route({
  method: "GET", path: "/admin/auth/google/callback", limit: signInLimit,
  handler: async (ctx) => {
    const state = ctx.query.get("state") ?? "";
    const [nonce, signature] = state.split(".");
    if (!nonce || !signature || state !== readCookie(ctx.req, "oauth_state") || !safeEqual(hmac(nonce), signature)) return toLogin("google_expired");
    const response = await fetch("https://oauth2.googleapis.com/token", {
      method: "POST",
      body: new URLSearchParams({
        code: ctx.query.get("code") ?? "", client_id: env().GOOGLE_CLIENT_ID!, client_secret: env().GOOGLE_CLIENT_SECRET!,
        redirect_uri: adminCallback(), grant_type: "authorization_code",
      }),
      signal: AbortSignal.timeout(10000),
    });
    const tokens: any = await response.json();
    if (!response.ok || !tokens.id_token) return toLogin("google_failed");
    const claims = JSON.parse(Buffer.from(tokens.id_token.split(".")[1], "base64url").toString());
    if (claims.aud !== env().GOOGLE_CLIENT_ID || !claims.email_verified) return toLogin("google_failed");

    const admin = await Admin.findOne({ email: String(claims.email).toLowerCase() });
    // Never creates an administrator. Accounts with two-step verification must use the password form and code.
    if (!admin || admin.status !== "active") return toLogin("google_denied");
    if (admin.twoFactorEnabled) return toLogin("google_2fa");
    admin.lastLoginAt = new Date();
    await admin.save();
    const headers = new Headers({ Location: link("/admin/dashboard") });
    headers.append("Set-Cookie", await createSession("admin", admin._id, meta(ctx)));
    headers.append("Set-Cookie", cookie("oauth_state", "", 0));
    await audit({ ip: ctx.ip, user: { id: admin.id, name: admin.name } as any }, "auth.login_google", "admin", admin._id);
    return new Response(null, { status: 302, headers });
  },
});
route({ method: "POST", path: "/admin/auth/logout", handler: (ctx) => logout(ctx, "admin") });
route({ method: "GET", path: "/admin/auth/me", auth: "admin", handler: (ctx) => ctx.user });
route({
  method: "POST", path: "/admin/auth/refresh", auth: "admin",
  handler: async (ctx) => {
    await Session.deleteOne({ _id: ctx.user.sessionId });
    ctx.headers.append("Set-Cookie", await createSession("admin", ctx.user.id, meta(ctx)));
    return { refreshed: true };
  },
});
passwordRoutes("admin", "/admin/auth");
route({
  method: "PATCH", path: "/admin/auth/change-password", auth: "admin", limit: signInLimit,
  body: z.object({ currentPassword: z.string().max(128), newPassword: password }),
  handler: async (ctx) => {
    const admin = await found<any>(Admin.findById(ctx.user.id).select("+passwordHash"));
    if (!(await verifyPassword(ctx.body.currentPassword, admin.passwordHash))) throw bad("Current password is incorrect.");
    admin.passwordHash = await hashPassword(ctx.body.newPassword);
    await admin.save();
    await Session.deleteMany({ userId: admin._id, _id: { $ne: ctx.user.sessionId } });
    await audit(ctx, "auth.password_change", "admin", admin._id);
    return { changed: true };
  },
});
route({
  method: "PATCH", path: "/admin/auth/profile", auth: "admin", body: z.object({ name: required(100) }),
  handler: async (ctx) => {
    await Admin.updateOne({ _id: ctx.user.id }, { name: ctx.body.name });
    return { name: ctx.body.name };
  },
});
route({
  method: "GET", path: "/admin/auth/sessions", auth: "admin",
  handler: async (ctx) => {
    const rows = await Session.find({ userId: ctx.user.id, expiresAt: { $gt: new Date() } }).select("-tokenHash").sort({ createdAt: -1 }).lean<any[]>();
    return rows.map((s) => ({ ...s, current: String(s._id) === ctx.user.sessionId }));
  },
});
route({
  method: "DELETE", path: "/admin/auth/sessions/:id", auth: "admin",
  handler: async (ctx) => {
    await found(Session.findOneAndDelete({ _id: ctx.params.id, userId: ctx.user.id }), "Session");
    return { revoked: true };
  },
});
route({
  method: "POST", path: "/admin/auth/2fa/setup", auth: "admin",
  handler: async (ctx) => {
    if (ctx.user.twoFactorEnabled) throw bad("Two-factor authentication is already enabled.");
    const secret = newTotpSecret();
    await Admin.updateOne({ _id: ctx.user.id }, { twoFactorSecret: encrypt(secret) });
    const uri = `otpauth://totp/Admin:${encodeURIComponent(ctx.user.email)}?secret=${secret}&issuer=Admin`;
    return { secret, uri, qr: await QRCode.toDataURL(uri) };
  },
});
const codeBody = z.object({ code: z.string().regex(/^\d{6}$/, "Enter the 6-digit code") });
async function setTwoFactor(ctx: Ctx, enabled: boolean) {
  const admin = await found<any>(Admin.findById(ctx.user.id).select("+twoFactorSecret"));
  if (!admin.twoFactorSecret || !verifyTotp(decrypt(admin.twoFactorSecret), ctx.body.code)) throw bad("Incorrect authentication code.");
  admin.twoFactorEnabled = enabled;
  if (!enabled) admin.twoFactorSecret = undefined;
  // Single-use codes for a lost phone. Only their hashes are stored.
  const codes = enabled ? Array.from({ length: 8 }, () => randomBytes(5).toString("hex").toUpperCase()) : [];
  admin.recoveryCodes = codes.map(sha256);
  await admin.save();
  await audit(ctx, enabled ? "auth.2fa_enabled" : "auth.2fa_disabled", "admin", admin._id);
  return { twoFactorEnabled: enabled, recoveryCodes: codes };
}
route({ method: "POST", path: "/admin/auth/2fa/verify", auth: "admin", body: codeBody, limit: signInLimit, handler: (ctx) => setTwoFactor(ctx, true) });
route({ method: "POST", path: "/admin/auth/2fa/disable", auth: "admin", body: codeBody, limit: signInLimit, handler: (ctx) => setTwoFactor(ctx, false) });

// ---------- Customer ----------
route({
  method: "POST", path: "/auth/register", limit: [10, 3600], status: 201,
  body: z.object({ name: required(100), email, password, phone: text(20).optional() }),
  handler: async (ctx) => {
    const { password: plain, ...data } = ctx.body;
    const customer = await Customer.create({ ...data, passwordHash: await hashPassword(plain) });
    await sendToken("customer", customer, "verify");
    ctx.headers.append("Set-Cookie", await createSession("customer", customer._id, meta(ctx)));
    return { id: customer.id, name: customer.name, email: customer.email, emailVerified: false };
  },
});
route({
  method: "POST", path: "/auth/login", limit: signInLimit, body: z.object({ email, password: z.string().max(128) }),
  handler: async (ctx) => {
    const customer = await checkCredentials("customer", ctx.body.email, ctx.body.password);
    await customer.save();
    ctx.headers.append("Set-Cookie", await createSession("customer", customer._id, meta(ctx)));
    return { id: customer.id, name: customer.name, email: customer.email };
  },
});
route({ method: "POST", path: "/auth/logout", handler: (ctx) => logout(ctx, "customer") });
route({
  method: "GET", path: "/auth/me", auth: "customer",
  handler: async (ctx) => Customer.findById(ctx.user.id).select("name email phone emailVerified avatar createdAt").lean(),
});
passwordRoutes("customer", "/auth");
route({
  method: "POST", path: "/auth/verify-email", body: z.object({ token: required(100) }), limit: signInLimit,
  handler: async (ctx) => {
    const user = await consumeToken(ctx.body.token, "customer", "verify");
    user.emailVerified = true;
    await user.save();
    return { verified: true };
  },
});

const callback = () => link("/api/v1/auth/google/callback");

route({
  method: "GET", path: "/auth/google",
  handler: (ctx) => {
    const clientId = env().GOOGLE_CLIENT_ID;
    if (!clientId || !env().GOOGLE_CLIENT_SECRET) throw new AppError(503, "UNAVAILABLE", "Google sign-in is not configured.");
    const nonce = randomToken();
    const state = `${nonce}.${hmac(nonce)}`;
    const url = new URL("https://accounts.google.com/o/oauth2/v2/auth");
    url.search = String(new URLSearchParams({ client_id: clientId, redirect_uri: callback(), response_type: "code", scope: "openid email profile", state }));
    return new Response(null, { status: 302, headers: { Location: url.toString(), "Set-Cookie": cookie("oauth_state", state, 600) } });
  },
});

route({
  method: "GET", path: "/auth/google/callback", limit: signInLimit,
  handler: async (ctx) => {
    const state = ctx.query.get("state") ?? "";
    const [nonce, signature] = state.split(".");
    if (!nonce || !signature || state !== readCookie(ctx.req, "oauth_state") || !safeEqual(hmac(nonce), signature)) throw bad("Sign-in expired. Please try again.");
    const response = await fetch("https://oauth2.googleapis.com/token", {
      method: "POST",
      body: new URLSearchParams({
        code: ctx.query.get("code") ?? "", client_id: env().GOOGLE_CLIENT_ID!, client_secret: env().GOOGLE_CLIENT_SECRET!,
        redirect_uri: callback(), grant_type: "authorization_code",
      }),
      signal: AbortSignal.timeout(10000),
    });
    const tokens: any = await response.json();
    if (!response.ok || !tokens.id_token) throw bad("Google sign-in failed.");
    // The ID token came straight from Google over TLS in exchange for our secret.
    const claims = JSON.parse(Buffer.from(tokens.id_token.split(".")[1], "base64url").toString());
    if (claims.aud !== env().GOOGLE_CLIENT_ID || !claims.email_verified) throw bad("Google sign-in failed.");

    const mail = String(claims.email).toLowerCase();
    let customer = await Customer.findOne({ $or: [{ googleId: claims.sub }, { email: mail }] }).select("+passwordHash");
    if (!customer) customer = new Customer({ name: claims.name || mail, email: mail });
    // An unverified password account may have been registered by someone else: drop that password.
    if (!customer.googleId && !customer.emailVerified && customer.passwordHash) {
      customer.passwordHash = undefined;
      await Session.deleteMany({ userId: customer._id });
    }
    if (customer.status !== "active") throw unauthorized("This account is deactivated.");
    customer.googleId = claims.sub;
    if (typeof claims.picture === "string" && /^https:\/\//.test(claims.picture)) customer.avatar = claims.picture;
    customer.emailVerified = true;
    await customer.save();
    const headers = new Headers({ Location: link("/") });
    headers.append("Set-Cookie", await createSession("customer", customer._id, meta(ctx)));
    headers.append("Set-Cookie", cookie("oauth_state", "", 0));
    return new Response(null, { status: 302, headers });
  },
});

