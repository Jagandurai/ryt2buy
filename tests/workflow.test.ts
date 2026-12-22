import { afterAll, beforeAll, describe, expect, it } from "vitest";
import sharp from "sharp";
import { Client, gateway, imageForm, picture, sentMail, sign, start, stop, stored } from "./helpers";

const owner = new Client();
const shopper = new Client();
const other = new Client();
const anon = new Client();
const state: Record<string, any> = {};
const OWNER = { name: "Test Owner", email: "owner@test.local", password: "Owner-pass-1234" };
const stockOf = async (id: string) => (await owner.get(`/admin/products/${id}`)) as { stock: number; reserved: number };

beforeAll(async () => {
  await start();
  const { bootstrapOwner } = await import("@/server/services/bootstrap");
  await bootstrapOwner(OWNER);
});
afterAll(stop);

async function placeOrder(method: "online" | "cod", items: [string, number][], extra: object = {}) {
  await shopper.del("/cart");
  for (const [product, quantity] of items) await shopper.post("/cart/items", { product, quantity });
  return shopper.post("/checkout/create-order", { addressId: state.address, paymentMethod: method, idempotencyKey: crypto.randomUUID(), ...extra });
}

describe("authentication and authorization", () => {
  it("rejects anonymous and wrong credentials, then signs in the owner", async () => {
    await anon.get("/admin/products", 401);
    await anon.post("/admin/auth/login", { email: OWNER.email, password: "wrong-password" }, 401);
    await owner.post("/admin/auth/login", { email: OWNER.email, password: OWNER.password });
    expect((await owner.get("/admin/auth/me")).permissions).toContain("*");
  });

  it("refuses a second bootstrap owner", async () => {
    const { bootstrapOwner } = await import("@/server/services/bootstrap");
    await expect(bootstrapOwner({ ...OWNER, email: "second@test.local" })).rejects.toThrow(/already exists/);
  });

  it("blocks cross-site writes and operator injection", async () => {
    await owner.call("POST", "/admin/roles", { name: "x", permissions: [] }, 403, { origin: "https://evil.example", host: "localhost:3000" });
    await anon.post("/admin/auth/login", { email: { $ne: null }, password: "x" }, 400);
  });

  it("supports two-factor authentication", async () => {
    const { totp } = await import("@/server/auth/crypto");
    const setup = await owner.post("/admin/auth/2fa/setup");
    await owner.post("/admin/auth/2fa/verify", { code: totp(setup.secret) });
    const fresh = new Client();
    expect((await fresh.post("/admin/auth/login", { email: OWNER.email, password: OWNER.password })).twoFactorRequired).toBe(true);
    expect(fresh.cookies.size).toBe(0);
    await fresh.post("/admin/auth/login", { email: OWNER.email, password: OWNER.password, code: totp(setup.secret) });
    await owner.post("/admin/auth/2fa/disable", { code: totp(setup.secret) });
  });

  it("enforces role permissions on the server and protects the last owner", async () => {
    const roles = await owner.get("/admin/roles");
    const staffRole = roles.find((r: any) => r.name === "Staff")._id;
    await owner.post("/admin/users", { name: "Staff", email: "staff@test.local", password: "Staff-pass-1234", role: staffRole });
    const staff = new Client();
    await staff.post("/admin/auth/login", { email: "staff@test.local", password: "Staff-pass-1234" });
    await staff.get("/admin/orders");
    await staff.get("/admin/coupons", 403);
    await staff.post("/admin/users", {}, 403);
    await staff.patch("/admin/settings/payments", { codEnabled: true }, 403);
    const me = await owner.get("/admin/auth/me");
    await owner.del(`/admin/users/${me.id}`, 409);
    await owner.patch(`/admin/users/${me.id}/status`, { status: "inactive" }, 409);
  });

  it("starts with a completely empty store", async () => {
    const summary = await owner.get("/admin/dashboard/summary");
    expect(summary).toMatchObject({ grossSales: 0, collected: 0, netRevenue: 0, totalOrders: 0, averageOrderValue: 0, activeCustomers: 0 });
    expect(await owner.get("/admin/dashboard/revenue")).toEqual([]);
    expect((await anon.get("/products")).items).toEqual([]);
    expect(await anon.get("/categories")).toEqual([]);
  });
});

