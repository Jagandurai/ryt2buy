import mongoose, { Schema, type Model } from "mongoose";
import { ORDER_STATUSES, PAYMENT_STATUSES } from "@/shared/constants";

const Id = Schema.Types.ObjectId;
const Any = Schema.Types.Mixed;
const ref = (name: string, required = false) => ({ type: Id, ref: name, required, index: true });
const money = { type: Number, min: 0, default: 0, validate: (v: number | null) => v == null || Number.isInteger(v) }; // integer minor units
const str = { type: String, trim: true, default: "" };
const req = { type: String, trim: true, required: true };
const flag = (value = false) => ({ type: Boolean, default: value });
const oneOf = (values: readonly string[], value = values[0]) => ({ type: String, enum: values, default: value, index: true });
const seo = { seoTitle: str, seoDescription: str };
const history = [{ _id: false, status: String, note: String, by: String, actor: String, at: { type: Date, default: Date.now } }];
const dims = { weightGrams: { type: Number, default: 0 }, lengthCm: Number, widthCm: Number, heightCm: Number };

function model(name: string, definition: Record<string, unknown>, extend?: (s: Schema) => void): Model<any> {
  if (mongoose.models[name]) {
    if (process.env.NODE_ENV !== "development") return mongoose.models[name];
    mongoose.deleteModel(name); // hot reload: otherwise the old schema stays until the server restarts
  }
  const schema = new Schema(definition as any, { timestamps: true, minimize: false });
  extend?.(schema);
  return mongoose.model(name, schema) as unknown as Model<any>;
}

export const Admin = model("Admin", {
  name: req,
  email: { ...req, lowercase: true, unique: true },
  passwordHash: { ...req, select: false },
  role: ref("Role", true),
  status: oneOf(["active", "inactive"]),
  failedLogins: { type: Number, default: 0 },
  lockedUntil: Date,
  twoFactorEnabled: flag(),
  twoFactorSecret: { type: String, select: false },
  recoveryCodes: { type: [String], select: false },
  lastLoginAt: Date,
});

export const Role = model("Role", {
  name: { ...req, unique: true },
  permissions: [String],
  system: flag(),
});

export const Session = model("Session", {
  tokenHash: { ...req, unique: true },
  kind: oneOf(["admin", "customer"]),
  userId: { type: Id, required: true, index: true },
  ip: String,
  userAgent: String,
  lastSeenAt: Date,
  reauthAt: Date,
  expiresAt: { type: Date, required: true, expires: 0 },
});

export const Customer = model("Customer", {
  name: req,
  email: { ...req, lowercase: true, unique: true },
  phone: str,
  passwordHash: { type: String, select: false },
  googleId: { type: String, unique: true, sparse: true },
  avatar: String,
  emailVerified: flag(),
  status: oneOf(["active", "inactive"]),
  failedLogins: { type: Number, default: 0 },
  lockedUntil: Date,
});

export const Address = model("Address", {
  customer: ref("Customer", true),
  name: req,
  phone: req,
  line1: req,
  line2: str,
  city: req,
  state: req,
  pincode: req,
  country: req,
  isDefault: flag(),
});

export const Category = model("Category", {
  name: req,
  slug: { ...req, unique: true },
  description: str,
  parent: { ...ref("Category"), default: null },
  image: { type: Id, ref: "MediaAsset", default: null },
  banner: { type: Id, ref: "MediaAsset", default: null },
  imageAlt: str,
  showOnHomepage: flag(false),
  featured: flag(false),
  order: { type: Number, default: 0 },
  status: oneOf(["active", "inactive", "archived"]),
  hidden: flag(), // left out of store menus, but its products stay on sale
  ...seo,
});

