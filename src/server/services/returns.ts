import { MediaAsset, Order, Payment, Refund, ReturnRequest, nextSequence } from "../models";
import { tx } from "../db";
import { bad, conflict, notFound, unavailable } from "../http/errors";
import { payments as provider } from "../providers/payment";
import { alertOwner, getSettings, link, notify } from "./common";
import { checkStockAlerts, moveStock } from "./inventory";
import { moveWallet } from "./wallet";
import { onJob } from "./jobs";

const OPEN = ["requested", "approved", "pickup_scheduled", "received", "inspected"];

export async function requestReturn(
  customerId: string,
  input: { orderId: string; reason: string; items: { itemId: string; quantity: number }[]; images?: string[] },
) {
  const created = await tx(async (session) => {
    const order = await Order.findOne({ _id: input.orderId, customer: customerId }).session(session);
    if (!order) throw notFound("Order");
    if (!order.deliveredAt || !["delivered", "return_requested", "returned"].includes(order.status)) throw bad("Only delivered orders can be returned.");
    const items: { itemId: unknown; name: string; quantity: number; amount: number }[] = [];
    for (const wanted of input.items) {
      const item = order.items.id(wanted.itemId);
      if (!item) throw notFound("Order item");
      if (items.some((i) => String(i.itemId) === String(item._id))) throw bad("Each item can be listed only once.");
      if (!item.returnable) throw bad(`${item.name} is not eligible for return.`);
      if (Date.now() > order.deliveredAt.getTime() + item.returnDays * 86400000) throw bad(`The return window for ${item.name} has closed.`);
      const after = item.returnedQuantity + wanted.quantity;
      if (after > item.quantity) throw bad(`Return quantity for ${item.name} is too high.`);
      // Cumulative rounding: the parts always add up to exactly what was paid.
      const amount = Math.round((item.total * after) / item.quantity) - Math.round((item.total * item.returnedQuantity) / item.quantity);
      item.returnedQuantity = after;
      items.push({ itemId: item._id, name: item.name, quantity: wanted.quantity, amount });
    }
    if (input.images?.length) {
      const own = await MediaAsset.countDocuments({ _id: { $in: input.images }, owner: customerId }).session(session);
      if (own !== input.images.length) throw bad("Invalid image.");
    }
    order.status = "return_requested";
    order.timeline.push({ status: "return_requested", by: "customer" });
    await order.save({ session });
    const [created] = await ReturnRequest.create(
      [{
        number: `RET-${String(await nextSequence("return", session)).padStart(5, "0")}`,
        order: order._id,
        customer: customerId,
        items,
        reason: input.reason,
        images: input.images ?? [],
        refundableAmount: items.reduce((a, i) => a + i.amount, 0),
        timeline: [{ status: "requested", by: "customer" }],
      }],
      { session },
    );
    return created;
  });
  await alertOwner("return_requested", created.number, `Return ${created.number} was requested.`);
  return created;
}

async function load(id: string, allowed: string[]) {
  const request = await ReturnRequest.findById(id).populate("order", "number customerSnapshot");
  if (!request) throw notFound("Return request");
  if (!allowed.includes(request.status)) throw conflict(`This action is not possible while the return is "${request.status}".`);
  return request;
}

export async function decideReturn(id: string, approve: boolean, note: string, by: string) {
  const request = await load(id, ["requested"]);
  const order: any = request.order;
  const status = approve ? "approved" : "rejected";
  await tx(async (session) => {
    const changed = await ReturnRequest.updateOne(
      { _id: id, status: "requested" },
      { status, $push: { timeline: { status, note, by } } },
      { session },
    );
    if (!changed.modifiedCount) throw conflict("This return was already decided.");
    if (!approve) {
      const doc = await Order.findById(order._id).session(session);
      for (const line of request.items) doc!.items.id(line.itemId).returnedQuantity -= line.quantity;
      const others = await ReturnRequest.exists({ order: doc!._id, _id: { $ne: request._id }, status: { $in: OPEN } }).session(session);
      if (!others) doc!.status = "delivered";
      doc!.timeline.push({ status: "return_rejected", note, by });
      await doc!.save({ session });
    }
  });
  await notify(approve ? "return_approved" : "return_rejected", order.customerSnapshot.email, request.number, {
    number: request.number,
    message: note,
    link: link(`/returns/${request._id}`),
  });
  return ReturnRequest.findById(id);
}

export async function schedulePickup(id: string, pickup: Record<string, unknown>, by: string) {
  const request = await load(id, ["approved", "pickup_scheduled"]);
  request.pickup = pickup;
  request.status = "pickup_scheduled";
  request.timeline.push({ status: "pickup_scheduled", by });
  return request.save();
}

