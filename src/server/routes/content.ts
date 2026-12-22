import { z } from "zod";
import sanitizeHtml from "sanitize-html";
import { route, type Ctx } from "../http/router";
import { Admin, Blog, MediaAsset, Order, Product, PromotionalBanner, Review, SupportMessage, SupportTicket, StoreSettings, Testimonial, nextSequence } from "../models";
import { bad, conflict, forbidden } from "../http/errors";
import { list } from "../http/query";
import { alertOwner, audit, getSettings, link, notify, uniqueSlug } from "../services/common";
import { crud, date, found, httpUrl, id, optionalId, required, text } from "./shared";

const admin = (module: string, action: string) => ({ auth: "admin" as const, permission: `${module}:${action}` });
const customer = { auth: "customer" as const };
const image = "url thumbnailUrl width height alt";

export const cleanHtml = (html: string) =>
  sanitizeHtml(html, {
    allowedTags: ["p", "br", "h2", "h3", "h4", "strong", "b", "em", "i", "u", "ul", "ol", "li", "a", "blockquote", "img"],
    allowedAttributes: { a: ["href", "title", "rel", "target"], img: ["src", "alt"] },
    allowedSchemes: ["http", "https", "mailto"],
    transformTags: { a: sanitizeHtml.simpleTransform("a", { rel: "noopener noreferrer nofollow" }) },
  });

const assets = async (ids: (string | null | undefined)[]) => {
  const wanted = ids.filter(Boolean) as string[];
  if (wanted.length && (await MediaAsset.countDocuments({ _id: { $in: wanted }, owner: null })) !== new Set(wanted).size) throw bad("Image not found.");
};

// ---------- Blog ----------
crud({
  base: "/admin/blogs", module: "blog", entity: "blog", model: Blog,
  create: z.object({
    title: required(200),
    slug: z.string().trim().max(120).optional(),
    shortDescription: text(500).optional(),
    content: z.string().max(200_000).optional(),
    cover: optionalId,
    author: text(100).optional(),
    relatedProducts: z.array(id).max(20).optional(),
    status: z.enum(["draft", "published"]).optional(),
    publishedAt: date,
    seoTitle: text(120).optional(),
    seoDescription: text(320).optional(),
  }),
  statuses: ["draft", "published"],
  search: ["title", "author"],
  sorts: ["createdAt", "title", "publishedAt"],
  populate: [{ path: "cover", select: image }],
  prepare: async (data, existing) => {
    await assets([data.cover]);
    if (data.content !== undefined) data.content = cleanHtml(data.content);
    if (data.slug !== undefined || !existing) data.slug = await uniqueSlug(Blog, data.slug || data.title || existing.title, existing?._id);
    if ((data.status ?? existing?.status) === "published" && !(data.publishedAt ?? existing?.publishedAt)) data.publishedAt = new Date();
  },
});
const published = () => ({ status: "published", publishedAt: { $lte: new Date() } });
route({
  method: "GET", path: "/blogs",
  handler: (ctx) => list(Blog, ctx.query, { base: published(), search: ["title"], sorts: ["publishedAt"], select: "-content", populate: [{ path: "cover", select: image }] }),
});
route({
  method: "GET", path: "/blogs/:slug",
  handler: (ctx) =>
    found(
      Blog.findOne({ slug: ctx.params.slug, ...published() }).populate("cover", image)
        .populate({ path: "relatedProducts", match: { status: "active" }, select: "name slug price mrp thumbnail" }).lean(),
      "Article",
    ),
});

