"use client";
import Link from "next/link";
import { useMemo, useState } from "react";
import { LuArrowRight, LuChevronLeft, LuChevronRight, LuPackage } from "react-icons/lu";
import { money, nice, useSapi, when } from "@/components/store/api";
import { EmptyState } from "@/components/store/product-card";

export const tone = (s: string) => (["delivered"].includes(s) ? "" : ["cancelled", "returned"].includes(s) ? "bad" : ["placed", "return_requested"].includes(s) ? "warn" : "info");
const FILTERS: [string, string[] | null][] = [["All", null], ["Active", ["placed", "accepted", "confirmed", "processing", "packed", "shipped", "in_transit"]], ["Delivered", ["delivered"]], ["Cancelled / returned", ["cancelled", "returned", "return_requested"]]];

export default function Orders() {
  const [page, setPage] = useState(1);
  const [f, setF] = useState(0);
  const { data, error } = useSapi(`/orders?limit=10&page=${page}&sort=createdAt:desc`);
  const items: any[] = useMemo(() => (data?.items ?? []).filter((o: any) => !FILTERS[f][1] || FILTERS[f][1]!.includes(o.status)), [data, f]);
  if (error) return <div className="sf-err">{error}</div>;
  if (!data) return <div className="sf-sk" style={{ height: 240, borderRadius: 24 }} />;
  if (!data.items.length) return <EmptyState icon="📦" title="No orders yet" text="When you place an order it will show up here." href="/products" cta="Start shopping" />;
  return (
    <div className="ac-pg">
      <div className="ac-title"><div><h1>My orders</h1><p>{data.pagination.total} order{data.pagination.total > 1 ? "s" : ""} in total</p></div></div>
      <div className="ac-chips" role="tablist">{FILTERS.map(([l], i) => <button key={l} role="tab" aria-selected={f === i} className={f === i ? "on" : ""} onClick={() => setF(i)}>{l}</button>)}</div>
      {!items.length && <div className="ac-none box"><LuPackage /><b>No orders in this view</b><span>Try another filter.</span></div>}
      {items.map((o: any) => (
        <Link key={o._id} href={`/account/orders/${o._id}`} className="ac-order">
          <div className="top">
            <div><small>Order</small><b>{o.number}</b></div>
            <div><small>Placed</small><b>{when(o.createdAt)}</b></div>
            <div><small>Total</small><b>{money(o.total, o.currency)}</b></div>
            <span className={`sf-badge ${tone(o.status)}`}>{nice(o.status)}</span>
          </div>
          <div className="body">
            <div className="th">{o.items.slice(0, 4).map((l: any, i: number) => /* eslint-disable-next-line @next/next/no-img-element */ l.image ? <img key={i} src={l.image} alt="" /> : <span key={i} className="ph" />)}{o.items.length > 4 && <em>+{o.items.length - 4}</em>}</div>
            <p>{o.items.map((l: any) => `${l.name} × ${l.quantity}`).join(", ")}</p>
            <span className="go">View details <LuArrowRight /></span>
          </div>
          <div className="pay"><span>{nice(o.paymentMethod)}</span><span>{nice(o.paymentStatus)}</span></div>
        </Link>
      ))}
      {data.pagination.pages > 1 && (
        <div className="ac-pg2">
          <button disabled={page <= 1} onClick={() => setPage(page - 1)}><LuChevronLeft /> Previous</button><span>Page {page} of {data.pagination.pages}</span>
          <button disabled={page >= data.pagination.pages} onClick={() => setPage(page + 1)}>Next <LuChevronRight /></button>
        </div>
      )}
    </div>
  );
}
