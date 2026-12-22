"use client";
import { useState } from "react";
import { LuPlus, LuSettings2 } from "react-icons/lu";
import { api, useApi } from "@/components/admin/api";
import { StockAdjust, StockCards, StockStatus } from "@/components/admin/inventory";
import { ResourceList } from "@/components/admin/list";
import { useMe } from "@/components/admin/shell";
import { ErrorNote, Modal, PageHeader, Skeleton, useUi } from "@/components/admin/ui";

/** Type a number, press Add: stock goes up without opening the product. */
function QuickAdd({ row, onDone }: { row: any; onDone: () => void }) {
  const { run } = useUi();
  const [qty, setQty] = useState("");
  const [busy, setBusy] = useState(false);
  const n = Number(qty);
  const ok = Number.isInteger(n) && n > 0 && n <= 1000000;
  async function add() {
    if (!ok || busy) return;
    setBusy(true);
    const done = await run(() => api("/admin/inventory/adjust", {
      method: "POST", body: { product: row._id, operation: "add", quantity: n, reason: "received", key: crypto.randomUUID() },
    }), `Added ${n} to ${row.name}`);
    setBusy(false);
    if (done) (setQty(""), onDone());
  }
  return (
    <div className="flex items-center gap-1.5">
      <input className="input !w-24" type="number" min={1} step={1} placeholder="Qty" aria-label={`Quantity to add to ${row.name}`}
        value={qty} onChange={(e) => setQty(e.target.value)} onKeyDown={(e) => e.key === "Enter" && add()} />
      <button className="btn btn-primary" disabled={!ok || busy} onClick={add}><LuPlus /> Add</button>
    </div>
  );
}

/** Full stock control for one product, including each variant. */
function ManageStock({ product, canAdjust, onClose }: { product: any; canAdjust: boolean; onClose: () => void }) {
  const { data, error, reload } = useApi(`/admin/products/${product._id}/inventory`);
  const [chosen, setChosen] = useState("");
  return (
    <Modal wide title={`Stock: ${product.name}`} onClose={() => (onClose())}>
      <ErrorNote message={error} />
      {!data ? <Skeleton /> : data.product.trackInventory === false ? <p className="text-sm text-slate-600">Inventory tracking is turned off for this product.</p>
        : data.product.hasVariants ? (
          <div className="space-y-3">
            <label className="block text-sm font-medium">Variant
              <select className="input mt-1" value={chosen} onChange={(e) => setChosen(e.target.value)}>
                <option value="">Choose a variant…</option>
                {data.variants.map((v: any) => (
                  <option key={v._id} value={v._id}>{Object.values(v.options).join(" / ")} — {v.sku} (available {v.stock - v.reserved})</option>
                ))}
              </select>
            </label>
            {data.variants.filter((v: any) => v._id === chosen).map((v: any) => (
              <div key={v._id} className="space-y-3">
                <StockCards stock={v.stock} reserved={v.reserved} />
                {canAdjust && <StockAdjust key={v._id} product={product._id} variant={v._id} stock={v.stock} reserved={v.reserved} onDone={reload} />}
              </div>
            ))}
          </div>
        ) : (
          <div className="space-y-3">
            <StockCards stock={data.product.stock} reserved={data.product.reserved} />
            {canAdjust && <StockAdjust product={product._id} stock={data.product.stock} reserved={data.product.reserved} onDone={reload} />}
          </div>
        )}
    </Modal>
  );
}

export default function Inventory() {
  const { can } = useMe();
  const canAdjust = can("products:update");
  const [manage, setManage] = useState<any>(null);
  const [version, setVersion] = useState(0);
  const low = useApi(`/admin/inventory/low-stock?v=${version}`);

  return (
    <>
      <PageHeader title="Stock" />
      {low.data?.length > 0 && (
        <p className="mb-3 rounded-xl border border-amber-200 bg-amber-50 px-4 py-2.5 text-sm text-amber-900">
          <b>{low.data.length}</b> item{low.data.length === 1 ? " is" : "s are"} low or out of stock. Use the Stock filter below to see them.
        </p>
      )}
      <ResourceList
        endpoint="/admin/inventory" reloadKey={version}
        filters={[
          { key: "status", label: "Status", options: ["draft", "active", "inactive"] },
          { key: "stock", label: "Stock", options: [{ value: "low", label: "Low stock" }, { value: "out", label: "Out of stock" }] },
        ]}
        columns={[
          // eslint-disable-next-line @next/next/no-img-element
          { header: "Image", cell: (r) => (r.thumbnail ? <img src={r.thumbnail.thumbnailUrl} alt="" className="h-10 w-10 rounded object-cover" /> : "—") },
          { header: "Product", sort: "name", cell: (r) => <><b className="font-medium">{r.name}</b><br /><span className="text-xs text-slate-500">{r.sku || "No SKU"}</span></> },
          { header: "Physical", sort: "stock", cell: (r) => (r.hasVariants ? "By variant" : r.trackInventory === false ? "—" : r.stock) },
          { header: "Reserved", cell: (r) => (r.hasVariants || r.trackInventory === false ? "—" : r.reserved) },
          { header: "Available", cell: (r) => (r.hasVariants || r.trackInventory === false ? "—" : <b>{r.stock - r.reserved}</b>) },
          { header: "Status", cell: (r) => (r.hasVariants ? <span className="text-xs text-slate-500">Open “Manage”</span> : r.trackInventory === false ? <span className="text-xs text-slate-500">Not tracked</span> : <StockStatus available={r.stock - r.reserved} threshold={r.lowStockThreshold} />) },
        ]}
        actions={(row) => (
          <>
            {canAdjust && !row.hasVariants && row.trackInventory !== false && <QuickAdd row={row} onDone={() => setVersion((v) => v + 1)} />}
            <button className="btn" onClick={() => setManage(row)}><LuSettings2 /> Manage</button>
          </>
        )}
      />
      {manage && <ManageStock product={manage} canAdjust={canAdjust} onClose={() => (setManage(null), setVersion((v) => v + 1))} />}
    </>
  );
}
