"use client";
import Link from "next/link";
import { useState } from "react";
import { LuHeart, LuShoppingCart, LuStar } from "react-icons/lu";
import { imgOf, money, pct } from "./api";
import { useStore } from "./provider";

export function ProductCard({ p }: { p: any }) {
  const { settings, addToCart, isSaved, toggleSaved } = useStore();
  const [busy, setBusy] = useState(false);
  const off = pct(p.mrp, p.price);
  const out = p.available === 0;
  const saved = isSaved(String(p._id));
  const href = `/products/${p.slug}`;
  return (
    <article className="sf-pc">
      <Link href={href} className="sf-pc-img" aria-label={p.name}>
        {/* eslint-disable-next-line @next/next/no-img-element */}
        {imgOf(p.thumbnail) && <img src={p.thumbnail.thumbnailUrl || p.thumbnail.url} alt={p.name} loading="lazy" />}
        {out ? <span className="sf-tag out">Out of stock</span> : off > 0 ? <span className="sf-tag">{off}% off</span> : p.newArrival ? <span className="sf-tag" style={{ background: "#14492d" }}>New</span> : null}
      </Link>
      <button className={`sf-heart ${saved ? "on" : ""}`} aria-label={saved ? "Remove from wishlist" : "Save to wishlist"} aria-pressed={saved} onClick={() => toggleSaved(String(p._id))}>
        <LuHeart fill={saved ? "currentColor" : "none"} />
      </button>
      <div className="sf-pc-b">{p.brand || "\u00a0"}</div>
      <Link href={href} className="sf-pc-n">{p.name}</Link>
      {p.ratingCount > 0 && <div><span className="sf-rate"><LuStar size={11} fill="currentColor" /> {Number(p.ratingAverage).toFixed(1)}</span> <span className="sf-mu sf-sm">({p.ratingCount})</span></div>}
      <div className="sf-pc-p"><b>{money(p.price, settings?.currency)}</b>{off > 0 && <><s>{money(p.mrp, settings?.currency)}</s><span>{off}% off</span></>}</div>
      {p.hasVariants && out ? (
        <Link href={href} className="sf-add" aria-disabled style={{ textDecoration: "none", background: "#e5e7eb", color: "#6b7280" }}>Out of stock</Link>
      ) : p.hasVariants ? (
        <Link href={href} className="sf-add" style={{ textDecoration: "none" }}>Choose options</Link>
      ) : (
        <button className="sf-add" disabled={out || busy} onClick={async () => { setBusy(true); await addToCart(String(p._id), null, 1); setBusy(false); }}>
          <LuShoppingCart /> {out ? "Out of stock" : "Add to cart"}
        </button>
      )}
    </article>
  );
}

export const CardSkeletons = ({ n = 8 }: { n?: number }) => (
  <div className="sf-grid">{Array.from({ length: n }, (_, i) => <div key={i} className="sf-sk" style={{ height: 340 }} />)}</div>
);

export const EmptyState = ({ icon = "🛍️", title, text, href, cta }: { icon?: string; title: string; text?: string; href?: string; cta?: string }) => (
  <div className="sf-empty"><div className="em">{icon}</div><h3>{title}</h3>{text && <p>{text}</p>}{href && <Link href={href} className="sf-btn">{cta}</Link>}</div>
);
