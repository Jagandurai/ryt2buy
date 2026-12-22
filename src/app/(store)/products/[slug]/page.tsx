"use client";
import Link from "next/link";
import { useParams, useRouter } from "next/navigation";
import { useEffect, useMemo, useRef, useState } from "react";
import { LuBadgeCheck, LuChevronLeft, LuCheck, LuChevronRight, LuFileText, LuPackageCheck, LuCircleAlert, LuLock, LuCopy, LuHeart, LuMinus, LuPlus, LuRotateCcw, LuShare2, LuShieldCheck, LuShoppingCart, LuStar, LuTruck, LuZap } from "react-icons/lu";
import { imgOf, money, pct, sapi, useSapi, when } from "@/components/store/api";
import { EmptyState, ProductCard } from "@/components/store/product-card";
import { useStore } from "@/components/store/provider";

function Stars({ n, size = 16 }: { n: number; size?: number }) {
  const r = Math.round(n);
  return <span className="pd-stars" aria-label={`${n} out of 5`}>{[1, 2, 3, 4, 5].map((i) => <LuStar key={i} size={size} fill={i <= r ? "currentColor" : "none"} className={i <= r ? "f" : ""} />)}</span>;
}

function Reviews({ product }: { product: any }) {
  const { user, needLogin, toast } = useStore();
  const { data, reload } = useSapi(`/products/${product._id}/reviews?limit=20&sort=createdAt:desc`);
  const [rating, setRating] = useState(0);
  const [hover, setHover] = useState(0);
  const [title, setTitle] = useState("");
  const [body, setBody] = useState("");
  const [busy, setBusy] = useState(false);
  const [errs, setErrs] = useState<{ rating?: string; body?: string }>({});
  const elig = useSapi<{ canReview: boolean; reason?: string }>(user ? `/products/${product._id}/reviews/eligibility` : null);
  const avg = Number(data?.average ?? product.ratingAverage ?? 0);
  const count = data?.count ?? product.ratingCount ?? 0;
  const items: any[] = data?.items ?? [];
  const dist = [5, 4, 3, 2, 1].map((s) => ({ s, n: items.filter((r) => r.rating === s).length }));

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (needLogin()) return;
    const next: typeof errs = {};
    if (!rating) next.rating = "Please choose a star rating.";
    if (body.trim().length < 10) next.body = "Tell us a little more (at least 10 characters).";
    setErrs(next);
    if (Object.keys(next).length) return;
    setBusy(true);
    try {
      await sapi(`/products/${product._id}/reviews`, { method: "POST", body: { rating, ...(title.trim() && { title: title.trim() }), body: body.trim() } });
      toast("Thanks! Your review will appear after approval.");
      setTitle(""); setBody(""); setRating(0); reload(); elig.reload();
    } catch (err: any) { toast(err.message, true); }
    setBusy(false);
  }
  return (
    <div className="pd-rv">
      {count > 0 && <div className="pd-rv-sum">
        <div className="big"><b>{avg.toFixed(1)}</b><Stars n={avg} size={18} /><span>{count} review{count === 1 ? "" : "s"}</span></div>
        <div className="bars">{dist.map(({ s, n }) => (
          <div key={s}><span>{s}★</span><i><u style={{ width: `${items.length ? (n / items.length) * 100 : 0}%` }} /></i><em>{n}</em></div>
        ))}</div>
      </div>}
      {items.map((r) => (
        <article key={r._id} className="pd-rv-item">
          <div className="top"><span className="av">{String(r.customer?.name ?? "C").charAt(0).toUpperCase()}</span><div><b>{r.customer?.name ?? "Customer"}</b><small><LuBadgeCheck /> Verified purchase · {when(r.createdAt)}</small></div><Stars n={r.rating} size={14} /></div>
          {r.title && <h4>{r.title}</h4>}
          {r.body && <p>{r.body}</p>}
          {r.reply && <p className="reply"><b>Store reply:</b> {r.reply.text ?? r.reply}</p>}
        </article>
      ))}
      {!items.length && <div className="pd-rv-empty"><LuStar /><b>No reviews yet</b><span>Reviews from verified buyers will appear here.</span></div>}
      {!user ? (
        <div className="pd-rv-gate"><LuStar /><div><b>Bought this product?</b><span>Sign in to share your experience.</span></div><Link className="pd-rv-btn" href={`/login?next=${encodeURIComponent(`/products/${product.slug}`)}`}>Sign in</Link></div>
      ) : elig.loading || !elig.data ? null : elig.data.canReview ? (
        <form onSubmit={submit} className="pd-rv-form" noValidate>
          <div className="hd"><h3>Write a review</h3><span>Share your experience to help other shoppers</span></div>
          <p className="pd-pl">Your rating <span className="req-star">*</span></p>
        <div className="pd-pick" role="radiogroup" aria-label="Your rating">
            {[1, 2, 3, 4, 5].map((n) => (
              <button key={n} type="button" role="radio" aria-checked={rating === n} aria-label={`${n} star${n > 1 ? "s" : ""}`} className={n <= (hover || rating) ? "on" : ""}
                onMouseEnter={() => setHover(n)} onMouseLeave={() => setHover(0)} onClick={() => (setRating(n), setErrs({ ...errs, rating: undefined }))}><LuStar fill={n <= (hover || rating) ? "currentColor" : "none"} /></button>
            ))}
            <span className="sf-mu sf-sm">{["", "Poor", "Fair", "Good", "Very good", "Excellent"][hover || rating]}</span>
          </div>
          {errs.rating && <p className="pd-err"><LuCircleAlert /> {errs.rating}</p>}
          <label className="sf-lab">Title (optional)<input className="sf-in" maxLength={150} value={title} onChange={(e) => setTitle(e.target.value)} placeholder="Sum it up in a few words" /></label>
          <label className="sf-lab">Your review
            <textarea data-req className={`sf-in ${errs.body ? "bad" : ""}`} rows={4} maxLength={3000} value={body} onChange={(e) => (setBody(e.target.value), errs.body && setErrs({ ...errs, body: undefined }))} placeholder="What did you like or dislike?" />
            <span className="pd-count">{body.length}/3000</span></label>
          {errs.body && <p className="pd-err"><LuCircleAlert /> {errs.body}</p>}
          <button className="sf-btn" disabled={busy}>{busy ? "Submitting…" : "Submit review"}</button>
        </form>
      ) : (
        <div className="pd-rv-gate"><LuPackageCheck /><div><b>{elig.data.reason === "already_reviewed" ? "Thanks for your review" : "Only verified buyers can review"}</b><span>{elig.data.reason === "already_reviewed" ? "You have already reviewed this purchase." : "You can write a review once this product has been delivered to you."}</span></div></div>
      )}
    </div>
  );
}

