"use client";
import Link from "next/link";
import { Avatar } from "./avatar";
import { usePathname } from "next/navigation";
import { LuChevronRight, LuHeart, LuLogOut, LuMapPin, LuMessageSquare, LuPackage, LuShoppingBag, LuUser, LuWallet } from "react-icons/lu";
import { when } from "./api";
import { EmptyState } from "./product-card";
import { useStore } from "./provider";
import { useUnreadCount } from "../message-toasts";

export function AccountShell({ children }: { children: React.ReactNode }) {
  const path = usePathname();
  const { user, ready, logout, wishlist, cartCount } = useStore();
  const unread = useUnreadCount("customer");
  if (!ready) return <div className="sf-sk" style={{ height: 300, borderRadius: 24 }} />;
  if (!user) return <EmptyState icon="🔒" title="Please sign in" text="Sign in to see your account." href={`/login?next=${path}`} cta="Sign in" />;
  const links: [string, string, React.ReactNode, number?][] = [
    ["Overview", "/account", <LuUser key="p" />],
    ["My orders", "/account/orders", <LuPackage key="o" />],
    ["Wallet", "/account/wallet", <LuWallet key="wl" />],
    ["Messages", "/account/messages", <LuMessageSquare key="m" />, unread],
    ["Addresses", "/account/addresses", <LuMapPin key="a" />],
    ["Wishlist", "/wishlist", <LuHeart key="w" />, wishlist.length],
    ["Cart", "/cart", <LuShoppingBag key="c" />, cartCount],
  ];
  const active = (h: string) => (h === "/account" ? path === h : path.startsWith(h));
  return (
    <div className="ac">
      <aside className="ac-side">
        <div className="ac-me">
          <Avatar user={user} />
          <div><b>{user.name}</b><small>{user.email}</small></div>
        </div>
        <nav aria-label="My account">
          {links.map(([t, h, i, n]) => (
            <Link key={h} href={h} className={active(h) ? "on" : ""} aria-current={active(h) ? "page" : undefined}>
              <span className="ic">{i}</span><span className="tx">{t}</span>{n ? <em className="n">{n}</em> : <LuChevronRight className="ch" />}
            </Link>
          ))}
        </nav>
        <button className="ac-out" onClick={logout}><LuLogOut /> Sign out</button>
      </aside>
      <div className="ac-main">{children}</div>
    </div>
  );
}
