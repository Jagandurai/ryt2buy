// Constants shared by server and admin UI. No secrets here.
export const MEDIA_PROFILES = {
  product: { label: "Product image", width: 1200, height: 1200 },
  variant: { label: "Variant image", width: 1200, height: 1200 },
  category: { label: "Category image", width: 800, height: 800 },
  categoryBanner: { label: "Category banner", width: 1920, height: 500 },
  bannerDesktop: { label: "Desktop banner", width: 1920, height: 600 },
  bannerMobile: { label: "Mobile banner", width: 800, height: 1000 },
  promoTall: { label: "Promo tile: tall (left)", width: 800, height: 1125 },
  promoSmall: { label: "Promo tile: small (top right)", width: 760, height: 570 },
  promoWide: { label: "Promo tile: wide (bottom right)", width: 1540, height: 570 },
  stripImage: { label: "Divider strip picture", width: 600, height: 0 },
  blog: { label: "Blog cover", width: 1600, height: 900 },
  logo: { label: "Logo", width: 600, height: 0 }, // height 0 = keep proportions
  favicon: { label: "Favicon", width: 512, height: 512 },
  attachment: { label: "Customer attachment", width: 1600, height: 0 },
  social: { label: "Social sharing image", width: 1200, height: 630 },
} as const;
export type MediaProfile = keyof typeof MEDIA_PROFILES;

export const MODULES = [
  "dashboard", "orders", "returns", "customers", "coupons", "categories", "products", "blog",
  "banners", "reviews", "support", "settings", "admins", "audit",
] as const;
export const ACTIONS = ["view", "create", "update", "delete", "export", "approve"] as const;
export type Permission = `${(typeof MODULES)[number]}:${(typeof ACTIONS)[number]}`;

export const ORDER_STATUSES = [
  "placed", "accepted", "confirmed", "processing", "packed", "shipped", "in_transit",
  "delivered", "cancelled", "return_requested", "returned",
] as const;
export type OrderStatus = (typeof ORDER_STATUSES)[number];

export const ORDER_TRANSITIONS: Record<OrderStatus, OrderStatus[]> = {
  placed: ["accepted", "cancelled"],
  accepted: ["confirmed", "cancelled"],
  confirmed: ["processing", "cancelled"],
  processing: ["packed", "cancelled"],
  packed: ["shipped", "cancelled"],
  shipped: ["in_transit", "delivered"],
  in_transit: ["delivered"],
  delivered: [],
  cancelled: [],
  return_requested: [],
  returned: [],
};

export const PAYMENT_STATUSES = ["pending", "paid", "failed", "cod_pending", "cod_collected", "partially_refunded", "refunded"] as const;
export const POLICY_SLUGS = ["privacy", "terms", "shipping", "returns", "refund", "cancellation"] as const;