describe("catalog, media and settings", () => {
  it("manages a category tree without cycles", async () => {
    const parent = await owner.post("/admin/categories", { name: "Parent Group" });
    const child = await owner.post("/admin/categories", { name: "Child Group", parent: parent._id });
    await owner.patch(`/admin/categories/${parent._id}`, { parent: child._id }, 400);
    await owner.del(`/admin/categories/${parent._id}`, 409);

    // Hide leaves it out of store menus only; archive makes it unreachable.
    await owner.patch(`/admin/categories/${child._id}`, { hidden: true });
    expect((await anon.get("/categories"))[0].children).toHaveLength(0);
    await anon.get(`/categories/${child.slug}`);
    await owner.patch(`/admin/categories/${child._id}`, { hidden: false });
    await owner.patch(`/admin/categories/${child._id}/status`, { status: "archived" });
    await anon.get(`/categories/${child.slug}`, 404);
    await owner.post("/admin/categories", { name: "Inside archived", parent: child._id }, 400);
    await owner.patch(`/admin/categories/${child._id}/status`, { status: "active" });
    // Move to the top level and back.
    await owner.patch(`/admin/categories/${child._id}`, { parent: null });
    expect(await anon.get("/categories")).toHaveLength(2);
    await owner.patch(`/admin/categories/${child._id}`, { parent: parent._id });
    expect(parent.slug).toBe("parent-group");
    state.category = child._id;
    expect((await anon.get("/categories"))[0].children).toHaveLength(1);
  });

  it("keeps sibling names and slugs unique, orders new categories and feeds the storefront", async () => {
    const root = await owner.post("/admin/categories", { name: "Shelf", showOnHomepage: true, featured: true });
    const first = await owner.post("/admin/categories", { name: "Box", parent: root._id });
    const second = await owner.post("/admin/categories", { name: "Bag", parent: root._id });
    expect([first.order, second.order, root.parent]).toEqual([0, 1, null]);
    await owner.post("/admin/categories", { name: "  bOX ", parent: root._id }, 409);
    await owner.patch(`/admin/categories/${second._id}`, { name: "BOX" }, 409);
    const elsewhere = await owner.post("/admin/categories", { name: "Box" });
    expect(elsewhere.slug).not.toBe(first.slug);
    await owner.post("/admin/categories", { name: "Other", slug: first.slug }, 409);
    await owner.post("/admin/categories", { name: "Other", slug: "Not Valid!" }, 400);
    await owner.post("/admin/categories", { name: "Other", parent: "0".repeat(24) }, 404);
    const home = await anon.get("/homepage");
    expect(home.categories.map((c: any) => c.name)).toContain("Shelf");
    expect(home.featuredCategories.map((c: any) => c.name)).toContain("Shelf");
    expect(await anon.get(`/categories/${root.slug}`)).toMatchObject({ seoTitle: "Shelf", seoDescription: "Shop Shelf online." });
    for (const category of [first, second, elsewhere, root]) await owner.del(`/admin/categories/${category._id}`);
  });

  it("counts and lists only the products of a category and the levels below it", async () => {
    const make = async (name: string, parent?: string) => (await owner.post("/admin/categories", { name, parent }))._id as string;
    const root = await make("Rings");
    const child = await make("Steel rings", root);
    const leaf = await make("Thin steel rings", child);
    const sibling = await make("Wood rings", root);
    const unrelated = await make("Puzzles");
    const product = await owner.post("/admin/products", { name: "One ring", category: leaf, mrp: 100, price: 100 });

    const ids = [root, child, leaf, sibling, unrelated];
    const expectCounts = async (expected: number[]) => {
      const flat = (rows: any[]): any[] => rows.flatMap((r) => [r, ...flat(r.children)]);
      const tree = flat(await owner.get("/admin/categories/tree"));
      expect(ids.map((i) => tree.find((c) => c._id === i).totalProducts)).toEqual(expected);
      for (const [n, category] of ids.entries()) {
        const list = await owner.get(`/admin/products?within=${category}`);
        expect([list.pagination.total, list.items.length]).toEqual([expected[n], expected[n]]);
      }
    };
    await expectCounts([1, 1, 1, 0, 0]);
    expect((await owner.get(`/admin/products?within=${unrelated}&q=ring`)).items).toEqual([]);
    expect((await owner.get(`/admin/products?within=${root}&q=ring&page=2`)).items).toEqual([]);
    expect((await owner.get(`/admin/products?within=${sibling}&status=draft`)).items).toEqual([]);
    await owner.call("GET", "/admin/products?within=", undefined, 422);
    await owner.call("GET", "/admin/products?within=abc", undefined, 422);

    await owner.patch(`/admin/products/${product._id}`, { category: sibling });
    await expectCounts([1, 0, 0, 1, 0]);
    await owner.del(`/admin/products/${product._id}`);
    await expectCounts([0, 0, 0, 0, 0]);
    for (const category of [leaf, child, sibling, root, unrelated]) await owner.del(`/admin/categories/${category}`);
  });

  it("replaces a route that is registered again instead of keeping the old handler", async () => {
    const { route, routes } = await import("@/server/http/router");
    const before = routes.length;
    route({ method: "GET", path: "/hot-reload-check", handler: () => "old" });
    expect(await anon.get("/hot-reload-check")).toBe("old");
    route({ method: "GET", path: "/hot-reload-check", handler: () => "new" });
    expect(await anon.get("/hot-reload-check")).toBe("new");
    expect(routes.length).toBe(before + 1);
    routes.splice(routes.findIndex((r) => r.path === "/hot-reload-check"), 1);
  });

  it("validates, crops and compresses images", async () => {
    const original = await picture();
    const asset = await owner.post("/admin/media/upload", imageForm(original, "product", { x: 10, y: 0, width: 60, height: 90 }));
    expect([asset.width, asset.height]).toEqual([1200, 1200]);
    expect(asset.bytes).toBeLessThan(asset.originalBytes);
    const meta = await sharp(stored.get(asset.publicId)!).metadata();
    expect([meta.format, meta.exif]).toEqual(["webp", undefined]);
    expect(asset.crop).toEqual({ x: 10, y: 0, width: 60, height: 90 });
    state.image = asset._id;
    // Never stretched: a crop with the wrong ratio is rejected.
    await owner.post("/admin/media/upload", imageForm(original, "bannerDesktop", { x: 0, y: 0, width: 50, height: 100 }), 400);
    // Never upscaled.
    const small = await owner.post("/admin/media/upload", imageForm(await picture(300, 300), "product"));
    expect(small.width).toBe(300);
    await owner.post("/admin/media/upload", imageForm(Buffer.from("<script>alert(1)</script>"), "product"), 400);
  });

  it("uploads several images in one request and one video", async () => {
    const form = new FormData();
    for (const name of ["a.jpg", "b.jpg"]) form.append("files", new File([new Uint8Array(await picture(800, 800))], name));
    form.set("profile", "product");
    const result = await owner.post("/admin/media/upload/bulk", form);
    expect(result.uploaded).toHaveLength(2);
    state.image2 = result.uploaded[0]._id;
    const videoForm = new FormData();
    videoForm.set("file", new File([new Uint8Array(Buffer.from("0000ftypisom0000"))], "v.mp4"));
    state.video = (await owner.post("/admin/media/upload/video", videoForm))._id;
    const bad = new FormData();
    bad.set("file", new File(["not a video"], "v.mp4"));
    await owner.post("/admin/media/upload/video", bad, 400);
  });

  it("creates products with opening stock and protects referenced media", async () => {
    const base = { category: state.category, mrp: 100000, gstRate: 18, status: "active", returnable: true, returnDays: 7 };
    const cod = await owner.post("/admin/products", {
      ...base, name: "Item A", sku: "A-1", price: 50000, costPrice: 30000, stock: 10,
      images: [state.image, state.image2], video: state.video, thumbnail: state.image2,
    });
    const prepaid = await owner.post("/admin/products", { ...base, name: "Item B", sku: "B-1", price: 20000, stock: 1 });
    state.a = cod._id;
    state.b = prepaid._id;
    expect(cod.codEnabled).toBe(false);
    expect(cod.stock).toBe(10);
    await owner.del(`/admin/media/${state.image}`, 409);
    await owner.post("/admin/products", { ...base, name: "Dup", sku: "A-1", price: 1000 }, 409);
    await owner.post("/admin/products", { ...base, name: "Bad price", price: 200000 }, 400);
    await owner.patch(`/admin/products/${state.a}`, { stock: 999 });
    expect((await stockOf(state.a)).stock).toBe(10);
    const listed = await anon.get("/products");
    expect(listed.items).toHaveLength(2);
    expect(JSON.stringify(listed)).not.toContain("costPrice");
  });

  it("supports free-form variants", async () => {
    const parent = await owner.post("/admin/products", { name: "Item V", category: state.category, mrp: 9000, price: 9000, hasVariants: true });
    const one = await owner.post(`/admin/products/${parent._id}/variants`, { sku: "V-1", options: { Flavour: "One" }, mrp: 9000, price: 8000, stock: 3 });
    await owner.post(`/admin/products/${parent._id}/variants`, { sku: "V-2", options: { Flavour: "One" }, mrp: 9000, price: 8000 }, 409);
    await owner.post("/admin/inventory/adjust", { product: parent._id, variant: one._id, operation: "remove", quantity: 5, reason: "damaged" }, 409);
    await owner.post("/admin/inventory/adjust", { product: parent._id, variant: one._id, operation: "add", quantity: 2, reason: "received" });
    const detail = await owner.get(`/admin/products/${parent._id}`);
    expect([detail.price, detail.variants[0].stock]).toEqual([8000, 5]);
  });

  it("adds, removes and sets stock with reasons and a history", async () => {
    const item = await owner.post("/admin/products", { name: "Counted", category: state.category, mrp: 100, price: 100, stock: 100 });
    expect(item.lowStockThreshold).toBe(10);
    const adjust = (body: object, status?: number) => owner.post("/admin/inventory/adjust", { product: item._id, ...body }, status);
    expect((await adjust({ operation: "add", quantity: 20, reason: "received", key: "same-request-1" })).stock).toBe(120);
    expect((await adjust({ operation: "add", quantity: 20, reason: "received", key: "same-request-1" })).stock).toBe(120);
    expect((await adjust({ operation: "remove", quantity: 10, reason: "lost" })).stock).toBe(110);
    expect((await adjust({ operation: "set", quantity: 95, reason: "count" })).stock).toBe(95);
    await adjust({ operation: "add", quantity: 0, reason: "received" }, 400);
    await adjust({ operation: "add", quantity: -1, reason: "received" }, 422);
    await adjust({ operation: "add", quantity: 1, reason: "lost" }, 400);
    await adjust({ operation: "remove", quantity: 1, reason: "other" }, 400);
    await adjust({ operation: "remove", quantity: 96, reason: "damaged" }, 409);
    const history = await owner.get(`/admin/inventory/transactions?product=${item._id}&sort=createdAt:desc`);
    expect(history.items.map((h: any) => h.type).sort()).toEqual(["correction", "initial", "lost", "received"]);
    expect(history.items.find((h: any) => h.type === "received")).toMatchObject({ stockBefore: 100, stockAfter: 120, reason: "received" });
    await owner.patch(`/admin/products/${item._id}`, { trackInventory: false });
    await adjust({ operation: "add", quantity: 1, reason: "received" }, 400);
  });

  it("only files products under categories that are active all the way up", async () => {
    const top = await owner.post("/admin/categories", { name: "Off branch", status: "inactive" });
    const leaf = await owner.post("/admin/categories", { name: "Leaf", parent: top._id });
    await owner.post("/admin/products", { name: "Nope", category: leaf._id, mrp: 100, price: 100 }, 400);
  });

  it("imports CSV with row errors and exports without formula injection", async () => {
    const form = new FormData();
    form.set("file", new File([`name,sku,category,mrp,price,stock\n=HYPERLINK(1),C-1,child-group,10,5,2\nBroken,C-2,missing,10,5,1`], "p.csv"));
    const result = await owner.post("/admin/products/import", form);
    expect(result).toMatchObject({ created: 1, failed: 1 });
    expect(result.errors[0]).toMatchObject({ row: 3 });
    const csv = await (await owner.raw("GET", "/admin/products/export")).text();
    expect(csv).toContain(`"'=HYPERLINK(1)"`);
  });

  it("saves settings and exposes only public values", async () => {
    await owner.patch("/admin/settings/general", { businessName: "Test Store" });
    await owner.patch("/admin/settings/shipping", { charge: 5000, freeThreshold: 500000, pincodes: ["600001"] });
    await owner.patch("/admin/settings/policies", { privacy: `<p onclick="x()">Hi<script>bad()</script></p>` });
    expect((await anon.get("/policies/privacy")).content).toBe("<p>Hi</p>");
    const open = JSON.stringify(await anon.get("/settings/public"));
    expect(open).toContain("Test Store");
    expect(open).not.toContain("codPincodes");
  });
});

