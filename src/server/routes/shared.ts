import { z } from "zod";
import type { Model } from "mongoose";
import { route, type Ctx } from "../http/router";
import { list } from "../http/query";
import { notFound } from "../http/errors";
import { audit } from "../services/common";

export const id = z.string().regex(/^[a-f\d]{24}$/i, "Invalid id");
export const optionalId = id.nullable().optional();
export const money = z.number().int().min(0).max(1_000_000_000);
export const text = (max = 200) => z.string().trim().max(max);
export const required = (max = 200) => z.string().trim().min(1, "Required").max(max);
export const email = z.string().trim().toLowerCase().pipe(z.email()).pipe(z.string().max(200));
export const password = z
  .string()
  .min(10, "Use at least 10 characters")
  .max(128)
  .regex(/[a-zA-Z]/, "Include a letter")
  .regex(/\d/, "Include a number");
export const date = z.coerce.date().nullable().optional();
export const httpUrl = z.union([z.literal(""), z.url({ protocol: /^https?$/ }).max(500)]);

export async function found<T>(query: PromiseLike<T | null>, what?: string): Promise<T> {
  const doc = await query;
  if (!doc) throw notFound(what);
  return doc;
}

type Crud = {
  base: string; // e.g. /admin/coupons
  module: string; // permission module
  entity: string;
  model: Model<any>;
  create: z.ZodObject;
  statuses: [string, ...string[]];
  search: string[];
  filters?: string[];
  sorts?: string[];
  populate?: { path: string; select?: string }[];
  prepare?: (data: any, existing: any, ctx: Ctx) => Promise<void> | void;
  beforeList?: () => Promise<void> | void;
  beforeDelete?: (doc: any) => Promise<void> | void;
};

/** List, create, read, update, delete and status routes for a simple admin resource. */
export function crud(o: Crud) {
  const at = (action: string) => ({ auth: "admin" as const, permission: `${o.module}:${action}` });
  const get = (ctx: Ctx) => found<any>(o.model.findById(ctx.params.id), o.entity);

  const save = async (ctx: Ctx, data: any, existing: any, action: string) => {
    const before = existing?.toObject();
    await o.prepare?.(data, existing, ctx);
    const doc = existing ?? new o.model();
    doc.set(data);
    await doc.save();
    await audit(ctx, `${o.entity}.${action}`, o.entity, doc._id, before, doc);
    return doc;
  };

  route({
    method: "GET", path: o.base, ...at("view"),
    handler: async (ctx) => { await o.beforeList?.(); return list(o.model, ctx.query, { search: o.search, filters: o.filters ?? ["status"], sorts: o.sorts ?? ["createdAt"], populate: o.populate }); },
  });
  route({
    method: "POST", path: o.base, ...at("create"), body: o.create.strict(), status: 201,
    handler: (ctx) => save(ctx, ctx.body, null, "create"),
  });
  route({
    method: "GET", path: `${o.base}/:id`, ...at("view"),
    handler: (ctx) => found(o.model.findById(ctx.params.id).populate(o.populate ?? []), o.entity),
  });
  route({
    method: "PATCH", path: `${o.base}/:id`, ...at("update"), body: o.create.partial().strict(),
    handler: async (ctx) => save(ctx, ctx.body, await get(ctx), "update"),
  });
  route({
    method: "PATCH", path: `${o.base}/:id/status`, ...at("update"), body: z.object({ status: z.enum(o.statuses) }),
    handler: async (ctx) => save(ctx, ctx.body, await get(ctx), "status"),
  });
  route({
    method: "DELETE", path: `${o.base}/:id`, ...at("delete"),
    handler: async (ctx) => {
      const doc = await get(ctx);
      await o.beforeDelete?.(doc);
      await doc.deleteOne();
      await audit(ctx, `${o.entity}.delete`, o.entity, doc._id, doc);
      return { deleted: true };
    },
  });
}
