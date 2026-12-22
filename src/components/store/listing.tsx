"use client";
import Link from "next/link";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { LuArrowDownWideNarrow, LuArrowUp, LuArrowDown, LuCheck, LuChevronDown, LuBadgePercent, LuLayoutGrid, LuMinus, LuPackageCheck, LuSlidersHorizontal, LuUsers, LuX, LuArrowUpDown } from "react-icons/lu";
import { money, useSapi } from "./api";
import { CardSkeletons, EmptyState, ProductCard } from "./product-card";
import { useStore } from "./provider";

const FEEDS: Record<string, [string, string]> = {
  new: ["/products/new-arrivals", "New arrivals"], offers: ["/products/offers", "Offers & deals"],
  featured: ["/products/featured", "Featured products"], top: ["/products/top-selling", "Top picks"],
};
const GENDERS: [string, string][] = [["men", "Men"], ["women", "Women"], ["kids", "Kids"]];
const SORTS: [string, string][] = [["", "Relevance"], ["createdAt:desc", "Newest"], ["price:asc", "Price: Low to High"], ["price:desc", "Price: High to Low"], ["ratingAverage:desc", "Top rated"], ["soldCount:desc", "Popularity"]];

function SortMenu({ value, onChange }: { value: string; onChange: (v: string) => void }) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const h = (e: MouseEvent) => { if (!ref.current?.contains(e.target as Node)) setOpen(false); };
    document.addEventListener("mousedown", h);
    return () => document.removeEventListener("mousedown", h);
  }, []);
  const cur = SORTS.find(([v]) => v === value)?.[1] ?? "Relevance";
  return (
    <div className="sf-sm-wrap" ref={ref}>
      <button type="button" className="sf-sortbtn" aria-haspopup="listbox" aria-expanded={open} onClick={() => setOpen(!open)}>
        <LuArrowUpDown /><b>{cur}</b><LuChevronDown className={open ? "up" : ""} />
      </button>
      {open && (
        <ul className="sf-sortlist" role="listbox">
          {SORTS.map(([v, l]) => (
            <li key={v} role="option" aria-selected={v === value} className={v === value ? "on" : ""} onClick={() => { onChange(v); setOpen(false); }}>{l}{v === value && <LuCheck />}</li>
          ))}
        </ul>
      )}
    </div>
  );
}

function findPath(tree: any[], slug: string, trail: any[] = []): any[] | null {
  for (const c of tree) {
    const here = [...trail, c];
    if (c.slug === slug) return here;
    const deeper = findPath(c.children ?? [], slug, here);
    if (deeper) return deeper;
  }
  return null;
}

