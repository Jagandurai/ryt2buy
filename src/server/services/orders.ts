import type { ClientSession } from "mongoose";
import { Address, Cart, Coupon, CouponUsage, Customer, Order, Payment, Product, ProductVariant, Shipment, nextSequence } from "../models";
import { tx } from "../db";
import { bad, conflict, notFound } from "../http/errors";
import { ORDER_TRANSITIONS, type OrderStatus } from "@/shared/constants";
import { payments as provider } from "../providers/payment";
import { alertOwner, getSettings, link, notify } from "./common";
import { env } from "../env";
import { moveWallet, walletBalance } from "./wallet";
import { enqueue } from "./jobs";
import { log } from "../log";
import { withLock } from "../redis";
import { quote } from "./pricing";
import { checkStockAlerts, moveStock, releaseExpiredReservations } from "./inventory";

const today = () => new Date().toISOString().slice(0, 10).replace(/-/g, "");
const mail = (order: any) => ({ number: order.number, link: link(`/orders/${order._id}`) });

async function redeemCoupon(coupon: any, customer: string, order: unknown, discount: number, session: ClientSession) {
  // Writing the coupon first serialises concurrent redemptions of the same coupon.
  const updated = await Coupon.findOneAndUpdate(
    { _id: coupon._id, status: "active", $or: [{ usageLimit: 0 }, { $expr: { $lt: ["$usedCount", "$usageLimit"] } }] },
    { $inc: { usedCount: 1 } },
    { session, returnDocument: "after" },
  );
  if (!updated) throw bad("This coupon has reached its usage limit.");
  if (coupon.perCustomerLimit) {
    const used = await CouponUsage.countDocuments({ coupon: coupon._id, customer, status: "used" }).session(session);
    if (used >= coupon.perCustomerLimit) throw bad("You have already used this coupon.");
  }
  await CouponUsage.create([{ coupon: coupon._id, customer, order, discount }], { session });
}

export async function releaseCoupon(order: any, session: ClientSession) {
  const usage = await CouponUsage.findOneAndUpdate({ order: order._id, status: "used" }, { status: "released" }, { session });
  if (usage) await Coupon.updateOne({ _id: usage.coupon }, { $inc: { usedCount: -1 } }, { session });
}

async function returnWalletShare(order: any, session: ClientSession) {
  if (!order.walletAmount || order.walletReversed) return;
  await moveWallet(
    { customer: order.customer, amount: order.walletAmount, type: "payment_reversal", key: `reversal:${order._id}:${order.timeline.length}`, order: order._id, by: "system" },
    session,
  );
  order.walletReversed = true;
}

