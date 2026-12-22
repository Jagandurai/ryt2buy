import { z } from "zod";
import { route, type Ctx } from "../http/router";
import {
  Address, Cart, Coupon, CouponUsage, Customer, Order, Payment, Product, Refund, ReturnRequest, Session, Shipment, Wishlist,
} from "../models";
import { bad, conflict, notFound, unauthorized } from "../http/errors";
import { csvResponse, list, toCsv } from "../http/query";
import { payments as provider } from "../providers/payment";
import { audit, escapeHtml, getSettings } from "../services/common";
import { codEligibility, evaluateCoupon, quote, resolveLines, serviceability, shippingCharge } from "../services/pricing";
import {
  cancelOrder, collectCod, createOrder, reconcilePayment, setStatus, startPayment, verifyPayment,
} from "../services/orders";
import { receiveWebhook } from "../services/reconcile";
import { decideReturn, inspectReturn, issueRefund, refundReturn, requestReturn, retryRefund, schedulePickup } from "../services/returns";
import { ORDER_STATUSES } from "@/shared/constants";
import { crud, date, found, httpUrl, id, money, required, text } from "./shared";

const admin = (module: string, action: string) => ({ auth: "admin" as const, permission: `${module}:${action}` });
const customer = { auth: "customer" as const };
const quantity = z.number().int().min(1).max(100);
const pincode = z.string().trim().regex(/^[A-Za-z0-9 -]{3,10}$/, "Enter a valid PIN code");

// Internal fields are never sent to customers.
const customerOrder = "-items.costPrice -notes -needsAttention -idempotencyKey -refundRequired";

// ---------- Cart ----------
async function cartView(customerId: string) {
  const cart = await Cart.findOne({ customer: customerId }).lean<any>();
  const items = cart?.items ?? [];
  const lines = items.length ? await resolveLines(items) : [];
  const view = lines.map((l, i) => {
    const { costPrice: _c, category: _k, ...line } = l;
    return { id: String(items[i]._id), ...line, lineTotal: l.unitPrice * l.quantity };
  });
  const subtotal = view.reduce((a, l) => a + (l.problem ? 0 : l.lineTotal), 0);
  let discount = 0;
  let couponError = "";
  if (cart?.couponCode && lines.length && (await getSettings()).features.coupons) {
    try {
      discount = (await evaluateCoupon(cart.couponCode, lines, customerId)).discount;
    } catch (error: any) {
      couponError = error.message;
    }
  }
  return { items: view, subtotal, discount, couponCode: cart?.couponCode ?? "", couponError, valid: view.every((l) => !l.problem) };
}

async function addToCart(customerId: string, input: { product: string; variant?: string | null; quantity: number }) {
  const cart = (await Cart.findOne({ customer: customerId })) ?? new Cart({ customer: customerId, items: [] });
  const same = cart.items.find((i: any) => String(i.product) === input.product && String(i.variant ?? "") === (input.variant ?? ""));
  const total = (same?.quantity ?? 0) + input.quantity;
  if (total > 100) throw bad("Maximum quantity per item is 100.");
  const [line] = await resolveLines([{ product: input.product, variant: input.variant, quantity: total }]);
  if (line.problem) throw conflict(line.problem);
  if (same) same.quantity = total;
  else {
    if (cart.items.length >= 50) throw bad("The cart is full.");
    cart.items.push({ product: input.product, variant: input.variant ?? null, quantity: total });
  }
  await cart.save();
  return cartView(customerId);
}

