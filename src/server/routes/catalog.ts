import { z } from "zod";
import Papa from "papaparse";
import { route, type Ctx } from "../http/router";
import { Category, InventoryTransaction, MediaAsset, Order, Product, ProductVariant } from "../models";
import { tx } from "../db";
import { bad, conflict, notFound } from "../http/errors";
import { csvResponse, escapeRegex, list, toCsv } from "../http/query";
import { alertOwner, audit, escapeHtml, getSettings, slugify, uniqueSlug } from "../services/common";
import { cleanHtml } from "./content";
import { checkStockAlerts, moveStock } from "../services/inventory";
import { found, id, money, optionalId, required, text } from "./shared";

const admin = (module: string, action: string) => ({ auth: "admin" as const, permission: `${module}:${action}` });
const slug = z.string().trim().max(120).optional();
const seo = { seoTitle: text(120).optional(), seoDescription: text(320).optional() };

// ---------- Categories ----------
const category = z.object({
  name: required(100),
  slug,
  description: text(2000).optional(),
  parent: optionalId,
  image: optionalId,
  banner: optionalId,
  imageAlt: text(200).optional(),
  showOnHomepage: z.boolean().optional(),
  featured: z.boolean().optional(),
  order: z.number().int().optional(),
  status: z.enum(["active", "inactive", "archived"]).optional(),
  hidden: z.boolean().optional(),
  ...seo,
});

async function saveCategory(ctx: Ctx, doc: any) {
  const data = ctx.body;
  const before = doc.isNew ? undefined : doc.toObject();
  if (data.parent) {
    // Walk up from the new parent: meeting this category again would create a cycle.
    let cursor: string | null = data.parent;
    for (let depth = 0; cursor; depth++) {
      if (cursor === doc.id || depth > 20) throw bad("A category cannot be placed inside itself.");
      const parent: any = await found(Category.findById(cursor).select("parent").lean(), "Parent category");
      cursor = parent.parent ? String(parent.parent) : null;
    }
    if (data.parent !== String(doc.parent ?? "") && (await Category.exists({ _id: data.parent, status: "archived" }))) {
      throw bad("Restore the archived category before placing others inside it.");
    }
  }
  const parent = data.parent !== undefined ? data.parent : doc.parent;
  const moved = !doc.isNew && data.parent !== undefined && String(data.parent ?? "") !== String(doc.parent ?? "");
  // Names are unique among siblings, whatever their capitals.
  if (doc.isNew || moved || (data.name && data.name !== doc.name)) {
    const same = new RegExp(`^${escapeRegex(data.name ?? doc.name)}$`, "i");
    if (await Category.exists({ parent: parent || null, name: same, _id: { $ne: doc._id } })) {
      throw conflict("A category with this name already exists at this level.");
    }
  }
  if (data.slug) {
    // A hand-typed address is never silently changed.
    if (slugify(data.slug) !== data.slug) throw bad("Use only letters, numbers and hyphens in the URL slug.");
    if (await Category.exists({ slug: data.slug, _id: { $ne: doc._id } })) throw conflict("This URL slug is already used.");
  } else if (data.slug !== undefined || doc.isNew) {
    data.slug = await uniqueSlug(Category, data.name || doc.name, doc._id);
  }
  // New and moved categories go to the end of their siblings.
  if ((doc.isNew || moved) && data.order === undefined) {
    const lastSibling: any = await Category.findOne({ parent: parent || null, _id: { $ne: doc._id } }).sort({ order: -1 }).select("order").lean();
    data.order = lastSibling ? lastSibling.order + 1 : 0;
  }
  doc.set(data);
  await doc.save();
  await audit(ctx, `category.${before ? "update" : "create"}`, "category", doc._id, before, doc);
  return doc;
}

const allCategories = (filter = {}) => Category.find(filter).sort({ order: 1, name: 1 }).populate("image banner", "url thumbnailUrl originalUrl").lean<any[]>();
const toTree = (rows: any[], parent: string | null = null): any[] =>
  rows.filter((r) => String(r.parent ?? "") === (parent ?? "")).map((r) => ({ ...r, children: toTree(rows, String(r._id)) }));

