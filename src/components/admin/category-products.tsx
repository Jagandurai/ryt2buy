"use client";
import { useEffect, useState } from "react";
import { LuImage, LuPencil } from "react-icons/lu";
import { formatMoney, useApi } from "./api";
import { ProductForm } from "./product-form";
import { useBranding, useMe } from "./shell";
import { Badge, Empty, ErrorNote, Modal, Skeleton, useUi } from "./ui";

type Node = { _id: string; name: string; status: string; children: Node[] };
const flatten = (node: Node, depth = 0): { id: string; label: string }[] =>
  [{ id: node._id, label: `${"— ".repeat(depth)}${node.name}` }, ...node.children.flatMap((c) => flatten(c, depth + 1))];

/** Products filed in a category or anywhere below it. */
export function CategoryProducts({ category, onClose, onChanged }: { category: Node; onClose: () => void; onChanged: () => void }) {
  const { can } = useMe();
  const { currency } = useBranding();
  const [term, setTerm] = useState("");
  const [query, setQuery] = useState({ q: "", within: category._id, page: 1 });
  const [editing, setEditing] = useState<string | null>(null);
  const { data, error, reload } = useApi(`/admin/products?${new URLSearchParams({ within: query.within, q: query.q, page: String(query.page), limit: "20" })}`);

  useEffect(() => {
    const timer = setTimeout(() => setQuery((now) => (now.q === term.trim() ? now : { ...now, q: term.trim(), page: 1 })), term.trim() ? 300 : 0);
    return () => clearTimeout(timer);
  }, [term]);

  const refresh = () => (reload(), onChanged());

  return (
    <Modal full title={`Products in ${category.name}${data ? ` (${data.pagination.total}${query.q || query.within !== category._id ? " matching" : ""})` : ""}`} onClose={onClose}>
      <div className="mb-3 flex flex-wrap gap-2">
        <input className="input min-w-48 flex-1" type="search" placeholder="Search by name, SKU or brand…" aria-label="Search products" value={term} onChange={(e) => setTerm(e.target.value)} />
        {category.children.length > 0 && (
          <select className="input !w-auto" aria-label="Filter by category" value={query.within} onChange={(e) => setQuery({ ...query, within: e.target.value, page: 1 })}>
            {flatten(category).map((c) => <option key={c.id} value={c.id}>{c.label}</option>)}
          </select>
        )}
      </div>
      <ErrorNote message={error} />
      {!data ? <Skeleton /> : !data.items.length ? <Empty text="No products found." /> : (
        <>
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead><tr>{["Image", "Product name", "SKU", "Category", "Price", "Available", "Status", ""].map((h) => <th key={h} className="px-2 py-2 whitespace-nowrap">{h}</th>)}</tr></thead>
              <tbody>
                {data.items.map((p: any) => (
                  <tr key={p._id}>
                    <td className="px-2 py-2">
                      {p.thumbnail ? (
                        // eslint-disable-next-line @next/next/no-img-element
                        <img src={p.thumbnail.thumbnailUrl} alt="" className="h-10 w-10 rounded-lg object-cover" />
                      ) : <LuImage className="text-slate-400" />}
                    </td>
                    <td className="px-2 font-medium">{p.name}</td>
                    <td className="px-2">{p.sku || (p.hasVariants ? "Per variant" : "—")}</td>
                    <td className="px-2">{p.category?.name ?? "—"}</td>
                    <td className="px-2 whitespace-nowrap">{formatMoney(p.price, currency)}</td>
                    <td className="px-2">{p.trackInventory === false ? "Not tracked" : p.available}</td>
                    <td className="px-2"><Badge value={p.status} /></td>
                    <td className="px-2 text-right">
                      {can("products:update") && <button type="button" className="btn" aria-label={`Edit ${p.name}`} onClick={() => setEditing(p._id)}><LuPencil /> Edit</button>}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {data.pagination.pages > 1 && (
            <div className="mt-3 flex items-center justify-end gap-2 text-sm">
              <button type="button" className="btn" disabled={query.page <= 1} onClick={() => setQuery({ ...query, page: query.page - 1 })}>Previous</button>
              {query.page} / {data.pagination.pages}
              <button type="button" className="btn" disabled={query.page >= data.pagination.pages} onClick={() => setQuery({ ...query, page: query.page + 1 })}>Next</button>
            </div>
          )}
        </>
      )}
      {editing && <EditProduct id={editing} onClose={() => setEditing(null)} onChanged={refresh} />}
    </Modal>
  );
}

/** The regular Edit Product form, opened over the list. Saving returns to the list. */
function EditProduct({ id, onClose, onChanged }: { id: string; onClose: () => void; onChanged: () => void }) {
  const { ask } = useUi();
  const [dirty, setDirty] = useState(false);
  const { data, error, reload } = useApi(`/admin/products/${id}`);
  const close = async () => {
    if (!dirty || (await ask({ title: "Discard changes?", danger: true, confirm: "Discard" })) !== null) onClose();
  };
  return (
    <Modal full title="Edit product" onClose={close}>
      <ErrorNote message={error} />
      {!data ? <Skeleton /> : (
        <ProductForm key={data.updatedAt} product={data} reload={() => (reload(), onChanged())}
          popup={{ close, dirty: setDirty, saved: () => (onChanged(), onClose()) }} />
      )}
    </Modal>
  );
}
