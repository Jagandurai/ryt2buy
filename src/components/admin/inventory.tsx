"use client";
import { useState } from "react";
import { LuHistory } from "react-icons/lu";
import { api, formatDate, label, useApi } from "./api";
import { Empty, ErrorNote, Modal, Skeleton, useUi } from "./ui";

type Operation = "add" | "remove" | "set";
const OPERATIONS: [Operation, string][] = [["add", "Add stock"], ["remove", "Remove stock"], ["set", "Set stock"]];
const REASONS: Record<Operation, [string, string][]> = {
  add: [["received", "New stock received"], ["correction", "Stock correction"], ["other", "Other"]],
  remove: [["damaged", "Damaged stock"], ["lost", "Lost stock"], ["expired", "Expired stock"], ["correction", "Stock correction"], ["other", "Other"]],
  set: [["count", "Physical stock count"], ["correction", "Stock correction"], ["other", "Other"]],
};
const TYPES: Record<string, string> = {
  initial: "Opening stock", received: "Stock received", adjustment: "Manual adjustment", correction: "Stock correction",
  reserve: "Stock reserved", release: "Reservation released", sale: "Order shipped", restore_cancel: "Order cancelled",
  restore_return: "Return restocked", damaged: "Damaged stock", lost: "Lost stock", expired: "Expired stock",
};

export function StockStatus({ available, threshold }: { available: number; threshold: number }) {
  const [text, tone] = available <= 0 ? ["Out of stock", "bg-red-100 text-red-800"]
    : available <= threshold ? ["Low stock", "bg-amber-100 text-amber-800"] : ["In stock", "bg-emerald-100 text-emerald-800"];
  return <span className={`rounded-full px-2.5 py-0.5 text-xs font-semibold ${tone}`}>{text}</span>;
}

export function StockCards({ stock, reserved }: { stock: number; reserved: number }) {
  return (
    <div className="grid grid-cols-3 gap-2">
      {([["Physical stock", stock], ["Reserved stock", reserved], ["Available stock", stock - reserved]] as const).map(([title, n]) => (
        <div key={title} className="rounded-xl border border-slate-200 bg-slate-50 p-3 text-center">
          <p className="text-xs text-slate-500">{title}</p>
          <p className="text-2xl font-bold">{n}</p>
        </div>
      ))}
    </div>
  );
}

