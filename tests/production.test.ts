import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { Client, gateway, sentMail, sign, start, stop } from "./helpers";

const owner = new Client();
const shopper = new Client();
const rival = new Client();
const anon = new Client();
const state: Record<string, any> = {};
const OWNER = { name: "Test Owner", email: "owner@test.local", password: "Owner-pass-1234" };
const minutesAgo = (n: number) => new Date(Date.now() - n * 60000);
let models: typeof import("@/server/models");
let cron: typeof import("@/server/services/cron");
let resetEnv: () => void;

/** Sets variables, re-reads the environment, and restores them afterwards. */
async function withEnv<T>(values: Record<string, string>, work: () => Promise<T>) {
  const before = { ...process.env };
  Object.assign(process.env, values);
  resetEnv();
  try {
    return await work();
  } finally {
    for (const key of Object.keys(values)) {
      if (before[key] === undefined) delete process.env[key];
      else process.env[key] = before[key];
    }
    resetEnv();
  }
}

/** Behaves like Upstash for the calls the app makes; `down` simulates an outage. */
const fake = {
  data: new Map<string, string>(),
  down: false,
  check() {
    if (this.down) throw new Error("redis unavailable");
  },
  async get(key: string) {
    this.check();
    return this.data.get(key) ?? null;
  },
  async set(key: string, value: string, options: { ex: number; nx?: boolean }) {
    this.check();
    if (options.nx && this.data.has(key)) return null;
    this.data.set(key, value);
    return "OK";
  },
  async incr(key: string) {
    this.check();
    const next = Number(this.data.get(key) ?? 0) + 1;
    this.data.set(key, String(next));
    return next;
  },
  async eval(_script: string, [key]: string[], [token]: string[]) {
    this.check();
    return this.data.get(key) === token ? Number(this.data.delete(key)) : 0;
  },
  async ping() {
    this.check();
    return "PONG";
  },
};

const stock = async () => (await owner.get(`/admin/products/${state.product}`)) as { stock: number; reserved: number };

async function buy(client: Client, address: string, quantity: number, method: "online" | "cod" = "online", status?: number) {
  await client.del("/cart");
  await client.post("/cart/items", { product: state.product, quantity });
  return client.call("POST", "/checkout/create-order", { addressId: address, paymentMethod: method, idempotencyKey: crypto.randomUUID() }, status);
}

async function webhook(payload: object, eventId: string, status?: number) {
  const body = JSON.stringify(payload);
  return anon.call("POST", "/payments/webhook/razorpay", body, status, {
    "x-razorpay-signature": sign(body, "whsec_test"), "x-razorpay-event-id": eventId,
  });
}

const captured = (providerOrderId: string, amount: number, id: string) => ({
  event: "payment.captured", payload: { payment: { entity: { id, order_id: providerOrderId, amount, currency: "INR" } } },
});

beforeAll(async () => {
  await start();
  models = await import("@/server/models");
  cron = await import("@/server/services/cron");
  resetEnv = (await import("@/server/env")).resetEnv;
  const { bootstrapOwner } = await import("@/server/services/bootstrap");
  await bootstrapOwner(OWNER);
  await owner.post("/admin/auth/login", { email: OWNER.email, password: OWNER.password });
  await owner.patch("/admin/settings/alerts", { recipients: ["alerts@test.local"], disabled: [] });
  const category = await owner.post("/admin/categories", { name: "Test category" });
  const product = await owner.post("/admin/products", { name: "Test item", category: category._id, price: 50000, mrp: 60000, stock: 5, status: "active" });
  state.category = category._id;
  state.product = product._id;
  for (const [client, email] of [[shopper, "a@test.local"], [rival, "b@test.local"]] as const) {
    await client.post("/auth/register", { name: "Buyer", email, password: "Buyer-pass-1234" });
    const address = await client.post("/account/addresses", { name: "Buyer", phone: "9999999999", line1: "1 Road", city: "City", state: "State", pincode: "600001", country: "India" });
    state[email] = address._id;
  }
});
afterAll(stop);

describe("environment validation", () => {
  const base = { MONGODB_URI: "mongodb://x", MONGODB_DB: "shop", AUTH_SECRET: "x".repeat(32) };

  it("rejects incomplete production settings and non-test databases in tests", async () => {
    const { parseEnv } = await import("@/server/env");
    expect(() => parseEnv({ ...base, APP_ENV: "production" })).toThrow(/CRON_SECRET/);
    expect(() => parseEnv({ ...base, APP_ENV: "test" })).toThrow(/test/);
    expect(parseEnv({ ...base, APP_ENV: "development", MONGODB_DB: undefined, MONGODB_DB_NAME: "alias" }).MONGODB_DB).toBe("alias");
  });
});

