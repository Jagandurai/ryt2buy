import { Coupon, CouponUsage, Product, ProductVariant } from "../models";
import { bad, conflict } from "../http/errors";
import { getSettings } from "./common";
import { payments as provider } from "../providers/payment";

export type CartLine = { product: unknown; variant?: unknown; quantity: number };

/** Loads current prices, stock and availability from the database. Client prices are never used. */
export async function resolveLines(items: CartLine[]) {
  const products = await Product.find({ _id: { $in: items.map((i) => i.product) } }).populate("thumbnail", "url thumbnailUrl").lean<any[]>();
  const variants = await ProductVariant.find({ _id: { $in: items.map((i) => i.variant).filter(Boolean) } }).lean<any[]>();
  return items.map((item) => {
    const p = products.find((x) => String(x._id) === String(item.product));
    const v = item.variant ? variants.find((x) => String(x._id) === String(item.variant) && String(x.product) === String(item.product)) : null;
    const source = v ?? p;
    const available = !source ? 0 : p?.trackInventory === false ? Number.MAX_SAFE_INTEGER : source.stock - source.reserved;
    let problem = "";
    if (!p || p.status !== "active") problem = "This product is no longer available.";
    else if (p.hasVariants && !v) problem = "Please choose a variant.";
    else if (!p.hasVariants && item.variant) problem = "This product has no variants.";
    else if (v && v.status !== "active") problem = "This option is no longer available.";
    else if (available < item.quantity) problem = available <= 0 ? "Out of stock." : `Only ${available} left in stock.`;
    return {
      product: item.product,
      variant: item.variant ?? null,
      quantity: item.quantity,
      problem,
      available,
      name: (p?.name ?? "Unavailable product") as string,
      slug: (p?.slug ?? "") as string,
      variantLabel: v ? Object.entries(v.options).map(([k, val]) => `${k}: ${val}`).join(", ") : "",
      sku: (source?.sku ?? "") as string,
      image: (p?.thumbnail?.thumbnailUrl ?? "") as string,
      unitPrice: (source?.price ?? 0) as number,
      mrp: (source?.mrp ?? 0) as number,
      costPrice: (source?.costPrice ?? null) as number | null,
      category: p?.category,
      taxRate: (p?.gstRate ?? 0) as number,
      hsnCode: (p?.hsnCode ?? "") as string,
      codEnabled: Boolean(p?.codEnabled),
      returnable: Boolean(p?.returnable),
      returnDays: (p?.returnDays ?? 0) as number,
    };
  });
}
export type ResolvedLine = Awaited<ReturnType<typeof resolveLines>>[number];

export async function evaluateCoupon(code: string, lines: ResolvedLine[], customerId?: string) {
  const coupon = await Coupon.findOne({ code: code.trim().toUpperCase() }).lean<any>();
  const now = new Date();
  if (!coupon || coupon.status !== "active") throw bad("This coupon is not valid.");
  if (coupon.startsAt && coupon.startsAt > now) throw bad("This coupon is not active yet.");
  if (coupon.expiresAt && coupon.expiresAt < now) throw bad("This coupon has expired.");
  if (coupon.usageLimit && coupon.usedCount >= coupon.usageLimit) throw bad("This coupon has reached its usage limit.");
  if (customerId && coupon.perCustomerLimit) {
    const used = await CouponUsage.countDocuments({ coupon: coupon._id, customer: customerId, status: "used" });
    if (used >= coupon.perCustomerLimit) throw bad("You have already used this coupon.");
  }
  const restricted = coupon.products.length || coupon.categories.length;
  const amounts = lines.map((l) => {
    const eligible =
      !restricted ||
      coupon.products.some((id: unknown) => String(id) === String(l.product)) ||
      coupon.categories.some((id: unknown) => String(id) === String(l.category));
    return eligible ? l.unitPrice * l.quantity : 0;
  });
  const eligibleAmount = amounts.reduce((a, b) => a + b, 0);
  const subtotal = lines.reduce((a, l) => a + l.unitPrice * l.quantity, 0);
  if (!eligibleAmount) throw bad("This coupon does not apply to the items in your cart.");
  if (subtotal < coupon.minPurchase) throw bad("Your cart does not meet the minimum amount for this coupon.", { minPurchase: coupon.minPurchase });
  let discount: number = coupon.type === "percentage" ? Math.floor((eligibleAmount * coupon.value) / 100) : coupon.value;
  if (coupon.maxDiscount) discount = Math.min(discount, coupon.maxDiscount);
  discount = Math.min(discount, eligibleAmount);
  return { coupon, discount, amounts, eligibleAmount };
}

