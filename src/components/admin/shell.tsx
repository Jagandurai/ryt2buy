"use client";
import { MessageToasts, useUnreadCount } from "../message-toasts";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { createContext, useContext, useState } from "react";
import {
  LuChartColumn, LuClipboardList, LuExternalLink, LuFileText, LuImage, LuLogOut, LuMenu, LuMessageSquare, LuPackage, LuPanelLeftClose, LuPanelLeftOpen, LuX,
  LuRotateCcw, LuSettings, LuShield, LuShoppingBag, LuStar, LuTag, LuTicket, LuUserCog, LuUsers, LuWarehouse,
} from "react-icons/lu";
import { api, useApi } from "./api";
import { Skeleton } from "./ui";
import { useTheme } from "./theme";
import { ScrollArea } from "./scroll-area";

const NAV = [
  ["Daily work", [
    ["Home", "/admin/dashboard", LuChartColumn, "dashboard:view"], ["Orders", "/admin/orders", LuShoppingBag, "orders:view"],
    ["Returns", "/admin/returns", LuRotateCcw, "returns:view"], ["Help Requests", "/admin/support", LuMessageSquare, "support:view"],
  ]],
  ["Products", [
    ["My Products", "/admin/products", LuPackage, "products:view"], ["Stock", "/admin/inventory", LuWarehouse, "products:view"],
    ["Categories", "/admin/categories", LuTag, "categories:view"],
  ]],
  ["Customers", [["Customers", "/admin/customers", LuUsers, "customers:view"], ["Reviews", "/admin/reviews", LuStar, "reviews:view"]]],
  ["Marketing", [
    ["Home Banner", "/admin/banners", LuImage, "banners:view"], ["Testimonials", "/admin/testimonials", LuStar, "banners:view"],
    ["Discount Coupons", "/admin/coupons", LuTicket, "coupons:view"], ["Blog Posts", "/admin/blog", LuFileText, "blog:view"],
  ]],
  ["Settings", [
    ["Store Settings", "/admin/settings", LuSettings, "settings:view"], ["Team Members", "/admin/users", LuUserCog, "admins:view"],
    ["Activity History", "/admin/audit-logs", LuClipboardList, "audit:view"], ["My Account", "/admin/account", LuShield, ""],
  ]],
] as const;

/** The five most-used screens, always one tap away on a phone. */
const QUICK = [
  ["Home", "/admin/dashboard", LuChartColumn, "dashboard:view"], ["Orders", "/admin/orders", LuShoppingBag, "orders:view"],
  ["Products", "/admin/products", LuPackage, "products:view"], ["Stock", "/admin/inventory", LuWarehouse, "products:view"],
] as const;

type Me = { id: string; name: string; email: string; roleName: string; twoFactorEnabled: boolean; can: (p: string) => boolean; reload: () => void };
type Branding = { businessName: string; logo: string | null; currency: string; codEnabled: boolean; storefrontUrl: string; reload: () => void };
const MeContext = createContext<Me>(null!);
const BrandContext = createContext<Branding>(null!);
export const useMe = () => useContext(MeContext);
export const useBranding = () => useContext(BrandContext);