// ---------- Banners ----------
crud({
  base: "/admin/banners", module: "banners", entity: "banner", model: PromotionalBanner,
  create: z.object({
    heading: required(150),
    description: text(500).optional(),
    desktopImage: optionalId,
    mobileImage: optionalId,
    ctaLabel: text(40).optional(),
    linkType: z.enum(["none", "product", "category", "custom"]).optional(),
    link: z.union([httpUrl, z.string().regex(/^\/(?!\/)[\w\-./?=&%]*$/, "Use a path like /products/name or a full URL"), id]).optional(),
    placement: text(60).optional(),
    order: z.number().int().optional(),
    startsAt: date,
    expiresAt: date,
    status: z.enum(["active", "inactive"]).optional(),
  }),
  statuses: ["active", "inactive"],
  search: ["heading", "placement"],
  filters: ["status", "placement"],
  sorts: ["order", "createdAt"],
  populate: [{ path: "desktopImage", select: image }, { path: "mobileImage", select: image }],
  prepare: async (data, existing) => {
    await assets([data.desktopImage, data.mobileImage]);
    const merged = { ...existing?.toObject(), ...data };
    if (merged.startsAt && merged.expiresAt && merged.expiresAt <= merged.startsAt) throw bad("The end date must be after the start date.");
    if (merged.status !== "inactive" && !merged.desktopImage && merged.placement !== "strip") throw bad("Add a desktop image before activating the banner.");
  },
});
route({
  method: "PATCH", path: "/admin/banners/reorder", ...admin("banners", "update"),
  body: z.object({ items: z.array(z.object({ id, order: z.number().int() })).min(1).max(200) }),
  handler: async (ctx) => {
    await PromotionalBanner.bulkWrite(ctx.body.items.map((i: any) => ({ updateOne: { filter: { _id: i.id }, update: { order: i.order } } })));
    await audit(ctx, "banner.reorder", "banner", undefined, undefined, ctx.body.items);
    return { reordered: ctx.body.items.length };
  },
});
export const activeBanners = (placement?: string | null) => {
  const now = new Date();
  return PromotionalBanner.find({
    status: "active",
    ...(placement && { placement }),
    $and: [{ $or: [{ startsAt: null }, { startsAt: { $lte: now } }] }, { $or: [{ expiresAt: null }, { expiresAt: { $gt: now } }] }],
  }).sort({ order: 1 }).populate("desktopImage", image).populate("mobileImage", image).lean();
};
route({ method: "GET", path: "/banners", cache: "CONTENT", handler: (ctx) => activeBanners(ctx.query.get("placement")) });

// ---------- Testimonials (storefront "What our customers say") ----------
// Five starter entries are created once so the section is never empty; edit, disable or delete them in Admin -> Testimonials.
const STARTERS = [
  ["Priya S.", "Verified buyer", "Lovely quality and quick delivery. The packaging was neat and everything matched the photos."],
  ["Arjun M.", "Verified buyer", "Great prices and genuinely helpful support. My order arrived on time and well packed."],
  ["Divya R.", "Verified buyer", "Bought a gift here and it looked wonderful. Easy returns policy gave me real peace of mind."],
  ["Karthik V.", "Verified buyer", "Smooth checkout, secure payment and the product was exactly as described. Will order again."],
  ["Meena T.", "Verified buyer", "Good variety and honest pricing. This is now my go-to shop for everyday needs."],
];
async function ensureTestimonials() {
  if ((await nextSequence("testimonialSeed")) !== 1) return;
  await Testimonial.insertMany(STARTERS.map(([name, role, text], i) => ({ name, role, text, rating: 5, order: i, status: "active" })));
}
crud({
  base: "/admin/testimonials", module: "banners", entity: "testimonial", model: Testimonial,
  create: z.object({
    name: required(80),
    role: text(80).optional(),
    text: required(500),
    rating: z.number().int().min(1).max(5).optional(),
    avatar: optionalId,
    order: z.number().int().optional(),
    status: z.enum(["active", "inactive"]).optional(),
  }),
  statuses: ["active", "inactive"],
  search: ["name", "text"],
  filters: ["status"],
  sorts: ["order", "createdAt"],
  populate: [{ path: "avatar", select: image }],
  beforeList: ensureTestimonials,
  prepare: async (data) => { await assets([data.avatar]); },
});
route({
  method: "GET", path: "/testimonials", cache: "CONTENT",
  handler: async () => { await ensureTestimonials(); return Testimonial.find({ status: "active" }).sort({ order: 1, createdAt: 1 }).limit(24).populate("avatar", image).lean(); },
});

// Whole-section switch: stored in the homepage sections list (Settings -> Website) so both places agree.
const sectionVisible = async () => {
  const entry = ((await getSettings()).website.sections as any[]).find((x) => x.key === "testimonials");
  return entry ? entry.visible !== false : true;
};
route({ method: "GET", path: "/admin/testimonials-section", ...admin("banners", "view"), handler: async () => ({ visible: await sectionVisible() }) });
route({
  method: "PATCH", path: "/admin/testimonials-section", ...admin("banners", "update"), body: z.object({ visible: z.boolean() }).strict(),
  handler: async (ctx) => {
    const website = (await getSettings()).website;
    const sections: any[] = [...website.sections];
    const at = sections.findIndex((x) => x.key === "testimonials");
    if (at >= 0) sections[at] = { ...sections[at], visible: ctx.body.visible };
    else sections.push({ key: "testimonials", title: "", visible: ctx.body.visible });
    await StoreSettings.updateOne({ key: "store" }, { $set: { website: { ...website, sections } } }, { upsert: true });
    await audit(ctx, "testimonial.section", "testimonial", undefined, { visible: !ctx.body.visible }, { visible: ctx.body.visible });
    return { visible: ctx.body.visible };
  },
});