/** Add, remove or set stock. Uses no <form> so it can sit inside the product form. */
export function StockAdjust({ product, variant, stock, reserved, onDone }: {
  product: string; variant?: string; stock: number; reserved: number; onDone: () => void;
}) {
  const { run } = useUi();
  const [operation, setOperation] = useState<Operation>("add");
  const [quantity, setQuantity] = useState("");
  const [reason, setReason] = useState("received");
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const [history, setHistory] = useState(false);
  // One key per intended change, so a repeated click or retry is counted once.
  const [key, setKey] = useState(() => crypto.randomUUID());

  const q = Number(quantity);
  const next = operation === "add" ? stock + q : operation === "remove" ? stock - q : q;
  const problem = quantity === "" ? ""
    : !Number.isInteger(q) || q < 0 || (operation !== "set" && q === 0) ? "Enter a whole number above zero."
    : next < reserved ? (operation === "set"
      ? `${reserved} units are held for orders, so stock cannot be set below that.`
      : `Only ${stock - reserved} units can be removed.`)
    : operation === "set" && q === stock ? "Stock is already at this quantity." : "";
  const ready = quantity !== "" && !problem && (reason !== "other" || note.trim() !== "");

  async function submit() {
    if (!ready || busy) return;
    setBusy(true);
    const ok = await run(() => api("/admin/inventory/adjust", { method: "POST", body: { product, variant, operation, quantity: q, reason, note, key } }), "Stock updated");
    setBusy(false);
    if (!ok) return;
    setQuantity("");
    setNote("");
    setKey(crypto.randomUUID());
    onDone();
  }

  return (
    <div className="space-y-3 rounded-xl border border-slate-200 p-3" onKeyDown={(e) => e.key === "Enter" && (e.target as HTMLElement).tagName === "INPUT" && (e.preventDefault(), submit())}>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="inline-flex gap-1 rounded-xl border border-slate-300 bg-slate-50 p-1" role="group" aria-label="Stock action">
          {OPERATIONS.map(([value, text]) => (
            <button key={value} type="button" aria-pressed={operation === value}
              className={`cursor-pointer rounded-lg px-3 py-1.5 text-sm font-semibold ${operation === value ? "bg-brand text-white" : "text-slate-600 hover:bg-white"}`}
              onClick={() => (setOperation(value), setReason(REASONS[value][0][0]), setKey(crypto.randomUUID()))}>{text}</button>
          ))}
        </div>
        <button type="button" className="btn" onClick={() => setHistory(true)}><LuHistory /> View stock history</button>
      </div>
      <div className="grid gap-3 sm:grid-cols-2">
        <label className="block text-sm font-medium">{operation === "set" ? "Counted quantity" : "Quantity"}
          <input className="input mt-1" type="number" min={0} step={1} value={quantity} onChange={(e) => (setQuantity(e.target.value), setKey(crypto.randomUUID()))} />
        </label>
        <label className="block text-sm font-medium">Reason
          <select className="input mt-1" value={reason} onChange={(e) => setReason(e.target.value)}>
            {REASONS[operation].map(([value, text]) => <option key={value} value={value}>{text}</option>)}
          </select>
        </label>
      </div>
      <label className="block text-sm font-medium">Notes{reason === "other" ? " *" : " (optional)"}
        <input className="input mt-1" maxLength={300} value={note} onChange={(e) => setNote(e.target.value)} />
      </label>
      {problem && <p className="text-sm text-red-700">{problem}</p>}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-sm text-slate-600">{quantity !== "" && !problem && <>After update: physical <b>{next}</b> · available <b>{next - reserved}</b></>}</p>
        <button type="button" className="btn btn-primary" disabled={!ready || busy} onClick={submit}>{busy ? "Updating…" : "Update stock"}</button>
      </div>
      {history && <StockHistory product={product} variant={variant} onClose={() => setHistory(false)} />}
    </div>
  );
}

function StockHistory({ product, variant, onClose }: { product: string; variant?: string; onClose: () => void }) {
  const [page, setPage] = useState(1);
  const [type, setType] = useState("");
  const query = new URLSearchParams({ product, sort: "createdAt:desc", limit: "15", page: String(page), ...(variant && { variant }), ...(type && { type }) });
  const { data, error } = useApi(`/admin/inventory/transactions?${query}`);
  const signed = (n: number) => (n > 0 ? `+${n}` : String(n));
  return (
    <Modal wide title="Stock history" onClose={onClose}>
      <select className="input mb-3 !w-auto" aria-label="Filter by type" value={type} onChange={(e) => (setType(e.target.value), setPage(1))}>
        <option value="">All changes</option>
        {Object.entries(TYPES).map(([value, text]) => <option key={value} value={value}>{text}</option>)}
      </select>
      <ErrorNote message={error} />
      {!data ? <Skeleton /> : !data.items.length ? <Empty text="No stock changes yet." /> : (
        <>
          <ul className="max-h-[55vh] divide-y divide-slate-200 overflow-y-auto text-sm">
            {data.items.map((h: any) => (
              <li key={h._id} className="py-2">
                <p className="flex justify-between gap-3"><b>{TYPES[h.type] ?? label(h.type)}</b><span className="text-slate-500">{formatDate(h.createdAt)}</span></p>
                <p>
                  Quantity {signed(h.quantity)} · physical {h.stockBefore ?? "?"} → {h.stockAfter} · reserved {h.reservedBefore ?? "?"} → {h.reservedAfter}
                </p>
                <p className="text-slate-500">
                  {[h.reason && label(h.reason), h.note, h.by || "System"].filter(Boolean).join(" · ")}
                  {h.order && <> · <a className="text-accent underline" href={`/admin/orders/${h.order}`}>View order</a></>}
                </p>
              </li>
            ))}
          </ul>
          <div className="mt-3 flex items-center justify-end gap-2 text-sm">
            <button type="button" className="btn" disabled={page <= 1} onClick={() => setPage(page - 1)}>Previous</button>
            {page} / {Math.max(1, data.pagination.pages)}
            <button type="button" className="btn" disabled={page >= data.pagination.pages} onClick={() => setPage(page + 1)}>Next</button>
          </div>
        </>
      )}
    </Modal>
  );
}

