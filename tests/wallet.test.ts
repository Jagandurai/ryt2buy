import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { Client, gateway, sign, start, stop } from "./helpers";

const owner = new Client();
const shopper = new Client();
const staff = new Client();
const anon = new Client();
const state: Record<string, any> = {};
const OWNER = { name: "Test Owner", email: "owner@test.local", password: "Owner-pass-1234" };
const reported: string[] = [];
let models: typeof import("@/server/models");
let cron: typeof import("@/server/services/cron");

const wallet = async () => (await shopper.get("/wallet")).balance as number;
const stock = async () => (await owner.get(`/admin/products/${state.product}`)) as { stock: number; reserved: number };
const order = async (id: string) => (await models.Order.findById(id))!;
const adjust = (amount: number, status?: number, key: string = crypto.randomUUID()) =>
  owner.post(`/admin/customers/${state.customer}/wallet/adjust`, { amount, reason: "test adjustment", idempotencyKey: key }, status);
const settings = (body: object, status?: number) => owner.patch("/admin/settings/payments", body, status);

async function buy(paymentMethod: "online" | "wallet", quantity = 1, useWallet = false, status?: number) {
  await shopper.del("/cart");
  await shopper.post("/cart/items", { product: state.product, quantity });
  return shopper.call("POST", "/checkout/create-order", { addressId: state.address, paymentMethod, useWallet, idempotencyKey: crypto.randomUUID() }, status);
}

async function webhook(providerOrderId: string, amount: number, id: string) {
  const body = JSON.stringify({ event: "payment.captured", payload: { payment: { entity: { id, order_id: providerOrderId, amount, currency: "INR" } } } });
  gateway.payments.set(id, { orderId: providerOrderId, amount, currency: "INR", status: "captured" });
  return anon.call("POST", "/payments/webhook/razorpay", body, undefined, { "x-razorpay-signature": sign(body, "whsec_test"), "x-razorpay-event-id": `evt_${id}` });
}

/** An unpaid online order whose reservation lapses and whose stock is then sold elsewhere. */
async function lateOutOfStock(id: string, useWallet = false) {
  const placed = await buy("online", 1, useWallet);
  const payment = await shopper.post("/payments/create", { orderId: placed._id });
  await models.Order.collection.updateOne({ _id: (await order(placed._id))._id }, { $set: { reservationExpiresAt: new Date(Date.now() - 1000) } });
  await cron.runScheduled("release-reservations");
  const { stock: left } = await stock();
  await models.Product.updateOne({ _id: state.product }, { stock: 0 });
  await webhook(payment.providerOrderId, payment.amount, id);
  await models.Product.updateOne({ _id: state.product }, { stock: left });
  return { id: placed._id as string, amount: payment.amount as number };
}

beforeAll(async () => {
  await start();
  models = await import("@/server/models");
  cron = await import("@/server/services/cron");
  const { setErrorReporter } = await import("@/server/monitoring");
  setErrorReporter((event) => reported.push(event));
  const { bootstrapOwner } = await import("@/server/services/bootstrap");
  await bootstrapOwner(OWNER);
  await owner.post("/admin/auth/login", { email: OWNER.email, password: OWNER.password });
  const category = await owner.post("/admin/categories", { name: "Test category" });
  state.product = (await owner.post("/admin/products", { name: "Test item", category: category._id, price: 50000, mrp: 60000, stock: 50, status: "active" }))._id;
  await shopper.post("/auth/register", { name: "Buyer", email: "buyer@test.local", password: "Buyer-pass-1234" });
  state.customer = (await models.Customer.findOne({ email: "buyer@test.local" }))!.id;
  state.address = (await shopper.post("/account/addresses", { name: "Buyer", phone: "9999999999", line1: "1 Road", city: "City", state: "State", pincode: "600001", country: "India" }))._id;
});
afterAll(stop);

describe("wallet feature control", () => {
  it("is off by default and needs compliance confirmation to turn on", async () => {
    expect(await shopper.get("/wallet")).toMatchObject({ balance: 0, enabled: false, topupEnabled: false });
    await shopper.post("/wallet/topup", { amount: 20000 }, 503);
    await adjust(1000, 409);
    await settings({ walletEnabled: true }, 400);
    await settings({ walletComplianceConfirmed: true, walletEnabled: true, walletTopupEnabled: true });
    expect(await models.AuditLog.exists({ action: "settings.payments_change" })).toBeTruthy();
  });

  it("switches customer features off without touching admin access", async () => {
    await owner.patch("/admin/settings/features", { wishlist: false });
    expect((await shopper.get("/wishlist", 403)).code).toBe("FEATURE_DISABLED");
    await owner.patch("/admin/settings/features", { wishlist: true });
    await shopper.get("/wishlist");
  });
});