// ---------- Reviews ----------
async function refreshRating(productId: unknown) {
  const [stats] = await Review.aggregate([
    { $match: { product: productId, status: "approved" } },
    { $group: { _id: null, average: { $avg: "$rating" }, count: { $sum: 1 } } },
  ]);
  await Product.updateOne({ _id: productId }, { ratingAverage: Math.round((stats?.average ?? 0) * 10) / 10, ratingCount: stats?.count ?? 0 });
}

const reviewPopulate = [{ path: "product", select: "name slug" }, { path: "customer", select: "name email" }, { path: "images", select: "url thumbnailUrl" }];
route({
  method: "GET", path: "/admin/reviews", ...admin("reviews", "view"),
  handler: (ctx) => list(Review, ctx.query, { search: ["title", "body"], filters: ["status", "product", "rating"], sorts: ["createdAt", "rating"], populate: reviewPopulate }),
});
route({ method: "GET", path: "/admin/reviews/:id", ...admin("reviews", "view"), handler: (ctx) => found(Review.findById(ctx.params.id).populate(reviewPopulate), "Review") });
route({
  method: "PATCH", path: "/admin/reviews/:id/status", ...admin("reviews", "approve"), body: z.object({ status: z.enum(["pending", "approved", "hidden", "rejected"]) }),
  handler: async (ctx) => {
    const review = await found<any>(Review.findById(ctx.params.id), "Review");
    const before = review.status;
    review.status = ctx.body.status;
    await review.save();
    await refreshRating(review.product);
    await audit(ctx, "review.status", "review", review._id, { status: before }, { status: review.status });
    return review;
  },
});
route({
  method: "POST", path: "/admin/reviews/:id/reply", ...admin("reviews", "update"), body: z.object({ text: required(1000) }),
  handler: async (ctx) => found(Review.findByIdAndUpdate(ctx.params.id, { reply: { text: ctx.body.text, by: ctx.user.name, at: new Date() } }, { returnDocument: "after" }), "Review"),
});

const reviewBody = z.object({ rating: z.number().int().min(1).max(5), title: text(150).optional(), body: text(3000).optional(), images: z.array(id).max(5).optional() });
async function ownImages(ids: string[] | undefined, customerId: string) {
  if (ids?.length && (await MediaAsset.countDocuments({ _id: { $in: ids }, owner: customerId })) !== ids.length) throw bad("Invalid image.");
}
route({
  method: "GET", path: "/products/:id/reviews",
  handler: async (ctx) => {
    const product = await found<any>(Product.findById(ctx.params.id).select("ratingAverage ratingCount"), "Product");
    const result = await list(Review, ctx.query, {
      base: { product: product._id, status: "approved" }, filters: ["rating"], sorts: ["createdAt", "rating"],
      select: "rating title body images reply createdAt customer",
      populate: [{ path: "customer", select: "name" }, { path: "images", select: "url thumbnailUrl" }],
    });
    return { ...result, average: product.ratingAverage, count: product.ratingCount };
  },
});
// Lets the product page show the review form only to customers who may actually use it.
route({
  method: "GET", path: "/products/:id/reviews/eligibility", ...customer,
  handler: async (ctx) => {
    const orders = await Order.find({ customer: ctx.user.id, "items.product": ctx.params.id, deliveredAt: { $ne: null } }).select("_id").lean<any[]>();
    if (!orders.length) return { canReview: false, reason: "not_purchased" };
    const reviewed = await Review.find({ customer: ctx.user.id, product: ctx.params.id }).select("order").lean<any[]>();
    return orders.some((o) => !reviewed.some((r) => String(r.order) === String(o._id))) ? { canReview: true } : { canReview: false, reason: "already_reviewed" };
  },
});
route({
  method: "POST", path: "/products/:id/reviews", ...customer, body: reviewBody, status: 201,
  handler: async (ctx) => {
    await ownImages(ctx.body.images, ctx.user.id);
    // One review per delivered purchase.
    const orders = await Order.find({ customer: ctx.user.id, "items.product": ctx.params.id, deliveredAt: { $ne: null } }).select("_id").lean<any[]>();
    if (!orders.length) throw forbidden("Only customers who received this product can review it.");
    const reviewed = await Review.find({ customer: ctx.user.id, product: ctx.params.id }).select("order").lean<any[]>();
    const order = orders.find((o) => !reviewed.some((r) => String(r.order) === String(o._id)));
    if (!order) throw conflict("You have already reviewed this purchase.");
    const review = await Review.create({ ...ctx.body, product: ctx.params.id, customer: ctx.user.id, order: order._id });
    await alertOwner("review_submitted", String(review._id), `A ${review.rating}-star review is waiting for moderation.`);
    return review;
  },
});
const ownReview = (ctx: Ctx) => found<any>(Review.findOne({ _id: ctx.params.id, customer: ctx.user.id }), "Review");
route({
  method: "PATCH", path: "/reviews/:id", ...customer, body: reviewBody.partial(),
  handler: async (ctx) => {
    await ownImages(ctx.body.images, ctx.user.id);
    const review = await ownReview(ctx);
    review.set({ ...ctx.body, status: "pending" }); // edits are moderated again
    await review.save();
    await refreshRating(review.product);
    return review;
  },
});
route({
  method: "DELETE", path: "/reviews/:id", ...customer,
  handler: async (ctx) => {
    const review = await ownReview(ctx);
    await review.deleteOne();
    await refreshRating(review.product);
    return { deleted: true };
  },
});

