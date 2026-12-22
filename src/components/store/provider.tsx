"use client";
import { usePathname, useRouter } from "next/navigation";
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from "react";
import { sapi, useSapi } from "./api";
import { SideDrawer } from "./drawer";
import { MessageToasts } from "../message-toasts";

type Toast = { id: number; text: string; bad?: boolean };
type Store = {
  settings: any; user: any | null; ready: boolean;
  cart: any | null; cartCount: number; wishlist: any[];
  toast: (text: string, bad?: boolean) => void;
  needLogin: () => boolean;
  addToCart: (product: string, variant: string | null, quantity?: number) => Promise<boolean>;
  setQty: (lineId: string, quantity: number) => Promise<void>;
  removeLine: (lineId: string) => Promise<void>;
  reloadCart: () => Promise<void>;
  isSaved: (id: string) => boolean;
  toggleSaved: (id: string, quiet?: boolean) => Promise<void>;
  drawer: "cart" | "wishlist" | null;
  openDrawer: (kind: "cart" | "wishlist") => void;
  closeDrawer: () => void;
  refreshUser: () => Promise<void>;
  logout: () => Promise<void>;
};
const Ctx = createContext<Store>(null!);
export const useStore = () => useContext(Ctx);

export function StoreProvider({ children }: { children: React.ReactNode }) {
  const router = useRouter();
  const pathname = usePathname();
  const { data: settings } = useSapi("/settings/public");
  const [user, setUser] = useState<any | null>(null);
  const [ready, setReady] = useState(false);
  const [cart, setCart] = useState<any | null>(null);
  const [wishlist, setWishlist] = useState<any[]>([]);
  const [drawer, setDrawer] = useState<"cart" | "wishlist" | null>(null);
  const openDrawer = useCallback((k: "cart" | "wishlist") => setDrawer(k), []);
  const closeDrawer = useCallback(() => setDrawer(null), []);
  const [toasts, setToasts] = useState<Toast[]>([]);
  const seq = useRef(0);

  const toast = useCallback((text: string, bad = false) => {
    const id = ++seq.current;
    setToasts((t) => [...t.slice(-2), { id, text, bad }]);
    setTimeout(() => setToasts((t) => t.filter((x) => x.id !== id)), 3200);
  }, []);

  const loadPrivate = useCallback(async () => {
    const [c, w] = await Promise.all([sapi("/cart").catch(() => null), sapi("/wishlist").catch(() => [])]);
    setCart(c);
    setWishlist(w);
  }, []);

  const refreshUser = useCallback(async () => {
    try {
      const me = await sapi("/auth/me");
      setUser(me);
      await loadPrivate();
    } catch {
      setUser(null); setCart(null); setWishlist([]);
    }
    setReady(true);
  }, [loadPrivate]);

  useEffect(() => {
    let live = true;
    sapi("/auth/me").then(async (me) => { if (live) { setUser(me); await loadPrivate(); } }, () => null).finally(() => live && setReady(true));
    return () => { live = false; };
  }, [loadPrivate]);

  const needLogin = useCallback(() => {
    if (user) return false;
    toast("Please sign in to continue", true);
    router.push(`/login?next=${encodeURIComponent(pathname)}`);
    return true;
  }, [user, router, pathname, toast]);

  const value = useMemo<Store>(() => ({
    settings, user, ready, cart, wishlist, toast, needLogin, refreshUser, drawer, openDrawer, closeDrawer,
    cartCount: (cart?.items ?? []).reduce((a: number, l: any) => a + l.quantity, 0),
    reloadCart: async () => setCart(await sapi("/cart").catch(() => null)),
    async addToCart(product, variant, quantity = 1) {
      if (needLogin()) return false;
      try {
        setCart(await sapi("/cart/items", { method: "POST", body: { product, variant, quantity } }));
        setDrawer("cart");
        return true;
      } catch (e: any) { toast(e.message, true); return false; }
    },
    async setQty(lineId, quantity) {
      try { setCart(await sapi(`/cart/items/${lineId}`, { method: "PATCH", body: { quantity } })); }
      catch (e: any) { toast(e.message, true); }
    },
    async removeLine(lineId) {
      try { setCart(await sapi(`/cart/items/${lineId}`, { method: "DELETE" })); }
      catch (e: any) { toast(e.message, true); }
    },
    isSaved: (id) => wishlist.some((p) => String(p._id) === id),
    async toggleSaved(id, quiet = false) {
      if (needLogin()) return;
      const saved = wishlist.some((p) => String(p._id) === id);
      try {
        setWishlist(await sapi(saved ? `/wishlist/items/${id}` : "/wishlist/items", saved ? { method: "DELETE" } : { method: "POST", body: { product: id } }));
        if (!saved) setDrawer("wishlist"); else if (!quiet) toast("Removed from wishlist");
      } catch (e: any) { toast(e.message, true); }
    },
    async logout() {
      await sapi("/auth/logout", { method: "POST" }).catch(() => null);
      setUser(null); setCart(null); setWishlist([]);
      router.push("/");
    },
  }), [settings, user, ready, cart, wishlist, toast, needLogin, refreshUser, router, drawer, openDrawer, closeDrawer]);

  return (
    <Ctx.Provider value={value}>
      {children}
      <SideDrawer />
      {user && <MessageToasts storageKey="customer" label="Support" fetcher={() => sapi("/support/unread")} hrefFor={(id) => `/account/messages/${id}`} />}
      <div className="sf-toasts" aria-live="polite">
        {toasts.map((t) => <div key={t.id} className={`sf-toast ${t.bad ? "bad" : ""}`}>{t.text}</div>)}
      </div>
    </Ctx.Provider>
  );
}
