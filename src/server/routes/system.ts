import { z } from "zod";
import { env } from "../env";
import mongoose from "mongoose";
import { route, type Ctx } from "../http/router";
import {
  Admin, AuditLog, Category, Customer, MediaAsset, Order, Payment, Product, Refund, ReturnRequest, Review, Role, Session, StoreSettings, SupportTicket,
} from "../models";
import { bad, conflict, forbidden } from "../http/errors";
import { csvResponse, dateParams, list, toCsv } from "../http/query";
import { hashPassword } from "../auth/crypto";
import { can } from "../auth/session";
import { ALERTS, audit, getSettings } from "../services/common";
import { releaseExpiredReservations } from "../services/inventory";
import { payments as provider } from "../providers/payment";
import { ACTIONS, MODULES, POLICY_SLUGS } from "@/shared/constants";
import { activeBanners, cleanHtml } from "./content";
import { email, found, httpUrl, id, money, optionalId, password, required, text } from "./shared";

const admin = (module: string, action: string) => ({ auth: "admin" as const, permission: `${module}:${action}` });

// ---------- Administrators and roles ----------
const permissionList = () => MODULES.flatMap((m) => ACTIONS.map((a) => `${m}:${a}`));
const userFields = "name email role status twoFactorEnabled lastLoginAt createdAt";

async function ownerRoleId() {
  return String((await found<any>(Role.findOne({ permissions: "*" }).lean(), "Owner role"))._id);
}
/** Nobody can hand out more access than they have themselves. */
function assertCanGrant(ctx: Ctx, permissions: string[]) {
  if (permissions.some((p) => !can(ctx.user, p))) throw forbidden("You cannot grant permissions that you do not have.");
}
async function assertNotLastOwner(user: any) {
  const owner = await ownerRoleId();
  if (String(user.role) !== owner) return;
  // Writing the role inside a transaction serialises concurrent owner changes.
  const others = await Admin.countDocuments({ role: owner, status: "active", _id: { $ne: user._id } });
  if (!others) throw conflict("This is the last active owner and cannot be removed or deactivated.");
}

route({
  method: "GET", path: "/admin/users", ...admin("admins", "view"),
  handler: (ctx) => list(Admin, ctx.query, { search: ["name", "email"], filters: ["status", "role"], sorts: ["name", "createdAt"], select: userFields, populate: [{ path: "role", select: "name" }] }),
});
route({ method: "GET", path: "/admin/users/:id", ...admin("admins", "view"), handler: (ctx) => found(Admin.findById(ctx.params.id).select(userFields).populate("role", "name permissions"), "Administrator") });

const userBody = z.object({ name: required(100), email, password, role: id, status: z.enum(["active", "inactive"]).optional() });
route({
  method: "POST", path: "/admin/users", ...admin("admins", "create"), sensitive: true, body: userBody.strict(), status: 201,
  handler: async (ctx) => {
    const role = await found<any>(Role.findById(ctx.body.role), "Role");
    assertCanGrant(ctx, role.permissions);
    const { password: plain, ...data } = ctx.body;
    const doc = await Admin.create({ ...data, passwordHash: await hashPassword(plain) });
    await audit(ctx, "admin.create", "admin", doc._id, undefined, { name: doc.name, email: doc.email, role: role.name });
    return { id: doc.id };
  },
});

