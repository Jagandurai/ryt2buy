import { Blog, MediaAsset, SupportMessage, SupportTicket, Order, PasswordResetToken, Product, ProductVariant, ScheduledRun, Session, StoreSettings } from "../models";
import { env } from "../env";
import { log } from "../log";
import { connectDb } from "../db";
import { safeEqual } from "../auth/crypto";
import { invalidateCache, withLock } from "../redis";
import { checkInventory, releaseExpiredReservations } from "./inventory";
import { expireUnpaidOrders } from "./orders";
import { reconcileAll, retryWebhooks } from "./reconcile";
import { runDueJobs } from "./jobs";
import { reconcileWallets } from "./wallet";
import { deleteMedia, mediaInUse } from "./media";
import { alertOwner } from "./common";

async function cleanupSessions() {
  const now = new Date();
  const sessions = await Session.deleteMany({ expiresAt: { $lt: now } });
  const tokens = await PasswordResetToken.deleteMany({ expiresAt: { $lt: now } });
  return sessions.deletedCount + tokens.deletedCount;
}

/** Removes uploads that nothing refers to, after a grace period. */
async function cleanupMedia() {
  const settings = JSON.stringify(await StoreSettings.findOne().lean());
  const old = await MediaAsset.find({
    $or: [
      { owner: { $ne: null }, createdAt: { $lt: new Date(Date.now() - 86400000) } },
      { owner: null, createdAt: { $lt: new Date(Date.now() - 7 * 86400000) } },
    ],
  }).sort({ updatedAt: 1 }).limit(200);
  let removed = 0;
  for (const asset of old) {
    const id = String(asset._id);
    const url = asset.url;
    const referenced =
      (await mediaInUse(id)) ||
      settings.includes(id) || settings.includes(url) ||
      (await Order.exists({ "items.image": { $in: [url, asset.thumbnailUrl].filter(Boolean) } })) ||
      (await Blog.exists({ content: { $regex: asset.publicId.replace(/[.*+?^${}()|[\]\\]/g, "\\$&") } }));
    if (referenced) {
      await MediaAsset.updateOne({ _id: asset._id }, { updatedAt: new Date() }); // look at others first next time
      continue;
    }
    await deleteMedia(id);
    removed++;
  }
  return removed;
}

/** Support conversations are removed 6 months after their last activity, on both the admin and customer side. */
async function cleanupSupport() {
  const cutoff = new Date();
  cutoff.setMonth(cutoff.getMonth() - 6);
  const old = await SupportTicket.find({ updatedAt: { $lt: cutoff } }).select("_id").limit(500).lean();
  if (!old.length) return 0;
  const ids = old.map((t) => t._id);
  await SupportMessage.deleteMany({ ticket: { $in: ids } });
  const r = await SupportTicket.deleteMany({ _id: { $in: ids } });
  return r.deletedCount;
}

async function stockAlerts() {
  await checkInventory();
  const low = { trackInventory: { $ne: false }, $expr: { $lte: [{ $subtract: ["$stock", "$reserved"] }, "$lowStockThreshold"] } };
  const products = await Product.find({ status: "active", hasVariants: false, ...low }).select("name stock reserved").limit(100).lean<any[]>();
  const variants = await ProductVariant.find({ status: "active", $expr: { $lte: [{ $subtract: ["$stock", "$reserved"] }, 0] } })
    .populate("product", "name").limit(100).lean<any[]>();
  const lines = [
    ...products.map((p) => `${p.name}: ${p.stock - p.reserved} left`),
    ...variants.map((v) => `${v.product?.name} (${v.sku}): out of stock`),
  ];
  if (lines.length) await alertOwner("low_stock", `summary:${new Date().toISOString().slice(0, 10)}`, lines.join("\n"));
  return lines.length;
}

export const CRON_JOBS: Record<string, { schedule: string; run: () => Promise<number> }> = {
  "release-reservations": { schedule: "*/5 * * * *", run: () => releaseExpiredReservations(200) },
  "expire-orders": { schedule: "*/5 * * * *", run: () => expireUnpaidOrders() },
  "reconcile-payments": { schedule: "*/15 * * * *", run: async () => (await reconcileAll()) + (await reconcileWallets()) },
  "retry-notifications": { schedule: "*/5 * * * *", run: () => runDueJobs("email") },
  "retry-webhooks": { schedule: "*/5 * * * *", run: () => retryWebhooks() },
  "process-jobs": { schedule: "*/5 * * * *", run: () => runDueJobs() },
  // Offers and coupons are checked on every request; this only refreshes cached pages.
  "refresh-promotions": { schedule: "*/5 * * * *", run: async () => 0 },
  "cleanup-sessions": { schedule: "0 2 * * *", run: cleanupSessions },
  "cleanup-media": { schedule: "0 3 * * *", run: cleanupMedia },
  "cleanup-support": { schedule: "0 4 * * *", run: cleanupSupport },
  "stock-alerts": { schedule: "0 8 * * *", run: stockAlerts },
};

/** Runs a job unless it is already running, and records what happened. */
export async function runScheduled(name: string) {
  const job = CRON_JOBS[name];
  const started = Date.now();
  const record = (data: Record<string, unknown>) =>
    ScheduledRun.create({ job: name, durationMs: Date.now() - started, expiresAt: new Date(Date.now() + 30 * 86400000), ...data });
  try {
    const result = await withLock(`cron:${name}`, 300, job.run);
    if (!result.ran) {
      await record({ status: "skipped" });
      return { status: "skipped", processed: 0 };
    }
    if (result.value || name === "refresh-promotions") await invalidateCache();
    await record({ status: "success", processed: result.value });
    return { status: "success", processed: result.value };
  } catch (error: any) {
    log("error", "cron_failed", { job: name, message: error?.message });
    await record({ status: "failed", error: String(error?.message).slice(0, 500) });
    return { status: "failed", processed: 0 };
  }
}

export async function handleCron(req: Request, name: string): Promise<Response> {
  const reply = (status: number, body: unknown) => Response.json(body, { status, headers: { "Cache-Control": "no-store" } });
  const secret = env().CRON_SECRET;
  if (!secret) return reply(503, { success: false, error: { code: "UNAVAILABLE", message: "Scheduler is not configured." } });
  if (!safeEqual(req.headers.get("authorization") ?? "", `Bearer ${secret}`)) {
    return reply(401, { success: false, error: { code: "UNAUTHORIZED", message: "Invalid scheduler credentials." } });
  }
  if (!Object.hasOwn(CRON_JOBS, name)) return reply(404, { success: false, error: { code: "NOT_FOUND", message: "Unknown job." } });
  await connectDb();
  const result = await runScheduled(name);
  return reply(result.status === "failed" ? 500 : 200, { success: result.status !== "failed", data: result });
}