route({
  method: "GET", path: "/admin/categories", ...admin("categories", "view"),
  handler: (ctx) =>
    list(Category, ctx.query, {
      search: ["name", "slug"], filters: ["status", "parent"], sorts: ["name", "order", "createdAt"],
      populate: [{ path: "parent", select: "name" }, { path: "image", select: "url thumbnailUrl" }],
    }),
});
route({ method: "POST", path: "/admin/categories", ...admin("categories", "create"), body: category.strict(), status: 201, handler: (ctx) => saveCategory(ctx, new Category()) });
route({
  method: "GET", path: "/admin/categories/tree", ...admin("categories", "view"),
  handler: async () => {
    const [rows, counts] = await Promise.all([
      allCategories(),
      Product.aggregate([{ $match: { status: { $ne: "archived" } } }, { $group: { _id: "$category", n: { $sum: 1 } } }]),
    ]);
    const direct = new Map(counts.map((c) => [String(c._id), c.n as number]));
    // A product has one category, so adding up a branch never counts it twice.
    const count = (node: any): any => {
      const children = node.children.map(count);
      const directProducts = direct.get(String(node._id)) ?? 0;
      return { ...node, children, directProducts, totalProducts: children.reduce((sum: number, c: any) => sum + c.totalProducts, directProducts) };
    };
    return toTree(rows).map(count);
  },
});
route({
  method: "GET", path: "/admin/categories/:id", ...admin("categories", "view"),
  handler: (ctx) => found(Category.findById(ctx.params.id).populate("image"), "Category"),
});
route({
  method: "PATCH", path: "/admin/categories/:id", ...admin("categories", "update"), body: category.partial().strict(),
  handler: async (ctx) => saveCategory(ctx, await found(Category.findById(ctx.params.id), "Category")),
});
route({
  method: "PATCH", path: "/admin/categories/:id/status", ...admin("categories", "update"), body: z.object({ status: z.enum(["active", "inactive", "archived"]) }),
  handler: async (ctx) => saveCategory(ctx, await found(Category.findById(ctx.params.id), "Category")),
});
route({
  method: "PATCH", path: "/admin/categories/reorder", ...admin("categories", "update"),
  body: z.object({ items: z.array(z.object({ id, order: z.number().int() })).min(1).max(500) }),
  handler: async (ctx) => {
    await Category.bulkWrite(ctx.body.items.map((i: any) => ({ updateOne: { filter: { _id: i.id }, update: { order: i.order } } })));
    await audit(ctx, "category.reorder", "category", undefined, undefined, ctx.body.items);
    return { reordered: ctx.body.items.length };
  },
});
route({
  method: "DELETE", path: "/admin/categories/:id", ...admin("categories", "delete"),
  handler: async (ctx) => {
    const doc = await found<any>(Category.findById(ctx.params.id), "Category");
    if (await Category.exists({ parent: doc._id })) throw conflict("Delete or move its subcategories first.");
    if (await Product.exists({ category: doc._id })) throw conflict("Move its products to another category first, or hide this category instead.");
    await doc.deleteOne();
    await audit(ctx, "category.delete", "category", doc._id, doc);
    return { deleted: true };
  },
});

// ---------- Products ----------
const shipping = z.object({
  weightGrams: z.number().int().min(0).optional(),
  lengthCm: z.number().min(0).nullable().optional(),
  widthCm: z.number().min(0).nullable().optional(),
  heightCm: z.number().min(0).nullable().optional(),
});
const product = z.object({
  name: required(200),
  slug,
  brand: text(100).optional(),
  gender: z.enum(["men", "women", "kids"]).nullable().optional(),
  shortDescription: text(500).optional(),
  description: text(20000).optional(),
  specifications: z.array(z.object({ name: required(100), value: required(500) })).max(100).optional(),
  category: id,
  images: z.array(id).max(20).optional(),
  thumbnail: optionalId,
  video: optionalId,
  mrp: money,
  price: money,
  costPrice: money.nullable().optional(),
  sku: text(64).optional(),
  barcode: text(64).optional(),
  stock: z.number().int().min(0).optional(), // opening stock only
  lowStockThreshold: z.number().int().min(0).optional(),
  trackInventory: z.boolean().optional(),
  attributes: z.array(z.object({ name: required(50), values: z.array(required(100)).min(1).max(50) })).max(10).optional(),
  hasVariants: z.boolean().optional(),
  shipping: shipping.optional(),
  gstRate: z.number().min(0).max(100).optional(),
  hsnCode: text(20).optional(),
  codEnabled: z.boolean().optional(),
  returnable: z.boolean().optional(),
  returnDays: z.number().int().min(0).max(365).optional(),
  featured: z.boolean().optional(),
  newArrival: z.boolean().optional(),
  topSelling: z.boolean().optional(),
  status: z.enum(["draft", "active", "inactive", "archived"]).optional(),
  ...seo,
});

/** A product can only be filed where every level up to the top is active. */
async function usableCategory(categoryId: string) {
  let cursor: unknown = categoryId;
  for (let depth = 0; cursor; depth++) {
    const row: any = await found(Category.findById(cursor).select("parent status").lean(), "Category");
    if (row.status !== "active" || depth > 20) throw bad("That category, or one above it, is not active.");
    cursor = row.parent;
  }
}