describe("cache and Redis outages", () => {
  it("serves from cache, drops it after an admin change, and survives an outage", async () => {
    const { setRedis } = await import("@/server/redis");
    setRedis(fake);
    const names = async () => (await anon.get("/products")).items.map((p: any) => p.name);
    expect(await names()).toEqual(["Test item"]);

    await models.Product.updateOne({ _id: state.product }, { name: "Changed behind the cache" });
    expect(await names()).toEqual(["Test item"]);
    await owner.patch(`/admin/products/${state.product}`, { name: "Renamed" });
    expect(await names()).toEqual(["Renamed"]);

    fake.down = true;
    expect(await names()).toEqual(["Renamed"]);
    await owner.patch(`/admin/products/${state.product}`, { name: "Test item" });
    fake.down = false;
    setRedis(null);
  });
});

describe("rate limiting and request ids", () => {
  it("returns 429 with Retry-After and tags every response", async () => {
    const attempt = () => anon.raw("POST", "/contact", {}, { "x-forwarded-for": "10.0.0.9" });
    let last = await attempt();
    for (let i = 0; i < 6; i++) last = await attempt();
    expect(last.status).toBe(429);
    expect(Number(last.headers.get("Retry-After"))).toBeGreaterThan(0);
    expect(last.headers.get("X-Request-Id")).toBeTruthy();
  });
});

describe("stock reservations", () => {
  it("gives the last units to only one of two simultaneous buyers", async () => {
    await shopper.del("/cart");
    await rival.del("/cart");
    await shopper.post("/cart/items", { product: state.product, quantity: 5 });
    await rival.post("/cart/items", { product: state.product, quantity: 5 });
    const order = (client: Client, email: string) =>
      client.raw("POST", "/checkout/create-order", { addressId: state[email], paymentMethod: "online", idempotencyKey: crypto.randomUUID() });
    const results = await Promise.all([order(shopper, "a@test.local"), order(rival, "b@test.local")]);
    expect(results.filter((r) => r.status === 201)).toHaveLength(1);
    expect((await stock()).reserved).toBe(5);
  });

  it("releases expired reservations, expires the unpaid order, then honours a late payment", async () => {
    const order = await models.Order.findOne({ stockState: "reserved" });
    const client = String(order!.customerSnapshot.email) === "a@test.local" ? shopper : rival;
    const payment = await client.post("/payments/create", { orderId: String(order!._id) });
    await models.Order.collection.updateOne({ _id: order!._id }, { $set: { reservationExpiresAt: minutesAgo(1), createdAt: minutesAgo(90) } });

    expect((await cron.runScheduled("release-reservations")).processed).toBe(1);
    expect(await stock()).toMatchObject({ stock: 5, reserved: 0 });
    expect((await cron.runScheduled("release-reservations")).processed).toBe(0);
    expect((await cron.runScheduled("expire-orders")).processed).toBe(1);
    expect((await models.Order.findById(order!._id))!.status).toBe("cancelled");

    await webhook(captured(payment.providerOrderId, payment.amount, "pay_late"), "evt_late");
    const paid = await models.Order.findById(order!._id);
    expect(paid).toMatchObject({ status: "placed", paymentStatus: "paid", stockState: "reserved" });
    expect(await stock()).toMatchObject({ stock: 5, reserved: 5 });

    // The same event again, and an older failure arriving late, change nothing.
    expect((await webhook(captured(payment.providerOrderId, payment.amount, "pay_late"), "evt_late")).duplicate).toBe(true);
    await webhook({ event: "payment.failed", payload: { payment: { entity: { id: "pay_old", order_id: payment.providerOrderId } } } }, "evt_old");
    expect((await models.Order.findById(order!._id))!.paymentStatus).toBe("paid");
    expect(await stock()).toMatchObject({ stock: 5, reserved: 5 });
    state.paidOrder = String(order!._id);
    state.paidAmount = payment.amount;
    const events = await owner.get(`/admin/orders/${state.paidOrder}/payment/events`);
    expect(events).toHaveLength(2);
    await owner.post("/admin/inventory/adjust", { product: state.product, operation: "add", quantity: 10, reason: "received" });
  });

  it("recovers a payment whose callback and webhook never arrived", async () => {
    const order = await buy(shopper, state["a@test.local"], 1);
    const payment = await shopper.post("/payments/create", { orderId: order._id });
    gateway.payments.set("pay_silent", { orderId: payment.providerOrderId, amount: payment.amount, currency: "INR", status: "captured" });
    await cron.runScheduled("reconcile-payments");
    expect((await models.Order.findById(order._id))!.paymentStatus).toBe("paid");
  });

  it("keeps a webhook that failed and marks it for retry", async () => {
    const order = await buy(shopper, state["a@test.local"], 1);
    const payment = await shopper.post("/payments/create", { orderId: order._id });
    await webhook(captured(payment.providerOrderId, 1, "pay_wrong"), "evt_wrong", 400);
    expect(await models.WebhookEvent.findOne({ eventId: "evt_wrong" })).toMatchObject({ status: "failed", attempts: 1 });
  });
});

