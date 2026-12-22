"use client";
import { Area, AreaChart, Bar, BarChart, CartesianGrid, Cell, Pie, PieChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { label } from "./api";

type Point = { date: string; value: number };

/** Every day (or month) of the range, with a true zero where nothing happened. */
export function fillDates(rows: Point[], from: string, to: string, timeZone: string): Point[] {
  const day = new Intl.DateTimeFormat("en-CA", { timeZone, year: "numeric", month: "2-digit", day: "2-digit" });
  const monthly = new Date(to).getTime() - new Date(from).getTime() > 92 * 86400000;
  const known = new Map(rows.map((r) => [r.date, r.value]));
  const keys = new Set<string>();
  for (let t = new Date(from).getTime(); t <= new Date(to).getTime(); t += 86400000) keys.add(day.format(t).slice(0, monthly ? 7 : 10));
  keys.add(day.format(new Date(to)).slice(0, monthly ? 7 : 10));
  return [...keys].map((date) => ({ date, value: known.get(date) ?? 0 }));
}

const tick = { fontSize: 11, fill: "#98a2b3" };
const short = (date: string) =>
  new Date(`${date.length === 7 ? `${date}-01` : date}T00:00:00`).toLocaleDateString("en-IN", date.length === 7 ? { month: "short", year: "2-digit" } : { day: "numeric", month: "short" });
const tooltip = { borderRadius: 12, border: "1px solid #eaecf0", boxShadow: "0 12px 24px -12px rgb(16 24 40 / 0.2)", fontSize: 12 };

/** A trend at a glance inside a stat card: no axes, the card carries the figure. */
export function Sparkline({ data }: { data: Point[] }) {
  return (
    <ResponsiveContainer width="100%" height="100%">
      <AreaChart data={data} margin={{ top: 2, bottom: 2, left: 0, right: 0 }}>
        <Area type="monotone" dataKey="value" stroke="var(--color-highlight)" strokeWidth={2} fill="var(--color-highlight)" fillOpacity={0.12} isAnimationActive={false} />
      </AreaChart>
    </ResponsiveContainer>
  );
}

export function TrendChart({ data, name, format }: { data: Point[]; name: string; format: (v: number) => string }) {
  return (
    <ResponsiveContainer width="100%" height={260}>
      <AreaChart data={data} margin={{ left: 0, right: 8, top: 8 }}>
        <defs>
          <linearGradient id="trend" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="var(--color-highlight)" stopOpacity={0.35} />
            <stop offset="100%" stopColor="var(--color-highlight)" stopOpacity={0} />
          </linearGradient>
        </defs>
        <CartesianGrid strokeDasharray="3 6" vertical={false} stroke="#eaecf0" />
        <XAxis dataKey="date" tick={tick} tickFormatter={short} tickLine={false} axisLine={false} minTickGap={28} />
        <YAxis tick={tick} tickLine={false} axisLine={false} width={48} allowDecimals={false} domain={[0, (max: number) => max || 100]}
          tickFormatter={(v) => Intl.NumberFormat("en-IN", { notation: "compact" }).format(v)} />
        <Tooltip contentStyle={tooltip} labelFormatter={(d) => short(String(d))} formatter={(v) => format(Number(v))} />
        <Area type="monotone" dataKey="value" name={name} stroke="var(--color-highlight)" strokeWidth={2.5} fill="url(#trend)" activeDot={{ r: 5 }} />
      </AreaChart>
    </ResponsiveContainer>
  );
}

export function ColumnChart({ data, name }: { data: Point[]; name: string }) {
  return (
    <ResponsiveContainer width="100%" height={260}>
      <BarChart data={data} margin={{ left: 0, right: 8, top: 8 }}>
        <CartesianGrid strokeDasharray="3 6" vertical={false} stroke="#eaecf0" />
        <XAxis dataKey="date" tick={tick} tickFormatter={short} tickLine={false} axisLine={false} minTickGap={28} />
        <YAxis tick={tick} tickLine={false} axisLine={false} width={32} allowDecimals={false} domain={[0, (max: number) => Math.max(max, 4)]} />
        <Tooltip contentStyle={tooltip} cursor={{ fill: "#f2f4f7" }} labelFormatter={(d) => short(String(d))} />
        <Bar dataKey="value" name={name} fill="var(--color-brand)" radius={[6, 6, 0, 0]} maxBarSize={22} />
      </BarChart>
    </ResponsiveContainer>
  );
}

const SLICES = ["#2a78d6", "#eb6834", "#1baf7a", "#eda100", "#e87ba4", "#008300", "#4a3aa7", "#e34948"];
const FIXED: Record<string, number> = { online: 0, cod: 1, wallet: 2 };
const colorOf = (name: string, i: number) => SLICES[(FIXED[name] ?? i) % SLICES.length];

export function Donut({ data, caption }: { data: { name: string; value: number }[]; caption: string }) {
  const total = data.reduce((a, d) => a + d.value, 0);
  const slices = total ? data : [{ name: "none", value: 1 }];
  return (
    <div className="flex flex-wrap items-center justify-center gap-5">
      <div className="relative h-44 w-44">
        <ResponsiveContainer>
          <PieChart>
            <Pie data={slices} dataKey="value" innerRadius={58} outerRadius={82} paddingAngle={total && data.length > 1 ? 3 : 0} stroke="none">
              {slices.map((s, i) => <Cell key={s.name} fill={total ? colorOf(s.name, i) : "#eef1f6"} />)}
            </Pie>
            {total > 0 && <Tooltip contentStyle={tooltip} formatter={(v, n) => [v as number, label(String(n))]} />}
          </PieChart>
        </ResponsiveContainer>
        <div className="pointer-events-none absolute inset-0 grid place-content-center text-center">
          <b className="text-2xl">{total}</b>
          <span className="text-xs text-slate-500">{caption}</span>
        </div>
      </div>
      <ul className="min-w-32 space-y-1.5 text-sm">
        {!total && <li className="text-slate-500">No orders yet.</li>}
        {total > 0 && data.map((d, i) => (
          <li key={d.name} className="flex items-center gap-2">
            <span className="h-2.5 w-2.5 rounded-full" style={{ background: colorOf(d.name, i) }} />
            {label(d.name)}<b className="ml-auto pl-3">{d.value}</b>
          </li>
        ))}
      </ul>
    </div>
  );
}
