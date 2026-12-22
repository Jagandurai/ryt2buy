import { Order, Payment, Refund, WalletTopup, WebhookEvent } from "../models";
import { creditTopup } from "./wallet";
import { env } from "../env";
import { log } from "../log";
import { bad } from "../http/errors";
import { payments as provider, type WebhookResult } from "../providers/payment";
import { markFailed, markPaid, reconcilePayment } from "./orders";
import { failRefund, finalizeRefund } from "./returns";
import { alertOwner } from "./common";


/** Saves a signature-verified event before acting on it, so nothing is lost if processing fails. */
export async function receiveWebhook(event: WebhookResult) {
  const key = { provider: provider().name, eventId: event.eventId };
  if (await WebhookEvent.exists({ ...key, status: "processed" })) return { duplicate: true };
  const { eventId: _id, ...fields } = event;
  const record = await WebhookEvent.findOneAndUpdate(key, { $setOnInsert: fields }, { upsert: true, returnDocument: "after" });
  await processWebhook(record!._id);
  return { processed: true };
}

/** Idempotent: the same event, or an older one arriving late, changes nothing. */
export async function processWebhook(recordId: unknown) {
  const event = await WebhookEvent.findById(recordId);
  if (!event || event.status === "processed") return;
  try {
    if (event.type === "paid" || event.type === "failed") {
      const payment = await Payment.findOne({ providerOrderId: event.providerOrderId });
      const topup = payment ? null : await WalletTopup.findOne({ providerOrderId: event.providerOrderId });
      if (topup && event.type === "paid") {
        if (event.amount !== topup.amount || event.currency !== topup.currency) throw bad("Amount or currency mismatch.");
        await creditTopup(topup._id, event.providerPaymentId!);
      }
      if (payment) {
        if (event.type === "failed") await markFailed(payment._id, "Declined by the payment provider");
        else if (event.amount !== payment.amount || event.currency !== payment.currency) throw bad("Amount or currency mismatch.");
        else await markPaid(payment._id, event.providerPaymentId!, "payment_gateway");
      }
    } else if (event.type === "refund_processed" || event.type === "refund_failed") {
      const refund = await Refund.findOne({ reference: event.providerRefundId, method: "gateway" });
      if (refund && event.type === "refund_processed") await finalizeRefund(refund._id, refund.reference, "payment_gateway");
      else if (refund) {
        await failRefund(refund._id);
        await alertOwner("refund_attention", String(refund._id), "The payment provider reported a failed refund.");
      }
    }
    event.status = "processed";
    event.processedAt = new Date();
    event.error = undefined;
    await event.save();
  } catch (error: any) {
    event.status = "failed";
    event.attempts += 1;
    event.error = String(error.message).slice(0, 500);
    await event.save();
    throw error;
  }
}

export async function retryWebhooks(limit = 50) {
  const due = await WebhookEvent.find({ status: { $ne: "processed" }, attempts: { $lt: env().JOB_MAX_RETRIES }, type: { $ne: "ignored" } })
    .limit(limit).select("_id").lean<any[]>();
  let done = 0;
  for (const { _id } of due) {
    try {
      await processWebhook(_id);
      done++;
    } catch (error: any) {
      log("error", "webhook_retry_failed", { event: String(_id), message: error?.message });
    }
  }
  return done;
}

/** Resolves refunds whose gateway result was never recorded locally. */
async function reconcileRefunds() {
  const stuck = await Refund.find({ status: "pending", method: "gateway", createdAt: { $lt: new Date(Date.now() - 5 * 60000) } }).limit(50);
  let fixed = 0;
  for (const refund of stuck) {
    const payment = await Payment.findById(refund.payment);
    if (!payment) continue;
    const remote = (await provider().fetchRefunds(payment.providerPaymentId)).find((r) => r.receipt === refund.idempotencyKey || r.id === refund.reference);
    if (!remote) await alertOwner("refund_attention", String(refund._id), "A pending refund was not found at the payment provider. Check the payment dashboard.");
    else if (remote.status === "failed") {
      await failRefund(refund._id);
      fixed++;
    } else if (remote.status === "processed") {
      await finalizeRefund(refund._id, remote.id, "scheduler");
      fixed++;
    } // otherwise the provider is still working on it
  }
  return fixed;
}

/** Asks the gateway about recent unpaid orders and unresolved refunds. */
export async function reconcileAll(limit = 100) {
  if (!env().PAYMENT_RECONCILIATION_ENABLED || !provider().configured()) return 0;
  const orders = await Order.find({
    paymentMethod: "online", paymentStatus: { $in: ["pending", "failed"] }, createdAt: { $gt: new Date(Date.now() - 3 * 86400000) },
  }).sort({ updatedAt: 1 }).limit(limit).select("_id number").lean<any[]>();
  let checked = 0;
  for (const order of orders) {
    try {
      await reconcilePayment(String(order._id));
      checked++;
    } catch (error: any) {
      log("error", "reconcile_failed", { order: order.number, message: error?.message });
      await alertOwner("reconciliation_failed", `${order.number}:${new Date().toISOString().slice(0, 10)}`, `Could not check payment for order ${order.number}.`);
    }
  }
  return checked + (await reconcileRefunds());
}

