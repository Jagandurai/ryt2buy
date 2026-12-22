import { AuditLog, Notification, StoreSettings } from "../models";
import { defaultPolicies } from "./policy-defaults";
import { sendMail } from "../providers/email";
import type { Ctx } from "../http/router";
import { env } from "../env";
import { log } from "../log";
import { decrypt, encrypt } from "../auth/crypto";
import { enqueue, onDeadJob, onJob } from "./jobs";

const SECRET = /pass|token|secret|hash|cvv|card|otp|signature/i;

function redact(value: any, depth = 0): any {
  if (value == null || typeof value !== "object" || depth > 5) return value;
  if (value instanceof Date || value._bsontype) return String(value);
  if (Array.isArray(value)) return value.slice(0, 50).map((v) => redact(v, depth + 1));
  const plain = typeof value.toObject === "function" ? value.toObject() : value;
  return Object.fromEntries(Object.entries(plain).map(([k, v]) => [k, SECRET.test(k) ? "[redacted]" : redact(v, depth + 1)]));
}

/** Append-only. There is deliberately no update or delete path for audit records. */
export async function audit(
  ctx: Pick<Ctx, "user" | "ip">,
  action: string,
  entity: string,
  entityId?: unknown,
  before?: unknown,
  after?: unknown,
) {
  await AuditLog.create({
    actorId: ctx.user?.id,
    actorName: ctx.user?.name ?? "system",
    ip: ctx.ip,
    action,
    entity,
    entityId: entityId ? String(entityId) : undefined,
    before: redact(before),
    after: redact(after),
  });
}

/** Starting copy for the About page; the admin can rewrite it in Settings -> Website -> About Us. */
const defaultAbout = (name: string) => `<h2>Welcome to ${escapeHtml(name)}</h2>
<p>${escapeHtml(name)} is an online store built around one simple idea: <strong>shop right, buy smart</strong>. We bring together everyday essentials, thoughtful gifts and fun finds, and we price them honestly so you never feel you overpaid.</p>
<h2>What we offer</h2>
<ul>
<li><strong>Carefully chosen products</strong> – from key chains and hand bags to stationery and more, picked for quality and value.</li>
<li><strong>Honest pricing</strong> – clear prices, real discounts and no hidden charges at checkout.</li>
<li><strong>Gift-ready packaging</strong> – your order arrives neatly packed, ready to give or to keep.</li>
</ul>
<h2>Our promise to you</h2>
<ul>
<li><strong>100% genuine products</strong> – every item is quality checked before it is dispatched.</li>
<li><strong>Safe, careful delivery</strong> – we pack with care and deliver right to your doorstep.</li>
<li><strong>Secure payments</strong> – pay by UPI, cards or cash on delivery where available.</li>
<li><strong>Easy returns</strong> – if something is not right, our returns policy makes it simple to put it right.</li>
</ul>
<h2>We are here to help</h2>
<p>Questions about an order, a product or a return? Our friendly support team is just a message away. Visit our Contact page and we will get back to you as soon as we can.</p>
<p>Thank you for choosing ${escapeHtml(name)}. We hope every order makes your day a little better.</p>`;

/** Admin-written policies win; any policy left empty falls back to starter text built from the store settings. */
function policyWithDefaults(s: any) {
  const g = s.general ?? {};
  const out: Record<string, string> = { ...s.policies };
  const defaults = defaultPolicies({
    name: g.businessName || "Ryt2Buy", email: g.supportEmail || "", phone: g.phone || "", address: g.address || "", currency: g.currency || "INR",
    shipping: s.shipping ?? {}, codEnabled: Boolean(s.payments?.codEnabled),
  });
  for (const [k, v] of Object.entries(defaults)) if (!out[k]?.trim()) out[k] = v;
  return out;
}

export async function getSettings(): Promise<Record<string, any>> {
  const doc = await StoreSettings.findOne({ key: "store" }).lean<any>();
  const s = doc ?? {};
  return {
    general: { businessName: "", currency: "INR", timeZone: "Asia/Kolkata", ...s.general },
    payments: {
      walletEnabled: false, walletTopupEnabled: false, walletComplianceConfirmed: false, walletTopupMin: 10000, walletTopupMax: 5000000,
      autoRefundOutOfStock: false, notifyCustomerOnRefund: true,
      onlineEnabled: true, codEnabled: false, codCharge: 0, codMin: 0, codMax: 0, codPincodes: [], reservationMinutes: 30, ...s.payments },
    shipping: { charge: 0, freeThreshold: 0, pincodes: [], estimateMinDays: 0, estimateMaxDays: 0, ...s.shipping },
    tax: { pricesIncludeTax: true, gstin: "", invoicePrefix: "INV-", invoiceStart: 1, businessInfo: "", ...s.tax },
    notifications: { ...s.notifications },
    features: { coupons: true, reviews: true, wishlist: true, blog: true, support: true, returns: true, ...s.features },
    alerts: { recipients: [] as string[], disabled: [] as string[], ...s.alerts },
    policies: policyWithDefaults(s),
    website: { sections: [], footer: "", social: [], contact: "", storefrontUrl: "", ...s.website, about: s.website?.about || defaultAbout(s.general?.businessName || "Ryt2Buy") },
    seo: { title: "", description: "", ogImage: null, analyticsId: "", sitemapEnabled: true, ...s.seo },
    maintenance: { enabled: false, message: "", storeOpen: true, ...s.maintenance },
  };
}