export async function createOrder(
  customerId: string,
  input: { addressId: string; paymentMethod: "online" | "cod" | "wallet"; couponCode?: string; idempotencyKey: string; useWallet?: boolean },
) {
  const existing = await Order.findOne({ customer: customerId, idempotencyKey: input.idempotencyKey });
  if (existing) return existing;
  await releaseExpiredReservations();

  const [cart, address, customer, settings] = await Promise.all([
    Cart.findOne({ customer: customerId }).lean<any>(),
    Address.findOne({ _id: input.addressId, customer: customerId }).lean<any>(),
    Customer.findById(customerId).lean<any>(),
    getSettings(),
  ]);
  if (!address) throw notFound("Address");
  if (!settings.maintenance.storeOpen || settings.maintenance.enabled) throw bad("The store is not accepting orders right now.");
  const couponCode = input.couponCode ?? cart?.couponCode;
  const useWallet = input.useWallet || input.paymentMethod === "wallet";
  if (useWallet && input.paymentMethod === "cod") throw bad("Wallet balance cannot be combined with Cash on Delivery.");
  // The gateway is only needed when the wallet does not cover the whole amount.
  const q = await quote(cart?.items ?? [], {
    couponCode, pincode: address.pincode, customerId, paymentMethod: input.paymentMethod === "wallet" ? undefined : input.paymentMethod,
  });
  const walletAmount = useWallet ? Math.min(await walletBalance(customerId), q.total) : 0;
  const fullyByWallet = useWallet && walletAmount === q.total;
  if (input.paymentMethod === "wallet" && !fullyByWallet) throw bad("Insufficient wallet balance.");
  const method = fullyByWallet ? "wallet" : input.paymentMethod;
  if (method === "online" && !q.paymentMethods.online) throw bad("Online payment is currently unavailable.");
  const cod = method === "cod";
  const confirmed = cod || fullyByWallet; // nothing left to pay, so the hold does not expire

  let order: any;
  try {
    order = await tx(async (session) => {
      const sequence = String(await nextSequence("order", session)).padStart(5, "0");
      const [created] = await Order.create(
        [{
          number: `ORD-${today()}-${sequence}`,
          customer: customerId,
          customerSnapshot: { name: customer.name, email: customer.email, phone: customer.phone || address.phone },
          items: q.lines.map(({ problem: _p, available: _a, category: _c, codEnabled: _e, ...item }) => item),
          address: {
            name: address.name, phone: address.phone, line1: address.line1, line2: address.line2,
            city: address.city, state: address.state, pincode: address.pincode, country: address.country,
          },
          subtotal: q.subtotal,
          discount: q.discount,
          tax: q.tax,
          pricesIncludeTax: q.pricesIncludeTax,
          shippingCharge: q.shippingCharge,
          codCharge: q.codCharge,
          total: q.total,
          currency: q.currency,
          coupon: q.coupon ? { code: q.coupon.code, type: q.coupon.type, value: q.coupon.value, discount: q.discount } : null,
          paymentMethod: method,
          paymentStatus: cod ? "cod_pending" : fullyByWallet ? "paid" : "pending",
          stockState: "reserved", // physical stock leaves only at shipment
          walletAmount,
          reservedAt: new Date(),
          reservationExpiresAt: confirmed ? undefined : new Date(Date.now() + settings.payments.reservationMinutes * 60000),
          idempotencyKey: input.idempotencyKey,
          timeline: [{ status: "placed", by: "customer" }],
        }],
        { session },
      );
      for (const item of created.items) await moveStock("reserve", item, session, { order: created._id });
      await created.save({ session }); // keeps the untracked flags set while reserving
      if (q.coupon) await redeemCoupon(q.coupon, customerId, created._id, q.discount, session);
      if (walletAmount) {
        await moveWallet({ customer: customerId, amount: -walletAmount, type: "payment", key: `order:${created._id}`, order: created._id, by: "customer" }, session);
      }
      if (confirmed) await Cart.updateOne({ customer: customerId }, { items: [], couponCode: "" }, { session });
      return created;
    });
  } catch (error: any) {
    if (error?.code === 11000) {
      const duplicate = await Order.findOne({ customer: customerId, idempotencyKey: input.idempotencyKey });
      if (duplicate) return duplicate;
    }
    throw error;
  }
  await notify("order_placed", order.customerSnapshot.email, order.number, mail(order));
  await alertOwner(cod ? "cod_order" : "new_order", order.number, `Order ${order.number} was placed.`);
  await checkStockAlerts(order.items);
  return order;
}