async function updateUser(ctx: Ctx) {
  const doc = await found<any>(Admin.findById(ctx.params.id), "Administrator");
  const current = await found<any>(Role.findById(doc.role), "Role");
  assertCanGrant(ctx, current.permissions); // cannot edit someone more powerful
  const before = { name: doc.name, email: doc.email, role: current.name, status: doc.status };
  const { password: plain, role: roleId, ...data } = ctx.body;
  const changesRole = roleId && roleId !== String(doc.role);
  const deactivates = data.status === "inactive" && doc.status === "active";
  if ((changesRole || deactivates) && doc.id === ctx.user.id) throw conflict("You cannot change your own role or deactivate yourself.");
  let next = current;
  if (changesRole) {
    next = await found<any>(Role.findById(roleId), "Role");
    assertCanGrant(ctx, next.permissions);
  }
  if (changesRole || deactivates) await assertNotLastOwner(doc);
  doc.set(data);
  if (changesRole) doc.role = next._id;
  if (plain) doc.passwordHash = await hashPassword(plain);
  await doc.save();
  if (changesRole || deactivates || plain) await Session.deleteMany({ userId: doc._id, _id: { $ne: ctx.user.sessionId } });
  await audit(ctx, "admin.update", "admin", doc._id, before, { name: doc.name, email: doc.email, role: next.name, status: doc.status });
  return { id: doc.id, status: doc.status };
}
route({ method: "PATCH", path: "/admin/users/:id", ...admin("admins", "update"), sensitive: true, body: userBody.partial().strict(), handler: updateUser });
route({ method: "PATCH", path: "/admin/users/:id/status", ...admin("admins", "update"), sensitive: true, body: z.object({ status: z.enum(["active", "inactive"]) }), handler: updateUser });
route({
  method: "DELETE", path: "/admin/users/:id", ...admin("admins", "delete"),
  handler: async (ctx) => {
    const doc = await found<any>(Admin.findById(ctx.params.id), "Administrator");
    if (doc.id === ctx.user.id) throw conflict("You cannot delete your own account.");
    assertCanGrant(ctx, (await found<any>(Role.findById(doc.role), "Role")).permissions);
    await assertNotLastOwner(doc);
    await doc.deleteOne();
    await Session.deleteMany({ userId: doc._id });
    await audit(ctx, "admin.delete", "admin", doc._id, { name: doc.name, email: doc.email });
    return { deleted: true };
  },
});

route({ method: "GET", path: "/admin/permissions", ...admin("admins", "view"), handler: () => ({ modules: MODULES, actions: ACTIONS }) });
route({ method: "GET", path: "/admin/roles", ...admin("admins", "view"), handler: () => Role.find().sort({ createdAt: 1 }).lean() });
const roleBody = z.object({ name: required(50), permissions: z.array(z.string().refine((p) => permissionList().includes(p), "Unknown permission")).max(200) });
route({
  method: "POST", path: "/admin/roles", ...admin("admins", "create"), sensitive: true, body: roleBody.strict(), status: 201,
  handler: async (ctx) => {
    assertCanGrant(ctx, ctx.body.permissions);
    const role = await Role.create(ctx.body);
    await audit(ctx, "role.create", "role", role._id, undefined, role);
    return role;
  },
});
route({
  method: "PATCH", path: "/admin/roles/:id", ...admin("admins", "update"), sensitive: true, body: roleBody.partial().strict(),
  handler: async (ctx) => {
    const role = await found<any>(Role.findById(ctx.params.id), "Role");
    if (role.permissions.includes("*")) throw conflict("The Owner role cannot be changed.");
    assertCanGrant(ctx, [...role.permissions, ...(ctx.body.permissions ?? [])]);
    const before = role.toObject();
    if (role.system) delete ctx.body.name;
    role.set(ctx.body);
    await role.save();
    await audit(ctx, "role.permissions_change", "role", role._id, before, role);
    return role;
  },
});
route({
  method: "DELETE", path: "/admin/roles/:id", ...admin("admins", "delete"),
  handler: async (ctx) => {
    const role = await found<any>(Role.findById(ctx.params.id), "Role");
    if (role.system) throw conflict("Built-in roles cannot be deleted.");
    if (await Admin.exists({ role: role._id })) throw conflict("Assign its administrators another role first.");
    assertCanGrant(ctx, role.permissions);
    await role.deleteOne();
    await audit(ctx, "role.delete", "role", role._id, role);
    return { deleted: true };
  },
});