/** Stock overview for a saved product. Loads on its own, so unsaved edits in the form are kept. */
export function StockOverview({ product, threshold, canAdjust }: { product: string; threshold: number; canAdjust: boolean }) {
  const { data, error, reload } = useApi(`/admin/products/${product}/inventory`);
  if (error) return <ErrorNote message={error} />;
  if (!data) return <Skeleton />;
  const variants: any[] = data.variants;
  const hasVariants = data.product.hasVariants;
  const sum = (field: "stock" | "reserved") => (hasVariants ? variants.reduce((a, v) => a + v[field], 0) : data.product[field]);
  return (
    <div className="space-y-3">
      <div className="flex items-center gap-2 text-sm">Stock status: <StockStatus available={sum("stock") - sum("reserved")} threshold={threshold} /></div>
      <StockCards stock={sum("stock")} reserved={sum("reserved")} />
      {hasVariants ? <p className="text-sm text-slate-500">These are totals. Change stock for each option under Variants below.</p>
        : canAdjust && <StockAdjust product={product} stock={data.product.stock} reserved={data.product.reserved} onDone={reload} />}
    </div>
  );
}

/** Meesho-style stock: one quantity box. The count of units held for open orders is shown as a hint. */
export function StockSimple({ product, canAdjust }: { product: string; canAdjust: boolean }) {
  const { run } = useUi();
  const { data, error, reload } = useApi(`/admin/products/${product}/inventory`);
  const [qty, setQty] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  if (error) return <ErrorNote message={error} />;
  if (!data) return <Skeleton rows={2} />;
  const { stock, reserved } = data.product;
  const value = qty ?? String(stock);
  const n = Number(value);
  const problem = value.trim() === "" || !Number.isInteger(n) || n < 0 ? "Enter a whole number, 0 or more."
    : n < reserved ? `${reserved} unit${reserved === 1 ? " is" : "s are"} in pending orders, so stock can't go below that.` : "";
  const changed = qty !== null && n !== stock;
  async function save() {
    if (problem || !changed || busy) return;
    setBusy(true);
    const ok = await run(() => api("/admin/inventory/adjust", { method: "POST", body: { product, operation: "set", quantity: n, reason: "correction", note: "Updated from product page", key: crypto.randomUUID() } }), "Stock updated");
    setBusy(false);
    if (ok) { setQty(null); reload(); }
  }
  return (
    <div className="space-y-2">
      <div className="flex flex-wrap items-end gap-3">
        <label className="block text-sm font-medium">Stock quantity
          <input className="input mt-1 w-40" type="number" min={0} step={1} value={value} disabled={!canAdjust}
            onChange={(e) => setQty(e.target.value)} onKeyDown={(e) => e.key === "Enter" && (e.preventDefault(), save())} aria-invalid={!!problem} />
        </label>
        {canAdjust && <button type="button" className="btn btn-primary" disabled={!changed || !!problem || busy} onClick={save}>{busy ? "Updating…" : "Update stock"}</button>}
        <StockStatus available={stock - reserved} threshold={0} />
      </div>
      {problem && <p className="text-sm text-red-700">{problem}</p>}
      {reserved > 0 && <p className="text-sm text-slate-500">{reserved} unit{reserved === 1 ? "" : "s"} held for pending orders.</p>}
    </div>
  );
}