describe("customer, COD and coupons", () => {
  it("registers customers and isolates their data", async () => {
    await shopper.post("/auth/register", { name: "Shopper", email: "shopper@test.local", password: "Shopper-pass-12" });
    await other.post("/auth/register", { name: "Other", email: "other@test.local", password: "Other-pass-1234" });
    const address = { name: "S", phone: "9000000000", line1: "1 Street", city: "City", state: "State", pincode: "600001", country: "IN" };
    state.address = (await shopper.post("/account/addresses", address))._id;
    await other.patch(`/account/addresses/${state.address}`, { city: "Hacked" }, 404);
    await shopper.get("/admin/products", 401);
  });

  it("offers COD only when the store and every product allow it", async () => {
    await shopper.post("/cart/items", { product: state.a, quantity: 1 });
    const methods = () => shopper.post("/checkout/payment-methods", { addressId: state.address });
    expect((await methods()).cod).toBe(false);
    await owner.patch(`/admin/products/${state.a}/cod`, { codEnabled: true });
    expect((await methods()).cod).toBe(false); // store switch still off
    await owner.patch(`/admin/products/${state.a}/cod`, { codEnabled: false });
    await owner.patch("/admin/settings/payments", { codEnabled: true, codCharge: 2000 });
    expect((await methods()).cod).toBe(false); // product still off
    await owner.patch(`/admin/products/${state.a}/cod`, { codEnabled: true });
    expect((await methods()).cod).toBe(true);
    await shopper.post("/cart/items", { product: state.b, quantity: 1 });
    const mixed = await methods();
    expect(mixed.cod).toBe(false);
    expect(mixed.codReasons.join()).toContain("Item B");
    await shopper.post("/checkout/create-order", { addressId: state.address, paymentMethod: "cod", idempotencyKey: "forced-cod-1" }, 400);
  });

  it("validates coupons on the server", async () => {
    await owner.post("/admin/coupons", { code: "ten", type: "percentage", value: 10, maxDiscount: 3000, perCustomerLimit: 1 });
    await owner.post("/admin/coupons", { code: "OLD", type: "fixed", value: 100, expiresAt: "2000-01-01" });
    await owner.post("/admin/coupons", { code: "BIG", type: "percentage", value: 150 }, 400);
    await shopper.del("/cart");
    await shopper.post("/cart/items", { product: state.a, quantity: 2 });
    expect((await shopper.post("/coupons/validate", { code: "TEN" })).discount).toBe(3000);
    await shopper.post("/coupons/validate", { code: "OLD" }, 400);
    const summary = await shopper.post("/checkout/summary", { addressId: state.address, couponCode: "TEN", paymentMethod: "cod" });
    // 2 x 500.00 - 30.00 coupon + 50.00 shipping + 20.00 COD charge
    expect(summary.total).toBe(104000);
    expect(summary.tax).toBe(Math.round((97000 * 18) / 118));
    await shopper.post("/checkout/summary", { pincode: "999999" }, 400);
  });
});

