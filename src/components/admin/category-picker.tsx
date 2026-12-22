"use client";
import { useState } from "react";
import { useApi } from "./api";
import { ErrorNote, Skeleton, fitPopup } from "./ui";

type Node = { _id: string; name: string; status: string; children: Node[] };

/** Path from a root down to the category, or an empty list when it is not found. */
function pathTo(rows: Node[], id: string): Node[] {
  for (const row of rows) {
    if (row._id === id) return [row];
    const below = pathTo(row.children, id);
    if (below.length) return [row, ...below];
  }
  return [];
}
/** Every selectable category with its full path, for searching large catalogues. */
const activePaths = (rows: Node[], above: Node[] = []): Node[][] =>
  rows.filter((r) => r.status === "active").flatMap((r) => [[...above, r], ...activePaths(r.children, [...above, r])]);

const LEVELS = ["Parent category", "Child category", "Subcategory"];


/** One dropdown per level. The value is always the deepest selected category. */
export function CategoryPicker({ value, onChange, names }: { value: string; onChange: (id: string) => void; names?: string[] }) {
  const { data, error } = useApi<Node[]>("/admin/categories/tree");
  const [search, setSearch] = useState("");
  const label = (depth: number) => (names ?? LEVELS)[depth] ?? `Subcategory level ${depth + 1}`;
  if (error) return <ErrorNote message={error} />;
  if (!data) return <Skeleton />;

  const path = value ? pathTo(data, value) : [];
  // The saved category stays listed even if it is no longer active, so it is never lost silently.
  const options = (rows: Node[], selected?: Node) => rows.filter((r) => r.status === "active" || r._id === selected?._id);
  const levels: { rows: Node[]; selected?: Node }[] = [];
  let rows = data;
  for (let depth = 0; ; depth++) {
    const selected = path[depth];
    const shown = options(rows, selected);
    if (depth && !shown.length) break;
    levels.push({ rows: shown, selected });
    if (!selected) break;
    rows = selected.children;
  }
  const all = activePaths(data);
  const matches = search.trim() ? all.filter((p) => p.map((n) => n.name).join(" ").toLowerCase().includes(search.trim().toLowerCase())).slice(0, 8) : [];
  const blocked = path.some((p) => p.status !== "active");

  return (
    <div className="space-y-3">
      {all.length > 15 && (
        <div className="relative">
          <input className="input" type="search" placeholder="Search all categories…" aria-label="Search all categories" value={search}
            onChange={(e) => setSearch(e.target.value)} onKeyDown={(e) => e.key === "Enter" && e.preventDefault()} />
          {matches.length > 0 && (
            <ul ref={(el) => fitPopup(el)} className="absolute z-20 mt-1 w-full rounded-xl border border-slate-300 bg-white p-1 shadow-lg">
              {matches.map((m) => (
                <li key={m.at(-1)!._id}>
                  <button type="button" className="w-full cursor-pointer rounded-lg px-3 py-1.5 text-left text-sm hover:bg-slate-50"
                    onClick={() => (onChange(m.at(-1)!._id), setSearch(""))}>{m.map((n) => n.name).join(" → ")}</button>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
      <div className={names ? "grid gap-4 sm:grid-cols-2" : "grid gap-3 sm:grid-cols-[repeat(auto-fill,minmax(12rem,1fr))]"}>
        {levels.map((level, depth) => (
          <label key={depth} className="block text-sm font-medium">
            {label(depth)}
            {/* Choosing here drops everything below; clearing falls back to the level above. */}
            <select className="input mt-1" required={depth === 0} value={level.selected?._id ?? ""}
              onChange={(e) => onChange(e.target.value || (path[depth - 1]?._id ?? ""))}>
              <option value="">Select {label(depth).toLowerCase()}</option>
              {level.rows.map((r) => <option key={r._id} value={r._id}>{r.name}{r.status !== "active" && ` (${r.status})`}</option>)}
            </select>
          </label>
        ))}
      </div>
      {path.length > 0 && <p className="text-sm text-slate-600">Selected category: <b>{path.map((p) => p.name).join(" → ")}</b></p>}
      {blocked && <p className="text-sm font-medium text-amber-700">This category is not active. The product keeps it, but customers cannot see it there.</p>}
      {!data.length && <p className="text-sm text-slate-500">Create a category first.</p>}
    </div>
  );
}