export async function inspectReturn(
  id: string,
  input: { received?: boolean; note: string; items?: { itemId: string; restock: boolean }[] },
  by: string,
) {
  await load(id, ["approved", "pickup_scheduled", "received"]);
  if (input.received) {
    return ReturnRequest.findByIdAndUpdate(
      id,
      { status: "received", $push: { timeline: { status: "received", note: input.note, by } } },
      { returnDocument: "after" },
    );
  }
  await tx(async (session) => {
    const request = await ReturnRequest.findOne({ _id: id, status: { $in: ["approved", "pickup_scheduled", "received"] } }).session(session);
    if (!request) throw conflict("This return was already inspected.");
    const order = await Order.findById(request.order).session(session);
    for (const line of request.items) {
      const item = order!.items.id(line.itemId);
      line.restocked = Boolean(input.items?.find((i) => i.itemId === String(line.itemId))?.restock);
      // Stock comes back only for units approved for resale after inspection.
      if (line.restocked) {
        await moveStock("restore_return", { product: item.product, variant: item.variant, quantity: line.quantity, untracked: item.untracked }, session, { order: order!._id, by });
      }
    }
    request.status = "inspected";
    request.inspection = { note: input.note, by, at: new Date() };
    request.timeline.push({ status: "inspected", note: input.note, by });
    order!.status = "returned";
    order!.timeline.push({ status: "returned", by });
    await order!.save({ session });
    await request.save({ session });
  });
  const inspected: any = await ReturnRequest.findById(id);
  const source: any = await Order.findById(inspected.order).lean();
  await checkStockAlerts(source.items);
  return inspected;
}

type Destination = "original" | "wallet";

export async function refundReturn(id: string, input: { amount: number; reference?: string; idempotencyKey: string; destination?: Destination }, by: string) {
  const duplicate = await Refund.findOne({ idempotencyKey: input.idempotencyKey });
  if (duplicate) return duplicate;
  const request = await load(id, ["inspected", "refunded"]);
  return issueRefund({ orderId: (request.order as any)._id, returnId: request._id, ...input }, by);
}

/** Reserves the amount atomically before calling the gateway, so refunds can never exceed what was paid. */
export async function issueRefund(
  input: { orderId: unknown; returnId?: unknown; amount: number; reference?: string; idempotencyKey: string; destination?: Destination },
  by: string,
) {
  const duplicate = await Refund.findOne({ idempotencyKey: input.idempotencyKey });
  if (duplicate) return duplicate;
  const order = await Order.findById(input.orderId);
  if (!order) throw notFound("Order");
  if (!["paid", "cod_collected", "partially_refunded"].includes(order.paymentStatus)) throw bad("No collected payment to refund.");
  const destination: Destination = input.destination ?? (order.paymentMethod === "wallet" ? "wallet" : "original");
  const method = destination === "wallet" ? "wallet" : order.paymentMethod === "online" ? "gateway" : "manual";
  const online = method === "gateway";
  if (method === "manual" && !input.reference) throw bad("Enter the bank or UPI transaction reference for a Cash on Delivery refund.");
  const walletEnabled = (await getSettings()).payments.walletEnabled;
  const payment = await Payment.findOne({ order: order._id, status: { $in: ["paid", "collected"] } });
  const { amount } = input;

  const refund = await tx(async (session) => {
    const reserved = await Order.findOneAndUpdate(
      { _id: order._id, $expr: { $lte: [{ $add: ["$refundedAmount", amount] }, "$total"] } },
      { $inc: { refundedAmount: amount } },
      { session },
    );
    if (!reserved) throw bad("The refund exceeds the amount paid for this order.");
    // The order update above serialises refunds of one order, so these sums are stable.
    const earlier = await Refund.find({ order: order._id, status: { $ne: "failed" } }).session(session).lean<any[]>();
    const sum = (wallet: boolean) => earlier.filter((r) => (r.method === "wallet") === wallet).reduce((a, r) => a + r.amount, 0);
    const walletShare = order.walletReversed ? 0 : order.walletAmount;
    const reversed = order.walletReversed ? order.walletAmount : 0;
    if (sum(true) + sum(false) + amount > order.total - reversed) throw bad("The refund exceeds the amount paid for this order.");
    if (method !== "wallet" && sum(false) + amount > order.total - order.walletAmount) {
      throw bad("That part was paid from the wallet. Refund it to the wallet.");
    }
    // Money that did not come from the wallet becomes store credit only if the customer agreed.
    if (method === "wallet" && sum(true) + amount > walletShare && !(order.walletRefundConsent && walletEnabled)) {
      throw bad("The customer has not agreed to receive this refund as store credit.");
    }
    if (input.returnId) {
      const ok = await ReturnRequest.findOneAndUpdate(
        { _id: input.returnId, $expr: { $lte: [{ $add: ["$refundedAmount", amount] }, "$refundableAmount"] } },
        { $inc: { refundedAmount: amount } },
        { session },
      );
      if (!ok) throw bad("The refund exceeds the refundable amount for this return.");
    }
    const [created] = await Refund.create(
      [{
        order: order._id, returnRequest: input.returnId, payment: payment?._id, amount,
        method, reference: input.reference, idempotencyKey: input.idempotencyKey, by,
        history: [{ status: "pending", by }],
      }],
      { session },
    );
    if (method === "wallet") {
      await moveWallet({ customer: order.customer, amount, type: "refund", key: `refund:${created._id}`, order: order._id, by }, session);
    }
    return created;
  });

  let confirmed = true;
  try {
    if (online) {
      const result = await provider().refund(payment!.providerPaymentId, amount, input.idempotencyKey);
      refund.reference = result.reference;
      // Only the provider's "processed" means the money has moved.
      confirmed = result.status === "processed";
      await Refund.updateOne({ _id: refund._id }, { reference: result.reference });
    }
  } catch (error: any) {
    if (error.rejected === false || error.name === "TimeoutError" || error.name === "TypeError") {
      // Keep the amount reserved. Reconciliation asks the gateway what really happened.
      await alertOwner("refund_attention", String(refund._id), `A refund for order ${order.number} has an unknown result and will be checked.`);
      throw unavailable("The payment provider did not answer. The refund will be checked automatically; do not repeat it.");
    }
    await failRefund(refund._id);
    await alertOwner("refund_attention", String(refund._id), `A refund for order ${order.number} was rejected: ${error.message}`);
    throw bad(`Refund failed: ${error.message}`);
  }
  if (!confirmed) return Refund.findById(refund._id);
  return finalizeRefund(refund._id, refund.reference, by);
}