describe("top-up", () => {
  it("credits once after signature and capture are verified", async () => {
    await shopper.post("/wallet/topup", { amount: 100 }, 400);
    const topup = await shopper.post("/wallet/topup", { amount: 100000 });
    gateway.payments.set("pay_top", { orderId: topup.providerOrderId, amount: 100000, currency: "INR", status: "captured" });
    await shopper.post("/wallet/topup/verify", { topupId: topup.topupId, providerPaymentId: "pay_top", signature: "forged" }, 400);
    const body = { topupId: topup.topupId, providerPaymentId: "pay_top", signature: sign(`${topup.providerOrderId}|pay_top`, "key_secret_test") };
    await Promise.all([shopper.raw("POST", "/wallet/topup/verify", body), shopper.raw("POST", "/wallet/topup/verify", body)]);
    await webhook(topup.providerOrderId, 100000, "pay_top");
    expect(await wallet()).toBe(100000);
    expect(await models.WalletTransaction.countDocuments()).toBe(1);
  });

  it("recovers a top-up whose callback never arrived", async () => {
    const topup = await shopper.post("/wallet/topup", { amount: 20000 });
    gateway.payments.set("pay_lost", { orderId: topup.providerOrderId, amount: 20000, currency: "INR", status: "captured" });
    await cron.runScheduled("reconcile-payments");
    await cron.runScheduled("reconcile-payments");
    expect(await wallet()).toBe(120000);
  });
});

describe("ledger safety", () => {
  it("never goes negative, ignores repeats and cannot be edited", async () => {
    const results = await Promise.all([adjust(-80000, undefined, "debit-key-0001").catch(() => null), adjust(-80000, undefined, "debit-key-0002").catch(() => null)]);
    expect(results.filter(Boolean)).toHaveLength(1);
    expect(await wallet()).toBe(40000);
    await adjust(-999999, 400);
    await adjust(10000, undefined, "credit-key-0001");
    await adjust(10000, undefined, "credit-key-0001");
    expect(await wallet()).toBe(50000);
    await expect(models.WalletTransaction.updateMany({}, { amount: 1 })).rejects.toThrow(/cannot be changed/);
    await expect(models.WalletTransaction.deleteMany({})).rejects.toThrow(/cannot be changed/);
    await owner.post(`/admin/customers/${state.customer}/wallet/adjust`, { amount: 100, idempotencyKey: "no-reason-0001" }, 422);
    expect(await models.AuditLog.countDocuments({ action: "wallet.adjust" })).toBeGreaterThan(0);
  });

  it("requires permission to adjust balances", async () => {
    const roles = await owner.get("/admin/roles");
    await owner.post("/admin/users", { name: "Staff", email: "staff@test.local", password: "Staff-pass-1234", role: roles.find((r: any) => r.name === "Staff")._id });
    await staff.post("/admin/auth/login", { email: "staff@test.local", password: "Staff-pass-1234" });
    await staff.post(`/admin/customers/${state.customer}/wallet/adjust`, { amount: 100, reason: "x", idempotencyKey: "staff-key-0001" }, 403);
  });
});