// ---------- Support ----------
const ticketNumber = async () => `TKT-${String(await nextSequence("ticket")).padStart(5, "0")}`;
const messages = (ticket: unknown) => SupportMessage.find({ ticket }).sort({ createdAt: 1 }).populate("attachments", "url thumbnailUrl").lean();
const ticketBody = z.object({
  subject: required(200), message: required(4000), category: z.enum(["general", "order", "payment", "refund"]).optional(),
  orderId: id.optional(), attachments: z.array(id).max(5).optional(),
});

async function openTicket(data: any, who: { name: string; email: string; phone?: string; customer?: string }) {
  const { message, attachments, orderId, ...fields } = data;
  const ticket = await SupportTicket.create({ ...fields, ...who, order: orderId, number: await ticketNumber() });
  await alertOwner("ticket_created", ticket.number, `Support ticket ${ticket.number}: ${ticket.subject}`);
  await SupportMessage.create({ ticket: ticket._id, from: "customer", authorName: who.name, body: message, attachments: attachments ?? [] });
  return ticket;
}

route({
  method: "POST", path: "/support/tickets", ...customer, body: ticketBody, status: 201, limit: [10, 3600],
  handler: async (ctx) => {
    await ownImages(ctx.body.attachments, ctx.user.id);
    if (ctx.body.orderId) await found(Order.exists({ _id: ctx.body.orderId, customer: ctx.user.id }), "Order");
    return openTicket(ctx.body, { name: ctx.user.name, email: ctx.user.email, customer: ctx.user.id });
  },
});
route({
  method: "POST", path: "/contact", ...customer, status: 201, limit: [5, 3600],
  body: z.object({ phone: text(20).optional(), subject: required(200), message: required(4000) }),
  handler: async (ctx) => {
    const { phone, ...rest } = ctx.body;
    // Identity always comes from the signed-in account, never from the request body.
    const ticket = await openTicket(rest, { name: ctx.user.name, email: ctx.user.email, phone, customer: ctx.user.id });
    return { number: ticket.number };
  },
});
route({ method: "GET", path: "/support/tickets", ...customer, handler: (ctx) => list(SupportTicket, ctx.query, { base: { customer: ctx.user.id }, filters: ["status"], select: "-assignee" }) });
const ownTicket = (ctx: Ctx) => found<any>(SupportTicket.findOne({ _id: ctx.params.id, customer: ctx.user.id }).select("-assignee"), "Ticket");
route({
  method: "GET", path: "/support/tickets/:id", ...customer,
  handler: async (ctx) => {
    const ticket = await ownTicket(ctx);
    await SupportTicket.updateOne({ _id: ticket._id }, { customerReadAt: new Date() }, { timestamps: false });
    return { ...ticket.toObject(), messages: await messages(ticket._id) };
  },
});
const replyBody = z.object({ message: required(4000), attachments: z.array(id).max(5).optional() });
route({
  method: "POST", path: "/support/tickets/:id/reply", ...customer, body: replyBody, limit: [30, 3600],
  handler: async (ctx) => {
    await ownImages(ctx.body.attachments, ctx.user.id);
    const ticket = await ownTicket(ctx);
    const sent = await SupportMessage.create({ ticket: ticket._id, from: "customer", authorName: ctx.user.name, body: ctx.body.message, attachments: ctx.body.attachments ?? [] });
    await SupportTicket.updateOne({ _id: ticket._id }, { customerReadAt: new Date() });
    await alertOwner("ticket_reply", String(sent._id), `${ctx.user.name} replied on ${ticket.number} (${ticket.subject}): ${ctx.body.message.slice(0, 300)}`);
    if (ticket.status === "resolved") await SupportTicket.updateOne({ _id: ticket._id }, { status: "open" });
    return messages(ticket._id);
  },
});