/** Tries a failed refund again. The key is derived from it, so it is retried only once. */
export async function retryRefund(orderId: string, refundId: string, by: string) {
  const failed = await Refund.findOne({ _id: refundId, order: orderId });
  if (!failed) throw notFound("Refund");
  if (failed.status !== "failed") throw conflict("Only a failed refund can be retried.");
  return issueRefund(
    {
      orderId, returnId: failed.returnRequest, amount: failed.amount, idempotencyKey: `retry:${failed._id}`,
      destination: failed.method === "wallet" ? "wallet" : "original", reference: failed.reference || undefined,
    },
    by,
  );
}

// Enabled by the store's "automatic refund" setting for paid orders that cannot be supplied.
onJob("auto_refund", async ({ orderId }) => {
  const order = await Order.findById(orderId);
  if (!order || order.refundRequired !== "out_of_stock" || !(await getSettings()).payments.autoRefundOutOfStock) return;
  const payment = await Payment.findOne({ order: order._id, status: "paid" });
  const amount = order.total - order.walletAmount - order.refundedAmount;
  if (!payment || amount <= 0) return;
  const remote = await provider().fetchPayment(payment.providerPaymentId);
  if (remote.status !== "captured") throw new Error("The payment is not confirmed by the provider yet.");
  await issueRefund({ orderId, amount, idempotencyKey: `auto:${order._id}` }, "system");
});

/** Marks a refund successful exactly once, however many callers report it. */
export async function finalizeRefund(refundId: unknown, reference: string, by: string) {
  const refund = await Refund.findOneAndUpdate(
    { _id: refundId, status: "pending" },
    { status: "processed", reference, $push: { history: { status: "processed", note: reference, by } } },
    { returnDocument: "after" },
  );
  if (!refund) return Refund.findById(refundId);
  const order = await Order.findById(refund.order);
  order!.paymentStatus = order!.refundedAmount >= order!.total ? "refunded" : "partially_refunded";
  order!.needsAttention = "";
  order!.refundRequired = "";
  order!.timeline.push({ status: "refund_processed", note: reference, by, actor: by === "scheduler" || by === "payment_gateway" ? by : "admin" });
  await order!.save();
  if (refund.returnRequest) {
    await ReturnRequest.updateOne({ _id: refund.returnRequest }, { status: "refunded", $push: { timeline: { status: "refunded", note: reference, by } } });
  }
  if ((await getSettings()).payments.notifyCustomerOnRefund) await notify("refund_completed", order!.customerSnapshot.email, String(refund._id), { number: order!.number, link: link(`/orders/${order!._id}`) });
  return refund;
}

/** Returns the reserved amount once and frees the idempotency key for a new attempt. */
export async function failRefund(refundId: unknown) {
  await tx(async (session) => {
    const refund = await Refund.findOneAndUpdate(
      { _id: refundId, status: { $ne: "failed" }, method: { $ne: "wallet" } },
      { status: "failed", $push: { history: { status: "failed", by: "payment_gateway" } } },
      { session },
    );
    if (!refund) return;
    await Refund.updateOne({ _id: refund._id }, { idempotencyKey: `${refund.idempotencyKey}:failed:${refund._id}` }, { session });
    const order = await Order.findByIdAndUpdate(refund.order, { $inc: { refundedAmount: -refund.amount } }, { session, returnDocument: "after" });
    if (order && ["refunded", "partially_refunded"].includes(order.paymentStatus)) {
      const collected = order.paymentMethod === "cod" ? "cod_collected" : "paid";
      order.paymentStatus = order.refundedAmount > 0 ? "partially_refunded" : collected;
      order.needsAttention = "The payment provider reported a failed refund.";
      await order.save({ session });
    }
    if (refund.returnRequest) await ReturnRequest.updateOne({ _id: refund.returnRequest }, { $inc: { refundedAmount: -refund.amount } }, { session });
  });
}
