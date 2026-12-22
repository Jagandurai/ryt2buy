"use client";
import { useState } from "react";
import { LuLock } from "react-icons/lu";
import { api } from "./api";
import { useForm } from "./form";
import { ImageField, type Asset } from "./media";
import { useBranding } from "./shell";
import { Modal, useUi, useUnsavedWarning } from "./ui";
import { Wizard } from "./wizard";

/** Same rule as the server, so the address shown is the one that gets saved. */
const slugify = (s: string) => s.toLowerCase().normalize("NFKD").replace(/[^\p{L}\p{N}]+/gu, "-").replace(/^-+|-+$/g, "").slice(0, 100);

const Toggle = ({ label, checked, onChange }: { label: string; checked: boolean; onChange: (v: boolean) => void }) => (
  <label className="flex items-center justify-between gap-3 rounded-xl border border-slate-200 px-3 py-2 text-sm font-medium">
    {label}
    <input type="checkbox" checked={checked} onChange={(e) => onChange(e.target.checked)} />
  </label>
);

/**
 * One form for new root categories, new child categories and edits.
 * `path` holds the ancestors (the last one is the parent) and cannot be changed here; use Move.
 */
export function CategoryForm({ record, path, onClose, onSaved }: {
  record: any | null; path: { _id: string; name: string }[]; onClose: () => void; onSaved: (saved: any) => void;
}) {
  const parent = path.at(-1);
  const { run, ask } = useUi();
  const { businessName } = useBranding() as { businessName?: string };
  const [saving, setSaving] = useState(false);
  const form = useForm({
    name: record?.name ?? "",
    slug: record?.slug ?? "",
    description: record?.description ?? "",
    active: record ? record.status === "active" : true,
    navigation: !record?.hidden,
    showOnHomepage: Boolean(record?.showOnHomepage),
    featured: Boolean(record?.featured),
    image: (record?.image ?? null) as Asset | null,
    banner: (record?.banner ?? null) as Asset | null,
    imageAlt: record?.imageAlt ?? "",
    seoTitle: record?.seoTitle ?? "",
    seoDescription: record?.seoDescription ?? "",
  });
  const { values: v, set } = form;
  useUnsavedWarning(form.dirty);
  // Follows the name until the address is typed by hand.
  const [ownSlug, setOwnSlug] = useState(Boolean(record));
  const slug = ownSlug ? v.slug : slugify(v.name);
  const defaultTitle = v.name ? `${v.name}${businessName ? ` | ${businessName}` : ""}` : "Category title";
  const defaultDescription = v.description || `Shop ${v.name || "this category"} online.`;
  const names = [...path.map((p) => p.name), v.name.trim() || "New category"].join(" → ");

  const close = async () => {
    if (!form.dirty || (await ask({ title: "Discard changes?", danger: true, confirm: "Discard" })) !== null) onClose();
  };

  async function save(e: React.FormEvent) {
    const skipSeo = (e.nativeEvent as SubmitEvent).submitter?.getAttribute("value") === "skip";
    setSaving(true);
    const body = {
      name: v.name.trim(),
      ...(ownSlug && slug !== record?.slug && { slug }),
      description: v.description,
      ...(record?.status !== "archived" && { status: v.active ? "active" : "inactive" }),
      hidden: !v.navigation,
      showOnHomepage: v.showOnHomepage,
      featured: v.featured,
      image: v.image?._id ?? null,
      banner: v.banner?._id ?? null,
      imageAlt: v.image ? v.imageAlt : "",
      // Left empty, the storefront falls back to the name and description, so renames stay in step.
      seoTitle: skipSeo ? (record?.seoTitle ?? "") : v.seoTitle,
      seoDescription: skipSeo ? (record?.seoDescription ?? "") : v.seoDescription,
      ...(!record && { parent: parent?._id ?? null }),
    };
    let saved: any;
    const ok = await run(async () => {
      saved = await api(record ? `/admin/categories/${record._id}` : "/admin/categories", { method: record ? "PATCH" : "POST", body });
    }, record ? "Category saved" : "Category created");
    setSaving(false);
    if (ok) onSaved(saved);
  }

  const submitText = record ? "Save category" : parent ? "Create Child Category" : "Create Category";
  const title = record ? `Edit “${record.name}”` : parent ? "Add Child Category" : "New Root Category";

  return (
    <Modal wide tall title={title} onClose={close}>
      <Wizard fill onSubmit={save}
        cancel={<button type="button" className="btn" onClick={close}>Cancel</button>}
        actions={
          <div className="flex flex-row-reverse flex-wrap gap-2">
            <button className="btn btn-primary" value="save" disabled={saving}>{saving ? "Saving…" : submitText}</button>
            <button className="btn" value="skip" disabled={saving}>{record ? "Skip & Save" : "Skip & Create"}</button>
          </div>
        }
        steps={[
          {
            title: "Basic details",
            content: (
              <div className="space-y-3">
                {parent && (
                  <div className="space-y-2">
                    <label className="block text-sm font-medium">Parent Category
                      <span className="relative mt-1 block">
                        <LuLock aria-hidden className="absolute top-3 left-3 text-slate-500" />
                        <input className="input cursor-not-allowed !bg-slate-100 !pl-9 text-slate-600" value={parent.name} disabled readOnly />
                      </span>
                    </label>
                    <p className="text-xs text-slate-500">Parent Category Path: <b>{path.map((p) => p.name).join(" → ")}</b></p>
                  </div>
                )}
                <div className="grid gap-3 sm:grid-cols-2">
                  <label className="block text-sm font-medium">Category Name <span className="text-red-600">*</span>
                    <input className="input mt-1" required maxLength={100} pattern=".*\S.*" value={v.name} onChange={(e) => set("name", e.target.value)} />
                  </label>
                  <label className="block text-sm font-medium">URL Slug <span className="text-red-600">*</span>
                    <input className="input mt-1" required maxLength={100} value={slug}
                      onChange={(e) => (setOwnSlug(true), set("slug", e.target.value.toLowerCase().replace(/\s+/g, "-")))}
                      onBlur={() => ownSlug && set("slug", slugify(v.slug))} />
                  </label>
                </div>
                <p className="rounded-xl bg-highlight/10 px-3 py-2 text-sm">New Category Path: <b>{names}</b></p>
                <label className="block text-sm font-medium">Description
                  <textarea className="input mt-1" rows={2} maxLength={2000} value={v.description} onChange={(e) => set("description", e.target.value)} />
                </label>
                <div className="grid gap-2 sm:grid-cols-2">
                  {record?.status !== "archived" && <Toggle label="Active Status" checked={v.active} onChange={(x) => set("active", x)} />}
                  <Toggle label="Show in Navigation" checked={v.navigation} onChange={(x) => set("navigation", x)} />
                  <Toggle label="Show on Homepage" checked={v.showOnHomepage} onChange={(x) => set("showOnHomepage", x)} />
                  <Toggle label="Featured Category" checked={v.featured} onChange={(x) => set("featured", x)} />
                </div>
              </div>
            ),
          },
          {
            title: "Appearance",
            content: (
              <div className="space-y-3">
                <div className="grid gap-4 sm:grid-cols-2">
                  <div className="text-sm"><p className="mb-1 font-medium">Category Image</p>
                    <ImageField profile="category" value={v.image ? [v.image] : []} onChange={(a) => set("image", a[0] ?? null)} />
                  </div>
                  <div className="text-sm"><p className="mb-1 font-medium">Category Banner</p>
                    <ImageField profile="categoryBanner" value={v.banner ? [v.banner] : []} onChange={(a) => set("banner", a[0] ?? null)} />
                  </div>
                </div>
                {v.image && (
                  <label className="block text-sm font-medium">Image Alt Text
                    <input className="input mt-1" maxLength={200} placeholder={v.name} value={v.imageAlt} onChange={(e) => set("imageAlt", e.target.value)} />
                  </label>
                )}
              </div>
            ),
          },
          {
            title: "SEO settings",
            content: (
              <div className="space-y-3">
                <label className="block text-sm font-medium">SEO Meta Title
                  <input className="input mt-1" maxLength={120} placeholder={defaultTitle} value={v.seoTitle} onChange={(e) => set("seoTitle", e.target.value)} />
                </label>
                <label className="block text-sm font-medium">SEO Meta Description
                  <textarea className="input mt-1" rows={2} maxLength={320} placeholder={defaultDescription} value={v.seoDescription} onChange={(e) => set("seoDescription", e.target.value)} />
                </label>
                <p className="text-sm font-medium">Google search preview</p>
                <div className="rounded-xl border border-slate-200 p-3" aria-label="Search preview">
                  <p className="truncate text-xs text-slate-600">{typeof window === "undefined" ? "" : window.location.origin}/categories/{slug || "category"}</p>
                  <p className="truncate text-lg text-[#1a0dab]">{v.seoTitle || defaultTitle}</p>
                  <p className="line-clamp-2 text-sm text-slate-600">{v.seoDescription || defaultDescription}</p>
                </div>
              </div>
            ),
          },
        ]}
      />
    </Modal>
  );
}