async function checkProduct(data: any, doc: any) {
  if (data.category) {
    if (data.category !== String(doc.category ?? "")) await usableCategory(data.category);
  }
  const price = data.price ?? doc.price;
  const mrp = data.mrp ?? doc.mrp;
  if (price > mrp) throw bad("Selling price cannot be higher than MRP.");
  if (data.images && (await MediaAsset.countDocuments({ _id: { $in: data.images }, kind: "image", owner: null })) !== new Set(data.images).size) {
    throw bad("One of the images does not exist.");
  }
  if (data.video) await found(MediaAsset.exists({ _id: data.video, kind: "video" }), "Video");
  const images: string[] = data.images ?? doc.images.map(String);
  const thumbnail = data.thumbnail !== undefined ? data.thumbnail : doc.thumbnail && String(doc.thumbnail);
  data.thumbnail = thumbnail && images.includes(thumbnail) ? thumbnail : (images[0] ?? null);
}

async function skuTaken(sku: string, productId?: unknown, variantId?: unknown) {
  return (
    (await Product.exists({ sku, _id: { $ne: productId } })) || (await ProductVariant.exists({ sku, _id: { $ne: variantId } }))
  );
}

async function saveProduct(ctx: Ctx, doc: any) {
  const data = { ...ctx.body };
  const isNew = doc.isNew;
  const before = isNew ? undefined : doc.toObject();
  const opening = isNew ? (data.stock ?? 0) : 0;
  delete data.stock; // later changes go through inventory adjustments so they are recorded
  await checkProduct(data, doc);
  if (data.sku === "") {
    delete data.sku;
    doc.sku = undefined;
  } else if (data.sku && (await skuTaken(data.sku, doc._id))) throw conflict("This SKU is already used.");
  if (data.slug !== undefined || isNew) data.slug = await uniqueSlug(Product, data.slug || data.name || doc.name, doc._id);
  if (data.hasVariants === false && !isNew && (await ProductVariant.exists({ product: doc._id, status: { $ne: "archived" } }))) {
    throw conflict("Archive the variants before turning variants off.");
  }
  if (!isNew && data.trackInventory === false && doc.trackInventory !== false) {
    if (doc.reserved > 0 || (await ProductVariant.exists({ product: doc._id, reserved: { $gt: 0 } }))) {
      throw conflict("Stock is held for open orders. Ship or cancel them before turning tracking off.");
    }
  }
  doc.set(data);
  if (doc.status === "active" && !doc.price && !doc.hasVariants) throw bad("Set a selling price before activating the product.");
  await tx(async (session) => {
    await doc.save({ session });
    if (opening && !doc.hasVariants) await moveStock("initial", { product: doc._id, quantity: opening }, session, { by: ctx.user.name });
  });
  if (!doc.hasVariants) await checkStockAlerts([{ product: doc._id }]);
  const saved = await Product.findById(doc._id);
  await audit(ctx, `product.${isNew ? "create" : "update"}`, "product", doc._id, before, saved);
  if (before && before.price !== saved!.price) await audit(ctx, "product.price_change", "product", doc._id, { price: before.price }, { price: saved!.price });
  if (before && before.codEnabled !== saved!.codEnabled) await audit(ctx, "product.cod_change", "product", doc._id, { codEnabled: before.codEnabled }, { codEnabled: saved!.codEnabled });
  return saved;
}

const getProduct = (ctx: Ctx) => found<any>(Product.findById(ctx.params.id), "Product");
const lowStock = { trackInventory: { $ne: false }, $expr: { $lte: [{ $subtract: ["$stock", "$reserved"] }, "$lowStockThreshold"] } };

async function productList(ctx: Ctx, base: Record<string, unknown> = {}) {
  const stock = ctx.query.get("stock");
  if (stock === "low") Object.assign(base, lowStock, { hasVariants: false });
  if (stock === "out") Object.assign(base, { trackInventory: { $ne: false }, $expr: { $lte: ["$stock", "$reserved"] }, hasVariants: false });
  return list(Product, ctx.query, {
    base, search: ["name", "sku", "brand"], filters: ["status", "category", "featured", "codEnabled"],
    sorts: ["name", "price", "stock", "createdAt", "soldCount"],
    populate: [{ path: "category", select: "name" }, { path: "thumbnail", select: "url thumbnailUrl" }],
  });
}

/** `?within=` lists everything in a category branch, with variant stock added up. */
async function productsWithin(ctx: Ctx, root: string) {
  const all = await Category.find().select("parent").lean<any[]>();
  const ids = [root];
  for (let i = 0; i < ids.length; i++) ids.push(...all.filter((c) => String(c.parent) === ids[i]).map((c) => String(c._id)));
  const result = await productList(ctx, { category: { $in: ids }, status: { $ne: "archived" } });
  const variants = await ProductVariant.find({ product: { $in: result.items.map((p: any) => p._id) }, status: "active" }).select("product stock reserved").lean<any[]>();
  return {
    ...result,
    items: result.items.map((p: any) => {
      const own = p.hasVariants ? variants.filter((v) => String(v.product) === String(p._id)) : [p];
      return { ...(p.toObject?.() ?? p), available: own.reduce((sum, v) => sum + v.stock - v.reserved, 0) };
    }),
  };
}