const cartItem = z.object({ product: id, variant: id.nullable().optional(), quantity });
route({ method: "GET", path: "/cart", ...customer, handler: (ctx) => cartView(ctx.user.id) });
route({ method: "POST", path: "/cart/items", ...customer, body: cartItem, handler: (ctx) => addToCart(ctx.user.id, ctx.body) });
route({
  method: "PATCH", path: "/cart/items/:id", ...customer, body: z.object({ quantity }),
  handler: async (ctx) => {
    const cart = await found<any>(Cart.findOne({ customer: ctx.user.id }), "Cart");
    const item = cart.items.id(ctx.params.id);
    if (!item) throw notFound("Cart item");
    const [line] = await resolveLines([{ product: item.product, variant: item.variant, quantity: ctx.body.quantity }]);
    if (line.problem) throw conflict(line.problem);
    item.quantity = ctx.body.quantity;
    await cart.save();
    return cartView(ctx.user.id);
  },
});
route({
  method: "DELETE", path: "/cart/items/:id", ...customer,
  handler: async (ctx) => {
    await Cart.updateOne({ customer: ctx.user.id }, { $pull: { items: { _id: ctx.params.id } } });
    return cartView(ctx.user.id);
  },
});
route({
  method: "DELETE", path: "/cart", ...customer,
  handler: async (ctx) => {
    await Cart.updateOne({ customer: ctx.user.id }, { items: [], couponCode: "" });
    return cartView(ctx.user.id);
  },
});
route({
  method: "POST", path: "/cart/apply-coupon", ...customer, body: z.object({ code: required(40) }), limit: [20, 600],
  handler: async (ctx) => {
    const cart = await Cart.findOne({ customer: ctx.user.id });
    if (!cart?.items.length) throw bad("Your cart is empty.");
    const { coupon } = await evaluateCoupon(ctx.body.code, await resolveLines(cart.items), ctx.user.id);
    cart.couponCode = coupon.code;
    await cart.save();
    return cartView(ctx.user.id);
  },
});
route({
  method: "DELETE", path: "/cart/coupon", ...customer,
  handler: async (ctx) => {
    await Cart.updateOne({ customer: ctx.user.id }, { couponCode: "" });
    return cartView(ctx.user.id);
  },
});
route({ method: "POST", path: "/cart/validate", ...customer, handler: (ctx) => cartView(ctx.user.id) });

// ---------- Wishlist ----------
const wishlist = async (customerId: string) =>
  (await Wishlist.findOne({ customer: customerId })
    .populate({ path: "products", select: "name slug price mrp status thumbnail hasVariants", populate: { path: "thumbnail", select: "url thumbnailUrl" } })
    .lean<any>())?.products ?? [];

route({ method: "GET", path: "/wishlist", ...customer, handler: (ctx) => wishlist(ctx.user.id) });
route({
  method: "POST", path: "/wishlist/items", ...customer, body: z.object({ product: id }),
  handler: async (ctx) => {
    await found(Product.exists({ _id: ctx.body.product, status: "active" }), "Product");
    await Wishlist.updateOne({ customer: ctx.user.id }, { $addToSet: { products: ctx.body.product } }, { upsert: true });
    return wishlist(ctx.user.id);
  },
});
route({
  method: "DELETE", path: "/wishlist/items/:productId", ...customer,
  handler: async (ctx) => {
    await Wishlist.updateOne({ customer: ctx.user.id }, { $pull: { products: ctx.params.productId } });
    return wishlist(ctx.user.id);
  },
});
route({
  method: "POST", path: "/wishlist/items/:productId/move-to-cart", ...customer,
  body: z.object({ variant: id.nullable().optional(), quantity: quantity.optional() }),
  handler: async (ctx) => {
    await found(Wishlist.exists({ customer: ctx.user.id, products: ctx.params.productId }), "Wishlist item");
    const cart = await addToCart(ctx.user.id, { product: ctx.params.productId, variant: ctx.body.variant, quantity: ctx.body.quantity ?? 1 });
    await Wishlist.updateOne({ customer: ctx.user.id }, { $pull: { products: ctx.params.productId } });
    return cart;
  },
});

// ---------- Profile and addresses ----------
const profile = () => "name email phone emailVerified createdAt";
route({ method: "GET", path: "/account/profile", ...customer, handler: (ctx) => Customer.findById(ctx.user.id).select(profile()).lean() });
route({
  method: "PATCH", path: "/account/profile", ...customer, body: z.object({ name: required(100).optional(), phone: text(20).optional() }),
  handler: (ctx) => Customer.findByIdAndUpdate(ctx.user.id, ctx.body, { returnDocument: "after" }).select(profile()).lean(),
});

const address = z.object({
  name: required(100), phone: required(20), line1: required(200), line2: text(200).optional(),
  city: required(100), state: required(100), pincode, country: required(60), isDefault: z.boolean().optional(),
});
const addresses = (customerId: string) => Address.find({ customer: customerId }).sort({ isDefault: -1, createdAt: -1 }).lean();
const ownAddress = (ctx: Ctx) => found<any>(Address.findOne({ _id: ctx.params.id, customer: ctx.user.id }), "Address");
async function saveAddress(ctx: Ctx, doc: any) {
  doc.set({ ...ctx.body, customer: ctx.user.id });
  if (doc.isNew && !(await Address.exists({ customer: ctx.user.id }))) doc.isDefault = true;
  await doc.save();
  if (doc.isDefault) await Address.updateMany({ customer: ctx.user.id, _id: { $ne: doc._id } }, { isDefault: false });
  return doc;
}
route({ method: "GET", path: "/account/addresses", ...customer, handler: (ctx) => addresses(ctx.user.id) });
route({
  method: "POST", path: "/account/addresses", ...customer, body: address, status: 201,
  handler: async (ctx) => {
    if ((await Address.countDocuments({ customer: ctx.user.id })) >= 20) throw bad("Address limit reached.");
    return saveAddress(ctx, new Address());
  },
});
route({ method: "PATCH", path: "/account/addresses/:id", ...customer, body: address.partial(), handler: async (ctx) => saveAddress(ctx, await ownAddress(ctx)) });
route({
  method: "PATCH", path: "/account/addresses/:id/default", ...customer,
  handler: async (ctx) => {
    ctx.body = { isDefault: true };
    return saveAddress(ctx, await ownAddress(ctx));
  },
});
route({
  method: "DELETE", path: "/account/addresses/:id", ...customer,
  handler: async (ctx) => {
    await (await ownAddress(ctx)).deleteOne();
    return { deleted: true };
  },
});

