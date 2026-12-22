"use client";
import Link from "next/link";
import { useState } from "react";
import {
  LuArrowUpRight, LuBadgeIndianRupee, LuBoxes, LuCircleCheck, LuClock, LuDownload, LuLifeBuoy, LuPackageCheck, LuPackageX, LuPercent, LuPlus,
  LuReceipt, LuRefreshCw, LuRotateCcw, LuSettings, LuShoppingBag, LuStar, LuTag, LuTicketPercent, LuTriangleAlert, LuTruck, LuUserPlus, LuUsers, LuWallet,
} from "react-icons/lu";
import { ColumnChart, Donut, fillDates, Sparkline, TrendChart } from "@/components/admin/charts";
import { formatMoney, label, useApi } from "@/components/admin/api";
import { useBranding, useMe } from "@/components/admin/shell";
import { Empty, ErrorNote, Skeleton } from "@/components/admin/ui";

type Icon = typeof LuReceipt;
const ALERTS: [string, string, string, Icon][] = [
  ["awaitingAcceptance", "Orders to accept", "/admin/orders?view=awaiting_acceptance", LuClock],
  ["awaitingShipment", "Orders to ship", "/admin/orders?view=awaiting_shipment", LuTruck],
  ["pendingPayments", "Pending payments", "/admin/orders?paymentStatus=pending", LuWallet],
  ["needsAction", "Orders needing attention", "/admin/orders?view=attention", LuTriangleAlert],
  ["openReturns", "Open returns", "/admin/returns?view=open", LuRotateCcw],
  ["openTickets", "Support tickets", "/admin/support?view=open", LuLifeBuoy],
  ["pendingReviews", "Reviews to moderate", "/admin/reviews?status=pending", LuStar],
  ["lowStock", "Low-stock products", "/admin/products?stock=low", LuBoxes],
  ["outOfStock", "Out-of-stock products", "/admin/products?stock=out", LuPackageX],
];
const ACTIONS: [string, string, string, Icon][] = [
  ["Add product", "/admin/products/new", "products:create", LuPlus], ["Add category", "/admin/categories", "categories:create", LuTag],
  ["Create coupon", "/admin/coupons", "coupons:create", LuTicketPercent], ["Store settings", "/admin/settings", "settings:view", LuSettings],
];
const PERIODS: [string, string][] = [["daily", "Today"], ["weekly", "Week"], ["monthly", "Month"], ["yearly", "Year"], ["custom", "Custom"]];

function Panel({ title, note, children, className = "" }: { title: string; note: string; children: React.ReactNode; className?: string }) {
  return (
    <section className={`card flex flex-col ${className}`}>
      <header className="mb-4 flex items-start gap-3">
        <span aria-hidden className="mt-1 h-8 w-1 rounded-full bg-gradient-to-b from-highlight to-brand" />
        <div>
          <h2 className="text-base font-semibold">{title}</h2>
          <p className="text-xs text-slate-500">{note}</p>
        </div>
      </header>
      <div className="flex-1">{children}</div>
    </section>
  );
}

