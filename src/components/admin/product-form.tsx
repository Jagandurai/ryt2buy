"use client";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { LuBadgePercent, LuBoxes, LuFileText, LuImage, LuIndianRupee, LuInfo, LuPencil, LuPlus, LuRotateCcw, LuSlidersHorizontal, LuTrash2, LuTruck } from "react-icons/lu";
import { api, formatMoney, toMajor, toMinor } from "./api";
import { CategoryPicker } from "./category-picker";
import { type Field, fromForm, FormFields, RichText, toForm, useForm } from "./form";
import { StockAdjust, StockSimple, StockStatus } from "./inventory";
import { EditorDialog } from "./list";
import { ImageField, VideoField, type Asset } from "./media";
import { useBranding, useMe } from "./shell";
import { Wizard } from "./wizard";
import { Modal, PageHeader, useUi, useUnsavedWarning } from "./ui";

const BASIC: Field[] = [
  { name: "name", label: "Product name", required: true, wide: true },
  { name: "brand", label: "Brand" },
  { name: "gender", label: "Suitable for (optional)", type: "select", options: [{ value: "men", label: "Men" }, { value: "women", label: "Women" }, { value: "kids", label: "Kids" }] },
  { name: "shortDescription", label: "Short description", type: "textarea", wide: true },
];
const PRICING: Field[] = [
  { name: "mrp", label: "MRP", type: "money", required: true },
  { name: "price", label: "Selling price", type: "money", required: true },
];
const PRICING_ALL: Field[] = [...PRICING, { name: "costPrice", label: "Cost price (internal)", type: "money" }];
const INVENTORY_ALL: Field[] = [
  { name: "sku", label: "SKU" },
  { name: "barcode", label: "Barcode (optional)" },
  { name: "lowStockThreshold", label: "Low stock alert quantity", type: "number" },
];
const INVENTORY: Field[] = [{ name: "sku", label: "SKU (your product code)" }];
const SHIPPING_ALL: Field[] = [
  { name: "weightGrams", label: "Weight (grams)", type: "number" },
  { name: "lengthCm", label: "Length (cm)", type: "number" },
  { name: "widthCm", label: "Width (cm)", type: "number" },
  { name: "heightCm", label: "Height (cm)", type: "number" },
];
const SHIPPING: Field[] = [SHIPPING_ALL[0]];
const TAX_ALL: Field[] = [
  { name: "gstRate", label: "GST rate (%)", type: "number" },
  { name: "hsnCode", label: "HSN code" },
];
const TAX: Field[] = [{ name: "gstRate", label: "GST rate (%)", type: "number", help: "Leave empty if not applicable." }];
const RETURNS: Field[] = [
  { name: "returnable", label: "Eligible for return", type: "checkbox" },
  { name: "returnDays", label: "Return period (days)", type: "number" },
];
const SEO: Field[] = [
  { name: "seoTitle", label: "SEO title" },
  { name: "seoDescription", label: "SEO description", type: "textarea" },
];
const VISIBILITY: Field[] = [
  { name: "status", label: "Status", type: "select", required: true, options: ["draft", "active", "inactive", "archived"].map((v) => ({ value: v, label: v })) },
  { name: "featured", label: "Featured product", type: "checkbox" },
  { name: "newArrival", label: "New arrival", type: "checkbox" },
  { name: "topSelling", label: "Top selling", type: "checkbox" },
];
const ALL = [...BASIC, { name: "slug", label: "Slug" } as Field, ...INVENTORY_ALL, ...TAX_ALL, ...RETURNS, ...SEO, ...VISIBILITY];

const Section = ({ title, icon: Icon, children }: { title: string; icon: React.ComponentType; children: React.ReactNode }) => (
  <section className="card !p-0">
    <header className="flex items-center gap-3 rounded-t-2xl border-b border-slate-200 bg-gradient-to-r from-highlight/10 to-transparent px-4 py-3">
      <span className="brand-panel grid h-8 w-8 place-items-center rounded-xl text-white"><Icon /></span>
      <h2 className="font-semibold">{title}</h2>
    </header>
    <div className="relative p-4 sm:p-5">{children}</div>
  </section>
);