// ---------- Shipping and checkout ----------
route({ method: "POST", path: "/shipping/check-serviceability", body: z.object({ pincode }), handler: async (ctx) => serviceability(await getSettings(), ctx.body.pincode) });
route({
  method: "POST", path: "/shipping/calculate", body: z.object({ pincode, amount: money }),
  handler: async (ctx) => {
    const settings = await getSettings();
    const result = serviceability(settings, ctx.body.pincode);
    return { ...result, charge: result.serviceable ? shippingCharge(settings, ctx.body.amount) : null };
  },
});

const checkout = z.object({
  addressId: id.optional(),
  pincode: pincode.optional(),
  paymentMethod: z.enum(["online", "cod"]).optional(),
  couponCode: text(40).optional(),
});

async function summary(ctx: Ctx) {
  const cart = await Cart.findOne({ customer: ctx.user.id }).lean<any>();
  let pin = ctx.body.pincode;
  if (ctx.body.addressId) pin = (await found<any>(Address.findOne({ _id: ctx.body.addressId, customer: ctx.user.id }).lean(), "Address")).pincode;
  const q = await quote(cart?.items ?? [], {
    couponCode: ctx.body.couponCode ?? cart?.couponCode, pincode: pin, paymentMethod: ctx.body.paymentMethod, customerId: ctx.user.id,
  });
  return { ...q, coupon: q.coupon?.code ?? null, lines: q.lines.map(({ costPrice: _c, category: _k, ...l }) => l) };
}
route({ method: "POST", path: "/checkout/validate", ...customer, body: checkout, handler: async (ctx) => ({ valid: true, summary: await summary(ctx) }) });
route({ method: "POST", path: "/checkout/summary", ...customer, body: checkout, handler: summary });
route({
  method: "POST", path: "/checkout/payment-methods", ...customer, body: checkout,
  handler: async (ctx) => {
    const settings = await getSettings();
    const cart = await Cart.findOne({ customer: ctx.user.id }).lean<any>();
    if (!cart?.items.length) throw bad("Your cart is empty.");
    const lines = await resolveLines(cart.items);
    let pin = ctx.body.pincode;
    if (ctx.body.addressId) pin = (await found<any>(Address.findOne({ _id: ctx.body.addressId, customer: ctx.user.id }).lean(), "Address")).pincode;
    const amount = lines.reduce((a, l) => a + l.unitPrice * l.quantity, 0);
    const cod = codEligibility(lines, settings, amount, pin);
    return { online: Boolean(settings.payments.onlineEnabled && provider().configured()), cod: cod.available, codReasons: cod.reasons, codCharge: settings.payments.codCharge };
  },
});
route({
  method: "POST", path: "/checkout/create-order", ...customer, status: 201, limit: [30, 600],
  body: z.object({
    addressId: id, paymentMethod: z.enum(["online", "cod", "wallet"]), useWallet: z.boolean().optional(), couponCode: text(40).optional(),
    idempotencyKey: z.string().min(8).max(80),
  }),
  handler: async (ctx) => {
    const order = await createOrder(ctx.user.id, ctx.body);
    // Same projection as the order endpoints: internal fields never reach the customer.
    return Order.findById(order._id).select(customerOrder).lean();
  },
});