export const Product = model(
  "Product",
  {
    name: req,
    slug: { ...req, unique: true },
    brand: str,
    gender: { type: String, enum: ["men", "women", "kids"] },
    shortDescription: str,
    description: str,
    specifications: [{ _id: false, name: String, value: String }],
    category: ref("Category", true),
    images: [{ type: Id, ref: "MediaAsset" }],
    thumbnail: { type: Id, ref: "MediaAsset", default: null },
    video: { type: Id, ref: "MediaAsset", default: null },
    mrp: money,
    price: money,
    costPrice: { ...money, default: null },
    sku: { type: String, trim: true },
    barcode: str,
    stock: { type: Number, min: 0, default: 0 },
    reserved: { type: Number, min: 0, default: 0 },
    lowStockThreshold: { type: Number, min: 0, default: 10 },
    trackInventory: flag(true),
    stockAlert: str, // "", "low" or "out": the alert already sent for the current shortage
    attributes: [{ _id: false, name: String, values: [String] }],
    hasVariants: flag(),
    shipping: dims,
    gstRate: { type: Number, min: 0, max: 100, default: 0 },
    hsnCode: str,
    codEnabled: flag(false),
    returnable: flag(false),
    returnDays: { type: Number, min: 0, default: 0 },
    featured: flag(),
    newArrival: flag(),
    topSelling: flag(),
    soldCount: { type: Number, default: 0 },
    ratingAverage: { type: Number, default: 0 },
    ratingCount: { type: Number, default: 0 },
    status: oneOf(["draft", "active", "inactive", "archived"]),
    ...seo,
  },
  (s) => {
    s.index({ sku: 1 }, { unique: true, partialFilterExpression: { sku: { $type: "string" } } });
    s.index({ status: 1, price: 1 });
  },
);

export const ProductVariant = model(
  "ProductVariant",
  {
    product: ref("Product", true),
    sku: { ...req, unique: true },
    options: { type: Any, required: true }, // { attributeName: value }
    mrp: money,
    price: money,
    costPrice: { ...money, default: null },
    stock: { type: Number, min: 0, default: 0 },
    reserved: { type: Number, min: 0, default: 0 },
    stockAlert: str,
    images: [{ type: Id, ref: "MediaAsset" }],
    shipping: dims,
    status: oneOf(["active", "inactive", "archived"]),
  },
);

export const InventoryTransaction = model("InventoryTransaction", {
  product: ref("Product", true),
  variant: ref("ProductVariant"),
  type: oneOf(["adjustment", "reserve", "release", "sale", "restore_cancel", "restore_return", "initial", "received", "damaged", "lost", "expired", "correction"]),
  quantity: { type: Number, required: true },
  stockBefore: Number,
  stockAfter: Number,
  reservedBefore: Number,
  reservedAfter: Number,
  productName: str,
  sku: str,
  reason: str,
  order: ref("Order"),
  note: str,
  by: str,
  key: { type: String }, // one manual adjustment per key
}, (s) => {
  s.index({ key: 1 }, { unique: true, partialFilterExpression: { key: { $type: "string" } } });
});

export const MediaAsset = model("MediaAsset", {
  kind: oneOf(["image", "video"]),
  profile: str,
  publicId: req,
  url: req,
  thumbnailUrl: str,
  originalPublicId: str,
  originalUrl: str,
  alt: str,
  format: String,
  width: Number,
  height: Number,
  duration: Number,
  bytes: Number,
  originalBytes: Number,
  crop: Any, // percentages of the original: { x, y, width, height }
  status: oneOf(["ready", "processing", "failed"]),
  owner: { type: Id, default: null }, // set for customer uploads
  uploadedBy: str,
});

export const Cart = model("Cart", {
  customer: { ...ref("Customer", true), unique: true },
  items: [{ product: { type: Id, ref: "Product" }, variant: { type: Id, ref: "ProductVariant", default: null }, quantity: { type: Number, min: 1 } }],
  couponCode: str,
});

export const Wishlist = model("Wishlist", {
  customer: { ...ref("Customer", true), unique: true },
  products: [{ type: Id, ref: "Product" }],
});

