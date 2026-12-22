"use client";
import { AccountShell } from "@/components/store/account-shell";
import { EmptyState, ProductCard } from "@/components/store/product-card";
import { useStore } from "@/components/store/provider";

export default function Wishlist() {
  const { wishlist } = useStore();
  const items = wishlist.filter((p) => p.status === "active");
  return (
    <AccountShell>
      <div className="ac-pg">
        <div className="ac-title"><div><h1>My wishlist</h1><p>{items.length} saved item{items.length === 1 ? "" : "s"}</p></div></div>
        {items.length ? <div className="sf-grid ac-wl">{items.map((p) => <ProductCard key={p._id} p={p} />)}</div>
          : <EmptyState icon="💜" title="Nothing saved yet" text="Tap the heart on any product to keep it here." href="/products" cta="Discover products" />}
      </div>
    </AccountShell>
  );
}