// ---------- Payments ----------
const ownOrder = (ctx: Ctx, orderId = ctx.params.id) => found<any>(Order.findOne({ _id: orderId, customer: ctx.user.id }), "Order");
route({ method: "POST", path: "/payments/create", ...customer, body: z.object({ orderId: id }), limit: [30, 600], handler: (ctx) => startPayment(ctx.body.orderId, ctx.user.id) });
route({
  method: "POST", path: "/payments/verify", ...customer, limit: [30, 600],
  body: z.object({ paymentId: id, providerPaymentId: required(100), signature: required(200) }),
  handler: (ctx) => verifyPayment(ctx.user.id, ctx.body),
});
route({
  method: "POST", path: "/payments/:id/retry", ...customer, limit: [30, 600],
  handler: async (ctx) => {
    const payment = await found<any>(Payment.findById(ctx.params.id), "Payment");
    await ownOrder(ctx, payment.order);
    return startPayment(String(payment.order), ctx.user.id);
  },
});
route({
  method: "GET", path: "/payments/:id/status", ...customer,
  handler: async (ctx) => {
    const payment = await found<any>(Payment.findById(ctx.params.id), "Payment");
    const order = await ownOrder(ctx, payment.order);
    return { status: payment.status, orderPaymentStatus: order.paymentStatus };
  },
});
route({
  method: "POST", path: "/payments/webhook/:provider", raw: true,
  handler: async (ctx) => {
    if (ctx.params.provider !== provider().name) throw notFound("Provider");
    const event = provider().parseWebhook(await ctx.req.text(), ctx.req.headers);
    if (!event) throw unauthorized("Invalid webhook signature.");
    return receiveWebhook(event);
  },
});

// ---------- Orders (customer) ----------
const tracking = async (order: any) => ({
  number: order.number,
  status: order.status,
  timeline: order.timeline.map((t: any) => ({ status: t.status, at: t.at })),
  shipment: await Shipment.findOne({ order: order._id }).select("courier trackingNumber trackingUrl shippedAt estimatedDelivery status").lean(),
});
route({
  method: "GET", path: "/orders", ...customer,
  handler: (ctx) => list(Order, ctx.query, { base: { customer: ctx.user.id }, filters: ["status"], select: customerOrder }),
});
route({ method: "GET", path: "/orders/:id", ...customer, handler: (ctx) => found(Order.findOne({ _id: ctx.params.id, customer: ctx.user.id }).select(customerOrder).lean(), "Order") });
route({ method: "POST", path: "/orders/:id/cancel", ...customer, body: z.object({ reason: required(300) }), handler: async (ctx) => {
  const order = await cancelOrder(ctx.params.id, ctx.body.reason, "customer", ctx.user.id);
  return { status: order.status };
} });
route({ method: "GET", path: "/orders/:id/tracking", ...customer, handler: async (ctx) => tracking(await ownOrder(ctx)) });

async function invoice(order: any) {
  if (!order.invoice?.number) throw bad("The invoice is created once the order is confirmed.");
  const s = await getSettings();
  const e = escapeHtml;
  const money = (v: number) => new Intl.NumberFormat("en-IN", { style: "currency", currency: order.currency || "INR" }).format(v / 100);
  const a = order.address;
  const rows = order.items
    .map((i: any) => `<tr><td>${e(i.name)} ${e(i.variantLabel)}<br><small>${e(i.sku)}${i.hsnCode ? ` · HSN ${e(i.hsnCode)}` : ""}</small></td><td>${i.quantity}</td><td>${money(i.unitPrice)}</td><td>${money(i.discount)}</td><td>${i.taxRate}%<br>${money(i.tax)}</td><td>${money(i.total)}</td></tr>`)
    .join("");
  const line = (label: string, value: number) => `<tr><td colspan="5">${label}</td><td>${money(value)}</td></tr>`;
  const html = `<!DOCTYPE html><html><head><meta charset="utf-8"><title>Invoice ${e(order.invoice.number)}</title>
<style>body{font:14px system-ui,sans-serif;max-width:800px;margin:32px auto;color:#111}table{width:100%;border-collapse:collapse}td,th{border:1px solid #ccc;padding:6px;text-align:left;vertical-align:top}</style></head><body>
<h1>${e(s.general.businessName)}</h1><p>${e(s.general.address)}<br>${e(s.tax.businessInfo)}${s.tax.gstin ? `<br>GSTIN: ${e(s.tax.gstin)}` : ""}</p>
<h2>Tax invoice ${e(order.invoice.number)}</h2><p>Date: ${order.invoice.issuedAt.toISOString().slice(0, 10)}<br>Order: ${e(order.number)}<br>Payment: ${e(order.paymentMethod)} (${e(order.paymentStatus)})</p>
<p><b>Bill and ship to</b><br>${e(a.name)}<br>${e(a.line1)} ${e(a.line2)}<br>${e(a.city)}, ${e(a.state)} ${e(a.pincode)}<br>${e(a.country)} · ${e(a.phone)}</p>
<table><tr><th>Item</th><th>Qty</th><th>Price</th><th>Discount</th><th>Tax${order.pricesIncludeTax ? " (incl.)" : ""}</th><th>Amount</th></tr>${rows}
${line("Shipping", order.shippingCharge)}${order.codCharge ? line("COD charge", order.codCharge) : ""}${line("<b>Total</b>", order.total)}${order.walletAmount && !order.walletReversed ? line("Paid from wallet", order.walletAmount) : ""}</table></body></html>`;
  return new Response(html, { headers: { "Content-Type": "text/html; charset=utf-8", "Content-Disposition": `attachment; filename="invoice-${order.number}.html"`, "Content-Security-Policy": "default-src 'none'; style-src 'unsafe-inline'" } });
}
route({ method: "GET", path: "/orders/:id/invoice", ...customer, handler: async (ctx) => invoice(await ownOrder(ctx)) });