const orderItem = {
  product: { type: Id, ref: "Product" },
  variant: { type: Id, ref: "ProductVariant", default: null },
  name: String,
  variantLabel: String,
  sku: String,
  image: String,
  quantity: Number,
  unitPrice: Number,
  mrp: Number,
  costPrice: Number,
  discount: Number,
  taxRate: Number,
  tax: Number,
  total: Number, // amount paid for this line, tax included
  hsnCode: String,
  returnable: Boolean,
  returnDays: Number,
  returnedQuantity: { type: Number, default: 0 },
  untracked: Boolean, // inventory tracking was off when this line was ordered
};

export const Order = model(
  "Order",
  {
    number: { ...req, unique: true },
    customer: ref("Customer", true),
    customerSnapshot: { name: String, email: String, phone: String },
    items: [orderItem],
    address: Any,
    subtotal: money,
    discount: money,
    tax: money,
    pricesIncludeTax: Boolean,
    shippingCharge: money,
    codCharge: money,
    total: money,
    currency: String,
    coupon: Any,
    paymentMethod: oneOf(["online", "cod", "wallet"]),
    paymentStatus: oneOf(PAYMENT_STATUSES),
    status: oneOf(ORDER_STATUSES),
    stockState: oneOf(["reserved", "committed", "released", "none"], "none"),
    reservationExpiresAt: Date,
    reservedAt: Date,
    walletAmount: money, // part of the total paid from the wallet
    walletReversed: flag(), // returned because the order was never fulfilled
    walletRefundConsent: flag(),
    refundRequired: str, // "", "out_of_stock" or "cancelled"
    reservationReleaseReason: str,
    expired: flag(), // cancelled automatically because it was never paid
    needsAttention: str,
    refundedAmount: money,
    cancellationReason: str,
    deliveredAt: Date,
    invoice: { number: String, issuedAt: Date },
    idempotencyKey: String,
    timeline: history,
    notes: [{ text: String, by: String, at: { type: Date, default: Date.now } }],
  },
  (s) => {
    s.index({ customer: 1, idempotencyKey: 1 }, { unique: true, partialFilterExpression: { idempotencyKey: { $type: "string" } } });
    s.index({ createdAt: -1 });
    s.index({ stockState: 1, reservationExpiresAt: 1 });
  },
);

export const Payment = model("Payment", {
  order: ref("Order", true),
  provider: req,
  providerOrderId: { type: String, index: true },
  providerPaymentId: { type: String, unique: true, sparse: true },
  amount: money,
  currency: String,
  method: oneOf(["online", "cod"]),
  status: oneOf(["created", "paid", "failed", "collected"]),
  failureReason: String,
  paidAt: Date,
});

export const Shipment = model("Shipment", {
  order: { ...ref("Order", true), unique: true },
  courier: req,
  trackingNumber: req,
  trackingUrl: str,
  shippedAt: Date,
  estimatedDelivery: Date,
  status: oneOf(["shipped", "in_transit", "delivered"]),
  history,
});

export const Coupon = model("Coupon", {
  code: { ...req, uppercase: true, unique: true },
  description: str,
  type: oneOf(["percentage", "fixed"]),
  value: { type: Number, required: true, min: 1 }, // percent, or minor units
  minPurchase: money,
  maxDiscount: money, // 0 = no cap
  startsAt: Date,
  expiresAt: Date,
  usageLimit: { type: Number, default: 0 }, // 0 = unlimited
  perCustomerLimit: { type: Number, default: 0 },
  usedCount: { type: Number, default: 0 },
  products: [{ type: Id, ref: "Product" }],
  categories: [{ type: Id, ref: "Category" }],
  status: oneOf(["active", "inactive"]),
});

export const CouponUsage = model("CouponUsage", {
  coupon: ref("Coupon", true),
  customer: ref("Customer", true),
  order: ref("Order", true),
  discount: money,
  status: oneOf(["used", "released"]),
});

export const ReturnRequest = model("ReturnRequest", {
  number: { ...req, unique: true },
  order: ref("Order", true),
  customer: ref("Customer", true),
  items: [{ _id: false, itemId: Id, name: String, quantity: Number, amount: Number, restocked: Boolean }],
  reason: req,
  images: [{ type: Id, ref: "MediaAsset" }],
  status: oneOf(["requested", "approved", "rejected", "pickup_scheduled", "received", "inspected", "refunded"]),
  pickup: Any,
  inspection: Any,
  refundableAmount: money,
  refundedAmount: money,
  timeline: history,
});