/** Splits an integer amount across weights without losing a single minor unit. */
export function allocate(total: number, weights: number[]) {
  const sum = weights.reduce((a, b) => a + b, 0);
  let seen = 0;
  let given = 0;
  return weights.map((w) => {
    seen += w;
    const upTo = sum ? Math.round((total * seen) / sum) : 0;
    const share = upTo - given;
    given = upTo;
    return share;
  });
}

export function codEligibility(lines: ResolvedLine[], settings: Record<string, any>, amount: number, pincode?: string) {
  const p = settings.payments;
  const reasons: string[] = [];
  if (!p.codEnabled) reasons.push("Cash on Delivery is not offered by this store.");
  const prepaid = lines.filter((l) => !l.codEnabled).map((l) => l.name);
  if (prepaid.length) reasons.push(`Prepaid only: ${prepaid.join(", ")}. Online payment is required for the entire order.`);
  if (p.codMin && amount < p.codMin) reasons.push("The order amount is below the Cash on Delivery minimum.");
  if (p.codMax && amount > p.codMax) reasons.push("The order amount is above the Cash on Delivery maximum.");
  if (pincode && p.codPincodes?.length && !p.codPincodes.includes(pincode)) reasons.push("Cash on Delivery is not available for this PIN code.");
  return { available: reasons.length === 0, reasons };
}

export function serviceability(settings: Record<string, any>, pincode: string) {
  const s = settings.shipping;
  return {
    serviceable: !s.pincodes?.length || (s.pincodes as string[]).includes(pincode),
    estimate: s.estimateMaxDays ? { minDays: s.estimateMinDays, maxDays: s.estimateMaxDays } : null,
  };
}

export const shippingCharge = (settings: Record<string, any>, amountAfterDiscount: number): number => {
  const { charge, freeThreshold } = settings.shipping;
  return freeThreshold && amountAfterDiscount >= freeThreshold ? 0 : charge;
};

export async function quote(
  items: CartLine[],
  o: { couponCode?: string; pincode?: string; paymentMethod?: "online" | "cod"; customerId?: string },
) {
  if (!items.length) throw bad("Your cart is empty.");
  const settings = await getSettings();
  const lines = await resolveLines(items);
  const problems = lines.filter((l) => l.problem).map((l) => ({ product: String(l.product), name: l.name, message: l.problem }));
  if (problems.length) throw conflict(problems.map((p) => `${p.name}: ${p.message}`).join(" "), problems);

  const subtotal = lines.reduce((a, l) => a + l.unitPrice * l.quantity, 0);
  let coupon: any = null;
  let discounts = lines.map(() => 0);
  let discount = 0;
  if (o.couponCode && settings.features.coupons) {
    const result = await evaluateCoupon(o.couponCode, lines, o.customerId);
    coupon = result.coupon;
    discount = result.discount;
    discounts = allocate(discount, result.amounts);
  }
  const inclusive: boolean = settings.tax.pricesIncludeTax;
  const priced = lines.map((l, i) => {
    const net = l.unitPrice * l.quantity - discounts[i];
    const tax = Math.round(inclusive ? (net * l.taxRate) / (100 + l.taxRate) : (net * l.taxRate) / 100);
    return { ...l, discount: discounts[i], tax, total: inclusive ? net : net + tax };
  });
  const tax = priced.reduce((a, l) => a + l.tax, 0);
  const itemsTotal = priced.reduce((a, l) => a + l.total, 0);
  const shipping = shippingCharge(settings, subtotal - discount);

  if (o.pincode && !serviceability(settings, o.pincode).serviceable) throw bad("We do not deliver to this PIN code yet.");
  const cod = codEligibility(lines, settings, itemsTotal + shipping, o.pincode);
  if (o.paymentMethod === "cod" && !cod.available) throw bad(cod.reasons.join(" "), { reasons: cod.reasons });
  const online = Boolean(settings.payments.onlineEnabled && provider().configured());
  if (o.paymentMethod === "online" && !online) throw bad("Online payment is currently unavailable.");
  const codCharge: number = o.paymentMethod === "cod" ? settings.payments.codCharge : 0;

  return {
    lines: priced,
    subtotal,
    discount,
    tax,
    pricesIncludeTax: inclusive,
    shippingCharge: shipping,
    codCharge,
    total: itemsTotal + shipping + codCharge,
    currency: settings.general.currency as string,
    coupon,
    paymentMethods: { online, cod: cod.available, codReasons: cod.reasons, codCharge: settings.payments.codCharge as number },
  };
}