// ---------- Orders (admin) ----------
const getOrder = (ctx: Ctx) => found<any>(Order.findById(ctx.params.id), "Order");
function orderFilters(ctx: Ctx) {
  const base: Record<string, unknown> = {};
  const view = ctx.query.get("view");
  if (view === "awaiting_acceptance") Object.assign(base, { status: "placed", paymentStatus: { $in: ["paid", "cod_pending"] } });
  if (view === "awaiting_shipment") Object.assign(base, { status: { $in: ["accepted", "confirmed", "processing", "packed"] }, paymentStatus: { $in: ["paid", "cod_pending", "cod_collected", "partially_refunded"] } });
  if (view === "attention") base.needsAttention = { $nin: [null, ""] };
  return { base, search: ["number", "customerSnapshot.name", "customerSnapshot.email", "customerSnapshot.phone"], filters: ["status", "paymentStatus", "paymentMethod", "customer"], sorts: ["createdAt", "total"], dateField: "createdAt" };
}
route({ method: "GET", path: "/admin/orders", ...admin("orders", "view"), handler: (ctx) => list(Order, ctx.query, orderFilters(ctx)) });
route({
  method: "GET", path: "/admin/orders/export", ...admin("orders", "export"),
  handler: async (ctx) => {
    const query = new URLSearchParams(ctx.query);
    query.set("limit", "100");
    const rows: any[] = [];
    for (let page = 1; page <= 100; page++) {
      query.set("page", String(page));
      const result = await list(Order, query, orderFilters(ctx));
      rows.push(...result.items);
      if (page >= result.pagination.pages) break;
    }
    const data = rows.map((o) => ({ ...o, customer: o.customerSnapshot?.name, email: o.customerSnapshot?.email, total: (o.total / 100).toFixed(2), refunded: (o.refundedAmount / 100).toFixed(2) }));
    return csvResponse("orders", toCsv(data, ["number", "createdAt", "customer", "email", "status", "paymentMethod", "paymentStatus", "total", "refunded"]));
  },
});
route({
  method: "GET", path: "/admin/orders/:id", ...admin("orders", "view"),
  handler: async (ctx) => {
    const order = await found<any>(Order.findById(ctx.params.id).lean(), "Order");
    const [shipment, paymentRows, refunds, returns] = await Promise.all([
      Shipment.findOne({ order: order._id }).lean(),
      Payment.find({ order: order._id }).sort({ createdAt: -1 }).lean(),
      Refund.find({ order: order._id }).sort({ createdAt: -1 }).lean(),
      ReturnRequest.find({ order: order._id }).select("number status refundableAmount").lean(),
    ]);
    return { ...order, shipment, payments: paymentRows, refunds, returns };
  },
});
route({
  method: "PATCH", path: "/admin/orders/:id/status", ...admin("orders", "update"),
  body: z.object({ status: z.enum(ORDER_STATUSES), note: text(300).optional() }),
  handler: async (ctx) => {
    const before = (await getOrder(ctx)).status;
    const order = await setStatus(ctx.params.id, ctx.body.status, ctx.user.name, ctx.body.note);
    await audit(ctx, "order.status", "order", order._id, { status: before }, { status: order.status });
    return order;
  },
});
route({
  method: "POST", path: "/admin/orders/:id/accept", ...admin("orders", "update"),
  handler: async (ctx) => {
    const order = await setStatus(ctx.params.id, "accepted", ctx.user.name);
    await audit(ctx, "order.status", "order", order._id, { status: "placed" }, { status: "accepted" });
    return order;
  },
});
route({
  method: "POST", path: "/admin/orders/:id/cancel", ...admin("orders", "update"), body: z.object({ reason: required(300) }),
  handler: async (ctx) => {
    const order = await cancelOrder(ctx.params.id, ctx.body.reason, ctx.user.name);
    await audit(ctx, "order.cancel", "order", order._id, undefined, { reason: ctx.body.reason });
    return order;
  },
});
route({
  method: "POST", path: "/admin/orders/:id/notes", ...admin("orders", "update"), body: z.object({ text: required(1000) }),
  handler: async (ctx) => found(Order.findByIdAndUpdate(ctx.params.id, { $push: { notes: { text: ctx.body.text, by: ctx.user.name } } }, { returnDocument: "after" }), "Order"),
});
route({ method: "GET", path: "/admin/orders/:id/timeline", ...admin("orders", "view"), handler: async (ctx) => (await getOrder(ctx)).timeline });
route({ method: "GET", path: "/admin/orders/:id/invoice", ...admin("orders", "view"), handler: async (ctx) => invoice(await getOrder(ctx)) });
route({ method: "GET", path: "/admin/orders/:id/payments", ...admin("orders", "view"), handler: (ctx) => Payment.find({ order: ctx.params.id }).sort({ createdAt: -1 }).lean() });
route({
  method: "POST", path: "/admin/orders/:id/payment/reconcile", ...admin("orders", "update"),
  handler: async (ctx) => {
    await getOrder(ctx);
    const rows = await reconcilePayment(ctx.params.id, "admin");
    await audit(ctx, "payment.reconcile", "order", ctx.params.id);
    return rows;
  },
});
route({
  method: "POST", path: "/admin/orders/:id/cod/collect", ...admin("orders", "approve"), body: z.object({ reference: text(100).optional() }),
  handler: async (ctx) => {
    const order = await collectCod(ctx.params.id, ctx.user.name, ctx.body.reference ?? "");
    await audit(ctx, "payment.cod_collected", "order", order._id);
    return order;
  },
});
// Refunds that are not tied to a return, such as a cancelled prepaid order.
route({
  method: "POST", path: "/admin/orders/:id/refund", ...admin("returns", "approve"), sensitive: true,
  body: z.object({ destination: z.enum(["original", "wallet"]).optional(), amount: money.positive(), reference: text(100).optional(), idempotencyKey: z.string().min(8).max(80) }),
  handler: async (ctx) => {
    const order = await getOrder(ctx);
    if (order.status !== "cancelled") throw conflict("Use the return workflow to refund this order.");
    const refund = await issueRefund({ orderId: order._id, ...ctx.body }, ctx.user.name);
    await audit(ctx, "refund.create", "order", order._id, undefined, { amount: ctx.body.amount });
    return refund;
  },
});

