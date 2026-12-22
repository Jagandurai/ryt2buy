"use client";
import Link from "next/link";
import { Avatar } from "./avatar";
import { usePathname, useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { LuBaby, LuGem, LuHouse as LuHomeIc, LuKeyRound, LuLayers, LuPencilRuler, LuShirt, LuSmartphone, LuSparkles, LuTag, LuArrowRight, LuArrowUp, LuHeadset, LuMail, LuPhone, LuRotateCcw, LuShieldCheck, LuChevronDown, LuHeart, LuHouse, LuLayoutGrid, LuMenu, LuSearch, LuShoppingBag, LuTruck, LuUser, LuX } from "react-icons/lu";
import { FaAmazon } from "react-icons/fa6";
import { LuBadgeCheck, LuBadgePercent, LuGift, LuGlobe, LuScanSearch } from "react-icons/lu";
import { SiInstagram, SiYoutube } from "react-icons/si";
import { imgOf, money, sapi, useSapi } from "./api";
import { useStore } from "./provider";

export function Announcement() {
  const { settings } = useStore();
  const free = settings?.shipping?.freeThreshold;
  return (
    <div className="sf-ann">
      <LuTruck style={{ display: "inline", verticalAlign: "-2px", marginRight: 6 }} />
      {free ? <>Free delivery on orders above <b>{money(free, settings.currency)}</b></> : <>Welcome to {settings?.businessName || "our store"}</>}
    </div>
  );
}

function SearchBox() {
  const router = useRouter();
  const [q, setQ] = useState("");
  const [hits, setHits] = useState<any[]>([]);
  const [open, setOpen] = useState(false);
  const [hl, setHl] = useState(-1);
  const box = useRef<HTMLDivElement>(null);
  const { settings } = useStore();

  useEffect(() => {
    if (q.trim().length < 2) return;
    const t = setTimeout(() => sapi(`/products/search?q=${encodeURIComponent(q.trim())}&limit=6`).then((r) => setHits(r.items)).catch(() => setHits([])), 250);
    return () => clearTimeout(t);
  }, [q]);
  useEffect(() => {
    const close = (e: MouseEvent) => !box.current?.contains(e.target as Node) && setOpen(false);
    document.addEventListener("mousedown", close);
    return () => document.removeEventListener("mousedown", close);
  }, []);

  const go = (e?: React.FormEvent) => {
    e?.preventDefault();
    setOpen(false);
    if (hl >= 0 && hits[hl]) router.push(`/products/${hits[hl].slug}`);
    else if (q.trim()) router.push(`/search?q=${encodeURIComponent(q.trim())}`);
  };

  return (
    <div className="sf-search" ref={box}>
      <form className="sf-sform" onSubmit={go} role="search">
        <LuSearch aria-hidden />
        <input value={q} placeholder="Search for products, brands and more" aria-label="Search products" onChange={(e) => (setQ(e.target.value), setOpen(true), setHl(-1))} onFocus={() => setOpen(true)}
          onKeyDown={(e) => {
            if (e.key === "ArrowDown") (e.preventDefault(), setHl((h) => Math.min(hits.length - 1, h + 1)));
            if (e.key === "ArrowUp") (e.preventDefault(), setHl((h) => Math.max(-1, h - 1)));
            if (e.key === "Escape") setOpen(false);
          }} />
        {q && <button type="button" aria-label="Clear search" onClick={() => setQ("")} style={{ border: 0, background: "none", cursor: "pointer" }}><LuX /></button>}
        <button className="go" type="submit">Search</button>
      </form>
      {open && q.trim().length >= 2 && (
        <div className="sf-sug">
          {hits.map((p, i) => (
            <Link key={p._id} href={`/products/${p.slug}`} className={i === hl ? "hl" : ""} onClick={() => setOpen(false)}>
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={imgOf(p.thumbnail)} alt="" />
              <div><div className="nm">{p.name}</div><div className="pr">{money(p.price, settings?.currency)}</div></div>
            </Link>
          ))}
          {!hits.length && <p className="sf-mu sf-sm" style={{ padding: 12, margin: 0 }}>No quick matches. Press Enter to search everything.</p>}
          <Link href={`/search?q=${encodeURIComponent(q.trim())}`} onClick={() => setOpen(false)} style={{ background: "#f8f0f9", fontWeight: 700 }}>See all results for “{q.trim()}” →</Link>
        </div>
      )}
    </div>
  );
}


/** Picks a fitting icon from a category name; falls back to a generic one. */
function catIcon(name: string) {
  const n = String(name).toLowerCase();
  if (/key|chain/.test(n)) return <LuKeyRound />;
  if (/bag|purse|wallet|luggage/.test(n)) return <LuShoppingBag />;
  if (/station|pen|book|art|craft/.test(n)) return <LuPencilRuler />;
  if (/cloth|shirt|wear|fashion|dress/.test(n)) return <LuShirt />;
  if (/jewel|watch|access|gem/.test(n)) return <LuGem />;
  if (/home|decor|kitchen|furnit/.test(n)) return <LuHomeIc />;
  if (/mobile|phone|gadget|electr/.test(n)) return <LuSmartphone />;
  if (/toy|kid|baby/.test(n)) return <LuBaby />;
  return <LuLayers />;
}

/** Desktop nav with a hover mega-menu: categories on the left, their sub-categories and a visual on the right. */
function MegaNav({ cats }: { cats: any[] }) {
  const path = usePathname();
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(0);
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const wrap = useRef<HTMLDivElement>(null);
  const show = () => { clearTimeout(timer.current); setOpen(true); };
  const hide = () => { clearTimeout(timer.current); timer.current = setTimeout(() => setOpen(false), 140); };
  useEffect(() => {
    const esc = (e: KeyboardEvent) => e.key === "Escape" && setOpen(false);
    const out = (e: MouseEvent) => !wrap.current?.contains(e.target as Node) && setOpen(false);
    document.addEventListener("keydown", esc);
    document.addEventListener("mousedown", out);
    return () => { document.removeEventListener("keydown", esc); document.removeEventListener("mousedown", out); };
  }, []);
  const cur = cats[Math.min(active, cats.length - 1)];
  return (
    <div ref={wrap} onMouseLeave={hide} onMouseEnter={() => open && show()} onClick={(e) => (e.target as HTMLElement).closest("a") && setOpen(false)}>
      <nav className="sf-nav" aria-label="Main">
        <Link href="/" className={path === "/" ? "on" : ""}>Home</Link>
        <span className="sf-navp" onMouseEnter={show}>
          <Link href="/products" className={path.startsWith("/products") ? "on" : ""} aria-haspopup="true" aria-expanded={open}>Products</Link>
          <button type="button" className="sf-navt" aria-label="Show categories" aria-expanded={open} onClick={() => setOpen((v) => !v)}><LuChevronDown style={{ transform: open ? "rotate(180deg)" : "none" }} /></button>
        </span>
        <Link href="/products?feed=offers" className="red"><LuBadgePercent className="sf-oi" />Offers</Link>
        <Link href="/blog" className={path.startsWith("/blog") ? "on" : ""}>Blog</Link>
        <Link href="/about" className={path === "/about" ? "on" : ""}>About us</Link>
        <Link href="/contact" className={path === "/contact" ? "on" : ""}>Contact</Link>
      </nav>
      {open && cats.length > 0 && cur && (
        <div className="sf-mega" onMouseEnter={show}>
          <div className="sf-wrap sf-mega-in v2">
            <div className="mg-col">
              <div className="sf-mega-lb">Discover</div>
              {[["All products","Browse the whole range","/products",<LuLayoutGrid key="a" />],["New Arrivals","Just landed in store","/products?sort=new",<LuSparkles key="b" />],["Offers & Deals","Save on favourites","/products?feed=offers",<LuBadgePercent key="c" />]].map(([t,d,h,i]: any) => (
                <Link key={t} href={h} className="mg-d"><i>{i}</i><span><b>{t}</b><small>{d}</small></span></Link>
              ))}
            </div>
            <div className="mg-col mid">
              <div className="sf-mega-lb">Shop by category</div>
              <div className="sf-mega-cols g6">
                {cats.slice(0, 5).map((c: any) => (
                  <Link key={c._id} href={`/products?category=${c.slug}`} className="sub"><i>{catIcon(c.name)}</i><span>{c.name}</span></Link>
                ))}
                <Link href="/products" className="sf-btn sm shopall">View all products <LuArrowRight /></Link>
              </div>
            </div>
            <Link href="/products?feed=offers" className="sf-mega-tile" style={imgOf(cur.banner || cur.image) ? { backgroundImage: `url(${imgOf(cur.banner || cur.image)})` } : undefined}>
              <em><LuBadgePercent /> Offers &amp; deals</em><span>Treats for your wallet</span><i>Shop offers <b><LuArrowRight /></b></i>
            </Link>
          </div>
        </div>
      )}
    </div>
  );
}

function MobileMenu({ cats, onClose }: { cats: any[]; onClose: () => void }) {
  const [openId, setOpenId] = useState("");
  const { settings, user } = useStore();
  return (
    <>
      <div className="sf-back" onClick={onClose} />
      <aside className="sf-drawer" role="dialog" aria-modal="true" aria-label="Menu">
        <div className="sf-drawer-h"><b>{settings?.businessName || "Menu"}</b><button className="sf-link" onClick={onClose} aria-label="Close menu"><LuX size={22} /></button></div>
        <Link href="/" onClick={onClose}>Home</Link>
        <button className="acc" aria-expanded={openId === "p"} onClick={() => setOpenId(openId === "p" ? "" : "p")}>Products <LuChevronDown style={{ transform: openId === "p" ? "rotate(180deg)" : "none" }} /></button>
        {openId === "p" && (
          <div className="sf-drawer-sub">
            <Link href="/products" onClick={onClose}>All products</Link>
            {cats.map((c) => (
              <div key={c._id}>
                <Link href={`/products?category=${c.slug}`} onClick={onClose}>{c.name}</Link>
                {c.children?.map((k: any) => <Link key={k._id} href={`/products?category=${k.slug}`} onClick={onClose} className="k">{k.name}</Link>)}
              </div>
            ))}
          </div>
        )}
        <Link href="/products?feed=offers" onClick={onClose} style={{ color: "#c4320a", display: "inline-flex", alignItems: "center", gap: 8 }}><LuBadgePercent />Offers</Link>
        <Link href="/blog" onClick={onClose}>Blog</Link>
        <Link href="/about" onClick={onClose}>About us</Link>
        <Link href="/contact" onClick={onClose}>Contact</Link>
        <Link href={user ? "/account" : "/login"} onClick={onClose}>{user ? "My account" : "Sign in / Sign up"}</Link>
      </aside>
    </>
  );
}

export function Header() {
  const { settings, cartCount, wishlist, user } = useStore();
  const { data: cats } = useSapi("/categories");
  const [menu, setMenu] = useState(false);
  const [scrolled, setScrolled] = useState(false);
  useEffect(() => {
    const on = () => setScrolled(window.scrollY > 40);
    on();
    window.addEventListener("scroll", on, { passive: true });
    return () => window.removeEventListener("scroll", on);
  }, []);
  const name = settings?.businessName || "Ryt2Buy";
  return (
    <header className={`sf-hd ${scrolled ? "sc" : ""}`}>
      <div className="sf-wrap">
        <div className="sf-hd-row">
          <div className="sf-lw">
            <button className="sf-burger" aria-label="Open menu" onClick={() => setMenu(true)}><LuMenu size={24} /></button>
            <Link href="/" className="sf-logo" aria-label={`${name} home`}>
              {settings?.logo ? /* eslint-disable-next-line @next/next/no-img-element */ <img src={settings.logo} alt={name} /> : name}
            </Link>
          </div>
          <SearchBox />
          <div className="sf-acts">
            <Link href={user ? "/account" : "/login"} className="sf-ib acc" aria-label="Account" title={user ? user.name : "Sign in"}>{user ? <Avatar user={user} /> : <LuUser />}</Link>
            <Link href="/wishlist" className="sf-ib" aria-label="Wishlist" title="Wishlist"><LuHeart />{wishlist.length > 0 && <span className="n">{wishlist.length}</span>}</Link>
            <Link href="/cart" className="sf-ib cart" aria-label="Cart" title="Cart"><LuShoppingBag />{cartCount > 0 && <span className="n">{cartCount}</span>}</Link>
          </div>
        </div>
      </div>
      <MegaNav cats={cats ?? []} />
      {menu && <MobileMenu cats={cats ?? []} onClose={() => setMenu(false)} />}
    </header>
  );
}

const FlipkartIcon = (props: React.SVGProps<SVGSVGElement>) => (
  <svg xmlns="http://www.w3.org/2000/svg" width="1em" height="1em" viewBox="0 0 48 48" fill="none" stroke="currentColor" {...props}>
    <path fill="none" stroke="currentColor" strokeLinecap="round" strokeLinejoin="round" d="M22.652 42.514H8.756A3.25 3.25 0 0 1 5.5 39.258V11.285m3.256-5.77h30.488m3.256 5.57v28.173a3.25 3.25 0 0 1-3.256 3.256h-8.993" />
    <path fill="none" stroke="currentColor" strokeLinecap="round" strokeLinejoin="round" d="m22.652 42.514l1.505-5.782s-14.75-.97-16.289-.97" />
    <path fill="none" stroke="currentColor" strokeLinecap="round" strokeLinejoin="round" d="m12.442 32.176l12.893-.767s.42-7.945 6.038-10.382c6.013-2.608 8.555-.707 8.699 1.367a2.55 2.55 0 0 1-.861 2.15c-1.443 1.168-3.968.175-5.156 1.444s-1.52 2.144-1.752 5.522l2.842.02s1.326.11 1.388 1.254s-.722 3.879-2.236 3.858s-2.976-.094-2.976-.094s-.613 4.377-1.07 5.966" />
    <path fill="none" stroke="currentColor" d="M5.67 11.131h36.72" />
    <path fill="none" stroke="currentColor" strokeLinecap="round" strokeLinejoin="round" d="M5.5 11.285L9.203 7.45L8.43 5.486m2.334 28.449l4.714.174m16.917-21.062c0 4.637-3.759 7.04-8.395 7.04s-8.394-2.403-8.394-7.04M42.5 11.086l-3.645-3.637l.774-1.963" />
    <path fill="none" stroke="currentColor" d="m9.203 7.449l.162 3.386m29.49-3.386l-.161 3.386" />
  </svg>
);

const AmazonIcon = (props: React.SVGProps<SVGSVGElement>) => (
  <svg xmlns="http://www.w3.org/2000/svg" width="1em" height="1em" viewBox="0 0 24 24" {...props}>
    <path d="M15.93 17.09c-.18.16-.43.17-.63.06c-.89-.74-1.05-1.08-1.54-1.79c-1.47 1.5-2.51 1.95-4.42 1.95c-2.25 0-4.01-1.39-4.01-4.17c0-2.18 1.17-3.64 2.86-4.38c1.46-.64 3.49-.76 5.04-.93V7.5c0-.66.05-1.41-.33-1.96c-.32-.49-.95-.7-1.5-.7c-1.02 0-1.93.53-2.15 1.61c-.05.24-.25.48-.47.49l-2.6-.28c-.22-.05-.46-.22-.4-.56c.6-3.15 3.45-4.1 6-4.1c1.3 0 3 .35 4.03 1.33C17.11 4.55 17 6.18 17 7.95v4.17c0 1.25.5 1.81 1 2.48c.17.25.21.54 0 .71l-2.06 1.78h-.01m-2.7-6.53V10c-1.94 0-3.99.39-3.99 2.67c0 1.16.61 1.95 1.63 1.95c.76 0 1.43-.47 1.86-1.22c.52-.93.5-1.8.5-2.84m6.93 8.98C18 21.14 14.82 22 12.1 22c-3.81 0-7.25-1.41-9.85-3.76c-.2-.18-.02-.43.25-.29c2.78 1.63 6.25 2.61 9.83 2.61c2.41 0 5.07-.5 7.51-1.53c.37-.16.66.24.32.51m.91-1.04c-.28-.36-1.85-.17-2.57-.08c-.19.02-.22-.16-.03-.3c1.24-.88 3.29-.62 3.53-.33c.24.3-.07 2.35-1.24 3.32c-.18.16-.35.07-.26-.11c.26-.67.85-2.14.57-2.5z" fill="currentColor" />
  </svg>
);

// react-icons has no Meesho logo, so it stays a brand-coloured letter mark.
function SocialIcon({ label, url }: { label: string; url: string }) {
  const k = `${label} ${url}`.toLowerCase();
  // eslint-disable-next-line @next/next/no-img-element
  if (k.includes("instagram")) return <img src="/icons/instagram.png" alt="" className="sf-pl" />;
  if (k.includes("youtube") || k.includes("youtu.be")) return <SiYoutube />;
  // eslint-disable-next-line @next/next/no-img-element
  if (k.includes("amazon") || k.includes("amzn")) return <img src="/icons/amazon.png" alt="" className="sf-pl" />;
  // eslint-disable-next-line @next/next/no-img-element
  if (k.includes("meesho")) return <img src="/icons/meesho.png" alt="" className="sf-pl" />;
  // eslint-disable-next-line @next/next/no-img-element
  if (k.includes("flipkart")) return <img src="/icons/flipkart.png" alt="" className="sf-pl" />;
  return <LuGlobe />;
}

const PLATFORMS = ["Amazon", "Flipkart", "Meesho", "Instagram"];
const POINTS: [React.ReactNode, string][] = [[<LuBadgeCheck key="a" />, "100% genuine products"], [<LuGift key="b" />, "Gift-ready packaging"], [<LuScanSearch key="c" />, "Quality checked"], [<LuBadgePercent key="d" />, "Best price promise"]];

// Cursor-reactive footer: spotlight, cursor ring, tilting marketplace tiles, wordmark that lights up under the pointer.
function nfMove(e: React.MouseEvent<HTMLElement>) {
  const f = e.currentTarget, r = f.getBoundingClientRect();
  f.style.setProperty("--mx", `${e.clientX - r.left}px`);
  f.style.setProperty("--my", `${e.clientY - r.top}px`);
  f.classList.add("hot");
  const m = f.querySelector<HTMLElement>(".nf-mark");
  if (m) { const mr = m.getBoundingClientRect(); m.style.setProperty("--lx", `${e.clientX - mr.left}px`); m.style.setProperty("--ly", `${e.clientY - mr.top}px`); }
  const t = (e.target as HTMLElement).closest<HTMLElement>(".nf-soc [data-n]");
  f.querySelectorAll<HTMLElement>(".nf-soc [data-n]").forEach((el) => { if (el !== t) { el.style.removeProperty("--rx"); el.style.removeProperty("--ry"); } });
  if (t) {
    const tr = t.getBoundingClientRect(), px = (e.clientX - tr.left) / tr.width - 0.5, py = (e.clientY - tr.top) / tr.height - 0.5;
    t.style.setProperty("--rx", `${(-py * 16).toFixed(1)}deg`); t.style.setProperty("--ry", `${(px * 16).toFixed(1)}deg`);
    t.style.setProperty("--tx", `${(px + 0.5) * 100}%`); t.style.setProperty("--ty", `${(py + 0.5) * 100}%`);
  }
}
function nfLeave(e: React.MouseEvent<HTMLElement>) {
  e.currentTarget.classList.remove("hot");
  e.currentTarget.querySelectorAll<HTMLElement>(".nf-soc [data-n]").forEach((el) => { el.style.removeProperty("--rx"); el.style.removeProperty("--ry"); });
}

export function Footer() {
  const { settings } = useStore();
  const name = settings?.businessName || "Ryt2Buy";
  const configured: any[] = settings?.website?.social ?? [];
  const match = (n: string) => configured.find((c) => `${c.label} ${c.url}`.toLowerCase().includes(n.toLowerCase()));
  const social = [...PLATFORMS.map((n) => ({ label: n, url: match(n)?.url as string | undefined })), ...configured.filter((c) => !PLATFORMS.some((n) => `${c.label} ${c.url}`.toLowerCase().includes(n.toLowerCase())))];
  return (
    <footer className="nf" onMouseMove={nfMove} onMouseLeave={nfLeave}>
      <div className="nf-spot" aria-hidden="true" />
      <div className="nf-cur" aria-hidden="true" />
      <div className="nf-wrap">
        <div className="nf-top">
          <div className="nf-brand">
            <Link href="/" className="nf-logo" aria-label={`${name} home`}>
              {settings?.logo ? /* eslint-disable-next-line @next/next/no-img-element */ <img src={settings.logo} alt={name} /> : name}
            </Link>
            <p>{settings?.website?.footer || "Great products at honest prices, delivered to your door."}</p>
            <div className="nf-cts">
              {settings?.supportEmail && <a href={`mailto:${settings.supportEmail}`}><LuMail />{settings.supportEmail}</a>}
              {settings?.phone && <a href={`tel:${settings.phone}`}><LuPhone />{settings.phone}</a>}
            </div>
          </div>
          <div className="nf-shop">
            <h5>Find us on</h5>
            <div className="nf-soc">{social.map((s) => {
              const inner = <><span className="ic"><SocialIcon label={s.label} url={s.url || s.label} /></span><b>{s.label}</b></>;
              return s.url
                ? <a key={s.label} data-n={s.label.toLowerCase()} href={s.url} target="_blank" rel="noopener noreferrer" aria-label={s.label}>{inner}</a>
                : <span key={s.label} data-n={s.label.toLowerCase()} className="off" title={`${s.label} — add the link in Admin → Settings → Website`}>{inner}</span>;
            })}</div>
          </div>
        </div>
        <div className="nf-cols">
          <nav aria-label="Shop"><h4>Shop</h4><Link href="/products">All products</Link><Link href="/products?feed=new">New arrivals</Link><Link href="/products?feed=offers">Offers &amp; deals</Link><Link href="/products?feed=top">Top picks</Link></nav>
          <nav aria-label="My account"><h4>My account</h4><Link href="/account">Profile</Link><Link href="/account/orders">My orders</Link><Link href="/wishlist">Wishlist</Link><Link href="/cart">Cart</Link></nav>
          <nav aria-label="Company"><h4>Company</h4><Link href="/about">About us</Link><Link href="/blog">Blog</Link><Link href="/contact">Contact</Link></nav>
          <nav aria-label="Help"><h4>Help</h4><Link href="/page/shipping">Shipping policy</Link><Link href="/page/returns">Returns</Link><Link href="/page/privacy">Privacy</Link><Link href="/page/terms">Terms</Link></nav>
        </div>
        <ul className="nf-pts">{POINTS.map(([ic, t]) => <li key={t}>{ic}{t}</li>)}</ul>
      </div>
      <div className="nf-mark" aria-hidden="true" data-t={name}>{name}</div>
      <div className="nf-bar"><div className="nf-wrap"><span>© {new Date().getFullYear()} {name}. All rights reserved.</span><span className="nf-pay">{["UPI", "Visa", "Mastercard", "RuPay", "COD"].map((p) => <em key={p}>{p}</em>)}</span></div></div>
    </footer>
  );
}

export function BottomNav() {
  const path = usePathname();
  const { cartCount, user } = useStore();
  const items: [string, string, React.ReactNode, number?][] = [
    ["Home", "/", <LuHouse key="h" />], ["Shop", "/products", <LuLayoutGrid key="s" />], ["Wishlist", "/wishlist", <LuHeart key="w" />],
    ["Cart", "/cart", <LuShoppingBag key="c" />, cartCount], [user ? "Account" : "Sign in", user ? "/account" : "/login", user ? <Avatar key="u" user={user} /> : <LuUser key="u" />],
  ];
  return (
    <nav className="sf-bn" aria-label="Quick">
      {items.map(([label, href, icon, n]) => (
        <Link key={href} href={href} className={(href === "/" ? path === "/" : path.startsWith(href)) ? "on" : ""}>{icon}{label}{n ? <span className="n">{n}</span> : null}</Link>
      ))}
    </nav>
  );
}