export const escapeHtml = (s: unknown) =>
  String(s ?? "").replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

export const EVENTS = {
  order_placed: "Order {{number}} received",
  payment_success: "Payment received for order {{number}}",
  payment_failed: "Payment failed for order {{number}}",
  order_accepted: "Order {{number}} accepted",
  order_shipped: "Order {{number}} has shipped",
  order_delivered: "Order {{number}} delivered",
  order_cancelled: "Order {{number}} cancelled",
  return_approved: "Return {{number}} approved",
  return_rejected: "Return {{number}} rejected",
  refund_completed: "Refund processed for order {{number}}",
  support_reply: "New reply on ticket {{number}}",
  password_reset: "Reset your password",
  verify_email: "Verify your email address",
  owner_alert: "{{title}}",
  order_unavailable: "Order {{number}}: items no longer available",
} as const;

onJob("email", async ({ notificationId }) => {
  const record = await Notification.findById(notificationId).select("+body");
  if (!record || record.status === "sent" || !record.body) return;
  record.attempts += 1;
  try {
    record.status = await sendMail({ to: record.to, subject: record.subject, html: decrypt(record.body) });
    record.sentAt = new Date();
    record.error = undefined;
    record.body = undefined;
    await record.save();
  } catch (error: any) {
    record.status = "failed";
    record.error = error.message;
    await record.save();
    throw error; // the job queue retries with backoff
  }
});

/** Queues one email per dedupeKey. Failures are recorded and never break the request. */
export async function notify(event: keyof typeof EVENTS, to: string, dedupeKey: string, data: Record<string, unknown>) {
  try {
    const settings = await getSettings();
    const template = settings.notifications[event] ?? {};
    const values: Record<string, unknown> = { store: settings.general.businessName, ...data };
    const fill = (text: string, html: boolean) =>
      text.replace(/\{\{(\w+)\}\}/g, (_, k) => (html ? escapeHtml(values[k]) : String(values[k] ?? "")));
    const body = template.body || `${EVENTS[event]}${data.link ? "\n\n{{link}}" : ""}${data.message ? "\n\n{{message}}" : ""}\n\n{{store}}`;
    const html = fill(escapeHtml(body), true).replace(/\n/g, "<br>");
    const record = await Notification.create({
      dedupeKey: `${event}:${dedupeKey}`, event, to,
      subject: fill(template.subject || EVENTS[event], false),
      // The body can contain password reset links, so it is stored encrypted.
      body: encrypt(`<div style="font:15px/1.5 system-ui,sans-serif;max-width:560px;margin:auto;padding:16px">${html}</div>`),
    });
    await enqueue("email", { notificationId: String(record._id) }, `email:${record._id}`);
  } catch (error: any) {
    if (error?.code !== 11000) log("error", "notify_failed", { type: event, message: error?.message });
  }
}

export const ALERTS = {
  new_order: "New order", cod_order: "New Cash on Delivery order", payment_success: "Online payment received",
  reconciliation_failed: "Payment reconciliation failed", return_requested: "Return requested", refund_attention: "A refund needs attention",
  low_stock: "Low stock", out_of_stock: "Out of stock", review_submitted: "New product review", ticket_created: "New support ticket", ticket_reply: "New customer message",
  job_failed: "A background task keeps failing", suspicious_login: "Suspicious administrator sign-in",
} as const;

/** Emails the store owner, once per key and recipient, unless that alert type is switched off. */
export async function alertOwner(type: keyof typeof ALERTS, key: string, message: string) {
  try {
    const { alerts } = await getSettings();
    if (alerts.disabled.includes(type)) return;
    const fallback = env().ADMIN_NOTIFY_EMAIL;
    const recipients: string[] = alerts.recipients.length ? alerts.recipients : fallback ? [fallback] : [];
    for (const to of recipients) await notify("owner_alert", to, `${type}:${key}:${to}`, { title: ALERTS[type], message });
  } catch (error: any) {
    log("error", "alert_failed", { type, message: error?.message });
  }
}

onDeadJob(async (job) => {
  // An email that cannot be sent must not queue another email about itself.
  if (job.type !== "email") await alertOwner("job_failed", String(job._id), `Task "${job.type}" failed ${job.attempts} times: ${job.lastError}`);
});

export const link = (path: string) => new URL(path, env().APP_URL).toString();

export const slugify = (s: string) =>
  s.toLowerCase().normalize("NFKD").replace(/[^\p{L}\p{N}]+/gu, "-").replace(/^-+|-+$/g, "").slice(0, 100) || "item";

export async function uniqueSlug(model: { exists: (f: any) => any }, text: string, excludeId?: unknown) {
  const base = slugify(text);
  for (let i = 1; ; i++) {
    const slug = i === 1 ? base : `${base}-${i}`;
    if (!(await model.exists({ slug, ...(excludeId ? { _id: { $ne: excludeId } } : {}) }))) return slug;
  }
}
