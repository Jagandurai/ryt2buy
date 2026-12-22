import type { Model } from "mongoose";

export const escapeRegex = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

type ListOptions = {
  search?: string[];
  filters?: string[];
  sorts?: string[];
  base?: Record<string, unknown>;
  select?: string;
  populate?: string | { path: string; select?: string }[];
  dateField?: string;
};

/** Server-side search, whitelisted filters, sorting and pagination. */
export async function list(model: Model<any>, query: URLSearchParams, o: ListOptions = {}) {
  const page = Math.max(1, Math.trunc(Number(query.get("page"))) || 1);
  const limit = Math.min(100, Math.max(1, Math.trunc(Number(query.get("limit"))) || 20));
  const filter: Record<string, any> = { ...o.base };
  for (const key of o.filters ?? []) {
    const value = query.get(key);
    if (value !== null && value !== "") filter[key] = value;
  }
  const q = query.get("q")?.trim();
  if (q && o.search?.length) {
    const rx = new RegExp(escapeRegex(q.slice(0, 100)), "i");
    filter.$and = [...(filter.$and ?? []), { $or: o.search.map((field) => ({ [field]: rx })) }];
  }
  const { from, to } = dateParams(query);
  if (o.dateField && (from || to)) filter[o.dateField] = { ...(from && { $gte: from }), ...(to && { $lte: to }) };

  const [field, dir] = (query.get("sort") ?? "").split(":");
  const sort: Record<string, 1 | -1> = o.sorts?.includes(field) ? { [field]: dir === "asc" ? 1 : -1 } : { createdAt: -1 };

  let find = model.find(filter).sort(sort).skip((page - 1) * limit).limit(limit);
  if (o.select) find = find.select(o.select);
  if (o.populate) find = find.populate(o.populate as any);
  const [items, total] = await Promise.all([find.lean(), model.countDocuments(filter)]);
  return { items: items as any[], pagination: { page, limit, total, pages: Math.ceil(total / limit) } };
}

export function dateParams(query: URLSearchParams) {
  const parse = (value: string | null, endOfDay: boolean) => {
    if (!value) return undefined;
    const date = new Date(value.length === 10 ? `${value}T${endOfDay ? "23:59:59.999" : "00:00:00"}Z` : value);
    return Number.isNaN(date.getTime()) ? undefined : date;
  };
  return { from: parse(query.get("from"), false), to: parse(query.get("to"), true) };
}

export function toCsv(rows: Record<string, unknown>[], columns: string[]) {
  const cell = (value: unknown) => {
    let text = value == null ? "" : value instanceof Date ? value.toISOString() : String(value);
    if (/^[=+\-@\t\r]/.test(text)) text = `'${text}`; // blocks spreadsheet formula injection
    return `"${text.replace(/"/g, '""')}"`;
  };
  return [columns.join(","), ...rows.map((r) => columns.map((c) => cell(r[c])).join(","))].join("\r\n");
}

export const csvResponse = (name: string, csv: string) =>
  new Response(csv, {
    headers: { "Content-Type": "text/csv; charset=utf-8", "Content-Disposition": `attachment; filename="${name}.csv"` },
  });