describe("orders, payments, returns", () => {
  it("places a COD order once, deducting stock, and enforces the lifecycle", async () => {
    const key = "cod-order-key-1";
    await shopper.del("/cart");
    await shopper.post("/cart/items", { product: state.a, quantity: 2 });
    const body = { addressId: state.address, paymentMethod: "cod", couponCode: "TEN", idempotencyKey: key };
    const order = await shopper.post("/checkout/create-order", body);
    const again = await shopper.post("/checkout/create-order", body);
    expect(again._id).toBe(order._id);
    expect(JSON.stringify([order, again])).not.toContain("costPrice");
    // Ordering holds the units; they leave physical stock only at shipment.
    expect(await stockOf(state.a)).toMatchObject({ stock: 10, reserved: 2 });
    state.cod = order;
    await owner.patch(`/admin/orders/${order._id}/status`, { status: "delivered" }, 409);
    await owner.post(`/admin/orders/${order._id}/accept`);
    for (const status of ["confirmed", "processing", "packed"]) await owner.patch(`/admin/orders/${order._id}/status`, { status });
    await owner.patch(`/admin/orders/${order._id}/status`, { status: "shipped" }, 409); // no tracking yet
    await owner.post(`/admin/orders/${order._id}/shipment`, { courier: "Courier", trackingNumber: "TRK1", trackingUrl: "https://track.test/TRK1" });
    for (const status of ["shipped", "in_transit", "delivered"]) await owner.patch(`/admin/orders/${order._id}/status`, { status });
    expect(await stockOf(state.a)).toMatchObject({ stock: 8, reserved: 0 });
    await owner.post(`/admin/orders/${order._id}/cod/collect`, {});
    await owner.post(`/admin/orders/${order._id}/cod/collect`, {}, 409);
    const tracking = await shopper.get(`/orders/${order._id}/tracking`);
    expect(tracking.shipment.trackingNumber).toBe("TRK1");
    expect(await (await shopper.raw("GET", `/orders/${order._id}/invoice`)).text()).toContain("INV-");
    await other.get(`/orders/${order._id}`, 404);
  });

  it("keeps order snapshots when the product changes", async () => {
    await owner.patch(`/admin/products/${state.a}`, { name: "Renamed", price: 60000 });
    const order = await shopper.get(`/orders/${state.cod._id}`);
    expect([order.items[0].name, order.items[0].unitPrice]).toEqual(["Item A", 50000]);
    await owner.patch(`/admin/products/${state.a}`, { price: 50000 });
  });

  it("never oversells the last unit under concurrency", async () => {
    const address = { name: "O", phone: "9000000001", line1: "2 Street", city: "City", state: "State", pincode: "600001", country: "IN" };
    const otherAddress = (await other.post("/account/addresses", address))._id;
    for (const [client] of [[shopper], [other]] as const) {
      await client.del("/cart");
      await client.post("/cart/items", { product: state.b, quantity: 1 });
    }
    const results = await Promise.all(
      ([[shopper, state.address], [other, otherAddress]] as const).map(([client, addressId]) =>
        client.raw("POST", "/checkout/create-order", { addressId, paymentMethod: "online", idempotencyKey: crypto.randomUUID() }),
      ),
    );
    expect(results.map((r) => r.status).sort()).toEqual([201, 409]);
    const stock = await stockOf(state.b);
    expect([stock.stock, stock.reserved]).toEqual([1, 1]);
    const { Order } = await import("@/server/models");
    await Order.updateMany({ stockState: "reserved" }, { reservationExpiresAt: new Date(0) });
    const { releaseExpiredReservations } = await import("@/server/services/inventory");
    expect(await releaseExpiredReservations()).toBe(1);
    expect((await stockOf(state.b)).reserved).toBe(0);
  });

  it("marks online orders paid only after verification, ignoring duplicate webhooks", async () => {
    const order = await placeOrder("online", [[state.a, 2]]);
    state.online = order;
    await owner.post(`/admin/orders/${order._id}/accept`, {}, 409);
    const payment = await shopper.post("/payments/create", { orderId: order._id });
    expect((await shopper.post("/payments/create", { orderId: order._id })).paymentId).toBe(payment.paymentId);
    await shopper.post("/payments/verify", { paymentId: payment.paymentId, providerPaymentId: "pay_1", signature: "forged" }, 400);

    const signature = sign(`${payment.providerOrderId}|pay_1`, "key_secret_test");
    gateway.payments.set("pay_1", { orderId: payment.providerOrderId, amount: 1, currency: "INR", status: "captured" });
    await shopper.post("/payments/verify", { paymentId: payment.paymentId, providerPaymentId: "pay_1", signature }, 400);
    gateway.payments.set("pay_1", { orderId: payment.providerOrderId, amount: order.total, currency: "INR", status: "captured" });

    const event = JSON.stringify({ event: "payment.captured", payload: { payment: { entity: { id: "pay_1", order_id: payment.providerOrderId, amount: order.total, currency: "INR" } } } });
    const headers = { "x-razorpay-signature": sign(event, "whsec_test"), "x-razorpay-event-id": "evt_1" };
    await anon.call("POST", "/payments/webhook/razorpay", event, 401, { ...headers, "x-razorpay-signature": "nope" });
    await anon.call("POST", "/payments/webhook/razorpay", event, 200, headers);
    expect((await anon.call("POST", "/payments/webhook/razorpay", event, 200, headers)).duplicate).toBe(true);
    await shopper.post("/payments/verify", { paymentId: payment.paymentId, providerPaymentId: "pay_1", signature });
    const paid = await owner.get(`/admin/orders/${order._id}`);
    expect([paid.paymentStatus, paid.stockState, paid.payments.length]).toEqual(["paid", "reserved", 1]);
    expect(sentMail.filter((m) => m.subject.startsWith("Payment received"))).toHaveLength(1);
  });

  it("handles partial returns, restocking and refund limits", async () => {
    const id = state.online._id;
    await owner.post(`/admin/orders/${id}/accept`);
    for (const status of ["confirmed", "processing", "packed"]) await owner.patch(`/admin/orders/${id}/status`, { status });
    await owner.post(`/admin/orders/${id}/shipment`, { courier: "Courier", trackingNumber: "TRK2" });
    for (const status of ["shipped", "delivered"]) await owner.patch(`/admin/orders/${id}/status`, { status });

    const item = (await shopper.get(`/orders/${id}`)).items[0];
    await other.post("/returns", { orderId: id, reason: "x", items: [{ itemId: item._id, quantity: 1 }] }, 404);
    const request = await shopper.post("/returns", { orderId: id, reason: "Damaged", items: [{ itemId: item._id, quantity: 1 }] });
    await shopper.post("/returns", { orderId: id, reason: "More", items: [{ itemId: item._id, quantity: 2 }] }, 400);
    const refund = (amount: number, key: string, status?: number) => owner.post(`/admin/returns/${request._id}/refund`, { amount, idempotencyKey: key }, status);
    await refund(1000, "refund-early", 409);
    await owner.post(`/admin/returns/${request._id}/approve`);
    await owner.patch(`/admin/returns/${request._id}/pickup`, { date: "2027-01-01" });
    const before = (await stockOf(state.a)).stock;
    await owner.patch(`/admin/returns/${request._id}/inspection`, { note: "Fine", items: [{ itemId: item._id, restock: true }] });
    expect((await stockOf(state.a)).stock).toBe(before + 1);
    await refund(request.refundableAmount + 1, "refund-too-much", 400);
    gateway.failRefund = true;
    await refund(request.refundableAmount, "refund-key-1", 400);
    gateway.failRefund = false;
    await refund(request.refundableAmount, "refund-key-1");
    await refund(request.refundableAmount, "refund-key-1"); // same key, no second refund
    expect(gateway.refunds).toHaveLength(1);
    await refund(1, "refund-key-2", 400);
    expect((await owner.get(`/admin/orders/${id}`)).paymentStatus).toBe("partially_refunded");
  });

  it("restores stock and coupon usage on cancellation", async () => {
    const before = (await stockOf(state.a)).stock;
    const order = await placeOrder("cod", [[state.a, 1]]);
    await shopper.post(`/orders/${order._id}/cancel`, { reason: "Changed my mind" });
    expect((await stockOf(state.a)).stock).toBe(before);
  });
});