export const Refund = model("Refund", {
  order: ref("Order", true),
  returnRequest: ref("ReturnRequest"),
  payment: ref("Payment"),
  amount: money,
  method: oneOf(["gateway", "manual", "wallet"]),
  history,
  reference: str,
  status: oneOf(["pending", "processed", "failed"]),
  idempotencyKey: { ...req, unique: true },
  by: str,
});

export const Review = model(
  "Review",
  {
    product: ref("Product", true),
    customer: ref("Customer", true),
    order: ref("Order", true),
    rating: { type: Number, min: 1, max: 5, required: true },
    title: str,
    body: str,
    images: [{ type: Id, ref: "MediaAsset" }],
    status: oneOf(["pending", "approved", "hidden", "rejected"]),
    reply: { text: String, by: String, at: Date },
  },
  (s) => s.index({ customer: 1, product: 1, order: 1 }, { unique: true }),
);

export const SupportTicket = model("SupportTicket", {
  number: { ...req, unique: true },
  customer: ref("Customer"),
  name: req,
  email: { ...req, lowercase: true },
  phone: str,
  order: ref("Order"),
  subject: req,
  category: oneOf(["general", "order", "payment", "refund"]),
  priority: oneOf(["low", "medium", "high"], "medium"),
  status: oneOf(["open", "in_progress", "resolved"]),
  assignee: ref("Admin"),
  customerReadAt: Date,
  adminReadAt: Date,
});

export const SupportMessage = model("SupportMessage", {
  ticket: ref("SupportTicket", true),
  from: oneOf(["customer", "admin"]),
  authorName: String,
  body: req,
  attachments: [{ type: Id, ref: "MediaAsset" }],
});

export const Blog = model("Blog", {
  title: req,
  slug: { ...req, unique: true },
  shortDescription: str,
  content: str,
  cover: { type: Id, ref: "MediaAsset", default: null },
  author: str,
  relatedProducts: [{ type: Id, ref: "Product" }],
  status: oneOf(["draft", "published"]),
  publishedAt: Date,
  ...seo,
});

export const PromotionalBanner = model("PromotionalBanner", {
  heading: req,
  description: str,
  desktopImage: { type: Id, ref: "MediaAsset", default: null },
  mobileImage: { type: Id, ref: "MediaAsset", default: null },
  ctaLabel: str,
  linkType: oneOf(["none", "product", "category", "custom"]),
  link: str,
  placement: str,
  order: { type: Number, default: 0 },
  startsAt: Date,
  expiresAt: Date,
  status: oneOf(["active", "inactive"]),
});

export const Testimonial = model("Testimonial", {
  name: req,
  role: str,
  text: req,
  rating: { type: Number, default: 5, min: 1, max: 5 },
  avatar: { type: Id, ref: "MediaAsset", default: null },
  order: { type: Number, default: 0 },
  status: oneOf(["active", "inactive"]),
});

export const StoreSettings = model("StoreSettings", {
  key: { ...req, unique: true },
  general: Any,
  payments: Any,
  shipping: Any,
  tax: Any,
  notifications: Any,
  alerts: Any,
  features: Any,
  policies: Any,
  website: Any,
  seo: Any,
  maintenance: Any,
});

export const AuditLog = model("AuditLog", {
  actorId: { type: Id, index: true },
  actorName: String,
  action: { type: String, index: true },
  entity: { type: String, index: true },
  entityId: String,
  before: Any,
  after: Any,
  ip: String,
});

export const Notification = model("Notification", {
  dedupeKey: { ...req, unique: true },
  event: String,
  to: String,
  subject: String,
  status: oneOf(["pending", "sent", "failed", "skipped"]),
  body: { type: String, select: false }, // encrypted, removed once sent
  attempts: { type: Number, default: 0 },
  error: String,
  sentAt: Date,
});