route({
  method: "GET", path: "/admin/products", ...admin("products", "view"),
  handler: (ctx) => {
    // A blank or malformed category is rejected rather than falling back to every product.
    return ctx.query.has("within") ? productsWithin(ctx, id.parse(ctx.query.get("within"))) : productList(ctx);
  },
});
route({ method: "POST", path: "/admin/products", ...admin("products", "create"), body: product.strict(), status: 201, handler: (ctx) => saveProduct(ctx, new Product()) });
route({
  method: "GET", path: "/admin/products/:id", ...admin("products", "view"),
  handler: async (ctx) => {
    const doc = await found<any>(Product.findById(ctx.params.id).populate("images").populate("video").lean(), "Product");
    const variants = await ProductVariant.find({ product: doc._id, status: { $ne: "archived" } }).populate("images").sort({ createdAt: 1 }).lean();
    return { ...doc, variants };
  },
});
route({
  method: "PATCH", path: "/admin/products/:id", ...admin("products", "update"), body: product.partial().strict(),
  handler: async (ctx) => saveProduct(ctx, await getProduct(ctx)),
});
route({
  method: "PATCH", path: "/admin/products/:id/status", ...admin("products", "update"),
  body: z.object({ status: z.enum(["draft", "active", "inactive", "archived"]) }),
  handler: async (ctx) => saveProduct(ctx, await getProduct(ctx)),
});
route({
  method: "PATCH", path: "/admin/products/:id/cod", ...admin("products", "update"), body: z.object({ codEnabled: z.boolean() }),
  handler: async (ctx) => saveProduct(ctx, await getProduct(ctx)),
});
route({
  method: "DELETE", path: "/admin/products/:id", ...admin("products", "delete"),
  handler: async (ctx) => {
    const doc = await getProduct(ctx);
    const sold = await Order.exists({ "items.product": doc._id });
    if (sold) {
      // History must stay intact, so sold products are archived.
      doc.status = "archived";
      await doc.save();
    } else {
      await ProductVariant.deleteMany({ product: doc._id });
      await doc.deleteOne();
    }
    await audit(ctx, sold ? "product.archive" : "product.delete", "product", doc._id, doc);
    return sold ? { archived: true } : { deleted: true };
  },
});
route({
  method: "POST", path: "/admin/products/:id/duplicate", ...admin("products", "create"), status: 201,
  handler: async (ctx) => {
    const { _id, createdAt: _c, updatedAt: _u, sku: _s, ...source } = (await getProduct(ctx)).toObject();
    const copy = await Product.create({
      ...source, name: `${source.name} (copy)`, slug: await uniqueSlug(Product, `${source.name} copy`),
      status: "draft", stock: 0, reserved: 0, soldCount: 0, ratingAverage: 0, ratingCount: 0,
    });
    for (const v of await ProductVariant.find({ product: _id, status: { $ne: "archived" } }).lean<any[]>()) {
      const { _id: _v, createdAt: _a, updatedAt: _b, ...data } = v;
      await ProductVariant.create({ ...data, product: copy._id, sku: `${v.sku}-COPY-${copy.id.slice(-4)}`, stock: 0, reserved: 0 });
    }
    await audit(ctx, "product.duplicate", "product", copy._id, undefined, copy);
    return copy;
  },
});

// ---------- Variants ----------
const variant = z.object({
  sku: required(64),
  options: z.record(required(50), required(100)),
  mrp: money,
  price: money,
  costPrice: money.nullable().optional(),
  stock: z.number().int().min(0).optional(),
  images: z.array(id).max(10).optional(),
  shipping: shipping.optional(),
  status: z.enum(["active", "inactive"]).optional(),
});

async function saveVariant(ctx: Ctx, parent: any, doc: any) {
  const data = { ...ctx.body };
  const isNew = doc.isNew;
  const before = isNew ? undefined : doc.toObject();
  const opening = isNew ? (data.stock ?? 0) : 0;
  delete data.stock;
  if ((data.price ?? doc.price) > (data.mrp ?? doc.mrp)) throw bad("Selling price cannot be higher than MRP.");
  if (data.sku && (await skuTaken(data.sku, undefined, doc._id))) throw conflict("This SKU is already used.");
  if (data.options) {
    if (!Object.keys(data.options).length) throw bad("Add at least one attribute to the variant.");
    const key = (o: Record<string, string>) => JSON.stringify(Object.entries(o).sort());
    const others = await ProductVariant.find({ product: parent._id, status: { $ne: "archived" }, _id: { $ne: doc._id } }).lean<any[]>();
    if (others.some((v) => key(v.options) === key(data.options))) throw conflict("A variant with this combination already exists.");
  }
  doc.set({ ...data, product: parent._id });
  await tx(async (session) => {
    await doc.save({ session });
    if (opening) await moveStock("initial", { product: parent._id, variant: doc._id, quantity: opening }, session, { by: ctx.user.name });
    await syncParent(parent._id, session);
  });
  await checkStockAlerts([{ product: parent._id, variant: doc._id }]);
  const saved = await ProductVariant.findById(doc._id);
  await audit(ctx, `variant.${isNew ? "create" : "update"}`, "product", parent._id, before, saved);
  return saved;
}

