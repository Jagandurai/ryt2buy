import { z } from "zod";
import mongoose from "mongoose";
import { route } from "../http/router";
import { list } from "../http/query";
import { Admin, BackgroundJob, Order, Payment, ScheduledRun, Session, WebhookEvent } from "../models";
import { bad, notFound } from "../http/errors";
import { verifyPassword } from "../auth/crypto";
import { env } from "../env";
import { redis } from "../redis";
import { payments as provider } from "../providers/payment";
import { audit } from "../services/common";
import { runJob } from "../services/jobs";
import { retryWebhooks } from "../services/reconcile";
import { reconcilePayment } from "../services/orders";
import { found } from "./shared";

const admin = (permission: string) => ({ auth: "admin" as const, permission });

// Confirms the password again before sensitive actions.
route({
  method: "POST", path: "/admin/auth/reauth", auth: "admin", limit: [10, 900], body: z.object({ password: z.string().max(128) }),
  handler: async (ctx) => {
    const user = await found<any>(Admin.findById(ctx.user.id).select("+passwordHash"));
    if (!(await verifyPassword(ctx.body.password, user.passwordHash))) throw bad("Password is incorrect.");
    await Session.updateOne({ _id: ctx.user.sessionId }, { reauthAt: new Date() });
    return { confirmed: true };
  },
});

route({
  method: "GET", path: "/admin/system/health", ...admin("settings:view"),
  handler: async () => {
    const e = env();
    const store = redis();
    const ping = async (check: () => Promise<unknown>) => check().then(() => "ok", () => "unreachable");
    const [database, cache, jobs, webhooks, runs] = await Promise.all([
      ping(() => mongoose.connection.db!.admin().ping()),
      store ? ping(() => store.ping()) : Promise.resolve("not configured"),
      BackgroundJob.aggregate([{ $group: { _id: "$status", count: { $sum: 1 } } }]),
      WebhookEvent.countDocuments({ status: "failed" }),
      ScheduledRun.aggregate([{ $sort: { createdAt: -1 } }, { $group: { _id: "$job", last: { $first: "$$ROOT" } } }, { $sort: { _id: 1 } }]),
    ]);
    return {
      environment: e.APP_ENV,
      database,
      redis: cache,
      integrations: {
        payments: provider().configured(),
        media: Boolean(e.CLOUDINARY_URL),
        email: Boolean(e.EMAIL_FROM && (e.RESEND_API_KEY || e.SMTP_URL)),
        scheduler: Boolean(e.CRON_SECRET),
        sentryServer: Boolean(e.SENTRY_DSN),
        sentryBrowser: Boolean(process.env.NEXT_PUBLIC_SENTRY_DSN),
      },
      jobs: Object.fromEntries(jobs.map((j) => [j._id, j.count])),
      failedWebhooks: webhooks,
      scheduledRuns: runs.map((r) => ({ job: r._id, status: r.last.status, at: r.last.createdAt, processed: r.last.processed, error: r.last.error })),
    };
  },
});

route({
  method: "GET", path: "/admin/system/jobs", ...admin("settings:view"),
  handler: (ctx) =>
    list(BackgroundJob, ctx.query, { base: { status: { $in: ["retrying", "failed", "dead"] } }, filters: ["type"], select: "-payload" }),
});
route({
  method: "POST", path: "/admin/system/jobs/:id/retry", ...admin("settings:update"),
  handler: async (ctx) => {
    const job = await BackgroundJob.findOneAndUpdate(
      { _id: ctx.params.id, status: { $in: ["retrying", "failed", "dead"] } },
      { status: "pending", attempts: 0, nextRunAt: new Date() },
    );
    if (!job) throw notFound("Failed job");
    await runJob(job._id);
    await audit(ctx, "job.retry", "job", job._id);
    return BackgroundJob.findById(job._id).select("-payload").lean();
  },
});

route({
  method: "GET", path: "/admin/orders/:id/payment/events", ...admin("orders:view"),
  handler: async (ctx) => {
    await found(Order.exists({ _id: ctx.params.id }), "Order");
    const ids = (await Payment.find({ order: ctx.params.id }).distinct("providerOrderId")).filter(Boolean);
    return WebhookEvent.find({ providerOrderId: { $in: ids } }).sort({ createdAt: -1 }).limit(100).lean();
  },
});
route({
  method: "POST", path: "/admin/orders/:id/payment/retry-reconciliation", ...admin("orders:update"),
  handler: async (ctx) => {
    await found(Order.exists({ _id: ctx.params.id }), "Order");
    const ids = (await Payment.find({ order: ctx.params.id }).distinct("providerOrderId")).filter(Boolean);
    await WebhookEvent.updateMany({ providerOrderId: { $in: ids }, status: "failed" }, { attempts: 0 });
    await retryWebhooks();
    const rows = await reconcilePayment(ctx.params.id, "admin");
    await audit(ctx, "payment.retry_reconciliation", "order", ctx.params.id);
    return rows;
  },
});
