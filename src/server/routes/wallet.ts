import { z } from "zod";
import { route } from "../http/router";
import { list } from "../http/query";
import { Customer, Order, Product, WalletTransaction } from "../models";
import { conflict } from "../http/errors";
import { tx } from "../db";
import { audit, getSettings } from "../services/common";
import { moveWallet, startTopup, verifyTopup, walletBalance, walletSummary } from "../services/wallet";
import { found, id, money, required } from "./shared";

const customer = { auth: "customer" as const };
const admin = (permission: string) => ({ auth: "admin" as const, permission });
const history = "-idempotencyKey -by";

route({ method: "GET", path: "/wallet", ...customer, handler: (ctx) => walletSummary(ctx.user.id) });
route({
  method: "GET", path: "/wallet/transactions", ...customer,
  handler: (ctx) => list(WalletTransaction, ctx.query, { base: { customer: ctx.user.id }, filters: ["type"], select: history }),
});
route({
  method: "POST", path: "/wallet/topup", ...customer, status: 201, limit: [10, 3600], body: z.object({ amount: money.positive() }),
  handler: (ctx) => startTopup(ctx.user.id, ctx.body.amount),
});
route({
  method: "POST", path: "/wallet/topup/verify", ...customer, limit: [30, 600],
  body: z.object({ topupId: id, providerPaymentId: required(100), signature: required(200) }),
  handler: (ctx) => verifyTopup(ctx.user.id, ctx.body),
});

// The customer's choice to receive refunds of card or bank money as store credit.
route({
  method: "POST", path: "/orders/:id/refund-preference", ...customer, body: z.object({ toWallet: z.boolean() }),
  handler: async (ctx) => {
    if (ctx.body.toWallet && !(await getSettings()).payments.walletEnabled) throw conflict("Store credit is not available.");
    await found(
      Order.findOneAndUpdate({ _id: ctx.params.id, customer: ctx.user.id }, {
        walletRefundConsent: ctx.body.toWallet,
        $push: { timeline: { status: ctx.body.toWallet ? "wallet_refund_accepted" : "wallet_refund_declined", by: "customer", actor: "customer" } },
      }),
      "Order",
    );
    return { toWallet: ctx.body.toWallet };
  },
});

route({
  method: "GET", path: "/admin/customers/:id/wallet", ...admin("customers:view"),
  handler: async (ctx) => {
    await found(Customer.exists({ _id: ctx.params.id }), "Customer");
    return {
      balance: await walletBalance(ctx.params.id),
      ...(await list(WalletTransaction, ctx.query, { base: { customer: ctx.params.id }, filters: ["type"], populate: [{ path: "order", select: "number" }] })),
    };
  },
});
route({
  method: "POST", path: "/admin/customers/:id/wallet/adjust", ...admin("customers:approve"), sensitive: true,
  body: z.object({
    amount: z.number().int().min(-100_000_000).max(100_000_000).refine((n) => n !== 0, "Cannot be zero"),
    reason: required(300),
    idempotencyKey: z.string().min(8).max(80),
  }),
  handler: async (ctx) => {
    await found(Customer.exists({ _id: ctx.params.id }), "Customer");
    const { amount, reason, idempotencyKey } = ctx.body;
    // Debits settle existing balances, so only new credit depends on the feature being on.
    if (amount > 0 && !(await getSettings()).payments.walletEnabled) throw conflict("Turn the wallet on before adding credit.");
    const before = await walletBalance(ctx.params.id);
    const entry = await tx((session) =>
      moveWallet({ customer: ctx.params.id, amount, reason, key: `admin:${idempotencyKey}`, type: amount > 0 ? "admin_credit" : "admin_debit", by: ctx.user.name }, session),
    );
    await audit(ctx, "wallet.adjust", "customer", ctx.params.id, { balance: before }, { balance: entry.balanceAfter, amount, reason });
    return entry;
  },
});

route({
  method: "GET", path: "/admin/products/:id/reservations", ...admin("products:view"),
  handler: async (ctx) => {
    await found(Product.exists({ _id: ctx.params.id }), "Product");
    const orders = await Order.find({ stockState: "reserved", "items.product": ctx.params.id }).sort({ createdAt: -1 }).limit(100).lean<any[]>();
    return orders.flatMap((o) =>
      o.items
        .filter((i: any) => String(i.product) === ctx.params.id)
        .map((i: any) => ({
          order: o._id, number: o.number, variant: i.variant, variantLabel: i.variantLabel, quantity: i.quantity,
          status: o.reservationExpiresAt < new Date() ? "expired_pending_release" : "active",
          reservedAt: o.reservedAt ?? o.createdAt, expiresAt: o.reservationExpiresAt,
        })),
    );
  },
});
