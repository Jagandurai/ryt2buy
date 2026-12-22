"use client";
import { useApi } from "./api";
import { useQuery } from "./list";

export type Tile = {
  label: string;
  icon: React.ComponentType<{ size?: number }>;
  filter: Record<string, string>; // applied to the list when the tile is clicked; {} means everything
};
export type Hero = { title: string; subtitle: string; icon: React.ComponentType<{ size?: number }>; endpoint?: string; tiles?: Tile[] };

function Count({ path }: { path: string }) {
  const { data } = useApi(path);
  return <>{data ? data.pagination.total : "–"}</>;
}

/** Page banner with live record counts that double as one-click filters. */
export function PageHero({ title, subtitle, icon: Icon, endpoint, tiles = [], version = 0, children }: Hero & { version?: number; children?: React.ReactNode }) {
  const { params, set } = useQuery();
  const keys = [...new Set(tiles.flatMap((t) => Object.keys(t.filter)))];
  const active = (filter: Record<string, string>) => keys.every((k) => (params.get(k) ?? "") === (filter[k] ?? ""));
  return (
    <div className="brand-panel relative mb-4 overflow-hidden rounded-3xl p-5 text-white shadow-lg sm:p-6">
      <div aria-hidden className="pointer-events-none absolute -top-28 -right-10 h-72 w-72 rounded-full bg-highlight/30 blur-3xl" />
      <div aria-hidden className="pointer-events-none absolute inset-0 opacity-[0.07] [background-image:radial-gradient(#fff_1px,transparent_1px)] [background-size:18px_18px]" />
      <div className="relative flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <span className="grid h-12 w-12 place-items-center rounded-2xl bg-white/12 ring-1 ring-white/20"><Icon size={22} /></span>
          <div>
            <h1 className="text-2xl font-bold">{title}</h1>
            <p className="text-sm text-white/70">{subtitle}</p>
          </div>
        </div>
        <div className="flex flex-wrap gap-2 [&_.btn-primary]:!border-highlight [&_.btn-primary]:!bg-highlight [&_.btn-primary]:!text-white">{children}</div>
      </div>
      {tiles.length > 0 && <div className="relative mt-5 grid grid-cols-2 gap-2 lg:grid-cols-[repeat(auto-fit,minmax(10rem,1fr))]">
        {tiles.map(({ label, icon: TileIcon, filter }) => {
          const on = active(filter);
          // The version makes the figure reload after a record is added or removed.
          const query = new URLSearchParams({ ...filter, limit: "1", v: String(version) });
          return (
            <button key={label} type="button" aria-pressed={on} onClick={() => set({ ...Object.fromEntries(keys.map((k) => [k, ""])), ...filter })}
              className={`cursor-pointer rounded-2xl p-3 text-left transition ${on ? "bg-white text-brand shadow-md" : "bg-white/10 ring-1 ring-white/15 hover:bg-white/20"}`}>
              <span className={`flex items-center gap-2 text-xs font-medium ${on ? "text-slate-500" : "text-white/70"}`}><TileIcon size={15} />{label}</span>
              <span className="mt-1 block text-2xl font-bold"><Count path={`${endpoint}?${query}`} /></span>
            </button>
          );
        })}
      </div>}
    </div>
  );
}

export function CardTitle({ icon: Icon, title, note }: { icon: React.ComponentType; title: string; note?: string }) {
  return (
    <header className="flex items-center gap-3 border-b border-slate-200 pb-3">
      <span className="brand-panel grid h-10 w-10 shrink-0 place-items-center rounded-xl text-white"><Icon /></span>
      <div>
        <h2 className="font-semibold">{title}</h2>
        {note && <p className="text-xs text-slate-500">{note}</p>}
      </div>
    </header>
  );
}

const TONES = ["bg-blue-100 text-blue-700", "bg-emerald-100 text-emerald-700", "bg-amber-100 text-amber-800", "bg-violet-100 text-violet-700", "bg-rose-100 text-rose-700"];

/** A person in a table: initials, name and one line underneath. */
export function Person({ name, detail }: { name?: string; detail?: React.ReactNode }) {
  const initials = (name ?? "?").split(/\s+/).map((part) => part[0]).slice(0, 2).join("").toUpperCase();
  return (
    <span className="flex items-center gap-3">
      <span aria-hidden className={`grid h-9 w-9 shrink-0 place-items-center rounded-full text-xs font-bold ${TONES[(name?.charCodeAt(0) ?? 0) % TONES.length]}`}>{initials}</span>
      <span className="min-w-0">
        <span className="block font-medium">{name ?? "—"}</span>
        {detail && <span className="block text-xs text-slate-500">{detail}</span>}
      </span>
    </span>
  );
}
