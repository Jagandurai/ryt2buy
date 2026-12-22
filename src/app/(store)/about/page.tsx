"use client";
import Link from "next/link";
import { useState } from "react";
import { LuArrowRight, LuBadgeCheck, LuChevronDown, LuGem, LuGift, LuHandHeart, LuHeadset, LuPackageCheck, LuSearch, LuShieldCheck, LuShoppingBag, LuTruck, LuSparkles } from "react-icons/lu";
import { useSapi } from "@/components/store/api";
import { EmptyState } from "@/components/store/product-card";
import { useStore } from "@/components/store/provider";

const STEPS: [React.ReactNode, string, string][] = [
  [<LuSearch key="a" />, "Discover", "Browse categories and find something you love."],
  [<LuShoppingBag key="b" />, "Order", "Add to cart and check out securely in a minute."],
  [<LuPackageCheck key="c" />, "We pack with care", "Every item is checked and packed ready to give."],
  [<LuTruck key="d" />, "Delivered", "Sent to your doorstep, with support if you need it."],
];
const VALUES: [React.ReactNode, string, string][] = [
  [<LuGem key="a" />, "Quality first", "We choose products we would happily buy ourselves."],
  [<LuHandHeart key="b" />, "Honest pricing", "Clear prices and real discounts, no surprises."],
  [<LuSparkles key="c" />, "Made to delight", "Thoughtful finds and gift-ready packaging."],
  [<LuHeadset key="d" />, "People who care", "Friendly help before and after you order."],
];
const FAQ: [string, string][] = [
  ["How long does delivery take?", "Delivery time depends on your location. You will see the estimate on each product page and your order is tracked until it reaches you."],
  ["What payment options are available?", "You can pay securely with UPI and cards. Cash on delivery is available on eligible products and pin codes."],
  ["Can I return a product?", "Yes, eligible products can be returned within the return window shown on the product page. Read our returns policy for the full details."],
  ["How can I contact you?", "Use the Contact page and our support team will get back to you as soon as possible."],
];

/** Hero, steps, values and FAQ are fixed layout; the story text is rich text edited in Admin -> Store Settings -> Website -> About Us. */
export default function About() {
  const { settings } = useStore();
  const { data, error } = useSapi("/pages/about");
  const cats = useSapi("/categories");
  const [open, setOpen] = useState<number | null>(null);
  const name = settings?.businessName || "Ryt2Buy";
  const catList: any[] = (Array.isArray(cats.data) ? cats.data : []).slice(0, 8);
  return (
    <div className="ab">
      <section className="ab-hero">
        <span className="ab-orb o1" /><span className="ab-orb o2" />
        <div className="ab-hero-t">
          <span className="ab-eye">About us</span>
          <h1>Shop right. <em>Buy smart.</em></h1>
          <p>{name} brings you carefully chosen products at honest prices, packed with care and delivered to your door.</p>
          <div className="ab-cta"><Link href="/products" className="ab-btn">Start shopping <LuArrowRight /></Link><Link href="/contact" className="ab-btn ghost">Contact us</Link></div>
        </div>
      </section>

      <section className="ab-pillars" aria-label="Why shop with us">
        {([[<LuBadgeCheck key="a" />, "100% genuine", "Quality checked before dispatch"], [<LuGift key="b" />, "Gift-ready", "Neat, careful packaging"], [<LuTruck key="c" />, "Reliable delivery", "Right to your doorstep"], [<LuShieldCheck key="d" />, "Secure payments", "UPI, cards & COD"]] as const).map(([ic, t, s]) => (
          <div key={t}><span>{ic}</span><b>{t}</b><small>{s}</small></div>
        ))}
      </section>

      <section className="ab-story">
        {error ? <EmptyState icon="📄" title="Page unavailable" text={error} /> : !data ? <div className="sf-sk" style={{ height: 260, borderRadius: 24 }} /> : (
          data.content ? <div className="ab-prose" dangerouslySetInnerHTML={{ __html: data.content }} /> : <p className="sf-mu">This page has not been written yet.</p>
        )}
      </section>

      <section className="ab-sec">
        <div className="ab-h"><span>How it works</span><h2>From browsing to your doorstep</h2></div>
        <ol className="ab-steps">{STEPS.map(([ic, t, s], i) => <li key={t}><i>{i + 1}</i><span>{ic}</span><b>{t}</b><small>{s}</small></li>)}</ol>
      </section>

      <section className="ab-sec">
        <div className="ab-h"><span>What we stand for</span><h2>Our values</h2></div>
        <div className="ab-vals">{VALUES.map(([ic, t, s]) => <div key={t}><span>{ic}</span><b>{t}</b><small>{s}</small></div>)}</div>
      </section>

      {catList.length > 0 && (
        <section className="ab-sec">
          <div className="ab-h"><span>Explore</span><h2>What you will find here</h2></div>
          <div className="ab-cats">{catList.map((c) => <Link key={c._id} href={`/products?category=${c.slug}`}>{c.name}<LuArrowRight /></Link>)}</div>
        </section>
      )}

      <section className="ab-sec">
        <div className="ab-h"><span>Good to know</span><h2>Frequently asked questions</h2></div>
        <div className="ab-faq">{FAQ.map(([q, a], i) => (
          <div key={q} className={`ab-q ${open === i ? "open" : ""}`}
            onPointerEnter={(e) => e.pointerType === "mouse" && setOpen(i)} onPointerLeave={(e) => e.pointerType === "mouse" && setOpen((v) => (v === i ? null : v))}>
            <button type="button" id={`faq-q${i}`} aria-expanded={open === i} aria-controls={`faq-a${i}`} onClick={() => setOpen(open === i ? null : i)}>{q}<LuChevronDown /></button>
            <div className="a" id={`faq-a${i}`} role="region" aria-labelledby={`faq-q${i}`}><p>{a}</p></div>
          </div>
        ))}</div>
      </section>

      <section className="ab-end">
        <LuHeadset />
        <div><h2>Questions? We are happy to help.</h2><p>Our support team is a message away.</p></div>
        <Link href="/contact" className="ab-btn">Get in touch <LuArrowRight /></Link>
      </section>
    </div>
  );
}