// ---------- Audit log (read only) ----------
const auditOptions = { search: ["actorName", "action", "entityId"], filters: ["action", "entity", "actorId"], dateField: "createdAt" };
route({ method: "GET", path: "/admin/audit-logs", ...admin("audit", "view"), handler: (ctx) => list(AuditLog, ctx.query, auditOptions) });
route({ method: "GET", path: "/admin/audit-logs/:id", ...admin("audit", "view"), handler: (ctx) => found(AuditLog.findById(ctx.params.id).lean(), "Entry") });
route({
  method: "GET", path: "/admin/audit-logs/export", ...admin("audit", "export"),
  handler: async () => {
    const rows = await AuditLog.find().sort({ createdAt: -1 }).limit(10000).lean<any[]>();
    const data = rows.map((r) => ({ ...r, before: r.before ? JSON.stringify(r.before) : "", after: r.after ? JSON.stringify(r.after) : "" }));
    return csvResponse("audit-log", toCsv(data, ["createdAt", "actorName", "action", "entity", "entityId", "ip", "before", "after"]));
  },
});

// ---------- Store settings ----------
const pins = z.array(z.string().trim().regex(/^[A-Za-z0-9 -]{3,10}$/)).max(30000);
const template = z.object({ subject: text(200), body: text(5000) });
const html = z.string().max(100_000).transform(cleanHtml);
const color = z.union([z.literal(""), z.string().regex(/^#[0-9a-fA-F]{6}$/, "Use a colour like #0b2a66")]);
const SECTIONS = {
  general: z.object({
    primaryColor: color, accentColor: color,
    businessName: text(100), logo: optionalId, favicon: optionalId, address: text(500), supportEmail: z.union([z.literal(""), email]), phone: text(30),
    currency: z.string().regex(/^[A-Z]{3}$/, "Use a 3-letter currency code"),
    timeZone: z.string().max(60).refine((tz) => {
      try {
        new Intl.DateTimeFormat("en", { timeZone: tz });
        return true;
      } catch {
        return false;
      }
    }, "Unknown time zone"),
  }),
  features: z.object({ coupons: z.boolean(), reviews: z.boolean(), wishlist: z.boolean(), blog: z.boolean(), support: z.boolean(), returns: z.boolean() }),
  payments: z.object({
    walletEnabled: z.boolean(), walletTopupEnabled: z.boolean(), walletComplianceConfirmed: z.boolean(),
    walletTopupMin: money.min(100), walletTopupMax: money.min(100), autoRefundOutOfStock: z.boolean(), notifyCustomerOnRefund: z.boolean(),
    onlineEnabled: z.boolean(), codEnabled: z.boolean(), codCharge: money, codMin: money, codMax: money, codPincodes: pins, reservationMinutes: z.number().int().min(5).max(1440) }),
  shipping: z.object({ charge: money, freeThreshold: money, pincodes: pins, estimateMinDays: z.number().int().min(0).max(90), estimateMaxDays: z.number().int().min(0).max(90) }),
  tax: z.object({ pricesIncludeTax: z.boolean(), gstin: text(20), invoicePrefix: z.string().regex(/^[\w\-/]{0,12}$/), invoiceStart: z.number().int().min(1), businessInfo: text(1000) }),
  notifications: z.object({
    order_placed: template, payment_success: template, payment_failed: template, order_accepted: template, order_shipped: template,
    order_delivered: template, order_cancelled: template, order_unavailable: template, return_approved: template, return_rejected: template, refund_completed: template, support_reply: template,
  }),
  policies: z.object(Object.fromEntries(POLICY_SLUGS.map((s) => [s, html])) as Record<(typeof POLICY_SLUGS)[number], typeof html>),
  website: z.object({
    sections: z.array(z.object({ key: required(40), title: text(100), visible: z.boolean() })).max(30),
    about: html, footer: text(1000), contact: text(1000), storefrontUrl: httpUrl,
    social: z.array(z.object({ label: required(30), url: z.url({ protocol: /^https?$/ }) })).max(10),
  }),
  seo: z.object({ title: text(120), description: text(320), ogImage: optionalId, analyticsId: z.string().regex(/^[\w-]{0,30}$/), sitemapEnabled: z.boolean() }),
  maintenance: z.object({ enabled: z.boolean(), message: text(500), storeOpen: z.boolean() }),
  alerts: z.object({ recipients: z.array(email).max(10), disabled: z.array(z.enum(Object.keys(ALERTS) as [string, ...string[]])) }),
};
type Section = keyof typeof SECTIONS;

const integrationStatus = () => ({
  paymentProvider: provider().name,
  paymentConfigured: provider().configured(),
  webhookConfigured: Boolean(process.env.RAZORPAY_WEBHOOK_SECRET),
  mediaConfigured: Boolean(process.env.CLOUDINARY_URL),
  emailConfigured: Boolean(process.env.EMAIL_FROM && (process.env.RESEND_API_KEY || process.env.SMTP_URL)),
  googleConfigured: Boolean(process.env.GOOGLE_CLIENT_ID && process.env.GOOGLE_CLIENT_SECRET),
});
const assetUrl = async (assetId?: string | null) => (assetId ? ((await MediaAsset.findById(assetId).select("url").lean<any>())?.url ?? null) : null);

async function adminSettings() {
  const settings = await getSettings();
  return {
    ...settings,
    assets: {
      logo: await assetUrl(settings.general.logo),
      favicon: await assetUrl(settings.general.favicon),
      ogImage: await assetUrl(settings.seo.ogImage),
    },
    integrations: integrationStatus(),
  };
}

// Any signed-in admin needs the store name and logo for the portal chrome.
route({
  method: "GET", path: "/admin/branding", auth: "admin",
  handler: async () => {
    const s = await getSettings();
    return { businessName: s.general.businessName, logo: await assetUrl(s.general.logo), favicon: await assetUrl(s.general.favicon), primaryColor: s.general.primaryColor, accentColor: s.general.accentColor, currency: s.general.currency, codEnabled: s.payments.codEnabled, storefrontUrl: s.website.storefrontUrl };
  },
});
route({ method: "GET", path: "/admin/settings", ...admin("settings", "view"), handler: adminSettings });
for (const section of Object.keys(SECTIONS) as Section[]) {
  route({ method: "GET", path: `/admin/settings/${section}`, ...admin("settings", "view"), handler: async () => (await getSettings())[section] });
  route({
    method: "PATCH", path: `/admin/settings/${section}`, ...admin("settings", "update"), body: SECTIONS[section].partial().strict(),
    sensitive: section === "payments",
    handler: async (ctx) => {
      const current = (await getSettings())[section];
      const next = { ...current, ...ctx.body };
      if (next.codMax && next.codMin > next.codMax) throw bad("The COD minimum cannot exceed the maximum.");
      if (next.walletTopupMin > next.walletTopupMax) throw bad("The minimum top-up cannot exceed the maximum.");
      if ((next.walletEnabled || next.walletTopupEnabled) && !next.walletComplianceConfirmed) {
        throw bad("Confirm client approval and regulatory and payment-provider compliance before enabling the wallet.");
      }
      if (next.estimateMaxDays && next.estimateMinDays > next.estimateMaxDays) throw bad("The minimum delivery estimate cannot exceed the maximum.");
      for (const assetId of [ctx.body.logo, ctx.body.favicon, ctx.body.ogImage]) if (assetId) await found(MediaAsset.exists({ _id: assetId }), "Image");
      await StoreSettings.updateOne({ key: "store" }, { $set: { [section]: next } }, { upsert: true });
      const changed = Object.keys(ctx.body);
      const pick = (o: any) => Object.fromEntries(changed.map((k) => [k, o[k]]));
      await audit(ctx, section === "payments" ? "settings.payments_change" : "settings.update", `settings.${section}`, undefined, pick(current), pick(next));
      return next;
    },
  });
}

// ---------- Public settings (explicit allow-list) ----------
async function publicSettings() {
  const s = await getSettings();
  return {
    businessName: s.general.businessName,
    logo: await assetUrl(s.general.logo),
    favicon: await assetUrl(s.general.favicon),
    primaryColor: s.general.primaryColor ?? "",
    accentColor: s.general.accentColor ?? "",
    address: s.general.address ?? "",
    supportEmail: s.general.supportEmail ?? "",
    phone: s.general.phone ?? "",
    currency: s.general.currency,
    timeZone: s.general.timeZone,
    codEnabled: s.payments.codEnabled,
    shipping: { charge: s.shipping.charge, freeThreshold: s.shipping.freeThreshold },
    website: s.website,
    seo: { ...s.seo, ogImage: await assetUrl(s.seo.ogImage) },
    maintenance: s.maintenance,
    googleSignIn: Boolean(env().GOOGLE_CLIENT_ID && env().GOOGLE_CLIENT_SECRET),
  };
}
route({ method: "GET", path: "/settings/public", cache: "SETTINGS", handler: publicSettings });
route({
  method: "GET", path: "/policies/:slug",
  handler: async (ctx) => {
    if (!(POLICY_SLUGS as readonly string[]).includes(ctx.params.slug)) throw bad("Unknown policy.");
    return { slug: ctx.params.slug, content: (await getSettings()).policies[ctx.params.slug] ?? "" };
  },
});
route({
  method: "GET", path: "/pages/:slug",
  handler: async (ctx) => {
    const s = await getSettings();
    const pages: Record<string, string> = { about: s.website.about, contact: s.website.contact, ...s.policies };
    return { slug: ctx.params.slug, content: pages[ctx.params.slug] ?? "" };
  },
});
/** Categories that are active at every level up to the top. */
async function visibleCategories() {
  const rows = await Category.find().sort({ order: 1, name: 1 }).populate("image banner", "url thumbnailUrl").lean<any[]>();
  const byId = new Map(rows.map((r) => [String(r._id), r]));
  const active = (row: any): boolean => row?.status === "active" && (!row.parent || active(byId.get(String(row.parent))));
  return { rows, ids: new Set(rows.filter(active).map((r) => String(r._id))) };
}

route({
  method: "GET", path: "/homepage", cache: "CONTENT",
  handler: async () => {
    const s = await getSettings();
    const { rows, ids } = await visibleCategories();
    const shown = (flag: "showOnHomepage" | "featured") => rows.filter((c) => c[flag] && ids.has(String(c._id)));
    const categories = shown("showOnHomepage");
    const visible = [...ids];
    const products = (filter: object) =>
      Product.find({ status: "active", category: { $in: visible }, ...filter }).select("name slug price mrp thumbnail ratingAverage hasVariants")
        .populate("thumbnail", "url thumbnailUrl").sort({ createdAt: -1 }).limit(12).lean();
    return {
      sections: s.website.sections, banners: await activeBanners(), categories, featuredCategories: shown("featured"),
      featured: await products({ featured: true }), newArrivals: await products({ newArrival: true }), topSelling: await products({ topSelling: true }),
    };
  },
});

// ---------- Dashboard ----------
const PAID = ["paid", "cod_collected", "partially_refunded", "refunded"];

async function range(ctx: Ctx) {
  const { from, to } = dateParams(ctx.query);
  const days: Record<string, number> = { daily: 1, weekly: 7, monthly: 30, yearly: 365 };
  const end = to ?? new Date();
  const span = days[ctx.query.get("period") ?? ""] ?? 30;
  const start = from ?? (span === 1 ? new Date(new Date(end).setHours(0, 0, 0, 0)) : new Date(end.getTime() - span * 86400000));
  if (start > end) throw bad("The start date is after the end date.");
  const long = end.getTime() - start.getTime() > 92 * 86400000;
  const { general } = await getSettings();
  return { start, end, format: long ? "%Y-%m" : "%Y-%m-%d", timezone: general.timeZone as string, currency: general.currency as string };
}
type Range = Awaited<ReturnType<typeof range>>;
const within = (r: Range, field = "createdAt") => ({ [field]: { $gte: r.start, $lte: r.end } });
const total = async (model: mongoose.Model<any>, match: object, field: string) =>
  ((await model.aggregate([{ $match: match }, { $group: { _id: null, v: { $sum: `$${field}` } } }]))[0]?.v ?? 0) as number;

async function summary(r: Range) {
  const placed = { status: { $ne: "cancelled" }, $or: [{ paymentMethod: "cod" }, { paymentStatus: { $in: PAID } }], ...within(r) };
  // Wallet movements are store credit, not money received or paid out, so they are not counted here.
  const [grossSales, collected, refunds, totalOrders, paidOrders, activeCustomers, newCustomers] = await Promise.all([
    total(Order, placed, "total"),
    total(Payment, { status: { $in: ["paid", "collected"] }, ...within(r, "paidAt") }, "amount"),
    total(Refund, { status: "processed", method: { $ne: "wallet" }, ...within(r) }, "amount"),
    Order.countDocuments(within(r)),
    Order.countDocuments({ paymentStatus: { $in: PAID }, ...within(r) }),
    Customer.countDocuments({ status: "active" }),
    Customer.countDocuments(within(r)),
  ]);
  const paidTotal = await total(Order, { paymentStatus: { $in: PAID }, ...within(r) }, "total");
  return {
    from: r.start, to: r.end, currency: r.currency,
    grossSales, collected, refunds, netRevenue: collected - refunds,
    totalOrders, paidOrders, averageOrderValue: paidOrders ? Math.round(paidTotal / paidOrders) : 0,
    activeCustomers, newCustomers, timeZone: r.timezone,
  };
}

/** Order counts by fulfilment status and payment method, for the dashboard charts. */
async function breakdown(r: Range) {
  const by = async (field: string) =>
    (await Order.aggregate([{ $match: within(r) }, { $group: { _id: `$${field}`, value: { $sum: 1 } } }, { $sort: { value: -1 } }]))
      .map((x) => ({ name: x._id as string, value: x.value as number }));
  const [status, method] = await Promise.all([by("status"), by("paymentMethod")]);
  return { status, method };
}

async function series(model: mongoose.Model<any>, match: object, field: string, value: string | number, r: Range) {
  const rows = await model.aggregate([
    { $match: match },
    { $group: { _id: { $dateToString: { format: r.format, date: `$${field}`, timezone: r.timezone } }, value: { $sum: value } } },
    { $sort: { _id: 1 } },
  ]);
  return rows.map((x) => ({ date: x._id as string, value: x.value as number }));
}
const revenueSeries = (r: Range) => series(Payment, { status: { $in: ["paid", "collected"] }, ...within(r, "paidAt") }, "paidAt", "$amount", r);
const orderSeries = (r: Range) => series(Order, within(r), "createdAt", 1, r);

async function attention() {
  await releaseExpiredReservations();
  const low = { trackInventory: { $ne: false }, $expr: { $lte: [{ $subtract: ["$stock", "$reserved"] }, "$lowStockThreshold"] } };
  const [pendingPayments, awaitingAcceptance, awaitingShipment, openReturns, openTickets, pendingReviews, lowStock, outOfStock, needsAction] = await Promise.all([
    Order.countDocuments({ paymentStatus: "pending", status: { $ne: "cancelled" } }),
    Order.countDocuments({ status: "placed", paymentStatus: { $in: ["paid", "cod_pending"] } }),
    Order.countDocuments({ status: { $in: ["accepted", "confirmed", "processing", "packed"] } }),
    ReturnRequest.countDocuments({ status: { $nin: ["rejected", "refunded"] } }),
    SupportTicket.countDocuments({ status: { $ne: "resolved" } }),
    Review.countDocuments({ status: "pending" }),
    Product.countDocuments({ status: "active", hasVariants: false, $and: [low, { $expr: { $gt: ["$stock", "$reserved"] } }] }),
    Product.countDocuments({ status: "active", hasVariants: false, trackInventory: { $ne: false }, $expr: { $lte: ["$stock", "$reserved"] } }),
    Order.countDocuments({ needsAttention: { $nin: [null, ""] } }),
  ]);
  return { pendingPayments, awaitingAcceptance, awaitingShipment, openReturns, openTickets, pendingReviews, lowStock, outOfStock, needsAction };
}

const topSelling = (r: Range) =>
  Order.aggregate([
    { $match: { status: { $ne: "cancelled" }, $or: [{ paymentMethod: "cod" }, { paymentStatus: { $in: PAID } }], ...within(r) } },
    { $unwind: "$items" },
    { $group: { _id: "$items.product", name: { $last: "$items.name" }, quantity: { $sum: "$items.quantity" }, sales: { $sum: "$items.total" } } },
    { $sort: { quantity: -1 } },
    { $limit: 10 },
  ]);

/** Margin on paid lines that have a recorded cost price; other lines are left out. */
async function margins(r: Range) {
  const [row] = await Order.aggregate([
    { $match: { paymentStatus: { $in: PAID }, status: { $ne: "cancelled" }, ...within(r) } },
    { $unwind: "$items" },
    { $match: { "items.costPrice": { $ne: null } } },
    {
      $group: {
        _id: null,
        revenue: { $sum: { $subtract: ["$items.total", "$items.tax"] } },
        cost: { $sum: { $multiply: ["$items.costPrice", "$items.quantity"] } },
        units: { $sum: "$items.quantity" },
      },
    },
  ]);
  const revenue = row?.revenue ?? 0;
  const cost = row?.cost ?? 0;
  return { revenue, cost, margin: revenue - cost, units: row?.units ?? 0 };
}

const dash = admin("dashboard", "view");
route({ method: "GET", path: "/admin/dashboard/summary", ...dash, cache: "DASHBOARD", handler: async (ctx) => summary(await range(ctx)) });
route({ method: "GET", path: "/admin/dashboard/revenue", ...dash, handler: async (ctx) => revenueSeries(await range(ctx)) });
route({ method: "GET", path: "/admin/dashboard/orders", ...dash, handler: async (ctx) => orderSeries(await range(ctx)) });
route({ method: "GET", path: "/admin/dashboard/customers", ...dash, handler: async (ctx) => { const r = await range(ctx); return series(Customer, within(r), "createdAt", 1, r); } });
route({ method: "GET", path: "/admin/dashboard/attention", ...dash, handler: attention });
route({ method: "GET", path: "/admin/dashboard/top-selling", ...dash, handler: async (ctx) => topSelling(await range(ctx)) });
route({ method: "GET", path: "/admin/dashboard/breakdown", ...dash, handler: async (ctx) => breakdown(await range(ctx)) });
route({ method: "GET", path: "/admin/dashboard/margins", ...dash, handler: async (ctx) => margins(await range(ctx)) });
route({
  method: "GET", path: "/admin/dashboard/export", ...admin("dashboard", "export"),
  handler: async (ctx) => {
    const r = await range(ctx);
    const [s, revenue, orders, margin] = await Promise.all([summary(r), revenueSeries(r), orderSeries(r), margins(r)]);
    const major = (v: number) => (v / 100).toFixed(2);
    const rows = [
      ...(["grossSales", "collected", "refunds", "netRevenue", "averageOrderValue"] as const).map((k) => ({ section: "summary", key: k, value: major(s[k]) })),
      ...(["totalOrders", "paidOrders", "activeCustomers", "newCustomers"] as const).map((k) => ({ section: "summary", key: k, value: s[k] })),
      { section: "summary", key: "margin", value: major(margin.margin) },
      ...revenue.map((x) => ({ section: "revenue", key: x.date, value: major(x.value) })),
      ...orders.map((x) => ({ section: "orders", key: x.date, value: x.value })),
    ];
    return csvResponse("report", toCsv(rows, ["section", "key", "value"]));
  },
});