/** Tickets with a message from the other side that this side has not opened yet. */
async function unread(side: "customer" | "admin", filter: Record<string, unknown>) {
  const tickets: any[] = await SupportTicket.find(filter).select("number subject customerReadAt adminReadAt").sort({ updatedAt: -1 }).limit(200).lean();
  const last = await SupportMessage.aggregate([
    { $match: { ticket: { $in: tickets.map((t) => t._id) }, from: side === "customer" ? "admin" : "customer" } },
    { $sort: { createdAt: -1 } },
    { $group: { _id: "$ticket", at: { $first: "$createdAt" }, body: { $first: "$body" }, name: { $first: "$authorName" } } },
  ]);
  const byTicket = new Map(last.map((m: any) => [String(m._id), m]));
  const items = tickets.flatMap((t) => {
    const m: any = byTicket.get(String(t._id));
    const readAt = side === "customer" ? t.customerReadAt : t.adminReadAt;
    if (!m || (readAt && new Date(readAt) >= new Date(m.at))) return [];
    return [{ id: String(t._id), number: t.number, subject: t.subject, from: m.name, preview: String(m.body).slice(0, 140), at: m.at }];
  });
  return { count: items.length, items: items.slice(0, 10) };
}
route({ method: "GET", path: "/support/unread", ...customer, handler: (ctx) => unread("customer", { customer: ctx.user.id }) });
route({ method: "GET", path: "/admin/support/unread", ...admin("support", "view"), handler: () => unread("admin", {}) });

const getTicket = (ctx: Ctx) => found<any>(SupportTicket.findById(ctx.params.id), "Ticket");
route({
  method: "GET", path: "/admin/support/tickets", ...admin("support", "view"),
  handler: (ctx) =>
    list(SupportTicket, ctx.query, {
      base: ctx.query.get("view") === "open" ? { status: { $ne: "resolved" } } : {},
      search: ["number", "subject", "email", "name"], filters: ["status", "priority", "category", "assignee"],
      populate: [{ path: "assignee", select: "name" }, { path: "order", select: "number" }],
    }),
});
route({
  method: "GET", path: "/admin/support/tickets/:id", ...admin("support", "view"),
  handler: async (ctx) => {
    const ticket = await found<any>(SupportTicket.findById(ctx.params.id).populate("assignee", "name").populate("order", "number").lean(), "Ticket");
    await SupportTicket.updateOne({ _id: ticket._id }, { adminReadAt: new Date() }, { timestamps: false });
    return { ...ticket, messages: await messages(ticket._id) };
  },
});
route({
  method: "POST", path: "/admin/support/tickets/:id/reply", ...admin("support", "update"), body: z.object({ message: required(4000) }),
  handler: async (ctx) => {
    const ticket = await getTicket(ctx);
    const reply = await SupportMessage.create({ ticket: ticket._id, from: "admin", authorName: ctx.user.name, body: ctx.body.message });
    if (ticket.status === "open") {
      ticket.status = "in_progress";
      await ticket.save();
    }
    await notify("support_reply", ticket.email, reply.id, { number: ticket.number, message: ctx.body.message, link: link(`/account/messages/${ticket._id}`) });
    return messages(ticket._id);
  },
});
for (const [path, schema] of [
  ["status", z.object({ status: z.enum(["open", "in_progress", "resolved"]) })],
  ["priority", z.object({ priority: z.enum(["low", "medium", "high"]) })],
  ["assign", z.object({ assignee: id.nullable() })],
] as const) {
  route({
    method: "PATCH", path: `/admin/support/tickets/:id/${path}`, ...admin("support", "update"), body: schema,
    handler: async (ctx) => {
      const ticket = await getTicket(ctx);
      if (ctx.body.assignee) await found(Admin.exists({ _id: ctx.body.assignee, status: "active" }), "Administrator");
      ticket.set(ctx.body);
      await ticket.save();
      await audit(ctx, `ticket.${path}`, "ticket", ticket._id, undefined, ctx.body);
      return ticket;
    },
  });
}