/** The single place where an online payment becomes "paid". Safe to call repeatedly. */
export async function markPaid(paymentId: unknown, providerPaymentId: string, by = "system") {
  const result = await tx(async (session) => {
    const payment = await Payment.findOneAndUpdate(
      { _id: paymentId, status: { $ne: "paid" } },
      { status: "paid", providerPaymentId, paidAt: new Date(), failureReason: null },
      { session, returnDocument: "after" },
    );
    if (!payment) return null;
    const order = await Order.findById(payment.order).session(session);
    if (!order) throw notFound("Order");
    if (order.paymentStatus === "paid") {
      order.needsAttention = "A second successful payment was received. Refund the duplicate in the payment dashboard.";
    } else {
      order.paymentStatus = "paid";
      order.timeline.push({ status: "payment_verified", by, actor: by });
      // A late payment revives an order that was only cancelled for being unpaid.
      if (order.expired && order.status === "cancelled") {
        order.status = "placed";
        order.cancellationReason = undefined;
        order.expired = false;
        order.timeline.push({ status: "reinstated", note: "Payment arrived after expiry", by: "system", actor: "system" });
        const usage = await CouponUsage.findOneAndUpdate({ order: order._id, status: "released" }, { status: "used" }, { session });
        if (usage) await Coupon.updateOne({ _id: usage.coupon }, { $inc: { usedCount: 1 } }, { session });
      }
      if (order.status === "cancelled") {
        order.needsAttention = "Payment arrived after cancellation. Refund required.";
      } else if (order.stockState === "reserved") {
        order.reservationExpiresAt = undefined; // paid: held until shipped or cancelled
      } else if (order.stockState === "released") {
        const short: string[] = [];
        // A wallet share that was returned must be taken again, or the order cannot proceed.
        const walletShort = order.walletReversed && (await walletBalance(order.customer)) < order.walletAmount;
        for (const item of order.items) {
          const model = item.variant ? ProductVariant : Product;
          const stock = await model.findById(item.variant ?? item.product).session(session);
          const tracked = (await Product.findById(item.product).select("trackInventory").session(session))?.trackInventory !== false;
          if (!stock || (tracked && stock.stock - stock.reserved < item.quantity)) short.push(item.name);
        }
        if (short.length || walletShort) {
          order.status = "cancelled"; // blocks fulfilment
          order.cancellationReason = short.length ? "Out of stock when payment arrived" : "Wallet balance no longer available";
          order.needsAttention = short.length
            ? `Paid after the reservation expired and stock ran out: ${short.join(", ")}. Refund required.`
            : "Payment arrived but the wallet share is no longer available. Refund required.";
          order.refundRequired = "out_of_stock";
          order.timeline.push({ status: "cancelled", note: order.cancellationReason, by: "system", actor: "system" });
          await releaseCoupon(order, session);
          await returnWalletShare(order, session);
        } else {
          for (const item of order.items) await moveStock("reserve", item, session, { order: order._id });
          order.stockState = "reserved";
          order.reservationExpiresAt = undefined;
          if (order.walletReversed) {
            await moveWallet({ customer: order.customer, amount: -order.walletAmount, type: "payment", key: `order-again:${order._id}`, order: order._id, by: "system" }, session);
            order.walletReversed = false;
          }
        }
      }
      await Cart.updateOne({ customer: order.customer }, { items: [], couponCode: "" }, { session });
    }
    await order.save({ session });
    return order;
  });
  if (result) {
    await notify("payment_success", result.customerSnapshot.email, result.number, mail(result));
    await alertOwner("payment_success", result.number, `Payment received for order ${result.number}.`);
    if (result.needsAttention) await alertOwner("refund_attention", result.number, `Order ${result.number}: ${result.needsAttention}`);
    if (result.refundRequired === "out_of_stock") {
      await notify("order_unavailable", result.customerSnapshot.email, result.number, mail(result));
      if ((await getSettings()).payments.autoRefundOutOfStock) await enqueue("auto_refund", { orderId: String(result._id) }, `auto_refund:${result._id}`);
    }
  }
  return result;
}

export async function markFailed(paymentId: unknown, reason: string) {
  const payment = await Payment.findOneAndUpdate({ _id: paymentId, status: "created" }, { status: "failed", failureReason: reason });
  if (!payment) return;
  const order = await Order.findOneAndUpdate({ _id: payment.order, paymentStatus: "pending" }, { paymentStatus: "failed" }, { returnDocument: "after" });
  if (order) await notify("payment_failed", order.customerSnapshot.email, String(payment._id), mail(order));
}

/** Creates (or reuses) a gateway order. Retrying never creates a second store order. */
export async function startPayment(orderId: string, customerId: string) {
  // One gateway order per store order, even with simultaneous requests.
  const result = await withLock(`payment:${orderId}`, 60, () => createPayment(orderId, customerId));
  if (!result.ran) throw conflict("A payment is already being started for this order. Try again in a moment.");
  return result.value;
}