export function Shell({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  const me = useApi("/admin/auth/me");
  const brand = useApi("/admin/branding");
  const [open, setOpen] = useState(false);
  const [collapsed, setCollapsed] = useState(false);
  const msgUnread = useUnreadCount("admin");
  useTheme(brand.data);

  if (!me.data || !brand.data) return <div className="p-8">{me.error || brand.error || <Skeleton />}</div>;
  const can = (p: string) => !p || me.data.permissions.includes("*") || me.data.permissions.includes(p);
  const name = brand.data.businessName || "Store admin";
  const item = "group flex items-center gap-3 rounded-lg px-3 py-2 text-[13.5px] font-medium transition";
  const idle = "text-white/70 hover:bg-white/10 hover:text-white";
  const hidden = collapsed ? "lg:hidden" : "";
  const section = NAV.flatMap(([group, links]) => links.map(([text, href]) => ({ group, text, href }))).find((l) => pathname.startsWith(l.href));
  const initials = String(me.data.name).split(/\s+/).slice(0, 2).map((w) => w[0]).join("").toUpperCase();

  return (
    <MeContext.Provider value={{ ...me.data, can, reload: me.reload }}>
      <BrandContext.Provider value={{ ...brand.data, reload: brand.reload }}>
        <div className="flex min-h-screen">
          {open && <button aria-label="Close menu" className="fixed inset-0 z-30 bg-slate-900/50 backdrop-blur-sm lg:hidden" onClick={() => setOpen(false)} />}
          <aside className={`brand-panel fixed inset-y-0 left-0 z-40 flex w-68 shrink-0 flex-col text-white transition-[width,translate] lg:sticky lg:top-0 lg:h-screen lg:translate-x-0 ${open ? "" : "-translate-x-full"} ${collapsed ? "lg:w-20" : ""}`}>
            <div className={`flex items-center gap-2 border-b border-white/10 px-3 py-3 ${collapsed ? "lg:justify-center" : ""}`}>
              <Link href="/admin/dashboard" className={`flex h-11 min-w-0 flex-1 items-center justify-center rounded-xl bg-white px-3 ${collapsed ? "lg:hidden" : ""}`}>
                {brand.data.logo ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img src={brand.data.logo} alt={name} className="max-h-9 max-w-full object-contain" />
                ) : <span className="truncate font-bold text-brand">{name}</span>}
              </Link>
              {/* Closed sidebar: the logo is the expand button. */}
              {collapsed && (
                <button type="button" aria-label="Expand sidebar" title="Expand sidebar" onClick={() => setCollapsed(false)}
                  className="group relative hidden h-11 w-11 shrink-0 cursor-pointer place-items-center overflow-hidden rounded-xl bg-white p-1 lg:grid">
                  {brand.data.favicon || brand.data.logo ? (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img src={brand.data.favicon || brand.data.logo!} alt={name} className="max-h-full max-w-full object-contain" />
                  ) : <span className="font-bold text-brand">{name[0]}</span>}
                  <span className="absolute inset-0 grid place-items-center bg-brand/90 text-white opacity-0 transition-opacity group-hover:opacity-100 group-focus-visible:opacity-100">
                    <LuPanelLeftOpen size={18} />
                  </span>
                </button>
              )}
              {!collapsed && (
                <button type="button" aria-label="Collapse sidebar" title="Collapse sidebar" onClick={() => setCollapsed(true)}
                  className="hidden h-9 w-9 shrink-0 cursor-pointer place-items-center rounded-lg text-white/70 hover:bg-white/10 hover:text-white lg:grid">
                  <LuPanelLeftClose size={18} />
                </button>
              )}
              <button type="button" aria-label="Close menu" className="grid h-9 w-9 shrink-0 cursor-pointer place-items-center rounded-lg text-white/70 hover:bg-white/10 lg:hidden" onClick={() => setOpen(false)}>
                <LuX size={18} />
              </button>
            </div>
            <ScrollArea className="px-3 pt-1 pb-6">
              {NAV.map(([group, links]) => {
                const visible = links.filter(([, , , permission]) => can(permission));
                if (!visible.length) return null;
                return (
                  <div key={group} className="mt-5 first:mt-3">
                    <p className={`mb-2 px-3 text-[10px] font-semibold tracking-[0.14em] text-white/40 uppercase ${hidden}`}>{group}</p>
                    <div className="space-y-1">
                      {visible.map(([text, href, Icon]) => {
                        const active = pathname.startsWith(href);
                        return (
                          <Link key={href} href={href} title={text} aria-current={active ? "page" : undefined} onClick={() => setOpen(false)}
                            className={`${item} ${active ? "bg-white text-brand shadow-lg shadow-black/20" : idle} ${collapsed ? "lg:justify-center" : ""}`}>
                            <Icon className={`shrink-0 ${active ? "text-accent" : ""}`} size={18} /><span className={hidden}>{text}</span>
                            {href === "/admin/support" && msgUnread > 0 && <span className={`ml-auto grid h-5 min-w-5 place-items-center rounded-full bg-red-500 px-1.5 text-[11px] font-bold text-white ${hidden}`}>{msgUnread > 99 ? "99+" : msgUnread}</span>}
                            {active && <span className={`ml-auto h-1.5 w-1.5 rounded-full bg-highlight ${hidden}`} />}
                          </Link>
                        );
                      })}
                    </div>
                  </div>
                );
              })}
            </ScrollArea>
            <div className={`flex gap-2 border-t border-white/10 p-3 ${collapsed ? "lg:flex-col" : ""}`}>
              <a href={brand.data.storefrontUrl || "/"} target="_blank" rel="noopener noreferrer" title="View Storefront"
                className="flex flex-1 items-center justify-center gap-2 rounded-lg bg-white/10 px-2 py-2 text-[13px] font-medium text-white/85 hover:bg-white/20">
                <LuExternalLink size={16} /><span className={hidden}>View Storefront</span>
              </a>
              <button type="button" title="Logout" aria-label="Logout" className="grid h-9 w-10 cursor-pointer place-items-center self-center rounded-lg bg-white/10 text-white/85 hover:bg-red-500/80 hover:text-white"
                onClick={async () => (await api("/admin/auth/logout", { method: "POST" }), window.location.assign("/admin/login"))}>
                <LuLogOut size={16} />
              </button>
            </div>
          </aside>
          <div className="min-w-0 flex-1">
            <header className="sticky top-0 z-20 flex h-18 items-center gap-3 border-b border-slate-200/70 bg-white/85 px-4 backdrop-blur sm:px-6">
              <button aria-label="Open menu" className="btn !p-2 lg:!hidden" onClick={() => setOpen(true)}><LuMenu size={20} /></button>
              <div className="min-w-0 leading-tight">
                <p className="truncate text-sm font-semibold">{section?.text ?? name}</p>
                <p className="hidden truncate text-xs text-slate-500 sm:block">{name}{section && ` · ${section.group}`}</p>
              </div>
              <Link href="/admin/account" className="ml-auto flex items-center gap-3 rounded-full border border-slate-200 bg-white py-1 pr-1 pl-1 shadow-xs transition hover:border-slate-300 sm:pr-4">
                <span className="brand-panel grid h-9 w-9 place-items-center rounded-full text-xs font-bold text-white ring-2 ring-highlight/40">{initials}</span>
                <span className="hidden text-left leading-tight sm:block">
                  <span className="block text-sm font-semibold">{me.data.name}</span>
                  <span className="block text-xs text-slate-500">{me.data.roleName}</span>
                </span>
              </Link>
            </header>
            {can("support:view") && <MessageToasts storageKey="admin" label="Customer" fetcher={() => api("/admin/support/unread")} hrefFor={(id) => `/admin/support/${id}`} />}
            <main className="mx-auto max-w-[1440px] p-4 pb-28 sm:p-6 lg:p-8 lg:pb-8">{children}</main>
            <nav aria-label="Quick links" className="fixed inset-x-0 bottom-0 z-30 grid grid-cols-5 border-t border-slate-200 bg-white/95 pb-[env(safe-area-inset-bottom)] backdrop-blur lg:hidden">
              {QUICK.filter(([, , , permission]) => can(permission)).map(([text, href, Icon]) => {
                const active = pathname.startsWith(href);
                return (
                  <Link key={href} href={href} aria-current={active ? "page" : undefined} className={`flex flex-col items-center gap-0.5 py-2 text-[11px] font-semibold ${active ? "text-brand" : "text-slate-500"}`}>
                    <Icon size={21} />{text}
                  </Link>
                );
              })}
              <button type="button" onClick={() => setOpen(true)} className="flex cursor-pointer flex-col items-center gap-0.5 py-2 text-[11px] font-semibold text-slate-500"><LuMenu size={21} />More</button>
            </nav>
          </div>
        </div>
      </BrandContext.Provider>
    </MeContext.Provider>
  );
}