route({
  method: "POST", path: "/admin/orders/:id/refunds/:refundId/retry", ...admin("returns", "approve"), sensitive: true,
  handler: async (ctx) => {
    const refund = await retryRefund(ctx.params.id, ctx.params.refundId, ctx.user.name);
    await audit(ctx, "refund.retry", "order", ctx.params.id, undefined, { refundId: ctx.params.refundId });
    return refund;
  },
});

const shipment = z.object({
  courier: required(100), trackingNumber: required(100), trackingUrl: httpUrl.optional(), shippedAt: date, estimatedDelivery: date,
});
route({
  method: "POST", path: "/admin/orders/:id/shipment", ...admin("orders", "update"), body: shipment, status: 201,
  handler: async (ctx) => {
    const order = await getOrder(ctx);
    if (!["accepted", "confirmed", "processing", "packed"].includes(order.status)) throw conflict("Shipment details can be added to accepted orders that have not shipped.");
    const doc = await Shipment.findOneAndUpdate({ order: order._id }, { ...ctx.body, shippedAt: ctx.body.shippedAt ?? new Date() }, { upsert: true, returnDocument: "after" });
    await audit(ctx, "shipment.save", "order", order._id, undefined, doc);
    return doc;
  },
});
route({ method: "GET", path: "/admin/orders/:id/shipment", ...admin("orders", "view"), handler: (ctx) => Shipment.findOne({ order: ctx.params.id }).lean() });
route({
  method: "PATCH", path: "/admin/orders/:id/shipment", ...admin("orders", "update"), body: shipment.partial(),
  handler: async (ctx) => {
    const doc = await found<any>(Shipment.findOne({ order: ctx.params.id }), "Shipment");
    const before = doc.toObject();
    doc.set(ctx.body);
    await doc.save();
    await audit(ctx, "shipment.update", "order", ctx.params.id, before, doc);
    return doc;
  },
});
route({
  method: "PATCH", path: "/admin/orders/:id/shipment/status", ...admin("orders", "update"),
  body: z.object({ status: z.enum(["shipped", "in_transit", "delivered"]), note: text(300).optional() }),
  handler: async (ctx) => {
    const order = await setStatus(ctx.params.id, ctx.body.status, ctx.user.name, ctx.body.note);
    await audit(ctx, "order.status", "order", order._id, undefined, { status: order.status });
    return order;
  },
});

