"use client";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useRef } from "react";
import { LuHeart, LuShoppingBag, LuTrash2, LuX, LuArrowRight } from "react-icons/lu";
import { imgOf, money } from "./api";
import { useStore } from "./provider";

/** Right-hand drawer that slides in after "Add to cart" / "Save to wishlist". Full-width on phones. */
export function SideDrawer() {
  const { drawer, openDrawer, closeDrawer, cart, wishlist, settings, setQty, removeLine, toggleSaved, addToCart } = useStore();
  const path = usePathname();
  const panel = useRef<HTMLElement>(null);
  const open = drawer !== null;
  const cur = settings?.currency;
  const lines: any[] = cart?.items ?? [];
  const saved: any[] = (wishlist ?? []).filter((p) => p.status === "active");
  const count = lines.reduce((a, l) => a + l.quantity, 0);

  useEffect(() => { closeDrawer(); }, [path]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && closeDrawer();
    document.addEventListener("keydown", onKey);
    const prev = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    panel.current?.focus();
    return () => { document.removeEventListener("keydown", onKey); document.body.style.overflow = prev; };
  }, [open, closeDrawer]);

  const subtotal = (cart?.subtotal ?? 0) - (cart?.discount ?? 0);
  const free: number = settings?.shipping?.freeThreshold ?? 0;

  return (
    <div className={`sd ${open ? "open" : ""}`} aria-hidden={!open}>
      <div className="sd-back" onClick={closeDrawer} />
      <aside ref={panel} tabIndex={-1} className="sd-panel" role="dialog" aria-modal="true" aria-label={drawer === "wishlist" ? "Wishlist" : "Cart"}>
        <header className="sd-head">
          <div className="sd-tabs" role="tablist">
            <button role="tab" aria-selected={drawer === "cart"} className={drawer === "cart" ? "on" : ""} onClick={() => openDrawer("cart")}><LuShoppingBag /> Cart{count > 0 && <em>{count}</em>}</button>
            <button role="tab" aria-selected={drawer === "wishlist"} className={drawer === "wishlist" ? "on" : ""} onClick={() => openDrawer("wishlist")}><LuHeart /> Wishlist{saved.length > 0 && <em>{saved.length}</em>}</button>
          </div>
          <button className="sd-x" aria-label="Close" onClick={closeDrawer}><LuX /></button>
        </header>

        {drawer === "cart" && (
          <>
            {free > 0 && lines.length > 0 && <div className="sd-free">{subtotal >= free ? "🎉 You’ve unlocked free delivery!" : <>Add <b>{money(free - subtotal, cur)}</b> more for free delivery</>}<i><u style={{ width: `${Math.min(100, (subtotal / free) * 100)}%` }} /></i></div>}
            <div className="sd-body">
              {lines.length === 0 && <div className="sd-empty"><span>🛒</span><b>Your cart is empty</b><Link href="/products" className="sd-link">Start shopping <LuArrowRight /></Link></div>}
              {lines.map((l) => (
                <div key={l.id} className="sd-item">
                  {l.slug ? <Link href={`/products/${l.slug}`} className="sd-img">{l.image && /* eslint-disable-next-line @next/next/no-img-element */ <img src={l.image} alt="" />}</Link> : <div className="sd-img">{l.image && /* eslint-disable-next-line @next/next/no-img-element */ <img src={l.image} alt="" />}</div>}
                  <div className="sd-info">
                    {l.slug ? <Link href={`/products/${l.slug}`} className="sd-name">{l.name}</Link> : <b className="sd-name">{l.name}</b>}
                    {l.variantLabel && <small>{l.variantLabel}</small>}
                    {l.problem && <small className="sd-bad">{l.problem}</small>}
                    <div className="sd-row">
                      <div className="sf-qty"><button aria-label="Decrease" disabled={l.quantity <= 1} onClick={() => setQty(l.id, l.quantity - 1)}>−</button><span>{l.quantity}</span><button aria-label="Increase" disabled={l.quantity >= Math.min(100, l.available)} onClick={() => setQty(l.id, l.quantity + 1)}>+</button></div>
                      <b>{money(l.lineTotal, cur)}</b>
                    </div>
                  </div>
                  <button className="sd-rm" aria-label="Remove" onClick={() => removeLine(l.id)}><LuTrash2 /></button>
                </div>
              ))}
            </div>
            {lines.length > 0 && (
              <footer className="sd-foot">
                <div className="sd-sub"><span>Subtotal</span><b>{money(subtotal, cur)}</b></div>
                <Link href="/checkout" className="sf-btn lg block" aria-disabled={cart && !cart.valid} style={cart && !cart.valid ? { opacity: 0.5, pointerEvents: "none" } : undefined}>Checkout</Link>
                <Link href="/cart" className="sd-ghost">View full cart</Link>
              </footer>
            )}
          </>
        )}

        {drawer === "wishlist" && (
          <>
            <div className="sd-body">
              {saved.length === 0 && <div className="sd-empty"><span>💜</span><b>Nothing saved yet</b><Link href="/products" className="sd-link">Browse products <LuArrowRight /></Link></div>}
              {saved.map((p) => (
                <div key={p._id} className="sd-item">
                  <Link href={`/products/${p.slug}`} className="sd-img">{imgOf(p.thumbnail) && /* eslint-disable-next-line @next/next/no-img-element */ <img src={p.thumbnail.thumbnailUrl || p.thumbnail.url} alt="" />}</Link>
                  <div className="sd-info">
                    <Link href={`/products/${p.slug}`} className="sd-name">{p.name}</Link>
                    <div className="sd-price"><b>{money(p.price, cur)}</b>{p.mrp > p.price && <s>{money(p.mrp, cur)}</s>}{p.mrp > p.price && <em>{Math.round((1 - p.price / p.mrp) * 100)}% off</em>}</div>
                    <div className="sd-act">
                      {p.hasVariants
                        ? <Link href={`/products/${p.slug}`} className="sd-mini">Options</Link>
                        : <button className="sd-mini" disabled={p.available === 0} onClick={async () => { if (await addToCart(String(p._id), null, 1)) openDrawer("cart"); }}>{p.available === 0 ? "Sold out" : "Add to cart"}</button>}
                    </div>
                  </div>
                  <button className="sd-rm" aria-label="Remove from wishlist" onClick={() => toggleSaved(String(p._id), true)}><LuTrash2 /></button>
                </div>
              ))}
            </div>
            {saved.length > 0 && <footer className="sd-foot"><Link href="/wishlist" className="sf-btn lg block">View full wishlist</Link></footer>}
          </>
        )}
      </aside>
    </div>
  );
}