export function Listing({ search = false }: { search?: boolean }) {
  const router = useRouter();
  const path = usePathname();
  const sp = useSearchParams();
  const { settings } = useStore();
  const { data: tree } = useSapi("/categories");
  const [drawer, setDrawer] = useState(false);
  const [open, setOpen] = useState<Record<string, boolean>>({});
  const category = sp.get("category") ?? "";
  const feed = sp.get("feed") ?? "";
  const q = sp.get("q") ?? "";
  const sort = sp.get("sort") ?? "";
  const minP = sp.get("minPrice") ?? "";
  const maxP = sp.get("maxPrice") ?? "";
  const gender = sp.get("gender") ?? "";
  const avail = sp.get("available") === "true";
  const page = Number(sp.get("page") ?? 1) || 1;

  const set = (patch: Record<string, string | null>) => {
    const next = new URLSearchParams(sp.toString());
    for (const [k, v] of Object.entries(patch)) (v ? next.set(k, v) : next.delete(k));
    if (!("page" in patch)) next.delete("page");
    router.push(`${path}?${next}`, { scroll: true });
  };

  const [base, feedTitle] = FEEDS[feed] ?? [q || search ? "/products/search" : "/products", ""];
  const query = new URLSearchParams({ limit: "24", page: String(page) });
  if (q) query.set("q", q);
  if (category) query.set("category", category);
  if (sort) query.set("sort", sort);
  if (minP) query.set("minPrice", minP);
  if (maxP) query.set("maxPrice", maxP);
  if (gender) query.set("gender", gender);
  if (avail) query.set("available", "true");
  const { data, error, loading } = useSapi(`${base}?${query}`);

  const cats = category.split(",").filter(Boolean);
  const trail = cats.length === 1 && tree ? findPath(tree, cats[0]) : null;
  const toggle = (slug: string) => set({ category: (cats.includes(slug) ? cats.filter((c) => c !== slug) : [...cats, slug]).join(",") || null });
  const flat = (l: any[]): any[] => l.flatMap((c) => [c, ...flat(c.children ?? [])]);
  const picked = tree ? flat(tree).filter((c) => cats.includes(c.slug)) : [];
  const hasPicked = (c: any): boolean => (c.children ?? []).some((k: any) => cats.includes(k.slug) || hasPicked(k));
  const active = trail?.[trail.length - 1];
  const heading = search ? (q ? `Results for “${q}”` : "Search") : feedTitle || active?.name || "All products";
  const roots: any[] = tree ?? [];
  const filtersOn = [...cats, gender, feed === "offers" && "x", minP, maxP, avail && "x"].filter(Boolean).length;

  const row = (c: any, sub = false) => {
    const on = cats.includes(c.slug), part = !on && hasPicked(c);
    return (
      <button key={c._id} type="button" role="checkbox" aria-checked={on ? true : part ? "mixed" : false} onClick={() => { toggle(c.slug); if (!on && kids(c).length) setOpen((o) => ({ ...o, [c._id]: true })); }}
        className={`sf-catrow ${sub ? "sub" : ""} ${on ? "on" : ""}`}>
        <i className={`sf-cb ${part ? "mix" : ""}`} aria-hidden>{on ? <LuCheck /> : part ? <LuMinus /> : null}</i>
        <span>{c.name}</span>
      </button>
    );
  };
  const kids = (c: any): any[] => c.children ?? [];
  const tree_ = (c: any, depth = 0): any => {
    const ks = kids(c), isOpen = open[c._id] ?? hasPicked(c);
    return (
      <div key={c._id}>
        <div className="sf-rw">
          {row(c, depth > 0)}
          {ks.length > 0 && (
            <button type="button" className={`sf-tg ${isOpen ? "open" : ""}`} aria-expanded={isOpen} aria-label={`${isOpen ? "Collapse" : "Expand"} ${c.name}`}
              onClick={() => setOpen((o) => ({ ...o, [c._id]: !isOpen }))}><LuChevronDown /></button>
          )}
        </div>
        {ks.length > 0 && isOpen && <div className="sf-kids">{ks.map((k) => tree_(k, depth + 1))}</div>}
      </div>
    );
  };

  return (
    <>
      <nav className="sf-crumb" aria-label="Breadcrumb"><Link href="/">Home</Link>›{trail ? trail.map((c, i) => <span key={c._id}>{i === trail.length - 1 ? c.name : <Link href={`/products?category=${c.slug}`}>{c.name}</Link>}{i < trail.length - 1 && " ›"}</span>) : <span>{heading}</span>}</nav>
      <div className="sf-list">
        {drawer && <div className="sf-back" onClick={() => setDrawer(false)} />}
        <aside className={`sf-fp ${drawer ? "open" : ""}`} aria-label="Filters">
          <h3><span className="sf-sh"><LuSlidersHorizontal />Filters</span> {filtersOn > 0 && <button className="sf-link sf-sm" onClick={() => { set({ category: null, gender: null, feed: null, minPrice: null, maxPrice: null, available: null }); }}>Clear all</button>}
            <button className="sf-fdrawer-x sf-link" onClick={() => setDrawer(false)} aria-label="Close filters"><LuX /></button></h3>
          <div className="sf-fg" style={{ borderTop: 0 }}>
            <details open><summary><span className="sf-sh"><LuLayoutGrid />Categories</span><LuChevronDown /></summary>
              <div style={{ marginTop: 10 }}>
                <button type="button" role="checkbox" aria-checked={!cats.length} className={`sf-catrow ${!cats.length ? "on" : ""}`} onClick={() => set({ category: null })}><i className="sf-cb" aria-hidden>{!cats.length && <LuCheck />}</i><span>All</span></button>
                {roots.map((c) => tree_(c))}
              </div>
            </details>
          </div>
          <div className="sf-fg"><details open><summary><span className="sf-sh"><LuUsers />Suitable for</span><LuChevronDown /></summary>
            <div className="sf-pills">
              {GENDERS.map(([v, l]) => (
                <button key={v} type="button" aria-pressed={gender === v} className={gender === v ? "on" : ""}
                  onClick={() => set({ gender: gender === v ? null : v })}>{l}</button>
              ))}
            </div>
          </details></div>
          <div className="sf-fg"><details open><summary><span className="sf-sh"><LuArrowDownWideNarrow />Sort by price</span><LuChevronDown /></summary>
            <div className="sf-seg" role="radiogroup" aria-label="Sort by price">
              {([["price:asc", "Low to High", <LuArrowUp key="u" />], ["price:desc", "High to Low", <LuArrowDown key="d" />]] as const).map(([v, l, ic]) => (
                <button key={v} role="radio" aria-checked={sort === v} className={sort === v ? "on" : ""}
                  onClick={() => (set({ sort: sort === v ? null : v }), setDrawer(false))}><span>{ic}</span>{l}</button>
              ))}
            </div>
          </details></div>
          <div className="sf-fg"><details open><summary><span className="sf-sh"><LuPackageCheck />Availability &amp; offers</span><LuChevronDown /></summary>
            <label className="sf-sw"><span className="sf-sh"><LuPackageCheck />In stock only</span>
              <input type="checkbox" role="switch" checked={avail} onChange={(e) => set({ available: e.target.checked ? "true" : null })} />
              <i aria-hidden /></label>
            <label className="sf-sw"><span className="sf-sh"><LuBadgePercent />Offers only</span>
              <input type="checkbox" role="switch" checked={feed === "offers"} onChange={(e) => set({ feed: e.target.checked ? "offers" : null })} />
              <i aria-hidden /></label>
          </details></div>
          <button className="sf-btn block sf-fdrawer-x" onClick={() => setDrawer(false)}>Show results</button>
        </aside>

        <section>
          <div className="sf-tb">
            <div><h1>{heading}</h1>{data && <span className="sf-mu sf-sm">{data.pagination.total} product{data.pagination.total === 1 ? "" : "s"}</span>}</div>
            <div style={{ display: "flex", gap: 10, alignItems: "center" }}>
              <button className="sf-btn ghost sf-fbtn" onClick={() => setDrawer(true)}><LuSlidersHorizontal /> Filters{filtersOn ? ` (${filtersOn})` : ""}</button>
              <SortMenu value={sort} onChange={(v) => set({ sort: v || null })} />
            </div>
          </div>
          {(picked.length > 0 || gender || q || minP || maxP || avail) && (
            <div className="sf-chips">
              {picked.map((c) => <button key={c._id} className="sf-chip" onClick={() => toggle(c.slug)}>{c.name} <LuX /></button>)}
              {gender && <button className="sf-chip" onClick={() => set({ gender: null })}>{GENDERS.find(([v]) => v === gender)?.[1] ?? gender} <LuX /></button>}
              {q && !search && <button className="sf-chip" onClick={() => set({ q: null })}>“{q}” <LuX /></button>}
              {(minP || maxP) && <button className="sf-chip" onClick={() => set({ minPrice: null, maxPrice: null })}>{minP ? money(Number(minP), settings?.currency) : "₹0"} – {maxP ? money(Number(maxP), settings?.currency) : "any"} <LuX /></button>}
              {avail && <button className="sf-chip" onClick={() => set({ available: null })}>In stock <LuX /></button>}
            </div>
          )}
          {error ? <div className="sf-err">{error}</div> : loading && !data ? <CardSkeletons n={9} /> : !data?.items.length ? (
            <EmptyState icon="🔍" title="No products found" text="Try different keywords or clear some filters." href="/products" cta="Browse all products" />
          ) : (
            <>
              <div className="sf-grid c3" style={{ opacity: loading ? 0.6 : 1, transition: "opacity .2s" }}>{data.items.map((p: any) => <ProductCard key={p._id} p={p} />)}</div>
              {data.pagination.pages > 1 && (
                <div className="sf-pgn">
                  <button disabled={page <= 1} onClick={() => set({ page: String(page - 1) })} aria-label="Previous page">‹</button>
                  {Array.from({ length: data.pagination.pages }, (_, i) => i + 1).filter((n) => n === 1 || n === data.pagination.pages || Math.abs(n - page) <= 1).map((n, i, a) => (
                    <span key={n} style={{ display: "contents" }}>{i > 0 && n - a[i - 1] > 1 && <span style={{ alignSelf: "center" }}>…</span>}<button className={n === page ? "on" : ""} onClick={() => set({ page: String(n) })}>{n}</button></span>
                  ))}
                  <button disabled={page >= data.pagination.pages} onClick={() => set({ page: String(page + 1) })} aria-label="Next page">›</button>
                </div>
              )}
            </>
          )}
        </section>
      </div>
    </>
  );
}