describe("paying with the wallet", () => {
  it("rejects an insufficient balance and takes a full payment atomically", async () => {
    await buy("wallet", 2, false, 400);
    expect(await wallet()).toBe(50000);
    const before = (await stock()).reserved;
    const placed = await buy("wallet");
    expect(placed).toMatchObject({ paymentMethod: "wallet", paymentStatus: "paid", walletAmount: 50000 });
    expect(await wallet()).toBe(0);
    expect((await stock()).reserved).toBe(before + 1);
    state.walletOrder = placed._id;
  });

  it("refunds a cancelled wallet order to the wallet, never more than paid", async () => {
    await owner.post(`/admin/orders/${state.walletOrder}/cancel`, { reason: "test" });
    const refund = (amount: number, status?: number) =>
      owner.post(`/admin/orders/${state.walletOrder}/refund`, { amount, idempotencyKey: crypto.randomUUID() }, status);
    await refund(30000);
    await refund(30000, 400);
    await refund(20000);
    expect(await wallet()).toBe(50000);
  });

  it("combines wallet and online payment, returning the wallet share if never paid", async () => {
    const placed = await buy("online", 2, true);
    expect(placed.walletAmount).toBe(50000);
    expect((await shopper.post("/payments/create", { orderId: placed._id })).amount).toBe(50000);
    expect(await wallet()).toBe(0);
    await shopper.post(`/orders/${placed._id}/cancel`, { reason: "changed my mind" });
    expect(await wallet()).toBe(50000);
    expect((await stock()).reserved).toBe(0);
  });

  it("still lets customers spend a balance after the wallet is switched off", async () => {
    await settings({ walletEnabled: false, walletTopupEnabled: false });
    await shopper.post("/wallet/topup", { amount: 20000 }, 503);
    expect((await buy("wallet")).paymentStatus).toBe("paid");
    expect(await wallet()).toBe(0);
    await settings({ walletEnabled: true });
  });
});

describe("late payment without stock", () => {
  it("blocks fulfilment and waits for approval by default", async () => {
    const late = await lateOutOfStock("pay_late_manual");
    expect(await order(late.id)).toMatchObject({ status: "cancelled", paymentStatus: "paid", refundRequired: "out_of_stock", refundedAmount: 0 });
    await owner.post(`/admin/orders/${late.id}/accept`, {}, 409);
    // Store credit needs the customer's consent.
    const toWallet = { amount: late.amount, destination: "wallet", idempotencyKey: crypto.randomUUID() };
    await owner.post(`/admin/orders/${late.id}/refund`, toWallet, 400);
    await shopper.post(`/orders/${late.id}/refund-preference`, { toWallet: true });
    const before = await wallet();
    await owner.post(`/admin/orders/${late.id}/refund`, toWallet);
    expect(await wallet()).toBe(before + late.amount);
    expect((await order(late.id)).paymentStatus).toBe("refunded");
  });

  it("refunds automatically once, when the store has enabled it", async () => {
    await settings({ autoRefundOutOfStock: true });
    const count = gateway.refunds.length;
    const late = await lateOutOfStock("pay_late_auto");
    await webhook((await models.Payment.findOne({ order: late.id }))!.providerOrderId, late.amount, "pay_late_auto");
    expect(gateway.refunds).toHaveLength(count + 1);
    expect(await order(late.id)).toMatchObject({ status: "cancelled", paymentStatus: "refunded", refundedAmount: late.amount });
    await settings({ autoRefundOutOfStock: false });
  });
});

describe("gateway refunds", () => {
  let provider: typeof import("@/server/providers/payment");
  async function cancelledPaidOrder(id: string) {
    const placed = await buy("online");
    const payment = await shopper.post("/payments/create", { orderId: placed._id });
    await webhook(payment.providerOrderId, payment.amount, id);
    await owner.post(`/admin/orders/${placed._id}/cancel`, { reason: "test" });
    return { id: placed._id as string, amount: payment.amount as number };
  }
  const refund = (o: { id: string; amount: number }, status?: number) =>
    owner.post(`/admin/orders/${o.id}/refund`, { amount: o.amount, idempotencyKey: crypto.randomUUID() }, status);

  it("stays pending until the provider confirms, and survives an unknown result", async () => {
    provider = await import("@/server/providers/payment");
    const original = provider.payments();
    let remote: { id: string; receipt?: string; status: string }[] = [];
    const paid = await cancelledPaidOrder("pay_unknown");
    provider.setPaymentProvider({
      ...original,
      refund: async (_p, _a, key) => {
        remote = [{ id: "rfnd_lost", receipt: key, status: "pending" }];
        throw Object.assign(new Error("gateway timeout"), { rejected: false });
      },
      fetchRefunds: async () => remote,
    });
    await refund(paid, 503);
    await refund(paid, 400); // the amount stays reserved, so it cannot be refunded twice
    const age = () => models.Refund.collection.updateMany({ status: "pending" }, { $set: { createdAt: new Date(Date.now() - 600000) } });
    await age();
    await cron.runScheduled("reconcile-payments");
    expect((await models.Refund.findOne({ order: paid.id }))!.status).toBe("pending");
    remote[0].status = "processed";
    await cron.runScheduled("reconcile-payments");
    expect((await models.Refund.findOne({ order: paid.id }))!.status).toBe("processed");
    expect((await order(paid.id)).paymentStatus).toBe("refunded");
    provider.setPaymentProvider(original);
  });

  it("retries a failed refund only once", async () => {
    const paid = await cancelledPaidOrder("pay_retry");
    gateway.failRefund = true;
    await refund(paid, 400);
    gateway.failRefund = false;
    const failed = (await models.Refund.findOne({ order: paid.id, status: "failed" }))!.id;
    const count = gateway.refunds.length;
    await owner.post(`/admin/orders/${paid.id}/refunds/${failed}/retry`);
    await owner.post(`/admin/orders/${paid.id}/refunds/${failed}/retry`);
    expect(gateway.refunds).toHaveLength(count + 1);
    expect((await order(paid.id)).refundedAmount).toBe(paid.amount);
  });
});