async function createPayment(orderId: string, customerId: string) {
  const order = await Order.findOne({ _id: orderId, customer: customerId });
  if (!order) throw notFound("Order");
  if (order.paymentMethod !== "online") throw bad("This is a Cash on Delivery order.");
  if (order.status === "cancelled") throw bad("This order was cancelled.");
  if (!["pending", "failed"].includes(order.paymentStatus)) throw conflict("This order is already paid.");

  if (order.stockState === "released" || (order.reservationExpiresAt && order.reservationExpiresAt < new Date())) {
    await releaseExpiredReservations();
    const settings = await getSettings();
    await tx(async (session) => {
      const fresh = await Order.findById(order._id).session(session);
      if (fresh!.stockState !== "released") return;
      for (const item of fresh!.items) await moveStock("reserve", item, session, { order: fresh!._id });
      fresh!.stockState = "reserved";
      fresh!.reservedAt = new Date();
      fresh!.reservationExpiresAt = new Date(Date.now() + settings.payments.reservationMinutes * 60000);
      await fresh!.save({ session });
    });
  }

  let payment = await Payment.findOne({ order: order._id, status: "created" });
  if (!payment) {
    const due = order.total - order.walletAmount;
    const { providerOrderId } = await provider().createOrder(due, order.currency, order.number);
    payment = await Payment.create({ order: order._id, provider: provider().name, providerOrderId, amount: due, currency: order.currency, method: "online" });
    await Order.updateOne({ _id: order._id }, { paymentStatus: "pending" });
  }
  return {
    paymentId: String(payment!._id),
    provider: payment!.provider,
    providerOrderId: payment!.providerOrderId,
    publicKey: provider().publicKey(),
    amount: payment!.amount,
    currency: payment!.currency,
  };
}

/** Confirms a payment with the gateway itself, checking signature, order, amount and currency. */
export async function verifyPayment(customerId: string, input: { paymentId: string; providerPaymentId: string; signature: string }) {
  const payment = await Payment.findById(input.paymentId);
  const order = payment && (await Order.findOne({ _id: payment.order, customer: customerId }));
  if (!payment || !order) throw notFound("Payment");
  if (payment.status === "paid") return { status: "paid" };
  if (!provider().verifySignature(payment.providerOrderId, input.providerPaymentId, input.signature)) throw bad("Payment signature verification failed.");
  const remote = await provider().fetchPayment(input.providerPaymentId);
  if (remote.orderId !== payment.providerOrderId || remote.amount !== payment.amount || remote.currency !== payment.currency) {
    throw bad("Payment details do not match this order.");
  }
  if (remote.status !== "captured") return { status: "pending" };
  await markPaid(payment._id, input.providerPaymentId);
  return { status: "paid" };
}

export async function reconcilePayment(orderId: string, by = "scheduler") {
  const attempts = await Payment.find({ order: orderId, method: "online", status: { $ne: "paid" } });
  for (const payment of attempts) {
    const found = (await provider().fetchOrderPayments(payment.providerOrderId)).find(
      (p) => p.status === "captured" && p.amount === payment.amount && p.currency === payment.currency,
    );
    if (found) await markPaid(payment._id, found.id, by);
  }
  return Payment.find({ order: orderId }).sort({ createdAt: -1 }).lean();
}

async function assignInvoice(order: any, session: ClientSession) {
  if (order.invoice?.number) return;
  const { tax } = await getSettings();
  const n = (await nextSequence("invoice", session)) + tax.invoiceStart - 1;
  order.invoice = { number: `${tax.invoicePrefix}${String(n).padStart(5, "0")}`, issuedAt: new Date() };
}

export async function cancelOrder(orderId: string, reason: string, by: string, customerId?: string, expired = false) {
  const order = await tx(async (session) => {
    const doc = await Order.findOne({ _id: orderId, ...(customerId && { customer: customerId }) }).session(session);
    if (!doc) throw notFound("Order");
    const allowed = customerId
      ? ["placed", "accepted", "confirmed"]
      : Object.keys(ORDER_TRANSITIONS).filter((s) => ORDER_TRANSITIONS[s as OrderStatus].includes("cancelled"));
    if (!allowed.includes(doc.status)) throw conflict("This order can no longer be cancelled.");
    if (expired && !["pending", "failed"].includes(doc.paymentStatus)) throw conflict("This order is already paid.");
    if (doc.stockState === "reserved") for (const i of doc.items) await moveStock("release", i, session, { order: doc._id });
    if (doc.stockState === "committed") for (const i of doc.items) await moveStock("restore_cancel", i, session, { order: doc._id });
    doc.stockState = "released";
    doc.reservationReleaseReason = expired ? "expired" : "cancelled";
    doc.expired = expired;
    doc.status = "cancelled";
    doc.cancellationReason = reason;
    if (doc.paymentStatus === "paid") doc.needsAttention = "Cancelled after payment. Refund required.";
    // Nothing else was paid, so the wallet share goes straight back.
    if (["pending", "failed"].includes(doc.paymentStatus)) await returnWalletShare(doc, session);
    doc.timeline.push({ status: "cancelled", note: reason, by, actor: expired ? "scheduler" : customerId ? "customer" : "admin" });
    await releaseCoupon(doc, session);
    await doc.save({ session });
    return doc;
  });
  await checkStockAlerts(order.items);
  await notify("order_cancelled", order.customerSnapshot.email, order.number, mail(order));
  return order;
}

