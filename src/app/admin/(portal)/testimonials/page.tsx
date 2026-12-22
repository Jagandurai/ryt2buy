"use client";
import { api, useApi } from "@/components/admin/api";
import type { Field } from "@/components/admin/form";
import { CrudPage } from "@/components/admin/list";
import { useMe } from "@/components/admin/shell";
import { Badge, useUi } from "@/components/admin/ui";

const fields: Field[] = [
  { name: "name", step: "Customer", label: "Customer name", required: true },
  { name: "role", step: "Customer", label: "Label (optional)", help: "For example: Verified buyer, Chennai." },
  { name: "avatar", step: "Customer", label: "Photo (optional)", type: "image", profile: "bannerMobile" },
  { name: "rating", step: "Review", label: "Stars (1 to 5)", type: "number" },
  { name: "text", step: "Review", label: "What the customer said", type: "textarea", required: true, wide: true },
  { name: "order", step: "Show on store", label: "Display order", type: "number" },
  { name: "status", step: "Show on store", label: "Show on the storefront?", help: "Active = visible to shoppers. Inactive = hidden but kept.", type: "select", options: [{ value: "active", label: "Active (show)" }, { value: "inactive", label: "Inactive (hide)" }] },
];

/** Master switch: hides or shows the entire testimonials block on the storefront home page. */
function SectionSwitch() {
  const { data, reload } = useApi<{ visible: boolean }>("/admin/testimonials-section");
  const { run } = useUi();
  const { can } = useMe();
  const on = data?.visible ?? true;
  const flip = async () => {
    if (await run(() => api("/admin/testimonials-section", { method: "PATCH", body: { visible: !on } }), on ? "Section hidden" : "Section shown")) reload();
  };
  return (
    <div className="card mb-4 flex flex-wrap items-center justify-between gap-3 !p-4">
      <div>
        <p className="font-semibold">Testimonials section on the storefront</p>
        <p className="text-sm text-slate-500">{on ? "Visible: shoppers see the active testimonials at the bottom of the home page." : "Hidden: the whole section is removed from the home page. Your testimonials are kept."}</p>
      </div>
      <button type="button" role="switch" aria-checked={on} disabled={!data || !can("banners:update")} onClick={flip}
        className={"relative h-8 w-14 shrink-0 rounded-full transition disabled:opacity-50 " + (on ? "bg-emerald-500" : "bg-slate-300")}>
        <span className={"absolute top-1 h-6 w-6 rounded-full bg-white shadow transition-all " + (on ? "left-7" : "left-1")} />
        <span className="sr-only">{on ? "Hide section" : "Show section"}</span>
      </button>
    </div>
  );
}

export default function Testimonials() {
  return (
    <>
      <SectionSwitch />
      <CrudPage
        title="Testimonials" noun="testimonial" module="banners" endpoint="/admin/testimonials" fields={fields}
        filters={[{ key: "status", label: "Status", options: ["active", "inactive"] }]}
        columns={[
          { header: "Customer", cell: (r) => <b>{r.name}</b> },
          { header: "Stars", cell: (r) => <span style={{ color: "#f59e0b" }}>{"★".repeat(r.rating || 5)}<span style={{ color: "#d1d5db" }}>{"★".repeat(5 - (r.rating || 5))}</span></span> },
          { header: "Review", cell: (r) => <span className="line-clamp-2 max-w-md text-sm">{r.text}</span> },
          { header: "Order", sort: "order", cell: (r) => r.order },
          { header: "Status", cell: (r) => <Badge value={r.status} /> },
        ]}
      />
    </>
  );
}
