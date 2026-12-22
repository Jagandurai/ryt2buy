"use client";
import { formatDate } from "@/components/admin/api";
import type { Field } from "@/components/admin/form";
import { CrudPage } from "@/components/admin/list";
import { useMe } from "@/components/admin/shell";
import { Badge } from "@/components/admin/ui";

const fields: Field[] = [
  { name: "title", step: "Article", label: "Title", required: true, wide: true },
  { name: "slug", step: "Article", label: "Slug", help: "Leave empty to generate from the title." },
  { name: "author", step: "Article", label: "Author" },
  { name: "status", step: "Publishing", label: "Status", type: "select", options: [{ value: "draft", label: "Draft" }, { value: "published", label: "Published" }] },
  { name: "publishedAt", step: "Publishing", label: "Publication date", type: "date" },
  { name: "shortDescription", step: "Content", label: "Short description", type: "textarea" },
  { name: "cover", step: "Content", label: "Cover image", type: "image", profile: "blog" },
  { name: "content", step: "Content", label: "Content", type: "richtext" },
  { name: "relatedProducts", step: "Products and SEO", label: "Related products", type: "multi", from: { path: "/admin/products?limit=100&sort=name:asc", text: "name" }, wide: true },
  { name: "seoTitle", step: "Products and SEO", label: "SEO title" },
  { name: "seoDescription", step: "Products and SEO", label: "SEO description", type: "textarea" },
];

export default function Blog() {
  const { name } = useMe();
  return (
    <CrudPage
      title="Blog Posts" noun="article" module="blog" endpoint="/admin/blogs" fields={fields} defaults={{ author: name }}
      filters={[{ key: "status", label: "Status", options: ["draft", "published"] }]}
      columns={[
        { header: "Title", sort: "title", cell: (r) => <b>{r.title}</b> },
        { header: "Author", cell: (r) => r.author || "—" },
        { header: "Published", sort: "publishedAt", cell: (r) => formatDate(r.publishedAt) },
        { header: "Status", cell: (r) => <Badge value={r.status} /> },
      ]}
    />
  );
}