/** Cancels online orders that stayed unpaid, after asking the gateway one last time. */
export async function expireUnpaidOrders(limit = 100) {
  const cutoff = new Date(Date.now() - env().UNPAID_ORDER_TTL_MINUTES * 60000);
  const due = await Order.find({
    paymentMethod: "online", paymentStatus: { $in: ["pending", "failed"] }, status: "placed",
    createdAt: { $lt: cutoff }, $or: [{ reservationExpiresAt: null }, { reservationExpiresAt: { $lt: new Date() } }],
  }).select("_id").limit(limit).lean<any[]>();
  let expired = 0;
  for (const { _id } of due) {
    try {
      if (provider().configured()) await reconcilePayment(String(_id));
      await cancelOrder(String(_id), "Payment was not completed in time", "system", undefined, true);
      expired++;
    } catch (error: any) {
      log("error", "expire_order_failed", { order: String(_id), message: error?.message });
    }
  }
  return expired;
}

export async function setStatus(orderId: string, status: OrderStatus, by: string, note = "") {
  if (status === "cancelled") return cancelOrder(orderId, note || "Cancelled by store", by);
  const order = await tx(async (session) => {
    const doc = await Order.findById(orderId).session(session);
    if (!doc) throw notFound("Order");
    if (!ORDER_TRANSITIONS[doc.status as OrderStatus].includes(status)) throw conflict(`An order cannot move from "${doc.status}" to "${status}".`);
    if (doc.paymentMethod !== "cod" && !["paid", "partially_refunded"].includes(doc.paymentStatus)) {
      throw conflict("Online payment has not been verified for this order.");
    }
    if (status === "shipped" && !(await Shipment.exists({ order: doc._id }).session(session))) {
      throw conflict("Add courier and tracking details before marking as shipped.");
    }
    // Dispatch is the moment units leave the warehouse.
    if (status === "shipped" && doc.stockState === "reserved") {
      for (const item of doc.items) await moveStock("sale_reserved", item, session, { order: doc._id });
      doc.stockState = "committed";
    }
    doc.status = status;
    if (status === "delivered") doc.deliveredAt = new Date();
    if (status === "confirmed" || status === "delivered") await assignInvoice(doc, session);
    doc.timeline.push({ status, note, by, actor: "admin" });
    await doc.save({ session });
    if (["shipped", "in_transit", "delivered"].includes(status)) {
      await Shipment.updateOne({ order: doc._id }, { status, $push: { history: { status, note, by } } }, { session });
    }
    return doc;
  });
  const event = status === "accepted" ? "order_accepted" : status === "shipped" ? "order_shipped" : status === "delivered" ? "order_delivered" : null;
  if (event) await notify(event, order.customerSnapshot.email, order.number, mail(order));
  return order;
}

export async function collectCod(orderId: string, by: string, reference: string) {
  return tx(async (session) => {
    const order = await Order.findOneAndUpdate(
      { _id: orderId, paymentMethod: "cod", paymentStatus: "cod_pending", status: { $in: ["in_transit", "delivered"] } },
      { paymentStatus: "cod_collected", $push: { timeline: { status: "cod_collected", note: reference, by } } },
      { session, returnDocument: "after" },
    );
    if (!order) throw conflict("Cash can be recorded once, after the order is in transit or delivered.");
    await Payment.create(
      [{ order: order._id, provider: "cod", amount: order.total, currency: order.currency, method: "cod", status: "collected", paidAt: new Date() }],
      { session },
    );
    return order;
  });
}
