"use client";
import { useEffect, useState } from "react";
import { LuArchive, LuArchiveRestore, LuArrowDown, LuArrowUp, LuCirclePause, LuCirclePlay, LuFolderInput, LuChevronRight, LuEllipsis, LuEye, LuEyeOff, LuFolderTree, LuPackage, LuPencil, LuPlus, LuTrash2 } from "react-icons/lu";
import { api, useApi } from "@/components/admin/api";
import { CategoryForm } from "@/components/admin/category-form";
import { CategoryProducts } from "@/components/admin/category-products";
import { EditorDialog } from "@/components/admin/list";
import { useMe } from "@/components/admin/shell";
import { Badge, Empty, ErrorNote, PageHeader, Skeleton, fitPopup, useUi } from "@/components/admin/ui";

type Category = { _id: string; name: string; slug: string; status: "active" | "inactive" | "archived"; hidden?: boolean; imageAlt?: string; directProducts: number; totalProducts: number; parent?: string | null; image?: { thumbnailUrl: string } | null; children: Category[] };

const action = "grid h-8 min-w-8 cursor-pointer place-items-center rounded-full px-2 text-slate-600 transition hover:bg-accent hover:text-white disabled:pointer-events-none disabled:opacity-25";
// Elbow joining a child to its parent, plus the trunk that carries on to the next sibling.
const link = "relative pt-3 pl-7 sm:pl-10 before:absolute before:top-0 before:left-0 before:h-[46px] before:w-7 sm:before:w-10 before:rounded-bl-2xl before:border-b-2 before:border-l-2 before:border-highlight/40 after:absolute after:top-0 after:bottom-0 after:left-0 after:border-l-2 after:border-highlight/40 last:after:hidden";
const item = "flex w-full cursor-pointer items-center gap-2 rounded-lg px-3 py-2 text-sm hover:bg-slate-50";

/** Every possible new parent: all categories except archived ones and the moved category's own branch. */
function targets(rows: Category[], skip: string, depth = 0): { value: string; label: string }[] {
  return rows
    .filter((r) => r._id !== skip && r.status !== "archived")
    .flatMap((r) => [{ value: r._id, label: `${"— ".repeat(depth)}${r.name}` }, ...targets(r.children, skip, depth + 1)]);
}

/**
 * Keeps matching categories and the levels above them. A match keeps its whole branch;
 * `opened` collects the parents that must be expanded to show a match further down.
 */
function search(rows: Category[], term: string, opened: Set<string>): Category[] {
  return rows.flatMap((row) => {
    if (`${row.name} ${row.slug}`.toLowerCase().includes(term)) return [row];
    const children = search(row.children, term, opened);
    if (!children.length) return [];
    opened.add(row._id);
    return [{ ...row, children }];
  });
}
const withoutArchived = (rows: Category[]): Category[] => rows.filter((r) => r.status !== "archived").map((r) => ({ ...r, children: withoutArchived(r.children) }));

