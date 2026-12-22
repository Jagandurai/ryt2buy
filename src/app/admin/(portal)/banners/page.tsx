"use client";
import { formatDate } from "@/components/admin/api";
import type { Field } from "@/components/admin/form";
import { CrudPage } from "@/components/admin/list";
import { Badge } from "@/components/admin/ui";
import type { MediaProfile } from "@/shared/constants";

/** Each home-page slot has its own shape, so the crop frame must match the slot being edited. */
function desktopShape(v: Record<string, any>): MediaProfile {
  if (v.placement === "strip") return "stripImage";
  if (v.placement !== "promo") return "bannerDesktop";
  const order = Number(v.order);
  return order === 1 ? "promoTall" : order === 4 ? "promoWide" : "promoSmall";
}

const fields: Field[] = [
  { name: "heading", step: "Message", label: "Heading", required: true, wide: true },
  { name: "description", step: "Message", label: "Description", type: "textarea" },
  { name: "placement", step: "Message", label: "Placement", help: "Where it shows on the home page. Type: hero (or leave blank) = top slider · promo = picture tiles (the first 4 form a mosaic: 1 tall, 2 small, 1 wide) · strip = slim divider bar with heading, text, button and a small picture.", wide: true },
  { name: "order", step: "Message", label: "Display order", type: "number" },
  { name: "desktopImage", step: "Images", label: "Desktop image", type: "image", profile: "bannerDesktop", profileFrom: desktopShape, help: "The crop shape follows Placement and Display order: slider banner = wide, promo tile 1 = tall, 2 and 3 = small, 4 = wide, divider strip = small picture." },
  { name: "mobileImage", step: "Images", label: "Mobile image", type: "image", profile: "bannerMobile" },
  { name: "ctaLabel", step: "Button and link", label: "Button text (optional)", help: "For promo tiles, the heading, description and button text are drawn over the picture only if you fill in the description or button text. Leave both empty if your picture already contains the text." },
  { name: "linkType", step: "Button and link", label: "Link type", type: "select", options: ["none", "product", "category", "custom"].map((v) => ({ value: v, label: v })) },
  { name: "link", step: "Button and link", label: "Link", help: "A path such as /products/name, or a full https:// address.", wide: true },
  { name: "startsAt", step: "Schedule", label: "Start date", type: "date" },
  { name: "expiresAt", step: "Schedule", label: "End date", type: "date" },
  { name: "status", step: "Schedule", label: "Status", type: "select", options: [{ value: "active", label: "Active" }, { value: "inactive", label: "Inactive" }] },
];

export default function Banners() {
  return (
    <CrudPage
      title="Home Hero Banner" noun="hero banner" module="banners" endpoint="/admin/banners" fields={fields}
      filters={[{ key: "status", label: "Status", options: ["active", "inactive"] }]}
      columns={[
        // eslint-disable-next-line @next/next/no-img-element
        { header: "Image", cell: (r) => (r.desktopImage ? <img src={r.desktopImage.thumbnailUrl} alt="" className="h-14 max-w-40 w-auto rounded border border-slate-200 bg-slate-50 object-contain" /> : "—") },
        { header: "Heading", cell: (r) => <b>{r.heading}</b> },
        { header: "Order", sort: "order", cell: (r) => r.order },
        { header: "Schedule", cell: (r) => (r.startsAt || r.expiresAt ? `${formatDate(r.startsAt)} → ${formatDate(r.expiresAt)}` : "Always") },
        { header: "Status", cell: (r) => <Badge value={r.status} /> },
      ]}
    />
  );
}