export function ProductForm({ product, reload, popup }: {
  product?: any; reload?: () => void;
  popup?: { close: () => void; dirty: (value: boolean) => void; saved: () => void }; // set when shown over another page
}) {
  const router = useRouter();
  const { can } = useMe();
  const { ask } = useUi();
  const { codEnabled: storeCod } = useBranding();
  const { run } = useUi();
  const [saving, setSaving] = useState(false);
  const form = useForm({
    ...toForm(ALL, product ?? { status: "draft", lowStockThreshold: 10 }),
    trackInventory: product?.trackInventory ?? true,
    // Prices start empty rather than zero so they must be entered deliberately.
    ...toForm(PRICING_ALL, product ?? {}),
    ...toForm(SHIPPING_ALL, product?.shipping ?? {}),
    description: product?.description ?? "",
    category: product?.category?._id ?? product?.category ?? "",
    specifications: product?.specifications ?? [],
    attributes: (product?.attributes ?? []).map((a: any) => ({ name: a.name, values: a.values.join(", ") })),
    hasVariants: product?.hasVariants ?? false,
    codEnabled: product?.codEnabled ?? false,
    stock: "",
    images: (product?.images ?? []) as Asset[],
    thumbnail: product?.thumbnail ?? null,
    video: (product?.video ?? null) as Asset | null,
  });
  const { values: v, set } = form;
  useUnsavedWarning(form.dirty);
  useEffect(() => popup?.dirty(form.dirty), [form.dirty]); // eslint-disable-line react-hooks/exhaustive-deps
  const { currency } = useBranding();
  const off = Number(v.mrp) > Number(v.price) && v.price !== "" ? Math.round((1 - Number(v.price) / Number(v.mrp)) * 1000) / 10 : 0;
  // Sizes / colours: every combination of the option values becomes one variant row with its own price and stock.
  type VRow = { mrp: string; price: string; stock: string; photos?: Asset[] };
  const [vrows, setVrows] = useState<Record<string, VRow>>({});
  const [same, setSame] = useState({ mrp: "", price: "" });
  const combos: Record<string, string>[] = (v.hasVariants ? v.attributes : [])
    .map((a: any) => ({ name: String(a.name).trim(), values: String(a.values).split(",").map((x) => x.trim()).filter(Boolean) }))
    .filter((a: any) => a.name && a.values.length)
    .reduce((acc: Record<string, string>[], a: any) => acc.flatMap((o) => a.values.map((val: string) => ({ ...o, [a.name]: val }))), [{}])
    .filter((o: Record<string, string>) => Object.keys(o).length);
  const comboKey = (o: Record<string, string>) => Object.values(o).join(" / ");
  const rowOf = (o: Record<string, string>): VRow => vrows[comboKey(o)] ?? { mrp: "", price: "", stock: "" };
  const setRow = (o: Record<string, string>, patch: Partial<VRow>) => setVrows((m) => ({ ...m, [comboKey(o)]: { ...rowOf(o), ...patch } }));
  const cover = (v.images as Asset[]).find((i) => i._id === v.thumbnail) ?? (v.images as Asset[])[0];
  const allowed = can(product ? "products:update" : "products:create");

  const rows = (name: "specifications" | "attributes", second: string, hint: string, nameHint = "Name") => (
    <div className="space-y-2">
      {v[name].map((row: any, i: number) => (
        <div key={i} className="flex gap-2">
          {(["name", second] as const).map((key) => (
            <input key={key} className="input" required aria-label={key} placeholder={key === "name" ? nameHint : hint} value={row[key === "name" ? "name" : second]}
              onChange={(e) => set(name, v[name].map((r: any, j: number) => (j === i ? { ...r, [key]: e.target.value } : r)))} />
          ))}
          <button type="button" className="btn btn-danger" aria-label="Remove" onClick={() => set(name, v[name].filter((_: unknown, j: number) => j !== i))}><LuTrash2 /></button>
        </div>
      ))}
      <button type="button" className="btn" onClick={() => set(name, [...v[name], { name: "", [second]: "" }])}><LuPlus /> Add</button>
    </div>
  );

  // Inactive and archived products keep the status picked under Product visibility.
  const retired = v.status === "inactive" || v.status === "archived";
  const primaryLabel = retired ? "Save product" : product?.status === "active" ? "Save changes" : "Publish product";

  async function close() {
    if (popup) return popup.close();
    if (form.dirty && (await ask({ title: "Discard changes?", danger: true, confirm: "Discard" })) === null) return;
    router.push("/admin/products");
  }

  async function save(e: React.FormEvent) {
    e.preventDefault();
    const draft = (e.nativeEvent as SubmitEvent).submitter?.getAttribute("value") === "draft";
    const status = draft ? "draft" : retired ? v.status : "active";
    const building = !product && v.hasVariants;
    if (building && !draft) {
      const bad = combos.length === 0 ? "Add at least one size or colour with its values (for example Size: S, M, L)."
        : combos.find((o) => { const x = rowOf(o); return x.mrp === "" || x.price === "" || x.stock === "" || Number(x.price) > Number(x.mrp) || Number(x.stock) < 0 || !(x.photos?.length); });
      if (bad) return void run(async () => { throw new Error(typeof bad === "string" ? bad : `Check the price and stock of "${comboKey(bad)}": enter MRP, selling price (not above MRP), stock and at least 1 photo.`); }, "");
    }
    setSaving(true);
    const shipping = fromForm(SHIPPING_ALL, v);
    for (const key of ["lengthCm", "widthCm", "heightCm"]) if (v[key] === "") shipping[key] = null;
    const body = {
      ...fromForm(ALL, v),
      status,
      mrp: building && combos[0] ? toMinor(rowOf(combos[0]).mrp) : toMinor(v.mrp),
      price: building && combos[0] ? toMinor(rowOf(combos[0]).price) : toMinor(v.price),
      costPrice: v.costPrice === "" ? null : toMinor(v.costPrice),
      shipping,
      description: v.description,
      category: v.category,
      specifications: v.specifications,
      attributes: !v.hasVariants ? [] : v.attributes.map((a: any) => ({ name: a.name, values: a.values.split(",").map((s: string) => s.trim()).filter(Boolean) })),
      hasVariants: v.hasVariants,
      codEnabled: v.codEnabled,
      trackInventory: v.trackInventory,
      images: v.images.map((i: Asset) => i._id),
      thumbnail: v.thumbnail,
      video: v.video?._id ?? null,
      ...(!product && !v.hasVariants && v.trackInventory && { stock: Number(v.stock || 0) }),
      ...(building && !v.sku && { sku: undefined }),
    };
    let savedId = "";
    const ok = await run(async () => {
      savedId = (await api(product ? `/admin/products/${product._id}` : "/admin/products", { method: product ? "PATCH" : "POST", body }))._id;
    }, status === "draft" ? "Draft saved" : status === "active" ? "Product published" : "Product saved");
    if (ok && building && combos.length) {
      const base = String(v.sku || v.name).toUpperCase().replace(/[^A-Z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 18) || "SKU";
      await run(async () => {
        for (const o of combos) {
          const x = rowOf(o);
          if (x.mrp === "" || x.price === "") continue; // a draft may be saved before every price is known
          const tag = Object.values(o).map((t) => t.toUpperCase().replace(/[^A-Z0-9]/g, "")).join("-");
          await api(`/admin/products/${savedId}/variants`, { method: "POST", body: { options: o, sku: `${base}-${tag}`, mrp: toMinor(x.mrp), price: toMinor(x.price), stock: Number(x.stock || 0), status: "active", ...(x.photos?.length && { images: x.photos.slice(0, 4).map((p: Asset) => p._id) }) } });
        }
      }, "Sizes and colours added");
    }
    setSaving(false);
    if (!ok) return;
    form.reset({ ...v, status });
    if (popup) popup.saved();
    else if (!draft) router.push("/admin/products"); // published or saved: back to the product list
    else if (product) reload?.();
    else router.replace(`/admin/products/${savedId}/edit`);
  }

  return (
    <>
      <PageHeader title={product ? product.name : "Add product"} crumbs={[["Products", "/admin/products"], [product ? "Edit" : "New"]]} />
        {/* Stays in view while the form scrolls. */}
        <div className={`mb-4 flex flex-wrap items-center gap-x-6 gap-y-2 rounded-2xl border border-slate-300 bg-white p-3 shadow-card`} aria-label="Product preview">
          <span className="grid h-16 w-16 shrink-0 place-items-center overflow-hidden rounded-xl border border-slate-200 bg-slate-50 text-slate-400">
            {cover ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img src={cover.thumbnailUrl ?? cover.url} alt="" className="h-full w-full object-cover" />
            ) : <LuImage />}
          </span>
          <div className="min-w-0 flex-1">
            <p className="text-[11px] font-semibold tracking-wider text-slate-500 uppercase">Preview{v.brand && ` · ${v.brand}`}</p>
            <p className="truncate font-semibold">{v.name || "Product name"}</p>
            <p className="truncate text-xs text-slate-500">{v.shortDescription || "Short description"}</p>
          </div>
          <p className="flex items-baseline gap-2">
            <b className="text-xl">{v.price === "" ? "—" : formatMoney(toMinor(v.price), currency)}</b>
            {off > 0 && <><s className="text-sm text-slate-500">{formatMoney(toMinor(v.mrp), currency)}</s><span className="rounded-full bg-highlight/15 px-2 py-0.5 text-xs font-bold text-accent">{off}% off</span></>}
          </p>
          <span className="rounded-full border border-slate-300 px-3 py-1 text-xs font-semibold capitalize">{v.status}</span>
        </div>
        <Wizard
          onSubmit={save}
          cancel={<button type="button" className="btn" onClick={close}>Close</button>}
          actions={
            // Publish comes first in the DOM so that pressing Enter publishes rather than unpublishes.
            <div className="flex flex-row-reverse gap-2">
              <button className="btn btn-primary" value="publish" disabled={saving || !allowed}>{saving ? "Saving…" : primaryLabel}</button>
              <button className="btn" value="draft" disabled={saving || !allowed}>{product?.status === "active" ? "Unpublish to draft" : "Save draft"}</button>
            </div>
          }
          steps={[
            {
              title: "Product info",
              content: (
                <Section title="Product details" icon={LuInfo}>
                  <div className="space-y-4">
                    <FormFields fields={[BASIC[0], BASIC[1], BASIC[2]]} values={v} set={set} />
                    <CategoryPicker names={["Category", "Sub-category", "Collection"]} value={v.category} onChange={(id) => set("category", id)} />
                    <FormFields fields={[BASIC[3]]} values={v} set={set} />
                  </div>
                </Section>
              ),
            },
            {
              title: "Photos",
              content: (
                <Section title="Product photos" icon={LuImage}>
                  <p className="mb-3 text-sm text-slate-600">Add at least <b>1 photo</b> <span className="text-red-600">*</span>. The first one (or the one marked as main) is shown in the shop and in search.</p>
                  {/* Lets the step check stop you here, with a clear message, until a photo is added. */}
                  <input required aria-hidden="true" tabIndex={-1} readOnly value={v.images.length ? "ok" : ""} ref={(el) => el?.setCustomValidity(v.images.length ? "" : "Please add at least one product photo.")} className="pointer-events-none absolute h-px w-px opacity-0" />
                  <ImageField profile="product" multiple value={v.images} primary={v.thumbnail ?? v.images[0]?._id} onPrimary={(id) => set("thumbnail", id)} onChange={(a) => set("images", a)} />
                  <details className="mt-4">
                    <summary className="cursor-pointer text-sm font-medium text-accent">Add a product video (optional)</summary>
                    <div className="mt-2"><VideoField value={v.video} onChange={(a) => set("video", a)} /></div>
                  </details>
                </Section>
              ),
            },
            {
              title: "Description",
              content: (
                <Section title="Describe your product" icon={LuFileText}>
                  <RichText value={v.description} onChange={(html) => set("description", html)} />
                  <details className="mt-4" open={v.specifications.length > 0}>
                    <summary className="cursor-pointer text-sm font-medium text-accent">Add key details like material or size (optional)</summary>
                    <div className="mt-2">{rows("specifications", "value", "Value, e.g. Cotton", "Detail, e.g. Material")}</div>
                  </details>
                </Section>
              ),
            },
            {
              title: "Price and stock",
              content: (
                <div className="space-y-4">
                  <Section title="Sizes or colours" icon={LuSlidersHorizontal}>
                    <label className="flex items-center gap-2 text-sm font-medium">
                      <input type="checkbox" checked={v.hasVariants} onChange={(e) => { set("hasVariants", e.target.checked); if (e.target.checked && !v.attributes.length) set("attributes", [{ name: "Size", values: "" }]); }} />
                      This product comes in different sizes or colours
                    </label>
                    {v.hasVariants && (
                      <div className="mt-4 space-y-3">
                        <p className="text-sm text-slate-500">Type the option name and its values separated by commas. Example: <b>Size</b> → <b>S, M, L, XL</b>. Click <b>Add</b> for a second option such as <b>Colour</b>.</p>
                        {rows("attributes", "values", "Values, e.g. S, M, L, XL", "Option, e.g. Size")}
                        {!product && combos.length > 0 && (
                          <div className="space-y-3">
                            <div className="flex flex-wrap items-end gap-2 rounded-xl bg-slate-50 p-3">
                              <p className="w-full text-sm font-medium">Same price for all? Fill it here and apply.</p>
                              <input className="input w-32" type="number" min={0} step="0.01" placeholder="MRP" value={same.mrp} onChange={(e) => setSame({ ...same, mrp: e.target.value })} />
                              <input className="input w-32" type="number" min={0} step="0.01" placeholder="Selling price" value={same.price} onChange={(e) => setSame({ ...same, price: e.target.value })} />
                              <button type="button" className="btn" onClick={() => setVrows((m) => ({ ...m, ...Object.fromEntries(combos.map((o) => [comboKey(o), { ...(m[comboKey(o)] ?? { stock: "" }), mrp: same.mrp, price: same.price }])) }))}>Apply to all</button>
                            </div>
                            <div className="space-y-3">
                              {combos.map((o) => {
                                const x = rowOf(o);
                                const bad = x.price !== "" && x.mrp !== "" && Number(x.price) > Number(x.mrp);
                                const photos = x.photos ?? [];
                                return (
                                  <div key={comboKey(o)} className="rounded-2xl border border-slate-200 bg-white p-4">
                                    <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
                                      <p className="text-base font-bold">{comboKey(o)}</p>
                                      <span className={`rounded-full px-2.5 py-0.5 text-xs font-semibold ${photos.length ? "bg-emerald-100 text-emerald-800" : "bg-red-100 text-red-700"}`}>{photos.length}/4 photos{photos.length ? "" : " · at least 1 needed"}</span>
                                    </div>
                                    <div className="grid gap-3 sm:grid-cols-3">
                                      <label className="block text-sm font-medium">MRP (₹)
                                        <input className="input mt-1" type="number" min={0} step="0.01" value={x.mrp} onChange={(e) => setRow(o, { mrp: e.target.value })} />
                                      </label>
                                      <label className="block text-sm font-medium">Selling price (₹)
                                        <input className={`input mt-1 ${bad ? "!border-red-500" : ""}`} type="number" min={0} step="0.01" value={x.price} onChange={(e) => setRow(o, { price: e.target.value })} />
                                        {bad && <small className="text-red-600">Can&apos;t be above the MRP</small>}
                                      </label>
                                      <label className="block text-sm font-medium">Stock
                                        <input className="input mt-1" type="number" min={0} step="1" value={x.stock} onChange={(e) => setRow(o, { stock: e.target.value })} />
                                      </label>
                                    </div>
                                    <div className="mt-4">
                                      <p className="mb-2 text-sm font-medium">Photos <span className="font-normal text-slate-500">(first photo is the main one · up to 4)</span></p>
                                      <ImageField profile="variant" multiple value={photos} onChange={(a) => setRow(o, { photos: a.slice(0, 4) })} primary={photos[0]?._id} />
                                      {photos.length >= 4 && <p className="mt-1 text-xs text-slate-500">You have added the maximum of 4 photos.</p>}
                                    </div>
                                  </div>
                                );
                              })}
                            </div>
                            <p className="text-xs text-slate-500">Every size or colour needs at least 1 photo (up to 4). Customers see the first one as a small picture they can tap, and the main photo changes to match.</p>
                          </div>
                        )}
                        {product && <p className="rounded-xl bg-slate-50 p-3 text-sm text-slate-600">Set the price, stock and photos of each size or colour in the <b>Variants</b> box below.</p>}
                      </div>
                    )}
                  </Section>
                  {!v.hasVariants && (
                    <>
                      <Section title="Price" icon={LuIndianRupee}>
                        <FormFields fields={PRICING} values={v} set={set} />
                        {off > 0 && (
                          <p className="mt-3 flex items-center gap-2 rounded-xl border border-highlight/40 bg-highlight/10 px-3 py-2 text-sm">
                            <LuBadgePercent className="text-accent" /> Customers see <b>{off}% off</b> and save <b>{formatMoney(toMinor(v.mrp) - toMinor(v.price), currency)}</b>
                          </p>
                        )}
                        {Number(v.price) > Number(v.mrp) && v.mrp !== "" && <p className="mt-2 text-sm text-red-700">Selling price can&apos;t be higher than the MRP.</p>}
                      </Section>
                      <Section title="Stock" icon={LuBoxes}>
                        <div className="space-y-4">
                          <FormFields fields={INVENTORY} values={v} set={set} />
                          {!product ? (
                            <FormFields fields={[{ name: "stock", label: "Stock quantity", type: "number" }]} values={v} set={set} />
                          ) : product.trackInventory === false ? (
                            <p className="text-sm text-slate-500">Stock is not tracked for this product. It can always be ordered.</p>
                          ) : (
                            <StockSimple product={product._id} canAdjust={can("products:update")} />
                          )}
                        </div>
                      </Section>
                    </>
                  )}
                </div>
              ),
            },
            {
              title: "Delivery and publish",
              content: (
                <div className="grid items-start gap-4 xl:grid-cols-2">
                  <Section title="Delivery" icon={LuTruck}>
                    <div className="space-y-4">
                      <FormFields fields={SHIPPING} values={v} set={set} />
                      <FormFields fields={TAX} values={v} set={set} />
                      <FormFields fields={[{ name: "codEnabled", label: "Allow Cash on Delivery", type: "checkbox" }]} values={v} set={set} />
                      {v.codEnabled && !storeCod && <p className="text-sm text-amber-700">Cash on Delivery is switched off for the whole store in Settings.</p>}
                    </div>
                  </Section>
                  <Section title="Returns and visibility" icon={LuRotateCcw}>
                    <div className="space-y-4">
                      <FormFields fields={[RETURNS[0]]} values={v} set={set} />
                      {v.returnable && <FormFields fields={[RETURNS[1]]} values={v} set={set} />}
                      <div>
                        <p className="mb-2 text-sm font-medium">Show on home page as</p>
                        <FormFields fields={VISIBILITY.slice(1)} values={v} set={set} />
                      </div>
                      {product && <FormFields fields={[VISIBILITY[0]]} values={v} set={set} />}
                    </div>
                  </Section>
                </div>
              ),
            },
          ]}
        />
      {product?.hasVariants && <Variants product={product} reload={reload!} />}
    </>
  );
}