describe("scheduler security", () => {
  const call = (auth?: string) =>
    cron.handleCron(new Request("http://localhost:3000/api/cron/x", { headers: auth ? { authorization: auth } : {} }), "cleanup-sessions");

  it("requires the secret", async () => {
    expect((await call("Bearer anything")).status).toBe(503);
    await withEnv({ CRON_SECRET: "cron-secret-for-tests-only" }, async () => {
      expect((await call()).status).toBe(401);
      expect((await call("Bearer wrong")).status).toBe(401);
      expect((await call("Bearer cron-secret-for-tests-only")).status).toBe(200);
    });
  });

  it("does not run the same job twice at once", async () => {
    const results = await Promise.all([cron.runScheduled("stock-alerts"), cron.runScheduled("stock-alerts")]);
    expect(results.map((r) => r.status).sort()).toEqual(["skipped", "success"]);
  });
});

describe("email jobs and owner alerts", () => {
  it("alerts the owner without duplicates", async () => {
    const before = sentMail.filter((m) => m.to === "alerts@test.local").length;
    expect(before).toBeGreaterThan(0);
    const { alertOwner } = await import("@/server/services/common");
    await alertOwner("new_order", "same-key", "once");
    await alertOwner("new_order", "same-key", "once");
    expect(sentMail.filter((m) => m.to === "alerts@test.local")).toHaveLength(before + 1);
  });

  it("keeps the order when email fails, then delivers on retry", async () => {
    const { setMailer } = await import("@/server/providers/email");
    setMailer(async () => {
      throw new Error("smtp down");
    });
    await buy(shopper, state["a@test.local"], 1);
    const failed = await models.BackgroundJob.findOne({ type: "email", status: "retrying" });
    expect(failed).toBeTruthy();
    setMailer(async (mail) => (sentMail.push(mail), "sent"));
    await models.BackgroundJob.updateMany({ status: "retrying" }, { nextRunAt: minutesAgo(1) });
    expect((await cron.runScheduled("retry-notifications")).processed).toBeGreaterThan(0);
    expect(await models.BackgroundJob.countDocuments({ status: "retrying" })).toBe(0);
    expect(await models.Notification.countDocuments({ status: "failed" })).toBe(0);
  });
});

describe("media cleanup", () => {
  it("removes old unused uploads and keeps the ones in use", async () => {
    const make = (publicId: string) => models.MediaAsset.create({ kind: "image", publicId, url: `https://media.test/${publicId}.webp` });
    const [unused, used] = await Promise.all([make("unused"), make("used")]);
    await models.Product.updateOne({ _id: state.product }, { images: [used._id] });
    await models.MediaAsset.collection.updateMany({}, { $set: { createdAt: minutesAgo(30 * 24 * 60) } });
    expect((await cron.runScheduled("cleanup-media")).processed).toBe(1);
    expect(await models.MediaAsset.exists({ _id: unused._id })).toBeNull();
    expect(await models.MediaAsset.exists({ _id: used._id })).toBeTruthy();
  });
});

describe("admin session hardening", () => {
  const login = async () => {
    const client = new Client();
    await client.post("/admin/auth/login", { email: OWNER.email, password: OWNER.password });
    return client;
  };
  const roleBody = () => ({ name: `Role ${crypto.randomUUID()}`, permissions: [] });

  it("signs out idle sessions", async () => {
    const client = await login();
    await models.Session.updateMany({ kind: "admin" }, { lastSeenAt: minutesAgo(31) });
    await client.get("/admin/auth/me", 401);
    await owner.post("/admin/auth/login", { email: OWNER.email, password: OWNER.password });
  });

  it("asks for the password again before sensitive changes", async () => {
    await models.Session.collection.updateMany({}, { $set: { createdAt: minutesAgo(60) } });
    expect((await owner.post("/admin/roles", roleBody(), 403)).code).toBe("REAUTH_REQUIRED");
    await owner.post("/admin/auth/reauth", { password: "wrong-password" }, 400);
    await owner.post("/admin/auth/reauth", { password: OWNER.password });
    await owner.post("/admin/roles", roleBody(), 201);
  });

  it("can require two-factor, and accepts each recovery code once", async () => {
    await withEnv({ ADMIN_REQUIRE_MFA: "true" }, async () => {
      expect((await owner.get("/admin/products", 403)).code).toBe("MFA_REQUIRED");
      const { totp } = await import("@/server/auth/crypto");
      const setup = await owner.post("/admin/auth/2fa/setup");
      const { recoveryCodes } = await owner.post("/admin/auth/2fa/verify", { code: totp(setup.secret) });
      await owner.get("/admin/products");
      const body = { email: OWNER.email, password: OWNER.password, code: recoveryCodes[0] };
      await new Client().post("/admin/auth/login", body);
      await new Client().post("/admin/auth/login", body, 401);
    });
  });
});