export const WebhookEvent = model(
  "WebhookEvent",
  {
    provider: req, eventId: req, type: String, status: oneOf(["received", "processed", "failed"]), error: String,
    providerOrderId: { type: String, index: true }, providerPaymentId: String, providerRefundId: String,
    amount: Number, currency: String, attempts: { type: Number, default: 0 }, processedAt: Date,
  },
  (s) => s.index({ provider: 1, eventId: 1 }, { unique: true }),
);

export const PasswordResetToken = model("PasswordResetToken", {
  tokenHash: { ...req, unique: true },
  purpose: oneOf(["reset", "verify"]),
  kind: oneOf(["admin", "customer"]),
  userId: { type: Id, required: true },
  expiresAt: { type: Date, required: true, expires: 0 },
  usedAt: Date,
});

export const Counter = model("Counter", { key: { ...req, unique: true }, value: { type: Number, default: 0 } });
export const RateLimit = model("RateLimit", {
  key: { ...req, unique: true },
  count: { type: Number, default: 0 },
  expiresAt: { type: Date, expires: 0 },
});

export const WalletAccount = model("WalletAccount", {
  customer: { ...ref("Customer", true), unique: true },
  balance: { type: Number, required: true, default: 0, min: 0, validate: Number.isInteger },
});

export const WalletTransaction = model(
  "WalletTransaction",
  {
    customer: ref("Customer", true),
    type: oneOf(["topup", "refund", "payment", "payment_reversal", "admin_credit", "admin_debit"]),
    amount: { type: Number, required: true },
    balanceAfter: { type: Number, required: true, min: 0 },
    order: ref("Order"),
    reference: str,
    reason: str,
    by: str,
    idempotencyKey: { ...req, unique: true },
  },
  (s) => {
    s.index({ customer: 1, createdAt: -1 });
    // The ledger is append-only: corrections are new entries.
    const refuse = () => {
      throw new Error("Wallet ledger entries cannot be changed or deleted.");
    };
    s.pre(["updateOne", "updateMany", "findOneAndUpdate", "replaceOne", "findOneAndReplace", "deleteOne", "deleteMany", "findOneAndDelete"], refuse);
    s.pre("deleteOne", { document: true, query: false }, refuse);
    s.pre("save", function () {
      if (!this.isNew) refuse();
    });
  },
);

export const WalletTopup = model("WalletTopup", {
  customer: ref("Customer", true),
  providerOrderId: { ...req, unique: true },
  providerPaymentId: { type: String, unique: true, sparse: true },
  amount: money,
  currency: String,
  status: oneOf(["created", "credited"]),
});

export const BackgroundJob = model(
  "BackgroundJob",
  {
    type: req,
    payload: Any,
    status: oneOf(["pending", "processing", "completed", "failed", "retrying", "dead"]),
    attempts: { type: Number, default: 0 },
    maxAttempts: Number,
    nextRunAt: Date,
    completedAt: Date,
    lastError: String,
    dedupeKey: { ...req, unique: true },
  },
  (s) => s.index({ status: 1, nextRunAt: 1 }),
);
export const ScheduledRun = model("ScheduledRun", {
  job: { type: String, index: true },
  status: oneOf(["running", "success", "failed", "skipped"]),
  processed: { type: Number, default: 0 },
  durationMs: Number,
  error: String,
  expiresAt: { type: Date, expires: 0 },
});
export const Lock = model("Lock", { key: { ...req, unique: true }, owner: String, expiresAt: { type: Date, expires: 0 } });

export async function nextSequence(key: string, session?: mongoose.ClientSession) {
  const doc = await Counter.findOneAndUpdate({ key }, { $inc: { value: 1 } }, { upsert: true, returnDocument: "after", session });
  return doc!.value as number;
}

/** Transactions cannot create collections reliably, so set everything up once. */
export async function syncModels() {
  for (const m of Object.values(mongoose.models)) await m.init();
}