// ---------- Returns ----------
route({
  method: "POST", path: "/returns", ...customer, status: 201,
  body: z.object({ orderId: id, reason: required(500), items: z.array(z.object({ itemId: id, quantity })).min(1).max(50), images: z.array(id).max(5).optional() }),
  handler: (ctx) => requestReturn(ctx.user.id, ctx.body),
});
route({ method: "GET", path: "/returns", ...customer, handler: (ctx) => list(ReturnRequest, ctx.query, { base: { customer: ctx.user.id } }) });
route({ method: "GET", path: "/returns/:id", ...customer, handler: (ctx) => found(ReturnRequest.findOne({ _id: ctx.params.id, customer: ctx.user.id }).populate("images", "url").lean(), "Return") });

route({
  method: "GET", path: "/admin/returns", ...admin("returns", "view"),
  handler: (ctx) =>
    list(ReturnRequest, ctx.query, {
      base: ctx.query.get("view") === "open" ? { status: { $nin: ["rejected", "refunded"] } } : {},
      search: ["number", "reason"], filters: ["status", "customer"],
      populate: [{ path: "order", select: "number" }, { path: "customer", select: "name email" }],
    }),
});
const returnDetail = (returnId: string) =>
  found<any>(ReturnRequest.findById(returnId).populate("order").populate("customer", "name email phone").populate("images", "url thumbnailUrl").lean(), "Return");
route({
  method: "GET", path: "/admin/returns/:id", ...admin("returns", "view"),
  handler: async (ctx) => ({ ...(await returnDetail(ctx.params.id)), refunds: await Refund.find({ returnRequest: ctx.params.id }).lean() }),
});
for (const [action, approve] of [["approve", true], ["reject", false]] as const) {
  route({
    method: "POST", path: `/admin/returns/:id/${action}`, ...admin("returns", "approve"), body: z.object({ note: text(500).optional() }),
    handler: async (ctx) => {
      const result = await decideReturn(ctx.params.id, approve, ctx.body.note ?? "", ctx.user.name);
      await audit(ctx, `return.${action}`, "return", ctx.params.id);
      return result;
    },
  });
}
route({
  method: "PATCH", path: "/admin/returns/:id/pickup", ...admin("returns", "update"),
  body: z.object({ date: required(20), courier: text(100).optional(), reference: text(100).optional(), note: text(300).optional() }),
  handler: (ctx) => schedulePickup(ctx.params.id, ctx.body, ctx.user.name),
});
route({
  method: "PATCH", path: "/admin/returns/:id/inspection", ...admin("returns", "update"),
  body: z.object({ received: z.boolean().optional(), note: text(500), items: z.array(z.object({ itemId: id, restock: z.boolean() })).optional() }),
  handler: async (ctx) => {
    const result = await inspectReturn(ctx.params.id, ctx.body, ctx.user.name);
    await audit(ctx, ctx.body.received ? "return.received" : "return.inspected", "return", ctx.params.id, undefined, ctx.body);
    return result;
  },
});
route({
  method: "POST", path: "/admin/returns/:id/refund", ...admin("returns", "approve"), sensitive: true,
  body: z.object({ destination: z.enum(["original", "wallet"]).optional(), amount: money.positive(), reference: text(100).optional(), idempotencyKey: z.string().min(8).max(80) }),
  handler: async (ctx) => {
    const refund = await refundReturn(ctx.params.id, ctx.body, ctx.user.name);
    await audit(ctx, "refund.create", "return", ctx.params.id, undefined, { amount: ctx.body.amount });
    return refund;
  },
});
route({ method: "GET", path: "/admin/returns/:id/refunds", ...admin("returns", "view"), handler: (ctx) => Refund.find({ returnRequest: ctx.params.id }).lean() });
route({ method: "GET", path: "/admin/returns/:id/timeline", ...admin("returns", "view"), handler: async (ctx) => (await returnDetail(ctx.params.id)).timeline });