describe("error monitoring", () => {
  it("removes personal data and secrets before sending", async () => {
    const { scrubEvent } = await import("@/shared/scrub");
    const event = scrubEvent({
      event_id: "1234567890123456",
      request: { headers: { cookie: "session=abc" } },
      user: { email: "a@b.com" },
      message: "Mail to buyer@test.local failed, token=abc123 Bearer xyz.987 mongodb://u:p@host/db phone 9999999999",
    });
    const text = JSON.stringify(event);
    for (const secret of ["buyer@test.local", "abc123", "xyz.987", "u:p@host", "9999999999", "session=abc", "a@b.com"]) expect(text).not.toContain(secret);
    expect(event.event_id).toBe("1234567890123456");
  });

  it("reports logged errors and stays off without a DSN", async () => {
    const { log } = await import("@/server/log");
    reported.length = 0;
    log("error", "test_failure", { message: "boom" });
    expect(reported).toEqual(["test_failure"]);
    const health = await owner.get("/admin/system/health");
    expect(health.integrations).toMatchObject({ sentryServer: false, sentryBrowser: false });
  });
});

describe("wallet page API (what the customer screens rely on)", () => {
  it("lists history newest first with safe fields, and the ledger adds up to the balance", async () => {
    const page = await shopper.get("/wallet/transactions?limit=100&page=1&sort=createdAt:desc");
    expect(page.items.length).toBeGreaterThan(0);
    expect(page.pagination.pages).toBeGreaterThanOrEqual(1);
    for (const t of page.items) {
      expect(t).toHaveProperty("type");
      expect(typeof t.amount).toBe("number");
      expect(typeof t.balanceAfter).toBe("number");
      expect(t).not.toHaveProperty("idempotencyKey"); // internals never reach the browser
      expect(t).not.toHaveProperty("by");
    }
    const times = page.items.map((t: any) => new Date(t.createdAt).getTime());
    expect(times).toEqual([...times].sort((a, b) => b - a));
    expect(page.items.reduce((sum: number, t: any) => sum + t.amount, 0)).toBe(await wallet());
  });

  it("pages the history and only ever shows the signed-in customer's own entries", async () => {
    const first = await shopper.get("/wallet/transactions?limit=1&page=1&sort=createdAt:desc");
    expect(first.items).toHaveLength(1);
    expect(first.pagination.pages).toBeGreaterThan(1);
    const second = await shopper.get("/wallet/transactions?limit=1&page=2&sort=createdAt:desc");
    expect(second.items[0]._id).not.toBe(first.items[0]._id);
    await anon.get("/wallet/transactions", 401);
    await anon.get("/wallet", 401);
    await anon.post("/wallet/topup", { amount: 10000 }, 401);
  });

  it("rejects top-up amounts that are not whole, positive numbers or are out of range", async () => {
    await settings({ walletComplianceConfirmed: true, walletEnabled: true, walletTopupEnabled: true });
    const summary = await shopper.get("/wallet");
    expect(summary.topupEnabled).toBe(true);
    await shopper.post("/wallet/topup", { amount: 0 }, 422);
    await shopper.post("/wallet/topup", { amount: -500 }, 422);
    await shopper.post("/wallet/topup", { amount: summary.topupMax + 100 }, 400);
    await shopper.post("/wallet/topup", { amount: summary.topupMin - 100 }, 400);
  });
});