export default function ProductPage() {
  const { slug } = useParams<{ slug: string }>();
  return <ProductView key={slug} slug={slug} />;
}

function ProductView({ slug }: { slug: string }) {
  const router = useRouter();
  const { settings, addToCart, isSaved, toggleSaved, toast } = useStore();
  const { data: p, error, loading } = useSapi(`/products/${slug}`);
  const related = useSapi(`/products/${slug}/related`);
  const [picked, setPicked] = useState<Record<string, string>>({});
  const [qty, setQty] = useState(1);
  const [img, setImg] = useState(0);
  const [tab, setTab] = useState("Description");
  const [busy, setBusy] = useState(false);
  const [missing, setMissing] = useState(false);
  const [zoom, setZoom] = useState<{ x: number; y: number } | null>(null);
  const optRef = useRef<HTMLDivElement>(null);
  const tabsRef = useRef<HTMLDivElement>(null);
  const touch = useRef(0);

  useEffect(() => {
    if (!p) return;
    try {
      const slim = { _id: p._id, slug: p.slug, name: p.name, brand: p.brand, price: p.price, mrp: p.mrp, thumbnail: p.thumbnail, ratingAverage: p.ratingAverage, ratingCount: p.ratingCount, hasVariants: p.hasVariants };
      const old = JSON.parse(localStorage.getItem("sf_recent") || "[]").filter((x: any) => x._id !== p._id);
      localStorage.setItem("sf_recent", JSON.stringify([slim, ...old].slice(0, 10)));
    } catch {}
  }, [p]);
  useEffect(() => { if (p) document.title = `${p.name} | ${settings?.businessName ?? ""}`; }, [p, settings]);

  const attrs: { name: string; values: string[] }[] = useMemo(() => (p?.hasVariants ? p.attributes ?? [] : []), [p]);
  const variant = useMemo(() => {
    if (!p?.hasVariants || attrs.some((a) => !picked[a.name])) return null;
    return p.variants.find((v: any) => attrs.every((a) => v.options?.[a.name] === picked[a.name])) ?? null;
  }, [p, attrs, picked]);

  if (error) return <EmptyState icon="🔎" title="We couldn’t find that product" text={error} href="/products" cta="Browse products" />;
  if (loading || !p) return <div className="pd"><div className="sf-sk" style={{ aspectRatio: "1", borderRadius: 24 }} /><div className="sf-sk" style={{ height: 460, borderRadius: 24 }} /></div>;

  const cur = settings?.currency;
  const price = variant?.price ?? p.price;
  const mrp = variant?.mrp ?? p.mrp;
  const off = pct(mrp, price);
  const available: number | undefined = p.hasVariants ? (variant ? variant.available : undefined) : p.available;
  const noVariants = p.hasVariants && !p.variants.length;
  const needsChoice = p.hasVariants && !variant && !noVariants;
  const out = available === 0 || noVariants;
  const images = (variant?.images?.length ? variant.images : p.images?.length ? p.images : p.thumbnail ? [p.thumbnail] : []) as any[];
  const max = Math.max(1, Math.min(available ?? 100, 100));
  const saved = isSaved(String(p._id));
  const low = !out && available !== undefined && available <= (p.lowStockThreshold ?? 5);
  const missingNames = attrs.filter((a) => !picked[a.name]).map((a) => a.name);
  const sh = settings?.shipping;
  const eta = sh?.estimateMinDays || sh?.estimateMaxDays ? (sh.estimateMinDays && sh.estimateMaxDays && sh.estimateMinDays !== sh.estimateMaxDays ? `${sh.estimateMinDays}–${sh.estimateMaxDays} days` : `${sh.estimateMaxDays || sh.estimateMinDays} days`) : "";

  const clampQty = (v: number) => Math.min(max, Math.max(1, Math.floor(Number.isFinite(v) ? v : 1)));
  const step = (d: number) => {
    const n = qty + d;
    if (n > max) toast(available !== undefined ? `Only ${available} available` : `Maximum ${max} per order`, true);
    setQty(clampQty(n));
  };
  const go = (d: number) => setImg((i) => (i + d + images.length) % images.length);
  const add = async (buyNow = false) => {
    if (needsChoice) {
      setMissing(true);
      optRef.current?.scrollIntoView({ behavior: "smooth", block: "center" });
      return toast(`Please select ${missingNames.join(" and ")}`, true);
    }
    if (out) return toast("This item is out of stock", true);
    setBusy(true);
    const ok = await addToCart(String(p._id), variant?._id ?? null, clampQty(qty));
    setBusy(false);
    if (ok && buyNow) router.push("/checkout");
  };
  const share = async () => {
    try { if (navigator.share) await navigator.share({ title: p.name, url: location.href }); else { await navigator.clipboard.writeText(location.href); toast("Link copied"); } } catch {}
  };
  const tabs = ["Description", ...(p.specifications?.length ? ["Specifications"] : []), `Reviews (${p.ratingCount ?? 0})`];
  const jumpReviews = () => { setTab(`Reviews (${p.ratingCount ?? 0})`); setTimeout(() => tabsRef.current?.scrollIntoView({ behavior: "smooth", block: "start" }), 30); };

  return (
    <>
      <nav className="sf-crumb" aria-label="Breadcrumb" style={{ overflowX: "auto", flexWrap: "nowrap", whiteSpace: "nowrap" }}>
        <Link href="/">Home</Link>›{p.breadcrumbs?.map((c: any) => <span key={c.slug}><Link href={`/products?category=${c.slug}`}>{c.name}</Link> ›</span>)}<span>{p.name}</span>
      </nav>

      <div className="pd">
        {/* ---------- gallery ---------- */}
        <div className="pd-gal">
          {images.length > 1 && <div className="pd-th">{images.map((m, i) => (
            <button key={m._id ?? i} className={i === img ? "on" : ""} onClick={() => setImg(i)} aria-label={`Image ${i + 1}`}>{/* eslint-disable-next-line @next/next/no-img-element */}<img src={m.thumbnailUrl || m.url} alt="" /></button>
          ))}</div>}
          <div className={`pd-stage ${out ? "is-out" : ""}`}
            onMouseMove={(e) => { const r = e.currentTarget.getBoundingClientRect(); setZoom({ x: ((e.clientX - r.left) / r.width) * 100, y: ((e.clientY - r.top) / r.height) * 100 }); }}
            onMouseLeave={() => setZoom(null)}
            onTouchStart={(e) => { touch.current = e.touches[0].clientX; }}
            onTouchEnd={(e) => { const d = e.changedTouches[0].clientX - touch.current; if (Math.abs(d) > 40 && images.length > 1) go(d < 0 ? 1 : -1); }}>
            {/* eslint-disable-next-line @next/next/no-img-element */}
            {images[img] ? <img key={img} src={imgOf(images[img])} alt={images[img].alt || p.name} style={zoom ? { transform: "scale(1.9)", transformOrigin: `${zoom.x}% ${zoom.y}%` } : undefined} draggable={false} /> : <div className="pd-noimg">No image</div>}
            {out ? <span className="pd-off out">OUT OF STOCK</span> : off > 0 && <span className="pd-off">{off}% OFF</span>}
            <button className={`pd-heart ${saved ? "on" : ""}`} aria-label={saved ? "Remove from wishlist" : "Save to wishlist"} aria-pressed={saved} onClick={() => toggleSaved(String(p._id))}><LuHeart fill={saved ? "currentColor" : "none"} /></button>
            {images.length > 1 && <>
              <button className="pd-nav l" aria-label="Previous image" onClick={() => go(-1)}><LuChevronLeft /></button>
              <button className="pd-nav r" aria-label="Next image" onClick={() => go(1)}><LuChevronRight /></button>
              <span className="pd-ct">{img + 1} / {images.length}</span>
            </>}
          </div>
          {images.length > 1 && <div className="pd-dots">{images.map((_, i) => <button key={i} aria-label={`Image ${i + 1}`} className={i === img ? "on" : ""} onClick={() => setImg(i)} />)}</div>}
        </div>

        {/* ---------- details ---------- */}
        <div className="pd-info">
          <div className="pd-top">
            {p.brand && <span className="sf-brandpill">{p.brand}</span>}
          </div>
          <h1 className="pd-title">{p.name}</h1>
          <div className="pd-meta">
            {p.ratingCount > 0
              ? <button className="pd-rate" onClick={jumpReviews}><span className="sf-rate"><LuStar size={12} fill="currentColor" /> {Number(p.ratingAverage).toFixed(1)}</span><span>{p.ratingCount} review{p.ratingCount > 1 ? "s" : ""}</span></button>
              : <span className="sf-mu sf-sm">No reviews yet</span>}
            {(variant?.sku || p.sku) && <button className="pd-sku" title="Copy SKU" onClick={() => { navigator.clipboard?.writeText(String(variant?.sku || p.sku)); toast("SKU copied"); }}>SKU {variant?.sku || p.sku} <LuCopy /></button>}
          </div>
          {p.shortDescription && <p className="pd-short">{p.shortDescription}</p>}

          <div className={`pd-card ${out ? "is-out" : ""}`}>
            <div className="pd-price"><b>{money(price, cur)}</b>{off > 0 && <><s><span className="sr-only">MRP </span>{money(mrp, cur)}</s><span className="pd-pct">{off}% off</span></>}</div>
            {off > 0 && <div className="pd-deal"><b>You save {money(mrp - price, cur)}</b><span>{off}% below the MRP of {money(mrp, cur)}</span></div>}
            <p className="pd-tax">Inclusive of GST where applicable. Shipping calculated at checkout.</p>

            {!noVariants && attrs.length > 0 && (
              <div ref={optRef} className={`pd-opts ${missing && needsChoice ? "warn" : ""}`}>
                {attrs.map((a) => (
                  <fieldset key={a.name}>
                    <legend>{a.name}{picked[a.name] ? <em>: {picked[a.name]}</em> : <i> (select)</i>}</legend>
                    <div className="pd-chips">{a.values.map((v) => {
                      const exists = p.variants.some((x: any) => x.options?.[a.name] === v && Object.entries(picked).every(([k, val]) => k === a.name || x.options?.[k] === val));
                      const pic = p.variants.find((x: any) => x.options?.[a.name] === v && x.images?.length)?.images?.[0];
                      if (pic) return <button key={v} type="button" aria-pressed={picked[a.name] === v} className={`sw ${picked[a.name] === v ? "on" : ""}`} disabled={!exists} title={exists ? v : "Unavailable with your other choices"} aria-label={v} onClick={() => { setPicked({ ...picked, [a.name]: v }); setQty(1); setMissing(false); }}><img src={pic.thumbnailUrl || pic.url} alt={v} /></button>;
                      return <button key={v} type="button" aria-pressed={picked[a.name] === v} className={picked[a.name] === v ? "on" : ""} disabled={!exists} title={exists ? undefined : "Unavailable with your other choices"} onClick={() => { setPicked({ ...picked, [a.name]: v }); setQty(1); setMissing(false); }}>{v}</button>;
                    })}</div>
                  </fieldset>
                ))}
                {missing && needsChoice && <p className="pd-err"><LuCircleAlert /> Please select {missingNames.join(" and ")} to continue.</p>}
              </div>
            )}

            {noVariants ? <span className="pd-stock out">● Currently unavailable</span>
              : needsChoice ? null
              : out ? <span className="pd-stock out">● Out of stock</span>
              : low ? <span className="pd-stock low">● Hurry! Only {available} left</span>
              : <span className="pd-stock ok">● In stock</span>}

            {!out && !needsChoice && (
              <ul className="pd-ben">
                <li><LuCheck /><span><b>{eta ? `Delivery in ${eta}` : "Safe, careful delivery to your doorstep"}</b>{sh?.freeThreshold ? <> · free above {money(sh.freeThreshold, cur)}</> : null}</span></li>
                {p.paymentEligibility?.cod && <li><LuCheck /><span><b>Cash on delivery</b> available</span></li>}
                <li><LuCheck /><span><b>{p.returnable ? `${p.returnDays}-day easy returns` : "Quality checked"}</b>{p.returnable ? " on eligible orders" : " before dispatch"}</span></li>
              </ul>
            )}
            {out ? (
              <div className="pd-oos">
                <div className="pd-oos-h"><LuCircleAlert /><div><b>{noVariants ? "Currently unavailable" : "Sorry, this item is out of stock"}</b><small>{needsChoice ? "" : "We are restocking soon. Save it and check back, or explore similar products."}</small></div></div>
                <button type="button" className="pd-add" onClick={() => toggleSaved(String(p._id))}><LuHeart fill={saved ? "currentColor" : "none"} /> {saved ? "Saved to wishlist" : "Save to wishlist"}</button>
                <Link href={p.breadcrumbs?.length ? `/products?category=${p.breadcrumbs[p.breadcrumbs.length - 1].slug}` : "/products"} className="pd-now">Browse similar products</Link>
              </div>
            ) : (
              <>
              <div className="pd-buy">
                <div className="pd-qty" aria-label="Quantity">
                  <button type="button" aria-label="Decrease quantity" disabled={qty <= 1 || out} onClick={() => step(-1)}><LuMinus /></button>
                  <input inputMode="numeric" aria-label="Quantity" value={qty} disabled={out} onChange={(e) => setQty(clampQty(parseInt(e.target.value.replace(/\D/g, ""), 10)))} />
                  <button type="button" aria-label="Increase quantity" disabled={out || qty >= max} onClick={() => step(1)}><LuPlus /></button>
                </div>
                <button className="pd-add" disabled={out || busy} onClick={() => add()}><LuShoppingCart /> {busy ? "Adding…" : "Add to cart"}</button>
                <button className="pd-now" disabled={out || busy} onClick={() => add(true)}><LuZap /> Buy now</button>
              </div>
              {!out && qty >= max && available !== undefined && <p className="pd-note">Maximum available quantity selected.</p>}
            {!out && !needsChoice && qty > 1 && <p className="pd-total">Total for {qty} items: <b>{money(price * qty, cur)}</b></p>}
            {!out && <div className="pd-secure"><span><LuLock /> 100% secure checkout</span></div>}
                </>
            )}
          </div>

          <ul className="pd-perks">
            <li><span className="ic"><LuShieldCheck /></span><div><b>Secure payments</b><small>UPI, cards{p.paymentEligibility?.cod ? " & COD" : ""}</small></div></li>
            <li><span className="ic"><LuTruck /></span><div><b>{eta ? `Delivery in ${eta}` : "Fast delivery"}</b><small>{sh?.freeThreshold ? `Free above ${money(sh.freeThreshold, cur)}` : "Tracked to your door"}</small></div></li>
            <li><span className="ic"><LuRotateCcw /></span><div><b>{p.returnable ? `${p.returnDays}-day returns` : "Easy support"}</b><small>{p.returnable ? "Hassle-free returns" : "We’re here to help"}</small></div></li>
          </ul>
          <div className="pd-sharebar"><span>Love it? Share it with friends.</span><button className="pd-share" onClick={share} aria-label="Share this product"><LuShare2 /> Share</button></div>
        </div>
      </div>

      {/* ---------- tabs ---------- */}
      <div className="pd-tabs-wrap" ref={tabsRef}>
        <div className="pd-tabs" role="tablist">{tabs.map((t) => <button key={t} role="tab" aria-selected={tab === t} className={tab === t ? "on" : ""} onClick={() => setTab(t)}>{t.startsWith("Reviews") ? <LuStar /> : <LuFileText />}{t}</button>)}</div>
        <div className="pd-pane">
          {tab === "Description" && (p.description ? <div className="pd-prose" dangerouslySetInnerHTML={{ __html: p.description }} /> : <p className="sf-mu">No description provided.</p>)}
          {tab === "Specifications" && <table className="pd-spec"><tbody>{p.specifications.map((s: any) => <tr key={s.name}><th>{s.name}</th><td>{s.value}</td></tr>)}</tbody></table>}
          {tab.startsWith("Reviews") && <Reviews product={p} />}
        </div>
      </div>

      {related.data?.length > 0 && (
        <section className="sf-sec"><div className="sf-sh"><h2>Related products</h2><Link href="/products">View all →</Link></div>
          <div className="sf-rail">{related.data.map((r: any) => <ProductCard key={r._id} p={r} />)}</div></section>
      )}

      <div className="pd-sticky">
        <div className="pr"><b>{money(price, cur)}</b>{off > 0 && <s>{money(mrp, cur)}</s>}</div>
        <button className="pd-add" disabled={out || busy} onClick={() => add()}>{out ? "Out of stock" : needsChoice ? "Select options" : "Add to cart"}</button>
      </div>
    </>
  );
}
