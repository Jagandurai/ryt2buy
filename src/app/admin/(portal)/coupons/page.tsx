"use client";
import { LuBadgePercent, LuCirclePause, LuCirclePlay, LuIndianRupee, LuTicketPercent } from "react-icons/lu";
import { formatDate, formatMoney, toMajor, toMinor } from "@/components/admin/api";
import type { Field } from "@/components/admin/form";
import { CrudPage } from "@/components/admin/list";
import { useBranding } from "@/components/admin/shell";
import { Badge } from "@/components/admin/ui";

const fields: Field[] = [
  { name: "code", step: "Offer", label: "Coupon code", required: true, upper: true, strip: "[^A-Za-z0-9_-]", placeholder: "e.g. WELCOME10", pattern: "[A-Za-z0-9_\\-]{3,30}", minLength: 3, maxLength: 30, patternMessage: "Use 3-30 letters, numbers, - or _ (no spaces).", help: "3-30 letters, numbers, - or _ (other characters are removed as you type)" },
  { name: "status", step: "Offer", label: "Status", type: "select", options: [{ value: "active", label: "Active" }, { value: "inactive", label: "Inactive" }] },
  { name: "type", step: "Offer", label: "Discount type", type: "select", required: true, options: [{ value: "percentage", label: "Percentage (%)" }, { value: "fixed", label: "Fixed amount" }] },
  { name: "value", step: "Offer", label: "Discount value", type: "number", required: true, placeholder: "e.g. 10 (percent) or 100 (amount)" },
  { name: "description", step: "Offer", label: "Description", type: "textarea", placeholder: "e.g. 10% off your first order" },
  { name: "minPurchase", step: "Limits", label: "Minimum purchase", type: "money", placeholder: "e.g. 499 (0 = no minimum)" },
  { name: "maxDiscount", step: "Limits", label: "Maximum discount", type: "money", placeholder: "e.g. 200 (0 = no cap)" },
  { name: "usageLimit", step: "Limits", label: "Total usage limit", type: "number", placeholder: "e.g. 100 (0 = unlimited)" },
  { name: "perCustomerLimit", step: "Limits", label: "Limit per customer", type: "number", placeholder: "e.g. 1 (0 = unlimited)" },
  { name: "startsAt", step: "Schedule", label: "Starts", type: "date", help: "Leave empty to start immediately." },
  { name: "expiresAt", step: "Schedule", label: "Expires", type: "date", help: "Leave empty for no expiry. Must be after the start date." },
  { name: "products", step: "Applies to", label: "Only these products", type: "multi", placeholder: "Search products…", from: { path: "/admin/products?limit=100&sort=name:asc", text: "name" }, help: "Leave empty to apply to all products." },
  { name: "categories", step: "Applies to", label: "Only these categories", type: "multi", placeholder: "Search categories…", scope: { field: "products", path: "/admin/products?limit=100&sort=name:asc", key: "category" }, from: { path: "/admin/categories?limit=100", text: "name" }, help: "Shows only the categories of the products you selected; with no products selected, every category is listed." },
];

export default function Coupons() {
  const { currency } = useBranding();
  return (
    <CrudPage
      hero={{
        title: "Coupons", subtitle: "Discount codes and how often they are used.", icon: LuTicketPercent, endpoint: "/admin/coupons",
        tiles: [
          { label: "All coupons", icon: LuTicketPercent, filter: {} },
          { label: "Active", icon: LuCirclePlay, filter: { status: "active" } },
          { label: "Inactive", icon: LuCirclePause, filter: { status: "inactive" } },
          { label: "Percentage", icon: LuBadgePercent, filter: { type: "percentage" } },
          { label: "Fixed amount", icon: LuIndianRupee, filter: { type: "fixed" } },
        ],
      }}
      title="Discount Coupons" defaults={{ usageLimit: 1, perCustomerLimit: 1 }} noun="coupon" module="coupons" endpoint="/admin/coupons" fields={fields}
      filters={[{ key: "status", label: "Status", options: ["active", "inactive"] }, { key: "type", label: "Type", options: ["percentage", "fixed"] }]}
      toRecord={(r) => ({ ...r, value: r.type === "fixed" ? toMajor(r.value) : r.value })}
      toPayload={(p) => ({ ...p, value: p.type === "fixed" ? toMinor(p.value) : p.value })}
      columns={[
        { header: "Code", sort: "code", cell: (r) => <span className="inline-block rounded-lg border-2 border-dashed border-accent/50 bg-highlight/10 px-2.5 py-1 font-mono text-sm font-bold text-accent">{r.code}</span> },
        { header: "Discount", cell: (r) => (r.type === "percentage" ? `${r.value}%` : formatMoney(r.value, currency)) },
        { header: "Used", sort: "usedCount", cell: (r) => (
          <div className="w-28">
            <p className="text-sm">{r.usedCount}{r.usageLimit ? ` of ${r.usageLimit}` : " · no limit"}</p>
            {r.usageLimit > 0 && <div className="mt-1 h-1.5 rounded-full bg-slate-100"><div className="h-1.5 rounded-full bg-highlight" style={{ width: `${Math.min(100, (r.usedCount / r.usageLimit) * 100)}%` }} /></div>}
          </div>
        ) },
        { header: "Expires", sort: "expiresAt", cell: (r) => formatDate(r.expiresAt) },
        { header: "Status", cell: (r) => <Badge value={r.status} /> },
      ]}
    />
  );
}
