"use client";
import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { LuArrowUpRight, LuBadgePercent, LuBookOpen, LuGift, LuLightbulb, LuHeadphones, LuQuote, LuRefreshCw, LuStar, LuShieldCheck, LuTruck, LuWallet } from "react-icons/lu";
import { imgOf, money, useSapi, when } from "@/components/store/api";
import { ProductCard } from "@/components/store/product-card";
import { useStore } from "@/components/store/provider";

/** Admin controls which of these appear, their order and their headings (Store settings -> Website). */
const DEFAULT_ORDER = ["banners", "categories", "promo", "featuredCategories", "newArrivals", "strip", "featured", "topSelling", "offers", "blog", "recent", "promise", "testimonials"];

function linkFor(b: any) {
  const l = String(b.link ?? "").trim();
  if (!l || b.linkType === "none") return "";
  if (l.startsWith("/") || /^https?:\/\//.test(l)) return l; // a full path or address
  if (b.linkType === "category") return `/products?category=${l}`;
  if (b.linkType === "product") return `/products/${l}`;
  return "";
}
const Anchor = ({ href, className, children }: { href: string; className?: string; children: React.ReactNode }) =>
  !href ? <div className={className}>{children}</div> : href.startsWith("http") ? <a className={className} href={href}>{children}</a> : <Link className={className} href={href}>{children}</Link>;

function Reveal({ children }: { children: React.ReactNode }) {
  const ref = useRef<HTMLDivElement>(null);
  const [seen, setSeen] = useState(false);
  useEffect(() => {
    const el = ref.current;
    if (!el || !("IntersectionObserver" in window)) return;
    const io = new IntersectionObserver(([e]) => e.isIntersecting && (setSeen(true), io.disconnect()), { rootMargin: "0px 0px -8% 0px" });
    io.observe(el);
    return () => io.disconnect();
  }, []);
  return <div ref={ref} className={`sf-reveal ${seen ? "in" : ""}`}>{children}</div>;
}

/** Faceted, gold 5-point star (each of the 10 triangles has its own shade). */
const FACETS = (() => {
  const pts = Array.from({ length: 10 }, (_, k) => { const a = ((-90 + 36 * k) * Math.PI) / 180, r = k % 2 ? 21 : 48; return [50 + r * Math.cos(a), 54 + r * Math.sin(a)]; });
  const shades = ["#fcc93e", "#e5a82b", "#f6bc2f", "#d99a22", "#fdca2e", "#e0a128", "#f9c234", "#e9ac2c", "#ffd24a", "#dba024"];
  return pts.map((a, k) => ({ d: `M50 54L${a[0].toFixed(1)} ${a[1].toFixed(1)}L${pts[(k + 1) % 10][0].toFixed(1)} ${pts[(k + 1) % 10][1].toFixed(1)}Z`, c: shades[k] }));
})();
function GemStar({ off }: { off?: boolean }) {
  return (
    <svg viewBox="0 0 100 100" className={`gem ${off ? "off" : ""}`} aria-hidden="true">
      {FACETS.map((f, k) => <path key={k} d={f.d} fill={off ? "#e7dde9" : f.c} stroke={off ? "#e7dde9" : f.c} strokeWidth=".6" strokeLinejoin="round" />)}
    </svg>
  );
}

const TM_K = 4; // index of the highlighted (centre) card in the rendered strip

function Testimonials({ title }: { title: string }) {
  const { data } = useSapi<any[]>("/testimonials");
  const [pos, setPos] = useState(0);
  const [moving, setMoving] = useState(false);
  const hold = useRef(false);
  const items = data ?? [];
  const n = items.length;
  useEffect(() => {
    if (n < 2) return;
    let t2: ReturnType<typeof setTimeout>;
    const t = setInterval(() => {
      if (hold.current) return;
      setMoving(true); // slide one card left...
      t2 = setTimeout(() => { setMoving(false); setPos((p) => p + 1); }, 750); // ...then rotate the list and snap back, so it loops forever in one direction
    }, 4500);
    return () => { clearInterval(t); clearTimeout(t2); };
  }, [n]);
  if (!n) return null;
  const count = Math.max(2 * TM_K + 1, n);
  const cards = Array.from({ length: count + 1 }, (_, i) => ({ key: pos + i, t: items[(pos + i) % n], i }));
  const active = (pos + TM_K + (moving ? 1 : 0)) % n;
  const avg = items.reduce((a, t) => a + (t.rating || 5), 0) / n;
  return (
    <section className="sf-tm" onMouseEnter={() => (hold.current = true)} onMouseLeave={() => (hold.current = false)}>
      <div className="sf-tm-head">
        <span className="sf-tm-eye">Loved by shoppers</span>
        <h2>{title}</h2>
        <div className="sf-tm-sum">
          <span className="faces" aria-hidden="true">{items.slice(0, 4).map((t, i) => <em key={i}>{String(t.name).trim().charAt(0).toUpperCase()}</em>)}<em className="more">1k+</em></span>
          <span className="meta"><span className="stars" aria-label="Rated 5 out of 5 stars">{[1, 2, 3, 4, 5].map((k) => <GemStar key={k} />)}</span><span className="cnt"><b>1000+</b> happy customers</span></span>
        </div>
      </div>
      <div className="sf-tm-rail">
        <div className={`sf-tm-track ${moving ? "mv" : ""}`}>
          {cards.map(({ key, t, i }) => {
            const on = i === TM_K + (moving ? 1 : 0);
            return (
              <figure key={key} className={`sf-tm-card ${on ? "on" : ""}`}>
                <LuQuote className="q" aria-hidden="true" />
                <div className="st" aria-label={`${t.rating} out of 5 stars`}>{[1, 2, 3, 4, 5].map((k) => <GemStar key={k} off={k > t.rating} />)}</div>
                <blockquote>{t.text}</blockquote>
                <figcaption>
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  {imgOf(t.avatar) ? <img src={t.avatar.thumbnailUrl || t.avatar.url} alt="" /> : <span className="av">{String(t.name).trim().charAt(0).toUpperCase()}</span>}
                  <div><b>{t.name}</b>{t.role && <small>{t.role}</small>}</div>
                </figcaption>
              </figure>
            );
          })}
        </div>
      </div>
      {n > 1 && <div className="sf-tm-dots">{items.map((t, i) => <button key={t._id} aria-label={`Show review ${i + 1}`} className={i === active ? "on" : ""} onClick={() => { setMoving(false); setPos(((i - TM_K) % n + n) % n); }} />)}</div>}
    </section>
  );
}

function Slider({ banners }: { banners: any[] }) {
  const [i, setI] = useState(0);
  useEffect(() => {
    if (banners.length < 2) return;
    const t = setInterval(() => setI((v) => (v + 1) % banners.length), 5000);
    return () => clearInterval(t);
  }, [banners.length]);
  const b = banners[i % banners.length];
  return (
    <div className="sf-slider">
      <Anchor href={linkFor(b)} className="sf-slide">
        <picture>
          {b.mobileImage && <source media="(max-width:680px)" srcSet={imgOf(b.mobileImage)} />}
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={imgOf(b.desktopImage)} alt={b.heading} />
        </picture>
      </Anchor>
      {banners.length > 1 && <div className="sf-dots">{banners.map((_, n) => <button key={n} className={n === i ? "on" : ""} aria-label={`Banner ${n + 1}`} onClick={() => setI(n)} />)}</div>}
    </div>
  );
}

const Head = ({ title, href, cta = "View all →" }: { title: string; href?: string; cta?: string }) => (
  <div className="sf-sh"><h2>{title}</h2>{href && <Link href={href}>{cta}</Link>}</div>
);

function ProductSection({ title, href, items, limit = 8 }: { title: string; href: string; items?: any[]; limit?: number }) {
  if (!items?.length) return null;
  return <section className="sf-sec"><Head title={title} href={href} /><div className="sf-grid">{items.slice(0, limit).map((p) => <ProductCard key={p._id} p={p} />)}</div></section>;
}

function Recent() {
  // Only rendered after the home data has loaded in the browser, so reading storage here is safe.
  const [items] = useState<any[]>(() => { try { return JSON.parse(localStorage.getItem("sf_recent") || "[]"); } catch { return []; } });
  if (!items.length) return null;
  return <section className="sf-sec"><Head title="Recently viewed" /><div className="sf-rail">{items.map((p) => <ProductCard key={p._id} p={p} />)}</div></section>;
}

export default function Home() {
  const { settings } = useStore();
  const { data, error } = useSapi("/homepage");
  const allCats = useSapi("/categories");
  const offers = useSapi("/products/offers?limit=8&sort=createdAt:desc");
  const blogs = useSapi("/blogs?limit=3&sort=publishedAt:desc");
  const name = settings?.businessName || "Ryt2Buy";

  // Admin order first, then any section the admin has not listed, so new sections still show.
  const configured: any[] = settings?.website?.sections ?? [];
  const known = configured.filter((s) => DEFAULT_ORDER.includes(s.key));
  const order = [...known, ...DEFAULT_ORDER.filter((k) => !known.some((s) => s.key === k)).map((key) => ({ key, visible: true, title: "" }))].filter((s) => s.visible !== false);

  const banners: any[] = data?.banners ?? [];
  const where = (b: any) => String(b.placement ?? "").trim().toLowerCase();
  const hero = banners.filter((b) => !where(b) || ["hero", "home", "slider", "banner"].includes(where(b)));
  const strips = banners.filter((b) => ["strip", "divider"].includes(where(b)));
  const promo = banners.filter((b) => !hero.includes(b) && !strips.includes(b));
  const t = (s: any, fallback: string) => s.title || fallback;

  if (error) return <div className="sf-err">{error}</div>;

  const render = (s: any) => {
    switch (s.key) {
      case "banners":
        return hero.length ? <Slider banners={hero} /> : (
          <div className="sf-hero">
            <div>
              <h1 className="sf-serif">Everything you love, <em>at prices</em> you’ll love more</h1>
              <p>Discover trending products from {name}. {settings?.shipping?.freeThreshold ? `Free delivery on orders above ${money(settings.shipping.freeThreshold, settings.currency)}, easy` : "Easy"} returns and secure checkout.</p>
              <div style={{ display: "flex", gap: 12, flexWrap: "wrap" }}><Link href="/products" className="sf-btn lg">Shop now →</Link><Link href="/products?feed=offers" className="sf-btn lg ghost">Today’s offers</Link></div>
            </div>
            <div className="sf-hero-art" aria-hidden>{[...new Map([...(data?.featured ?? []), ...(data?.newArrivals ?? []), ...(data?.topSelling ?? []), ...(offers.data?.items ?? [])].map((x: any) => [x._id, x])).values()].slice(0, 2).map((p: any) => <div key={p._id} style={{ backgroundImage: `url(${p.thumbnail?.url ?? ""})` }} />)}</div>
          </div>
        );
      case "categories": {
        // Categories flagged "Show on Homepage" in admin; if none are flagged, show the main categories.
        const shown: any[] = data?.categories?.length ? data.categories : allCats.data ?? [];
        return shown.length ? (
          <section className="sf-sec"><Head title={t(s, "Shop by category")} href="/products" cta="All products →" />
            <div className="sf-cats">{shown.map((c: any) => (
              <Link key={c._id} href={`/products?category=${c.slug}`} className="sf-cat">
                <div className="ic" style={c.image ? { backgroundImage: `url(${imgOf(c.image)})` } : undefined}>{c.image ? "" : c.name[0]}</div>{c.name}
              </Link>))}</div></section>
        ) : null;
      }
      case "promo":
        return promo.length ? (
          <section className="sf-sec"><div className={`sf-promo ${promo.length === 4 ? "mosaic" : ""}`}>{promo.map((b) => {
            const text = b.description || b.ctaLabel;
            return (
              <Anchor key={b._id} href={linkFor(b)}>
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src={imgOf(b.desktopImage)} alt={b.heading} loading="lazy" />
                {text && <div className="tx"><b>{b.heading}</b>{b.description && <span>{b.description}</span>}{b.ctaLabel && <i>{b.ctaLabel}</i>}</div>}
              </Anchor>
            );
          })}</div></section>
        ) : null;
      case "strip":
        // Admin strips (placement "strip"); otherwise a default invitation to the blog.
        return (
          <section className="sf-sec">
            {(strips.length ? strips : [null]).map((b, i) => {
              const href = b ? linkFor(b) : "/blog";
              const label = b ? b.ctaLabel : "Explore the blog";
              return (
                <div key={b?._id ?? i} className="sf-strip">
                  <span className="sf-strip-ic" aria-hidden="true"><LuBookOpen /></span>
                  <div className="sf-strip-t"><b>{b ? b.heading : "Smart shopping starts here"}</b><span>{b ? b.description : "Buying guides, gift ideas and the latest trends, fresh from our blog."}</span></div>
                  {!b?.desktopImage && <span className="sf-strip-fl" aria-hidden="true"><LuGift /><LuLightbulb /><LuStar /></span>}
                  {label && href && <Link href={href} className="sf-strip-b">{label} →</Link>}
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  {b?.desktopImage && <img src={imgOf(b.desktopImage)} alt="" className="sf-strip-i" loading="lazy" />}
                </div>
              );
            })}
          </section>
        );
      case "featuredCategories":
        return data?.featuredCategories?.length ? (
          <section className="sf-sec"><Head title={t(s, "Featured collections")} />
            <div className="sf-fcats">{data.featuredCategories.map((c: any) => (
              <Link key={c._id} href={`/products?category=${c.slug}`} className="sf-fcat" style={imgOf(c.banner || c.image) ? { backgroundImage: `url(${imgOf(c.banner || c.image)})` } : undefined}><span>{c.name}</span></Link>))}</div></section>
        ) : null;
      case "newArrivals": return <ProductSection title={t(s, "New arrivals")} href="/products?feed=new" items={data?.newArrivals} />;
      case "featured": return <ProductSection title={t(s, "Featured products")} href="/products?feed=featured" items={data?.featured} />;
      case "topSelling": return <ProductSection title={t(s, "Top picks")} href="/products?feed=top" items={data?.topSelling} />;
      case "offers": return (
        <>
          <section className="sf-sec">
            <Link href="/products?feed=top" className="sf-gift">
              <span className="sf-gift-ic" aria-hidden="true"><LuGift /></span>
              <div className="sf-gift-t"><small><LuBadgePercent /> Customer favourites</small><b>Gifting made easy</b><span>Our most-loved products, carefully packed and delivered to your door.</span></div>
              <span className="sf-gift-b">Shop top picks <LuArrowUpRight /></span>
            </Link>
          </section>
          <ProductSection title={t(s, "Offers & deals")} href="/products?feed=offers" items={offers.data?.items} />
        </>
      );
      case "blog":
        return blogs.data?.items?.length ? (
          <section className="sf-sec"><Head title={t(s, "From our blog")} href="/blog" cta="Read more →" />
            <div className="sf-blogs">{blogs.data.items.map((b: any) => (
              <Link key={b._id} href={`/blog/${b.slug}`} className="sf-post">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                {b.cover && <img src={imgOf(b.cover)} alt="" loading="lazy" />}
                <div><span className="sf-mu sf-sm">{when(b.publishedAt)}</span><h3>{b.title}</h3>{b.shortDescription && <p>{b.shortDescription}</p>}</div>
              </Link>))}</div></section>
        ) : null;
      case "recent": return <Recent />;
      case "testimonials": return <Testimonials title={t(s, "What our customers say")} />;
      case "promise":
        return (
          <div className="sf-promise" style={{ width: "100vw", marginLeft: "calc(50% - 50vw)" }}>
            <div className="sf-wrap">
              <div><i><LuShieldCheck /></i><b>Quality assured</b><p className="sf-mu sf-sm">Products checked before dispatch</p></div>
              <div><i><LuWallet /></i><b>Secure payments</b><p className="sf-mu sf-sm">UPI, cards{settings?.codEnabled ? " and cash on delivery" : ""}</p></div>
              <div><i><LuTruck /></i><b>Reliable delivery</b><p className="sf-mu sf-sm">{settings?.shipping?.freeThreshold ? `Free above ${money(settings.shipping.freeThreshold, settings.currency)}` : "Tracked from warehouse to door"}</p></div>
              <div><i><LuRefreshCw /></i><b>Easy returns</b><p className="sf-mu sf-sm">Simple, hassle-free returns</p></div>
            </div>
          </div>
        );
      default: return null;
    }
  };

  const nothingYet = data && offers.data && !offers.data.items.length && !data.newArrivals?.length && !data.featured?.length && !data.topSelling?.length;
  return (
    <>
      {!data && <div className="sf-sk" style={{ height: 320, borderRadius: 28 }} />}
      {data && order.map((s, i) => { const node = render(s); return node ? (i === 0 ? <div key={s.key}>{node}</div> : <Reveal key={s.key}>{node}</Reveal>) : null; })}
      {nothingYet && <AllProducts />}
      <p className="sf-sm sf-mu" style={{ textAlign: "center", marginTop: 16 }}><LuHeadphones style={{ display: "inline", verticalAlign: "-2px" }} /> Need help? <Link className="sf-link" href="/contact">Contact us</Link></p>
    </>
  );
}

/** Fallback when no product is flagged New, Featured or Top: show the catalogue itself. */
function AllProducts() {
  const { data } = useSapi("/products?limit=8");
  return <ProductSection title="Our products" href="/products" items={data?.items} />;
}