/** The parent shows the lowest variant price so listing filters and sorting work. */
async function syncParent(productId: unknown, session: any) {
  const cheapest = await ProductVariant.findOne({ product: productId, status: "active" }).sort({ price: 1 }).session(session);
  await Product.updateOne({ _id: productId }, { hasVariants: true, ...(cheapest && { price: cheapest.price, mrp: cheapest.mrp }) }, { session });
}

route({
  method: "POST", path: "/admin/products/:id/variants", ...admin("products", "update"), body: variant.strict(), status: 201,
  handler: async (ctx) => saveVariant(ctx, await getProduct(ctx), new ProductVariant()),
});
route({
  method: "PATCH", path: "/admin/products/:id/variants/:variantId", ...admin("products", "update"), body: variant.partial().strict(),
  handler: async (ctx) =>
    saveVariant(ctx, await getProduct(ctx), await found(ProductVariant.findOne({ _id: ctx.params.variantId, product: ctx.params.id }), "Variant")),
});
route({
  method: "DELETE", path: "/admin/products/:id/variants/:variantId", ...admin("products", "update"),
  handler: async (ctx) => {
    const doc = await found<any>(ProductVariant.findOne({ _id: ctx.params.variantId, product: ctx.params.id }), "Variant");
    if (doc.reserved) throw conflict("This variant has stock reserved by a checkout. Try again later.");
    doc.status = "archived";
    doc.sku = `${doc.sku}~${doc.id.slice(-6)}`; // frees the SKU
    await doc.save();
    await audit(ctx, "variant.archive", "product", ctx.params.id, doc);
    return { archived: true };
  },
});

// ---------- CSV ----------
const columns = ["name", "sku", "category", "brand", "mrp", "price", "costPrice", "stock", "gstRate", "hsnCode", "codEnabled", "status", "shortDescription"];
const toMajor = (v?: number | null) => (v == null ? "" : (v / 100).toFixed(2));

route({
  method: "GET", path: "/admin/products/export", ...admin("products", "export"),
  handler: async () => {
    const rows = await Product.find().populate("category", "slug").sort({ name: 1 }).limit(20000).lean<any[]>();
    const data = rows.map((p) => ({ ...p, category: p.category?.slug, mrp: toMajor(p.mrp), price: toMajor(p.price), costPrice: toMajor(p.costPrice) }));
    return csvResponse("products", toCsv(data, columns));
  },
});

