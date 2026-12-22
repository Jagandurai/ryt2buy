"use client";
import Link from "next/link";
import { useRef, useState } from "react";
import { LuCopy, LuEye, LuEyeOff, LuPencil, LuPlus, LuTrash2, LuUpload } from "react-icons/lu";
import { api, formatMoney, useApi } from "@/components/admin/api";
import { ExportButton, ResourceList, ViewLink } from "@/components/admin/list";
import { useBranding, useMe } from "@/components/admin/shell";
import { Badge, Modal, PageHeader, useUi } from "@/components/admin/ui";

export default function Products() {
  const { can } = useMe();
  const { currency } = useBranding();
  const { ask, run, toast } = useUi();
  const categories = useApi("/admin/categories?limit=100&sort=name:asc");
  const file = useRef<HTMLInputElement>(null);
  const [report, setReport] = useState<any>(null);
  const [version, setVersion] = useState(0);

  const importCsv = async (csv: File) => {
    const form = new FormData();
    form.set("file", csv);
    try {
      setReport(await api("/admin/products/import", { method: "POST", body: form }));
      setVersion((v) => v + 1);
    } catch (error: any) {
      toast(error.message, true);
    }
  };

  return (
    <>
      <PageHeader title="My Products">
        {can("products:export") && <ExportButton path="/admin/products/export" />}
        {can("products:create") && (
          <>
            <button className="btn" onClick={() => file.current?.click()} title="Columns: name, sku, category, brand, mrp, price, costPrice, stock, gstRate, hsnCode, codEnabled, shortDescription"><LuUpload /> Import CSV</button>
            <input ref={file} type="file" accept=".csv,text/csv" className="hidden" onChange={(e) => (e.target.files?.[0] && importCsv(e.target.files[0]), (e.target.value = ""))} />
            <Link href="/admin/products/new" className="btn btn-primary"><LuPlus /> Add product</Link>
          </>
        )}
      </PageHeader>
      <ResourceList
        endpoint="/admin/products" reloadKey={version}
        filters={[
          { key: "status", label: "Status", options: ["draft", "active", "inactive", "archived"] },
          { key: "category", label: "Category", options: (categories.data?.items ?? []).map((c: any) => ({ value: c._id, label: c.name })) },
          { key: "stock", label: "Stock", options: [{ value: "low", label: "Low stock" }, { value: "out", label: "Out of stock" }] },
        ]}
        columns={[
          // eslint-disable-next-line @next/next/no-img-element
          { header: "Image", cell: (r) => (r.thumbnail ? <img src={r.thumbnail.thumbnailUrl} alt="" className="h-10 w-10 rounded object-cover" /> : "—") },
          { header: "Name", sort: "name", cell: (r) => <><ViewLink href={`/admin/products/${r._id}/edit`}>{r.name}</ViewLink><br /><span className="text-xs text-slate-500">{r.sku}</span></> },
          { header: "Category", cell: (r) => r.category?.name ?? "—" },
          { header: "Price", sort: "price", cell: (r) => formatMoney(r.price, currency) },
          { header: "Available", sort: "stock", cell: (r) => (r.hasVariants ? "Variants" : r.trackInventory === false ? "Not tracked" : <span className={r.stock - r.reserved <= r.lowStockThreshold ? "font-bold text-amber-700" : ""}>{r.stock - r.reserved}</span>) },
          { header: "COD", cell: (r) => (r.codEnabled ? "Yes" : "Prepaid only") },
          { header: "Status", cell: (r) => <Badge value={r.status} /> },
        ]}
        actions={(row, reload) => (
          <>
            {can("products:update") && (
              <button className={`btn w-32 ${row.status === "active" ? "" : "btn-primary"}`}
                onClick={async () => {
                  const status = row.status === "active" ? "draft" : "active";
                  if (await run(() => api(`/admin/products/${row._id}/status`, { method: "PATCH", body: { status } }), status === "active" ? "Product published" : "Product unpublished")) reload();
                }}>
                {row.status === "active" ? <><LuEyeOff /> Unpublish</> : <><LuEye /> Publish</>}
              </button>
            )}
            {can("products:update") && <Link className="btn" title="Edit" href={`/admin/products/${row._id}/edit`}><LuPencil /></Link>}
            {can("products:create") && <button className="btn" title="Duplicate" onClick={async () => (await run(() => api(`/admin/products/${row._id}/duplicate`, { method: "POST" }), "Duplicated as a draft")) && reload()}><LuCopy /></button>}
            {can("products:delete") && (
              <button className="btn btn-danger" title="Delete" onClick={async () => {
                if ((await ask({ title: "Delete this product?", message: "Products that have been ordered are archived instead.", danger: true, confirm: "Delete" })) === null) return;
                if (await run(() => api(`/admin/products/${row._id}`, { method: "DELETE" }), "Done")) reload();
              }}><LuTrash2 /></button>
            )}
          </>
        )}
      />
      {report && (
        <Modal title="Import result" onClose={() => setReport(null)}>
          <p className="text-sm">{report.created} of {report.total} rows imported as drafts. {report.failed} failed.</p>
          <ul className="mt-2 max-h-64 overflow-auto text-sm text-red-700">
            {report.errors.map((e: any) => <li key={e.row}>Row {e.row}: {e.message}</li>)}
          </ul>
        </Modal>
      )}
    </>
  );
}