export default function Dashboard() {
  const me = useMe();
  const { currency } = useBranding();
  const [period, setPeriod] = useState("monthly");
  const [dates, setDates] = useState({ from: "", to: "" });
  const custom = period === "custom";
  const query = new URLSearchParams(custom ? Object.entries(dates).filter(([, v]) => v) : [["period", period]]).toString();

  const summary = useApi(`/admin/dashboard/summary?${query}`);
  const revenue = useApi(`/admin/dashboard/revenue?${query}`);
  const orders = useApi(`/admin/dashboard/orders?${query}`);
  const attention = useApi("/admin/dashboard/attention");
  const best = useApi(`/admin/dashboard/top-selling?${query}`);
  const margins = useApi(`/admin/dashboard/margins?${query}`);
  const split = useApi(`/admin/dashboard/breakdown?${query}`);
  const all = [summary, revenue, orders, attention, best, margins, split];
  const s = summary.data;
  const money = (v: number) => formatMoney(v, currency);

  const series = (rows: any[] | undefined, scale = 1) =>
    s && rows ? fillDates(rows.map((d) => ({ ...d, value: d.value / scale })), s.from, s.to, s.timeZone) : null;
  const revenueData = series(revenue.data, 100);
  const orderData = series(orders.data);
  const unit = s && new Date(s.to).getTime() - new Date(s.from).getTime() > 92 * 86400000 ? "month" : "day";
  const top = Math.max(1, ...(best.data ?? []).map((p: any) => p.quantity));
  const statuses: { name: string; value: number }[] = [...(split.data?.status ?? [])].sort((a, b) => b.value - a.value);
  const statusTotal = statuses.reduce((sum, x) => sum + x.value, 0);
  const waiting = attention.data ? ALERTS.filter(([key]) => attention.data[key]).length : 0;

  const headline: [string, string | number, Icon, string, { date: string; value: number }[] | null][] | undefined = s && [
    ["Gross sales", money(s.grossSales), LuBadgeIndianRupee, "from-blue-500 to-blue-700", null],
    ["Collected payments", money(s.collected), LuWallet, "from-emerald-500 to-emerald-700", revenueData],
    ["Total orders", s.totalOrders, LuShoppingBag, "from-indigo-500 to-indigo-700", orderData],
    ["Average order value", money(s.averageOrderValue), LuReceipt, "from-amber-500 to-orange-600", null],
  ];
  const minor: [string, string | number, Icon][] | undefined = s && [
    ["Paid orders", s.paidOrders, LuPackageCheck],
    ["Refunds", money(s.refunds), LuRotateCcw],
    ["Active customers", s.activeCustomers, LuUsers],
    ["New customers", s.newCustomers, LuUserPlus],
    ...(margins.data?.units ? [["Gross margin (cost data)", money(margins.data.margin), LuPercent] as [string, string, Icon]] : []),
  ];

  return (
    <div className="space-y-4">
      <div className="brand-panel relative overflow-hidden rounded-3xl p-5 text-white shadow-lg sm:p-7">
        <div aria-hidden className="pointer-events-none absolute -top-28 -right-10 h-72 w-72 rounded-full bg-highlight/30 blur-3xl" />
        <div aria-hidden className="pointer-events-none absolute inset-0 opacity-[0.07] [background-image:radial-gradient(#fff_1px,transparent_1px)] [background-size:18px_18px]" />
        <div className="relative flex flex-wrap items-start justify-between gap-4">
          <div>
            <p className="text-xs font-medium tracking-wider text-white/60 uppercase">{new Date().toLocaleDateString("en-IN", { weekday: "long", day: "numeric", month: "long", year: "numeric" })}</p>
            <h1 className="mt-1 text-2xl font-bold sm:text-3xl">{`Welcome, ${me.name}`}</h1>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <div role="group" aria-label="Period" className="inline-flex rounded-xl bg-white/10 p-1 ring-1 ring-white/15">
              {PERIODS.map(([value, text]) => (
                <button key={value} type="button" aria-pressed={period === value} onClick={() => setPeriod(value)}
                  className={`cursor-pointer rounded-lg px-3 py-1.5 text-xs font-semibold transition ${period === value ? "bg-white text-brand shadow" : "text-white/75 hover:bg-white/10"}`}>{text}</button>
              ))}
            </div>
            <button type="button" aria-label="Refresh" title="Refresh" className="grid h-9 w-9 cursor-pointer place-items-center rounded-xl bg-white/10 ring-1 ring-white/15 hover:bg-white/20" onClick={() => all.forEach((x) => x.reload())}><LuRefreshCw /></button>
            {me.can("dashboard:export") && <a className="btn !border-highlight !bg-highlight !text-white hover:brightness-95" href={`/api/v1/admin/dashboard/export?${query}`} download><LuDownload /> Report</a>}
          </div>
        </div>
        {custom && (
          <div className="relative mt-3 flex flex-wrap justify-end gap-2">
            {(["from", "to"] as const).map((k) => (
              <input key={k} type="date" aria-label={k} className="input !w-auto !text-slate-800" value={dates[k]} onChange={(e) => setDates({ ...dates, [k]: e.target.value })} />
            ))}
          </div>
        )}
        <div className="relative mt-6 flex flex-wrap items-end gap-x-10 gap-y-3">
          <div>
            <p className="text-sm text-white/65">Net revenue</p>
            <p className="text-4xl font-bold tracking-tight sm:text-5xl">{s ? money(s.netRevenue) : "—"}</p>
          </div>
          <p className="pb-1.5 text-sm text-white/70">
            {attention.data && (waiting ? `${waiting} ${waiting === 1 ? "area needs" : "areas need"} your attention` : "Everything is up to date")}
          </p>
        </div>
      </div>
      <ErrorNote message={summary.error} />

      {!headline || !minor ? <Skeleton rows={3} /> : (
        <>
          <div className="grid grid-cols-2 gap-3 sm:gap-4 xl:grid-cols-4">
            {headline.map(([name, value, Icon, tone, trend]) => (
              <div key={name} className="card relative overflow-hidden !p-4 transition hover:-translate-y-0.5 hover:shadow-lg">
                <div className="flex items-center gap-3">
                  <span className={`grid h-11 w-11 shrink-0 place-items-center rounded-2xl bg-gradient-to-br text-white shadow-md ${tone}`}><Icon size={20} /></span>
                  <p className="text-sm font-medium text-slate-500">{name}</p>
                </div>
                <p className="mt-3 text-2xl font-bold tracking-tight break-words sm:text-3xl">{value}</p>
                <div className="mt-2 h-9">{trend && <Sparkline data={trend} />}</div>
              </div>
            ))}
          </div>
          <dl className="card grid grid-cols-2 gap-y-4 !p-4 md:flex md:divide-x md:divide-slate-200">
            {minor.map(([name, value, Icon]) => (
              <div key={name} className="flex flex-1 items-center gap-3 md:px-4">
                <span className="grid h-9 w-9 shrink-0 place-items-center rounded-xl bg-highlight/10 text-accent"><Icon /></span>
                <div>
                  <dt className="text-xs text-slate-500">{name}</dt>
                  <dd className="text-lg font-bold">{value}</dd>
                </div>
              </div>
            ))}
          </dl>
        </>
      )}

      <Panel title="Needs attention" note="Open items across the store. Click one to go straight to it.">
        {!attention.data ? <Skeleton /> : (
          <ul className="grid grid-cols-2 gap-2 md:grid-cols-3 2xl:grid-cols-5">
            {ALERTS.map(([key, name, href, Icon]) => {
              const n = attention.data[key];
              return (
                <li key={key}>
                  <Link href={href} className={`group flex h-full items-center gap-3 rounded-xl border p-3 transition hover:shadow-md ${n ? "border-amber-300 bg-amber-50" : "border-slate-200"}`}>
                    <span className={`grid h-9 w-9 shrink-0 place-items-center rounded-lg ${n ? "bg-amber-500 text-white" : "bg-slate-100 text-slate-400"}`}>{n ? <Icon /> : <LuCircleCheck />}</span>
                    <span className="min-w-0">
                      <b className={`block text-lg leading-tight ${n ? "" : "text-slate-400"}`}>{n}</b>
                      <span className="block text-xs text-slate-600">{name}</span>
                    </span>
                    <LuArrowUpRight className="ml-auto shrink-0 self-start text-slate-300 group-hover:text-accent" />
                  </Link>
                </li>
              );
            })}
          </ul>
        )}
      </Panel>

      <div className="grid gap-4 xl:grid-cols-3">
        <Panel className="xl:col-span-2" title="Revenue" note={revenueData && !revenue.data.length ? "No payments in this period." : "Payments collected over time"}>
          {revenueData ? <TrendChart data={revenueData} name="Collected" format={(v) => money(Math.round(v * 100))} /> : <Skeleton />}
        </Panel>
        <Panel title="Payment methods" note="How customers chose to pay">
          {split.data ? <Donut data={split.data.method} caption="orders" /> : <Skeleton />}
        </Panel>
        <Panel className="xl:col-span-2" title={`Orders per ${unit}`} note={orderData && !orders.data.length ? "No orders in this period." : "Number of orders placed"}>
          {orderData ? <ColumnChart data={orderData} name="Orders" /> : <Skeleton />}
        </Panel>
        <Panel title="Order status" note="Where orders in this period stand">
          {!split.data ? <Skeleton /> : !statusTotal ? <Empty text="No orders yet." /> : (
            <ul className="space-y-3 text-sm">
              {statuses.map((x) => (
                <li key={x.name}>
                  <p className="mb-1 flex justify-between"><span>{label(x.name)}</span><span className="text-slate-500"><b className="text-slate-800">{x.value}</b> · {Math.round((x.value / statusTotal) * 100)}%</span></p>
                  <div className="h-2 rounded-full bg-slate-100"><div className="h-2 rounded-full bg-brand" style={{ width: `${(x.value / statusTotal) * 100}%` }} /></div>
                </li>
              ))}
            </ul>
          )}
        </Panel>
      </div>

      <div className="grid gap-4 xl:grid-cols-3">
        <Panel className="xl:col-span-2" title="Top selling products" note="Ranked by units sold">
          {!best.data?.length ? <Empty text="No sales in this period." /> : (
            <ol className="space-y-2 text-sm">
              {best.data.map((p: any, i: number) => (
                <li key={p._id} className="flex items-center gap-3 rounded-xl border border-slate-200 p-3">
                  <span className={`grid h-8 w-8 shrink-0 place-items-center rounded-lg text-sm font-bold ${i === 0 ? "bg-amber-100 text-amber-800" : "bg-slate-100 text-slate-600"}`}>{i + 1}</span>
                  <div className="min-w-0 flex-1">
                    <p className="mb-1.5 flex justify-between gap-3"><span className="truncate font-medium">{p.name}</span><span className="whitespace-nowrap text-slate-500">{p.quantity} sold · <b className="text-slate-800">{money(p.sales)}</b></span></p>
                    <div className="h-1.5 rounded-full bg-slate-100"><div className="h-1.5 rounded-full bg-highlight" style={{ width: `${(p.quantity / top) * 100}%` }} /></div>
                  </div>
                </li>
              ))}
            </ol>
          )}
        </Panel>
        <Panel title="Quick actions" note="Common tasks">
          <div className="grid grid-cols-2 gap-2">
            {ACTIONS.filter(([, , p]) => me.can(p)).map(([name, href, , Icon]) => (
              <Link key={name} href={href} className="flex flex-col items-center gap-2 rounded-2xl border border-slate-200 p-4 text-center text-sm font-semibold transition hover:-translate-y-0.5 hover:border-accent hover:shadow-md">
                <span className="brand-panel grid h-10 w-10 place-items-center rounded-xl text-white"><Icon /></span>{name}
              </Link>
            ))}
          </div>
        </Panel>
      </div>
    </div>
  );
}