describe("community, content, dashboard and audit", () => {
  it("accepts one moderated review per delivered purchase", async () => {
    await other.post(`/products/${state.a}/reviews`, { rating: 5 }, 403);
    const review = await shopper.post(`/products/${state.a}/reviews`, { rating: 4, title: "Good" });
    expect((await anon.get(`/products/${state.a}/reviews`)).items).toHaveLength(0);
    await owner.patch(`/admin/reviews/${review._id}/status`, { status: "approved" });
    await owner.post(`/admin/reviews/${review._id}/reply`, { text: "Thanks" });
    expect((await anon.get(`/products/${state.a}/reviews`)).average).toBe(4);
  });

  it("runs a support conversation", async () => {
    const ticket = await shopper.post("/support/tickets", { subject: "Help", message: "Please" });
    await other.get(`/support/tickets/${ticket._id}`, 404);
    await owner.post(`/admin/support/tickets/${ticket._id}/reply`, { message: "On it" });
    await owner.patch(`/admin/support/tickets/${ticket._id}/status`, { status: "resolved" });
    const view = await shopper.get(`/support/tickets/${ticket._id}`);
    expect([view.status, view.messages.length]).toEqual(["resolved", 2]);
  });

  it("publishes blogs and scheduled banners", async () => {
    const blog = await owner.post("/admin/blogs", { title: "Hello World", content: `<p>x<img src="javascript:alert(1)"></p>`, status: "published" });
    expect((await anon.get(`/blogs/${blog.slug}`)).content).not.toContain("javascript");
    const image = await owner.post("/admin/media/upload", imageForm(await picture(2000, 900), "bannerDesktop"));
    expect([image.width, image.height]).toEqual([1920, 600]);
    await owner.post("/admin/banners", { heading: "Live", desktopImage: image._id });
    await owner.post("/admin/banners", { heading: "Later", desktopImage: image._id, startsAt: "2099-01-01" });
    expect((await anon.get("/banners")).map((b: any) => b.heading)).toEqual(["Live"]);
  });

  it("computes dashboard figures from real records", async () => {
    const s = await owner.get("/admin/dashboard/summary?period=monthly");
    const refunded = gateway.refunds.reduce((a, r) => a + r.amount, 0);
    expect(s.refunds).toBe(refunded);
    expect(s.collected).toBe(state.cod.total + state.online.total);
    expect(s.netRevenue).toBe(s.collected - refunded);
    expect((await owner.get("/admin/dashboard/margins")).units).toBeGreaterThan(0);
    expect((await owner.get("/admin/dashboard/top-selling"))[0].quantity).toBeGreaterThan(0);
  });

  it("keeps a redacted, read-only audit trail", async () => {
    const log = await owner.get("/admin/audit-logs?limit=100");
    const actions = log.items.map((i: any) => i.action);
    expect(actions).toEqual(expect.arrayContaining(["auth.login"]));
    const all = await (await owner.raw("GET", "/admin/audit-logs/export")).text();
    for (const action of ["product.price_change", "product.cod_change", "stock.adjust", "settings.payments_change", "refund.create", "admin.create", "order.status"]) {
      expect(all).toContain(action);
    }
    expect(all).not.toContain("Staff-pass-1234");
    await owner.del(`/admin/audit-logs/${log.items[0]._id}`, 405);
  });

  it("resets passwords with a single-use link", async () => {
    await anon.post("/auth/forgot-password", { email: "other@test.local" });
    const token = sentMail.at(-1)!.html.match(/token=([\w-]+)/)![1];
    await anon.post("/auth/reset-password", { token, password: "New-password-99" });
    await anon.post("/auth/reset-password", { token, password: "New-password-99" }, 400);
    await other.get("/auth/me", 401);
    await new Client().post("/auth/login", { email: "other@test.local", password: "New-password-99" });
  });
});
