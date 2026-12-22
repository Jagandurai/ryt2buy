import type { ClientSession } from "mongoose";
import { InventoryTransaction, Order, Product, ProductVariant } from "../models";
import { tx } from "../db";
import { conflict } from "../http/errors";
import { alertOwner } from "./common";

export type Line = { product: unknown; variant?: unknown; quantity: number; name?: string; untracked?: boolean };
type Move = "reserve" | "release" | "sale" | "sale_reserved" | "restore_cancel" | "restore_return" | "adjustment" | "initial";

/**
 * Every stock change goes through here. The filter and the increment are one atomic
 * update, so two concurrent checkouts can never take the same unit.
 */
export async function moveStock(
  type: Move,
  line: Line,
  session: ClientSession,
  meta: { order?: unknown; note?: string; by?: string; reason?: string; key?: string; logAs?: string } = {},
) {
  const model = line.variant ? ProductVariant : Product;
  const id = line.variant ?? line.product;
  const q = line.quantity;
  const parent = await Product.findById(line.product).select("name sku trackInventory").session(session).lean<any>();
  // A new hold on an untracked product is flagged on the order line, so it is never released or shipped against stock.
  if (type === "reserve") line.untracked = parent?.trackInventory === false;
  if (line.untracked) {
    if (type === "sale_reserved") await Product.updateOne({ _id: line.product }, { $inc: { soldCount: q } }, { session });
    return null;
  }
  const free = (need: number) => ({ $expr: { $gte: [{ $subtract: ["$stock", "$reserved"] }, need] } });
  const [filter, inc]: [Record<string, unknown>, Record<string, number>] =
    type === "reserve" ? [free(q), { reserved: q }]
    : type === "sale" ? [free(q), { stock: -q }]
    : type === "sale_reserved" ? [{ reserved: { $gte: q }, stock: { $gte: q } }, { stock: -q, reserved: -q }]
    : type === "release" ? [{ reserved: { $gte: q } }, { reserved: -q }]
    : type === "adjustment" && q < 0 ? [free(-q), { stock: q }]
    : [{}, { stock: q }];

  const doc = await model.findOneAndUpdate({ _id: id, ...filter }, { $inc: inc }, { returnDocument: "after", session });
  if (!doc) {
    throw conflict(`Not enough stock${line.name ? ` for ${line.name}` : ""}.`, {
      product: String(line.product),
      variant: line.variant ? String(line.variant) : null,
    });
  }

  const { logAs, ...rest } = meta;
  const logType = logAs ?? (type === "sale_reserved" ? "sale" : type);
  const signed = type === "sale" || type === "sale_reserved" || type === "release" ? -q : q;
  await InventoryTransaction.create(
    [{
      product: line.product, variant: line.variant ?? null, type: logType, quantity: signed,
      stockBefore: doc.stock - (inc.stock ?? 0), stockAfter: doc.stock,
      reservedBefore: doc.reserved - (inc.reserved ?? 0), reservedAfter: doc.reserved,
      productName: parent?.name, sku: line.variant ? (doc as any).sku : parent?.sku,
      ...rest,
    }],
    { session },
  );
  if (type === "sale" || type === "sale_reserved") await Product.updateOne({ _id: line.product }, { $inc: { soldCount: q } }, { session });
  if (type === "restore_cancel" || type === "restore_return") await Product.updateOne({ _id: line.product }, { $inc: { soldCount: -q } }, { session });
  return doc;
}

/** Frees stock held by unpaid orders whose payment window has passed. */
export async function releaseExpiredReservations(limit = 50) {
  const due = await Order.find({ stockState: "reserved", reservationExpiresAt: { $lt: new Date() } }).select("_id").limit(limit).lean<any[]>();
  let released = 0;
  for (const { _id } of due) {
    let freed: any[] = [];
    await tx(async (session) => {
      const order = await Order.findOneAndUpdate(
        { _id, stockState: "reserved", paymentStatus: { $in: ["pending", "failed"] } },
        { stockState: "released", reservationReleaseReason: "expired", $push: { timeline: { status: "reservation_expired", by: "system", actor: "system" } } },
        { session, returnDocument: "after" },
      );
      if (!order) return;
      for (const item of order.items) await moveStock("release", item, session, { order: order._id, note: "Reservation expired" });
      freed = order.items;
      released++;
    });
    await checkStockAlerts(freed);
  }
  return released;
}

/**
 * Alerts the owner once per shortage. The flag is cleared by replenishment,
 * so the next time stock runs low a new alert goes out.
 */
export async function checkStockAlerts(lines: { product: unknown; variant?: unknown }[]) {
  for (const line of lines) {
    const product = await Product.findById(line.product).select("name trackInventory lowStockThreshold stock reserved stockAlert").lean<any>();
    if (!product || product.trackInventory === false) continue;
    const model = line.variant ? ProductVariant : Product;
    const row = line.variant ? await ProductVariant.findById(line.variant).lean<any>() : product;
    if (!row) continue;
    const free = row.stock - row.reserved;
    const state = free <= 0 ? "out" : free <= product.lowStockThreshold ? "low" : "";
    const changed = await model.updateOne({ _id: row._id, stockAlert: state ? { $ne: state } : { $nin: ["", null] } }, { stockAlert: state });
    if (!state || !changed.modifiedCount) continue;
    const name = line.variant ? `${product.name} (${row.sku})` : product.name;
    await alertOwner(state === "out" ? "out_of_stock" : "low_stock", `${row._id}:${Date.now()}`, state === "out" ? `${name} is out of stock.` : `${name}: ${free} left.`);
  }
}

/** Reports stock figures that disagree with the open orders. Never changes them. */
export async function checkInventory() {
  const held = await Order.aggregate([
    { $match: { stockState: "reserved" } },
    { $unwind: "$items" },
    { $match: { "items.untracked": { $ne: true } } },
    { $group: { _id: { $ifNull: ["$items.variant", "$items.product"] }, quantity: { $sum: "$items.quantity" } } },
  ]);
  const expected = new Map(held.map((h) => [String(h._id), h.quantity as number]));
  const rows = [
    ...(await Product.find({ hasVariants: false }).select("name stock reserved").lean<any[]>()),
    ...(await ProductVariant.find().select("sku stock reserved").lean<any[]>()),
  ];
  const problems = rows
    .filter((r) => r.stock < 0 || r.reserved < 0 || r.reserved > r.stock || r.reserved !== (expected.get(String(r._id)) ?? 0))
    .map((r) => `${r.name ?? r.sku}: stock ${r.stock}, reserved ${r.reserved}, open orders hold ${expected.get(String(r._id)) ?? 0}`);
  if (problems.length) await alertOwner("low_stock", `discrepancy:${new Date().toISOString().slice(0, 10)}`, `Stock needs checking:\n${problems.slice(0, 50).join("\n")}`);
  return problems;
}