// ---------- Coupons ----------
crud({
  base: "/admin/coupons", module: "coupons", entity: "coupon", model: Coupon,
  create: z.object({
    code: z.string().trim().toUpperCase().regex(/^[A-Z0-9_-]{3,30}$/, "3-30 letters, numbers, - or _"),
    description: text(300).optional(),
    type: z.enum(["percentage", "fixed"]),
    value: z.number().int().positive(),
    minPurchase: money.optional(),
    maxDiscount: money.optional(),
    startsAt: date,
    expiresAt: date,
    usageLimit: z.number().int().min(0).optional(),
    perCustomerLimit: z.number().int().min(0).optional(),
    products: z.array(id).max(500).optional(),
    categories: z.array(id).max(100).optional(),
    status: z.enum(["active", "inactive"]).optional(),
  }),
  statuses: ["active", "inactive"],
  search: ["code", "description"],
  filters: ["status", "type"],
  sorts: ["createdAt", "code", "expiresAt", "usedCount"],
  prepare: (data, existing) => {
    const merged = { ...existing?.toObject(), ...data };
    if (merged.type === "percentage" && merged.value > 100) throw bad("A percentage discount cannot exceed 100.");
    if (merged.startsAt && merged.expiresAt && merged.expiresAt <= merged.startsAt) throw bad("The expiry must be after the start date.");
  },
  beforeDelete: async (doc) => {
    if (await CouponUsage.exists({ coupon: doc._id })) throw conflict("This coupon has been used. Disable it instead.");
  },
});
route({
  method: "GET", path: "/admin/coupons/:id/usage", ...admin("coupons", "view"),
  handler: (ctx) => list(CouponUsage, ctx.query, { base: { coupon: ctx.params.id }, populate: [{ path: "customer", select: "name email" }, { path: "order", select: "number total" }] }),
});
route({
  method: "POST", path: "/coupons/validate", ...customer, limit: [20, 600], body: z.object({ code: required(40) }),
  handler: async (ctx) => {
    const cart = await Cart.findOne({ customer: ctx.user.id }).lean<any>();
    if (!cart?.items.length) throw bad("Your cart is empty.");
    const { coupon, discount } = await evaluateCoupon(ctx.body.code, await resolveLines(cart.items), ctx.user.id);
    return { code: coupon.code, discount };
  },
});

// ---------- Customers (admin) ----------
async function withStats(rows: any[]) {
  const stats = await Order.aggregate([
    { $match: { customer: { $in: rows.map((r) => r._id) }, paymentStatus: { $in: ["paid", "cod_collected", "partially_refunded", "refunded"] } } },
    { $group: { _id: "$customer", orders: { $sum: 1 }, spent: { $sum: { $subtract: ["$total", "$refundedAmount"] } } } },
  ]);
  return rows.map((r) => {
    const s = stats.find((x) => String(x._id) === String(r._id));
    return { ...r, orderCount: s?.orders ?? 0, totalSpent: s?.spent ?? 0 };
  });
}
const customerList = { search: ["name", "email", "phone"], filters: ["status"], sorts: ["createdAt", "name"], select: "-googleId -failedLogins -lockedUntil" };
route({
  method: "GET", path: "/admin/customers", ...admin("customers", "view"),
  handler: async (ctx) => {
    const result = await list(Customer, ctx.query, customerList);
    return { ...result, items: await withStats(result.items) };
  },
});
route({
  method: "GET", path: "/admin/customers/export", ...admin("customers", "export"),
  handler: async (ctx) => {
    const rows = await withStats(await Customer.find().sort({ createdAt: -1 }).limit(20000).lean<any[]>());
    await audit(ctx, "customers.export", "customer");
    return csvResponse("customers", toCsv(rows.map((r) => ({ ...r, totalSpent: (r.totalSpent / 100).toFixed(2) })), ["name", "email", "phone", "status", "orderCount", "totalSpent", "createdAt"]));
  },
});
route({
  method: "GET", path: "/admin/customers/:id", ...admin("customers", "view"),
  handler: async (ctx) => {
    const doc = await found<any>(Customer.findById(ctx.params.id).select(customerList.select).lean(), "Customer");
    const [row] = await withStats([doc]);
    return { ...row, addresses: await addresses(ctx.params.id) };
  },
});
route({ method: "GET", path: "/admin/customers/:id/orders", ...admin("customers", "view"), handler: (ctx) => list(Order, ctx.query, { base: { customer: ctx.params.id } }) });
route({
  method: "GET", path: "/admin/customers/:id/returns", ...admin("customers", "view"),
  handler: (ctx) => list(ReturnRequest, ctx.query, { base: { customer: ctx.params.id }, populate: [{ path: "order", select: "number" }] }),
});
route({
  method: "PATCH", path: "/admin/customers/:id/status", ...admin("customers", "update"), body: z.object({ status: z.enum(["active", "inactive"]) }),
  handler: async (ctx) => {
    const doc = await found<any>(Customer.findById(ctx.params.id), "Customer");
    const before = doc.status;
    doc.status = ctx.body.status;
    await doc.save();
    if (doc.status === "inactive") await Session.deleteMany({ userId: doc._id });
    await audit(ctx, "customer.status", "customer", doc._id, { status: before }, { status: doc.status });
    return { status: doc.status };
  },
});