route({
  method: "POST", path: "/admin/products/import", ...admin("products", "create"), multipart: true, limit: [5, 60],
  handler: async (ctx) => {
    const file = ctx.body.get("file");
    if (!(file instanceof File) || file.size > 2 * 1024 * 1024) throw bad("Upload a CSV file of 2 MB or less.");
    const parsed = Papa.parse<Record<string, string>>(await file.text(), { header: true, skipEmptyLines: true });
    if (!parsed.data.length || parsed.data.length > 1000) throw bad("The file must contain between 1 and 1000 rows.");
    const categories = await Category.find().lean<any[]>();
    const errors: { row: number; message: string }[] = [];
    let created = 0;
    for (const [index, raw] of parsed.data.entries()) {
      const row = index + 2; // header is line 1
      try {
        const value = (k: string) => (raw[k] ?? "").trim().replace(/^'(?=[=+\-@])/, "");
        const minor = (k: string) => {
          const v = value(k);
          if (!/^\d+(\.\d{1,2})?$/.test(v)) throw new Error(`${k} must be a number with up to 2 decimals`);
          return Math.round(Number(v) * 100);
        };
        const cat = categories.find((c) => c.slug === slugify(value("category")) || c.name.toLowerCase() === value("category").toLowerCase());
        if (!cat) throw new Error(`category "${value("category")}" does not exist`);
        const body = product.parse({
          name: value("name"),
          sku: value("sku"),
          category: String(cat._id),
          brand: value("brand"),
          shortDescription: value("shortDescription"),
          mrp: minor("mrp"),
          price: minor("price"),
          costPrice: value("costPrice") ? minor("costPrice") : null,
          stock: Number(value("stock") || 0),
          gstRate: Number(value("gstRate") || 0),
          hsnCode: value("hsnCode"),
          codEnabled: value("codEnabled").toLowerCase() === "true",
          status: "draft", // imported products are reviewed before publishing
        });
        await saveProduct({ ...ctx, body }, new Product());
        created++;
      } catch (error: any) {
        const message = error.issues ? error.issues.map((i: any) => `${i.path.join(".")}: ${i.message}`).join("; ") : error.message;
        errors.push({ row, message });
      }
    }
    return { total: parsed.data.length, created, failed: errors.length, errors };
  },
});

// ---------- Inventory ----------
async function lowStockItems() {
  const [products, variants] = await Promise.all([
    Product.find({ ...lowStock, hasVariants: false, status: "active" }).select("name sku stock reserved lowStockThreshold").limit(200).lean<any[]>(),
    ProductVariant.aggregate([
      { $match: { status: "active" } },
      { $lookup: { from: Product.collection.name, localField: "product", foreignField: "_id", as: "parent" } },
      { $unwind: "$parent" },
      { $match: { "parent.status": "active", "parent.trackInventory": { $ne: false }, $expr: { $lte: [{ $subtract: ["$stock", "$reserved"] }, "$parent.lowStockThreshold"] } } },
      { $limit: 200 },
    ]),
  ]);
  return [
    ...products.map((p) => ({ product: p._id, variant: null, name: p.name, sku: p.sku, stock: p.stock, reserved: p.reserved })),
    ...variants.map((v) => ({ product: v.product, variant: v._id, name: `${v.parent.name} (${Object.values(v.options).join(", ")})`, sku: v.sku, stock: v.stock, reserved: v.reserved })),
  ];
}
route({ method: "GET", path: "/admin/products/low-stock", ...admin("products", "view"), handler: lowStockItems });
route({ method: "GET", path: "/admin/inventory/low-stock", ...admin("products", "view"), handler: lowStockItems });
route({ method: "GET", path: "/admin/inventory", ...admin("products", "view"), handler: (ctx) => productList(ctx) });
route({
  method: "GET", path: "/admin/inventory/transactions", ...admin("products", "view"),
  handler: (ctx) => list(InventoryTransaction, ctx.query, { filters: ["product", "variant", "type"], populate: [{ path: "product", select: "name" }] }),
});
route({
  method: "GET", path: "/admin/products/:id/inventory", ...admin("products", "view"),
  handler: async (ctx) => ({
    product: await found(Product.findById(ctx.params.id).select("name stock reserved lowStockThreshold hasVariants trackInventory"), "Product"),
    variants: await ProductVariant.find({ product: ctx.params.id, status: { $ne: "archived" } }).select("sku options stock reserved"),
    history: await InventoryTransaction.find({ product: ctx.params.id }).sort({ createdAt: -1 }).limit(50),
  }),
});
const REASONS = {
  add: ["received", "correction", "other"],
  remove: ["damaged", "lost", "expired", "correction", "other"],
  set: ["count", "correction", "other"],
} as const;

route({
  method: "POST", path: "/admin/inventory/adjust", ...admin("products", "update"),
  body: z.object({
    product: id,
    variant: id.nullable().optional(),
    operation: z.enum(["add", "remove", "set"]),
    quantity: z.number().int().min(0).max(1000000),
    reason: z.enum(["received", "damaged", "lost", "expired", "correction", "count", "other"]),
    note: text(300).optional(),
    key: z.string().min(8).max(100).optional(),
  }),
  handler: async (ctx) => {
    const { product: productId, variant: variantId, operation, quantity, reason, note, key } = ctx.body;
    if (!(REASONS[operation as keyof typeof REASONS] as readonly string[]).includes(reason)) throw bad("Choose a reason that fits this action.");
    if (reason === "other" && !note) throw bad("Add a note to explain the change.");
    if (operation !== "set" && quantity === 0) throw bad("Enter a quantity above zero.");
    const parent = await found<any>(Product.findById(productId), "Product");
    if (parent.trackInventory === false) throw bad("Inventory tracking is off for this product.");
    if (parent.hasVariants && !variantId) throw bad("Choose which variant to adjust.");
    if (variantId && !(await ProductVariant.exists({ _id: variantId, product: productId }))) throw notFound("Variant");
    const model: any = variantId ? ProductVariant : Product;
    const target = variantId ?? productId;
    const current = async () => {
      const row = await model.findById(target).select("stock reserved").lean();
      return { stock: row.stock as number, reserved: row.reserved as number };
    };
    // A repeated submission returns the result of the first one.
    if (key && (await InventoryTransaction.exists({ key }))) return current();
    try {
      await tx(async (session) => {
        const row: any = await model.findById(target).select("stock reserved").session(session);
        const change = operation === "add" ? quantity : operation === "remove" ? -quantity : quantity - row.stock;
        if (!change) throw bad("The stock is already at that quantity.");
        if (row.stock + change < row.reserved) {
          if (operation === "set") {
            await alertOwner("low_stock", `discrepancy:${target}:${quantity}`, `${parent.name}: counted ${quantity} but ${row.reserved} are held for orders.`);
            throw conflict(`${row.reserved} units are held for open orders, so stock cannot be set below that. The mismatch has been flagged.`);
          }
          throw conflict(`Only ${row.stock - row.reserved} units can be removed. The rest are held for orders.`);
        }
        const logAs = operation === "add" && reason === "received" ? "received"
          : operation === "remove" && ["damaged", "lost", "expired"].includes(reason) ? reason
          : "correction";
        await moveStock("adjustment", { product: productId, variant: variantId, quantity: change }, session, { logAs, reason, note, key, by: ctx.user.name });
      });
    } catch (error: any) {
      if (error?.code !== 11000 || !key) throw error;
      return current();
    }
    await checkStockAlerts([{ product: productId, variant: variantId }]);
    const result = await current();
    await audit(ctx, "stock.adjust", "product", productId, undefined, { variant: variantId, operation, quantity, reason, note, stockAfter: result.stock });
    return result;
  },
});

// ---------- Storefront catalog APIs ----------
const publicFields = "-costPrice -reserved -soldCount -__v";
const withStock = (p: any) => {
  const { stock, reserved, costPrice: _c, stockAlert: _a, ...rest } = p;
  // No "available" figure means there is no limit to show (variants have their own).
  return { ...rest, available: rest.hasVariants || rest.trackInventory === false ? undefined : Math.max(0, stock - (reserved ?? 0)) };
};
const media = [{ path: "thumbnail", select: "url thumbnailUrl width height alt" }, { path: "category", select: "name slug" }];

async function visibleCategoryIds() {
  const rows = await Category.find().select("parent status slug").lean<any[]>();
  const hidden = (row: any): boolean => row.status !== "active" || (row.parent && hidden(rows.find((r) => String(r._id) === String(row.parent)) ?? { status: "inactive" }));
  return { rows, ids: rows.filter((r) => !hidden(r)).map((r) => r._id) };
}

async function categoryPath(categoryId: unknown) {
  const path: { name: string; slug: string }[] = [];
  let cursor = categoryId;
  while (cursor && path.length < 20) {
    const row: any = await Category.findById(cursor).select("name slug parent").lean();
    if (!row) break;
    path.unshift({ name: row.name, slug: row.slug });
    cursor = row.parent;
  }
  return path;
}

async function storeList(ctx: Ctx, extra: Record<string, unknown> = {}, sort?: string) {
  const { rows, ids } = await visibleCategoryIds();
  const base: Record<string, any> = { status: "active", category: { $in: ids }, ...extra };
  const q = ctx.query;
  if (q.get("category")) {
    const slugs = q.get("category")!.split(",").filter(Boolean);
    const roots = rows.filter((r) => slugs.includes(r.slug)).map((r) => String(r._id));
    const within = (row: any): boolean => roots.includes(String(row._id)) || (row.parent && within(rows.find((r) => String(r._id) === String(row.parent)) ?? {}));
    base.category = { $in: roots.length ? rows.filter(within).map((r) => r._id).filter((i) => ids.some((v) => String(v) === String(i))) : [] };
  }
  const min = Number(q.get("minPrice"));
  const max = Number(q.get("maxPrice"));
  if (min || max) base.price = { ...(min && { $gte: min }), ...(max && { $lte: max }) };
  if (["men", "women", "kids"].includes(q.get("gender") ?? "")) base.gender = q.get("gender");
  if (q.get("brand")) base.brand = q.get("brand");
  if (q.get("available") === "true") base.$or = [{ hasVariants: true }, { trackInventory: false }, { $expr: { $gt: ["$stock", "$reserved"] } }];
  // Attribute filters: ?attr.Material=Cotton
  const attributes = [...q.entries()].filter(([k]) => k.startsWith("attr."));
  if (attributes.length) {
    base.$and = attributes.map(([k, v]) => ({ attributes: { $elemMatch: { name: k.slice(5), values: new RegExp(`^${escapeRegex(v)}$`, "i") } } }));
  }
  const query = new URLSearchParams(q);
  for (const key of ["category", "status"]) query.delete(key);
  if (sort && !query.get("sort")) query.set("sort", sort);
  const result = await list(Product, query, { base, search: ["name", "brand", "shortDescription"], sorts: ["price", "createdAt", "soldCount", "ratingAverage", "name"], select: publicFields.replace("-reserved ", ""), populate: media });
  // Variant products: total sellable units across active variants, so the card can show "Out of stock".
  const varIds = result.items.filter((p: any) => p.hasVariants && p.trackInventory !== false).map((p: any) => p._id);
  const totals = new Map<string, number>();
  if (varIds.length) {
    const vs = await ProductVariant.find({ product: { $in: varIds }, status: "active" }).select("product stock reserved").lean<any[]>();
    for (const v of vs) totals.set(String(v.product), (totals.get(String(v.product)) ?? 0) + Math.max(0, v.stock - (v.reserved ?? 0)));
  }
  return { ...result, items: result.items.map((p: any) => ({ ...withStock(p), ...(totals.has(String(p._id)) || varIds.some((i: any) => String(i) === String(p._id)) ? { available: totals.get(String(p._id)) ?? 0 } : {}) })) };
}

route({ method: "GET", path: "/categories", cache: "CATEGORIES", handler: async () => toTree((await allCategories({ status: "active", hidden: { $ne: true } }))) });
route({
  method: "GET", path: "/categories/:slug", cache: "CATEGORIES",
  handler: async (ctx) => {
    const { ids } = await visibleCategoryIds();
    const doc = await found<any>(Category.findOne({ slug: ctx.params.slug, _id: { $in: ids } }).populate("image banner", "url thumbnailUrl").lean(), "Category");
    return {
      ...doc,
      seoTitle: doc.seoTitle || doc.name,
      seoDescription: doc.seoDescription || doc.description?.slice(0, 320) || `Shop ${doc.name} online.`,
      children: await allCategories({ parent: doc._id, status: "active", hidden: { $ne: true } }),
    };
  },
});
route({ method: "GET", path: "/products", cache: "PRODUCTS", handler: (ctx) => storeList(ctx) });
route({ method: "GET", path: "/products/search", cache: "PRODUCTS", handler: (ctx) => storeList(ctx) });
route({ method: "GET", path: "/products/featured", cache: "PRODUCTS", handler: (ctx) => storeList(ctx, { featured: true }) });
route({ method: "GET", path: "/products/new-arrivals", cache: "PRODUCTS", handler: (ctx) => storeList(ctx, { newArrival: true }) });
route({
  method: "GET", path: "/products/top-selling", cache: "PRODUCTS",
  handler: (ctx) => storeList(ctx, { $and: [{ $or: [{ topSelling: true }, { soldCount: { $gt: 0 } }] }] }, "soldCount:desc"),
});
route({ method: "GET", path: "/products/offers", cache: "PRODUCTS", handler: (ctx) => storeList(ctx, { $expr: { $lt: ["$price", "$mrp"] } }) });
route({
  method: "GET", path: "/products/:slug", cache: "PRODUCTS",
  handler: async (ctx) => {
    const { ids } = await visibleCategoryIds();
    const doc = await found<any>(
      Product.findOne({ slug: ctx.params.slug, status: "active", category: { $in: ids } })
        .populate("images", "url thumbnailUrl width height alt").populate("video", "url thumbnailUrl duration").populate("category", "name slug").lean(),
      "Product",
    );
    const variants = await ProductVariant.find({ product: doc._id, status: "active" }).populate("images", "url thumbnailUrl").lean<any[]>();
    const settings = await getSettings();
    // The description is rich text from the admin editor: send safe HTML (plain-text legacy entries become paragraphs).
    const raw = String(doc.description ?? "");
    const description = /<\/?[a-z][\s\S]*?>/i.test(raw) ? cleanHtml(raw) : raw.split(/\n{2,}/).filter((x) => x.trim()).map((x) => `<p>${escapeHtml(x).replace(/\n/g, "<br>")}</p>`).join("");
    return {
      ...withStock(doc),
      description,
      breadcrumbs: await categoryPath(doc.category._id),
      variants: variants.map(({ costPrice: _c, stock, reserved, stockAlert: _a, ...v }) => ({ ...v, available: doc.trackInventory === false ? undefined : Math.max(0, stock - reserved) })),
      paymentEligibility: { cod: Boolean(settings.payments.codEnabled && doc.codEnabled), online: true },
    };
  },
});
route({
  method: "GET", path: "/products/:slug/related", cache: "PRODUCTS",
  handler: async (ctx) => {
    const doc = await found<any>(Product.findOne({ slug: ctx.params.slug, status: "active" }).lean(), "Product");
    const rows = await Product.find({ category: doc.category, _id: { $ne: doc._id }, status: "active" }).select("-costPrice").populate(media).limit(8).lean<any[]>();
    // Same-category first; if that leaves the row short (or empty), top it up with other active products so the page never ends bare.
    if (rows.length < 8) {
      const have = [doc._id, ...rows.map((r) => r._id)];
      const more = await Product.find({ _id: { $nin: have }, status: "active" }).select("-costPrice").populate(media).sort({ topSelling: -1, createdAt: -1 }).limit(8 - rows.length).lean<any[]>();
      rows.push(...more);
    }
    return rows.map(withStock);
  },
});