export default function Categories() {
  const tree = useApi<Category[]>("/admin/categories/tree");
  const { can } = useMe();
  const { ask, run } = useUi();
  const [open, setOpen] = useState<Set<string>>(new Set());
  const [menu, setMenu] = useState<string | null>(null);
  const [editing, setEditing] = useState<{ record: Category | null; path: Category[] } | null>(null);
  const [fresh, setFresh] = useState<string | null>(null);
  const [term, setTerm] = useState("");
  const [viewing, setViewing] = useState<Category | null>(null);

  // Briefly highlights a newly created category and brings it into view.
  useEffect(() => {
    if (!fresh) return;
    const timer = setTimeout(() => setFresh(null), 4000);
    return () => clearTimeout(timer);
  }, [fresh]);
  const [moving, setMoving] = useState<Category | null>(null);
  const [archived, setArchived] = useState(false);

  // Pick up changes made in other tabs or by other staff.
  const { reload } = tree;
  useEffect(() => {
    // Poll only while someone is at the screen, so polling never defeats the idle sign-out.
    let used = Date.now();
    const touch = () => (used = Date.now());
    const events = ["pointermove", "keydown"];
    events.forEach((e) => window.addEventListener(e, touch));
    const refresh = () => document.visibilityState === "visible" && reload();
    const timer = setInterval(() => Date.now() - used < 60_000 && refresh(), 10_000);
    window.addEventListener("focus", refresh);
    return () => {
      clearInterval(timer);
      window.removeEventListener("focus", refresh);
      events.forEach((e) => window.removeEventListener(e, touch));
    };
  }, [reload]);

  const toggle = (id: string, show = !open.has(id)) =>
    setOpen((now) => {
      const next = new Set(now);
      if (show) next.add(id);
      else next.delete(id);
      return next;
    });
  const parents = (rows: Category[]): string[] => rows.flatMap((r) => (r.children.length ? [r._id, ...parents(r.children)] : []));
  const all = parents(tree.data ?? []);
  const allOpen = all.length > 0 && all.every((id) => open.has(id));

  /** The categories above this one, top first. */
  const ancestors = (rows: Category[], id: string, above: Category[] = []): Category[] | null => {
    for (const row of rows) {
      if (row._id === id) return above;
      const found = ancestors(row.children, id, [...above, row]);
      if (found) return found;
    }
    return null;
  };

  // Filtering happens on the tree already loaded; the user's own open rows are left untouched.
  const needle = term.trim().toLowerCase();
  const forced = new Set<string>();
  const shownTree = needle ? search(archived ? (tree.data ?? []) : withoutArchived(tree.data ?? []), needle, forced) : (tree.data ?? []);
  const find = (rows: Category[], id: string): Category | undefined => rows.flatMap((r) => (r._id === id ? [r] : (find(r.children, id) ?? [])))[0];
  const view = (c: Category) => setViewing(find(tree.data ?? [], c._id) ?? c);

  const change = async (call: () => Promise<unknown>, message: string) => {
    if (await run(call, message)) tree.reload();
  };
  const move = (siblings: Category[], from: number, step: -1 | 1) => {
    const next = [...siblings];
    [next[from], next[from + step]] = [next[from + step], next[from]];
    return change(() => api("/admin/categories/reorder", { method: "PATCH", body: { items: next.map((c, order) => ({ id: c._id, order })) } }), "Order updated");
  };
  const setStatus = (c: Category, value: Category["status"], message: string) =>
    change(() => api(`/admin/categories/${c._id}/status`, { method: "PATCH", body: { status: value } }), message);
  async function archive(c: Category) {
    if ((await ask({ title: `Archive “${c.name}”?`, message: "It and its sub-categories leave the store and this list. You can restore it from “Show archived”.", confirm: "Archive" })) === null) return;
    await setStatus(c, "archived", "Archived");
  }
  async function remove(c: Category) {
    if ((await ask({ title: `Delete “${c.name}”?`, message: "This cannot be undone.", danger: true, confirm: "Delete" })) === null) return;
    await change(() => api(`/admin/categories/${c._id}`, { method: "DELETE" }), "Deleted");
  }

  const branch = (rows: Category[], depth: number, hiddenAbove: boolean, unlistedAbove = false): React.ReactNode => (
    <ul className={depth ? "ml-6 sm:ml-9" : "space-y-5"}>
      {rows.filter((r) => archived || r.status !== "archived").map((c, i, shown) => {
        const expanded = open.has(c._id) || forced.has(c._id);
        const hidden = hiddenAbove || c.status !== "active";
        const gone = c.status === "archived";
        const subs = c.children.filter((r) => archived || r.status !== "archived").length;
        const pick = (act: () => unknown) => () => {
          setMenu(null);
          act();
        };
        const root = depth === 0;
        // Both states carry down to every sub-category: deactivated turns red, hidden gets a dashed border.
        const off = hidden && !gone;
        const unlisted = unlistedAbove || Boolean(c.hidden);
        const dark = root && !off && !gone;
        const soft = dark ? "text-white/65" : "text-slate-500";
        const fill = gone ? "bg-slate-100 text-slate-500" : off ? "bg-rose-50 text-rose-900" : root ? "brand-panel text-white" : "bg-gradient-to-r from-highlight/10 via-white to-white";
        const edge = unlisted ? "border-2 border-dashed border-amber-500" : off ? "border border-rose-300" : dark ? "border border-transparent" : "border border-slate-200 hover:border-highlight/50";
        return (
          <li key={c._id} className={root ? "" : link} ref={c._id === fresh ? (el) => el?.scrollIntoView({ block: "nearest" }) : undefined}>
            {!root && <span aria-hidden className="absolute top-[41px] left-[23px] h-2.5 w-2.5 rounded-full bg-highlight ring-4 ring-highlight/20 sm:left-[35px]" />}
            <div className={`group flex min-h-[68px] flex-wrap items-center gap-3 rounded-2xl px-3 py-2.5 transition duration-200 hover:shadow-lg ${fill} ${edge} ${c._id === fresh ? "ring-4 ring-highlight" : ""} ${root ? "shadow-md" : ""} ${subs ? "cursor-pointer" : ""}`}
              onClick={(e) => subs && !(e.target as HTMLElement).closest("button") && toggle(c._id)}>
              <span className={`relative grid h-11 w-11 shrink-0 place-items-center rounded-2xl text-lg font-bold uppercase ${dark ? "bg-white/15 ring-1 ring-white/25" : "bg-white text-accent shadow-sm ring-1 ring-highlight/30"} ${hidden ? "grayscale" : ""}`}>
                {c.image ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img src={c.image.thumbnailUrl} alt={c.imageAlt || ""} className="h-full w-full rounded-2xl object-cover" />
                ) : <span aria-hidden>{c.name.charAt(0)}</span>}
                <span aria-hidden className={`absolute -right-1 -bottom-1 h-3.5 w-3.5 rounded-full border-2 border-white ${gone ? "bg-slate-400" : off ? "bg-rose-500" : unlisted ? "bg-amber-400" : "bg-highlight"}`} />
              </span>
              <div className="min-w-0 flex-1">
                <p className="flex flex-wrap items-center gap-x-2 gap-y-1">
                  <b className={`${root ? "text-base" : "text-sm"} tracking-tight ${hidden ? "opacity-60" : ""}`}>{c.name}</b>
                  {c.status !== "active" && <Badge value={c.status} />}
                  {c.hidden && !gone && <span className="rounded-full bg-slate-100 px-2 py-0.5 text-xs text-slate-600">Hidden from menu</span>}
                  {unlistedAbove && !c.hidden && !gone && <span className="rounded-full bg-slate-100 px-2 py-0.5 text-xs text-slate-600">Hidden via parent</span>}
                  {hiddenAbove && c.status === "active" && <span className="rounded-full bg-amber-100 px-2 py-0.5 text-xs text-amber-800">Unavailable via parent</span>}
                </p>
                <p className={`truncate font-mono text-[11px] ${soft}`}>/{c.slug}</p>
              </div>
              <button type="button" disabled={!can("products:view")} onClick={() => view(c)}
                title={`Direct: ${c.directProducts} · In sub-categories: ${c.totalProducts - c.directProducts}`}
                className={`flex cursor-pointer items-center gap-1.5 rounded-full px-3 py-1.5 text-xs font-semibold disabled:cursor-default ${dark ? "bg-white/15 hover:bg-white/25" : "bg-white text-slate-700 ring-1 ring-slate-200 hover:ring-accent"}`}>
                <LuPackage /> {c.totalProducts} {c.totalProducts === 1 ? "Product" : "Products"}
              </button>
              {subs > 0 && (
                <button type="button" aria-expanded={expanded} aria-label={`${expanded ? "Hide" : "Show"} sub-categories of ${c.name}`}
                  className={`flex cursor-pointer items-center gap-1.5 rounded-full py-1 pr-1.5 pl-3 text-xs font-semibold ${dark ? "bg-white/15 hover:bg-white/25" : "bg-highlight/10 text-accent hover:bg-highlight/20"}`} onClick={() => toggle(c._id)}>
                  {subs} sub
                  <span className="grid h-5 w-5 place-items-center rounded-full bg-white text-accent">
                    <LuChevronRight className={`transition-transform duration-200 ${expanded ? "rotate-90" : ""}`} />
                  </span>
                </button>
              )}
              <div className="ml-auto flex items-center gap-0.5 rounded-full border border-slate-200 bg-white p-1 text-slate-700 shadow-sm">
                {can("categories:update") && (
                  <>
                    <button type="button" className={action} aria-label={`Move ${c.name} up`} disabled={i === 0 || Boolean(needle)} onClick={() => move(shown, i, -1)}><LuArrowUp /></button>
                    <button type="button" className={action} aria-label={`Move ${c.name} down`} disabled={i === shown.length - 1 || Boolean(needle)} onClick={() => move(shown, i, 1)}><LuArrowDown /></button>
                  </>
                )}
                {can("categories:create") && !gone && (
                  <button type="button" className={action} aria-label={`Add child to ${c.name}`} onClick={() => setEditing({ record: null, path: [...(ancestors(tree.data ?? [], c._id) ?? []), c] })}>
                    <span className="flex items-center gap-1 text-xs font-semibold"><LuPlus /><span className="hidden sm:inline">Child</span></span>
                  </button>
                )}
                {can("categories:update") && (
                  <button type="button" className={action} aria-label={`Edit ${c.name}`} onClick={() => setEditing({ record: c, path: ancestors(tree.data ?? [], c._id) ?? [] })}><LuPencil /></button>
                )}
                <div className="relative">
                  <button type="button" className={action} aria-label={`More actions for ${c.name}`} aria-expanded={menu === c._id} onClick={() => setMenu(menu === c._id ? null : c._id)}><LuEllipsis /></button>
                  {menu === c._id && (
                    <>
                      <button type="button" aria-label="Close menu" className="fixed inset-0 z-10 cursor-default" onClick={() => setMenu(null)} />
                      <div ref={fitPopup} className="absolute right-0 z-30 mt-1 w-44 rounded-xl border border-slate-200 bg-white p-1 shadow-lg">
                        {can("products:view") && <button type="button" className={item} onClick={pick(() => view(c))}><LuPackage /> View Products</button>}
                        {can("categories:update") && !gone && (
                          <>
                            <button type="button" className={item} onClick={pick(() => setMoving(c))}><LuFolderInput /> Move</button>
                            <button type="button" className={item} onClick={pick(() => change(() => api(`/admin/categories/${c._id}`, { method: "PATCH", body: { hidden: !c.hidden } }), c.hidden ? "Shown in menu" : "Hidden from menu"))}>
                              {c.hidden ? <><LuEye /> Unhide</> : <><LuEyeOff /> Hide</>}
                            </button>
                            <button type="button" className={item} onClick={pick(() => setStatus(c, c.status === "active" ? "inactive" : "active", c.status === "active" ? "Deactivated" : "Activated"))}>
                              {c.status === "active" ? <><LuCirclePause /> Deactivate</> : <><LuCirclePlay /> Activate</>}
                            </button>
                            <button type="button" className={item} onClick={pick(() => archive(c))}><LuArchive /> Archive</button>
                          </>
                        )}
                        {can("categories:update") && gone && (
                          <button type="button" className={item} onClick={pick(() => setStatus(c, "inactive", "Restored as inactive"))}><LuArchiveRestore /> Restore</button>
                        )}
                        {can("categories:delete") && (
                          <button type="button" className={`${item} text-red-700 hover:bg-red-50`} onClick={pick(() => remove(c))}><LuTrash2 /> Delete</button>
                        )}
                      </div>
                    </>
                  )}
                </div>
              </div>
            </div>
            {expanded && c.children.length > 0 && branch(c.children, depth + 1, hidden, unlisted)}
          </li>
        );
      })}
    </ul>
  );

  const count = tree.data?.filter((r) => archived || r.status !== "archived").length ?? 0;
  return (
    <>
      <PageHeader title="Categories">
        <label className="flex items-center gap-2 text-sm text-slate-600"><input type="checkbox" checked={archived} onChange={(e) => setArchived(e.target.checked)} /> Show archived</label>
        {all.length > 0 && <button type="button" className="btn" onClick={() => setOpen(new Set(allOpen ? [] : all))}><LuFolderTree /> {allOpen ? "Collapse all" : "Expand all"}</button>}
        {can("categories:create") && (
          <button type="button" className="btn btn-primary" onClick={() => setEditing({ record: null, path: [] })}><LuPlus /> New root category</button>
        )}
      </PageHeader>
      <input className="input mb-3" type="search" placeholder="Search categories…" aria-label="Search categories" value={term} onChange={(e) => setTerm(e.target.value)} />
      <p className="mb-2 text-sm text-slate-500">{count} top-level {count === 1 ? "category" : "categories"} · click a row or its arrow to reveal sub-categories</p>
      <p className="mb-4 rounded-xl border border-highlight/30 bg-highlight/10 px-4 py-3 text-sm">
        Customers can reach a category only if it <b>and all its parents</b> are active. <b>Hide</b> only removes it from store menus.
      </p>
      <ErrorNote message={tree.error} />
      <div className="card">
        {!tree.data ? <Skeleton /> : !count ? <Empty text="No categories yet. Create your first root category." /> : needle && !shownTree.length ? <Empty text="No categories match your search." /> : branch(shownTree, 0, false)}
      </div>
      {viewing && <CategoryProducts category={viewing} onClose={() => setViewing(null)} onChanged={tree.reload} />}
      {moving && (
        <EditorDialog
          title={`Move “${moving.name}”`}
          fields={[{ name: "parent", label: "New parent category", type: "select", options: [{ value: "", label: "Top level (no parent)" }, ...targets(tree.data ?? [], moving._id)] }]}
          record={{ parent: moving.parent ?? "" }} onClose={() => setMoving(null)}
          onSave={async (body) => {
            const parent = (body.parent as string) || null;
            await api(`/admin/categories/${moving._id}`, { method: "PATCH", body: { parent } });
            if (parent) toggle(parent, true);
            tree.reload();
          }}
        />
      )}
      {editing && (
        <CategoryForm
          record={editing.record} path={editing.path} onClose={() => setEditing(null)}
          onSaved={(saved) => {
            if (!editing.record) {
              setOpen((now) => new Set([...now, ...editing.path.map((p) => p._id)]));
              setFresh(saved._id);
            }
            setEditing(null);
            tree.reload();
          }}
        />
      )}
    </>
  );
}