function Variants({ product, reload }: { product: any; reload: () => void }) {
  const { can } = useMe();
  const { currency } = useBranding();
  const { ask, run } = useUi();
  const [editing, setEditing] = useState<any>(null);
  const [adjusting, setAdjusting] = useState<string | null>(null);
  const picked = product.variants.find((x: any) => x._id === adjusting);
  const attributes: { name: string; values: string[] }[] = product.attributes ?? [];
  const fields: Field[] = [
    ...attributes.map((a, i) => ({ step: "Options", name: `attr${i}`, label: a.name, type: "select" as const, required: true, options: a.values.map((x) => ({ value: x, label: x })) })),
    { name: "sku", step: "Options", label: "SKU", required: true },
    { name: "status", step: "Options", label: "Availability", type: "select", options: [{ value: "active", label: "Available" }, { value: "inactive", label: "Unavailable" }] },
    ...PRICING.map((f) => ({ ...f, step: "Pricing" })),
    ...(editing && !editing._id ? [{ name: "stock", step: "Stock and shipping", label: "Opening stock", type: "number" as const }] : []),
    { name: "weightGrams", step: "Stock and shipping", label: "Weight (grams)", type: "number" },
  ];
  const record = editing && {
    ...editing,
    weightGrams: editing.shipping?.weightGrams,
    ...Object.fromEntries(attributes.map((a, i) => [`attr${i}`, editing.options?.[a.name]])),
  };

  return (
    <div className="card mt-4">
      <div className="mb-3 flex items-center justify-between">
        <h2 className="font-semibold">Variants</h2>
        {can("products:update") && (
          <button type="button" className="btn btn-primary" disabled={!attributes.length} onClick={() => setEditing({ mrp: product.mrp, price: product.price, status: "active" })}><LuPlus /> Add variant</button>
        )}
      </div>
      {!attributes.length && <p className="text-sm text-slate-500">Add at least one attribute above and save before creating variants.</p>}
      <div className="space-y-3">
        {product.variants.map((variant: any) => (
          <div key={variant._id} className="rounded-lg border border-slate-200 p-3 text-sm">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span><b>{Object.entries(variant.options).map(([k, val]) => `${k}: ${val}`).join(", ")}</b> · {variant.sku}{variant.status !== "active" && " · unavailable"}</span>
              <span className="flex items-center gap-2">
                {formatMoney(variant.price, currency)}
                {product.trackInventory !== false && (
                  <>· Stock {variant.stock - variant.reserved}
                    <StockStatus available={variant.stock - variant.reserved} threshold={0} /></>
                )}
              </span>
              {can("products:update") && (
                <span className="flex gap-1">
                  <button type="button" className="btn" onClick={() => setAdjusting(variant._id)} disabled={product.trackInventory === false}>Manage stock</button>
                  <button type="button" className="btn" title="Edit" onClick={() => setEditing(variant)}><LuPencil /></button>
                  <button type="button" className="btn btn-danger" title="Delete" onClick={async () => {
                    if ((await ask({ title: "Remove this variant?", danger: true, confirm: "Remove" })) === null) return;
                    if (await run(() => api(`/admin/products/${product._id}/variants/${variant._id}`, { method: "DELETE" }), "Removed")) reload();
                  }}><LuTrash2 /></button>
                </span>
              )}
            </div>
            {can("products:update") && (
              <details className="mt-2">
                <summary className="cursor-pointer text-accent">Images ({variant.images.length})</summary>
                <div className="mt-2">
                  <ImageField profile="variant" multiple value={variant.images} onChange={async (images) => {
                    if (await run(() => api(`/admin/products/${product._id}/variants/${variant._id}`, { method: "PATCH", body: { images: images.map((i) => i._id) } }), "Saved")) reload();
                  }} />
                </div>
              </details>
            )}
          </div>
        ))}
      </div>
      {editing && (
        <EditorDialog title={editing._id ? "Edit variant" : "Add variant"} fields={fields} record={record} onClose={() => setEditing(null)}
          onSave={async (body) => {
            const options = Object.fromEntries(attributes.map((a, i) => [a.name, body[`attr${i}`]]));
            for (let i = 0; i < attributes.length; i++) delete body[`attr${i}`];
            const { weightGrams, ...rest } = body;
            await api(`/admin/products/${product._id}/variants${editing._id ? `/${editing._id}` : ""}`, {
              method: editing._id ? "PATCH" : "POST",
              body: { ...rest, costPrice: toMajor(editing.costPrice) === "" && !rest.costPrice ? null : rest.costPrice, options, shipping: { weightGrams } },
            });
            reload();
          }} />
      )}
      {picked && (
        <Modal wide title={`Stock for ${picked.sku}`} onClose={() => setAdjusting(null)}>
          <StockAdjust product={product._id} variant={picked._id} stock={picked.stock} reserved={picked.reserved} onDone={reload} />
        </Modal>
      )}
    </div>
  );
}
