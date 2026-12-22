import type { ClientSession } from "mongoose";
import { Customer, WalletAccount, WalletTopup, WalletTransaction } from "../models";
import { tx } from "../db";
import { bad, conflict, notFound, unavailable } from "../http/errors";
import { log } from "../log";
import { payments as provider } from "../providers/payment";
import { alertOwner, getSettings } from "./common";

export type Movement = {
  customer: unknown;
  amount: number; // positive credits the wallet, negative debits it
  type: "topup" | "refund" | "payment" | "payment_reversal" | "admin_credit" | "admin_debit";
  key: string; // the same key never moves money twice
  order?: unknown;
  reference?: string;
  reason?: string;
  by?: string;
};

/**
 * The only way a balance changes: the balance update and its ledger entry are
 * written in one transaction, and a balance can never go below zero.
 */
export async function moveWallet(m: Movement, session: ClientSession) {
  if (!Number.isInteger(m.amount) || m.amount === 0) throw bad("Invalid wallet amount.");
  const existing = await WalletTransaction.findOne({ idempotencyKey: m.key }).session(session);
  if (existing) {
    if (String(existing.customer) !== String(m.customer) || existing.amount !== m.amount) throw conflict("This request key was already used.");
    return existing;
  }
  const account = await WalletAccount.findOneAndUpdate(
    { customer: m.customer, ...(m.amount < 0 && { balance: { $gte: -m.amount } }) },
    { $inc: { balance: m.amount } },
    { session, upsert: m.amount > 0, returnDocument: "after" },
  );
  if (!account) throw bad("Insufficient wallet balance.");
  const { key, ...entry } = m;
  const [created] = await WalletTransaction.create([{ ...entry, balanceAfter: account.balance, idempotencyKey: key }], { session });
  return created;
}

export const walletBalance = async (customer: unknown): Promise<number> =>
  (await WalletAccount.findOne({ customer }).lean<any>())?.balance ?? 0;

export async function walletSummary(customer: string) {
  const { payments } = await getSettings();
  return {
    balance: await walletBalance(customer),
    enabled: payments.walletEnabled,
    topupEnabled: payments.walletEnabled && payments.walletTopupEnabled && provider().configured(),
    topupMin: payments.walletTopupMin,
    topupMax: payments.walletTopupMax,
  };
}

export async function startTopup(customer: string, amount: number) {
  const { payments, general } = await getSettings();
  if (!payments.walletEnabled || !payments.walletTopupEnabled) throw unavailable("Wallet top-up is not available.");
  if (amount < payments.walletTopupMin || amount > payments.walletTopupMax) {
    throw bad("The amount is outside the allowed top-up range.", { min: payments.walletTopupMin, max: payments.walletTopupMax });
  }
  await Customer.exists({ _id: customer, status: "active" });
  const { providerOrderId } = await provider().createOrder(amount, general.currency, `topup-${Date.now()}`);
  const topup = await WalletTopup.create({ customer, providerOrderId, amount, currency: general.currency });
  return { topupId: String(topup._id), providerOrderId, amount, currency: general.currency, publicKey: provider().publicKey() };
}

/** Credits a top-up once. Callers must already have confirmed the capture with the provider. */
export async function creditTopup(topupId: unknown, providerPaymentId: string) {
  return tx(async (session) => {
    const topup = await WalletTopup.findById(topupId).session(session);
    if (!topup) throw notFound("Top-up");
    if (topup.status === "credited") return topup;
    await moveWallet(
      { customer: topup.customer, amount: topup.amount, type: "topup", key: `topup:${providerPaymentId}`, reference: providerPaymentId, by: "payment_gateway" },
      session,
    );
    topup.status = "credited";
    topup.providerPaymentId = providerPaymentId;
    await topup.save({ session });
    return topup;
  });
}

export async function verifyTopup(customer: string, input: { topupId: string; providerPaymentId: string; signature: string }) {
  const topup = await WalletTopup.findOne({ _id: input.topupId, customer });
  if (!topup) throw notFound("Top-up");
  if (topup.status !== "credited") {
    if (!provider().verifySignature(topup.providerOrderId, input.providerPaymentId, input.signature)) throw bad("Payment signature verification failed.");
    const remote = await provider().fetchPayment(input.providerPaymentId);
    if (remote.orderId !== topup.providerOrderId || remote.amount !== topup.amount || remote.currency !== topup.currency) {
      throw bad("Payment details do not match this top-up.");
    }
    if (remote.status !== "captured") return { status: "pending", balance: await walletBalance(customer) };
    await creditTopup(topup._id, input.providerPaymentId);
  }
  return { status: "credited", balance: await walletBalance(customer) };
}

/** Recovers missed top-ups and checks every balance against the ledger. */
export async function reconcileWallets() {
  let recovered = 0;
  if (provider().configured()) {
    const open = await WalletTopup.find({ status: "created", createdAt: { $gt: new Date(Date.now() - 3 * 86400000) } }).limit(100);
    for (const topup of open) {
      try {
        const paid = (await provider().fetchOrderPayments(topup.providerOrderId)).find(
          (p) => p.status === "captured" && p.amount === topup.amount && p.currency === topup.currency,
        );
        if (paid) {
          await creditTopup(topup._id, paid.id);
          recovered++;
        }
      } catch (error: any) {
        log("error", "topup_reconcile_failed", { topup: String(topup._id), message: error?.message });
      }
    }
  }
  const sums = await WalletTransaction.aggregate([{ $group: { _id: "$customer", total: { $sum: "$amount" } } }]);
  const expected = new Map(sums.map((s) => [String(s._id), s.total as number]));
  for (const account of await WalletAccount.find().lean<any[]>()) {
    if (account.balance !== (expected.get(String(account.customer)) ?? 0)) {
      log("error", "wallet_ledger_mismatch", { customer: String(account.customer) });
      await alertOwner("reconciliation_failed", `wallet:${account.customer}`, `Wallet balance does not match its ledger for customer ${account.customer}.`);
    }
  }
  return recovered;
}
