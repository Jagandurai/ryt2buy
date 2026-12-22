"use client";
import Link from "next/link";
import { useParams } from "next/navigation";
import { LuArrowRight, LuBan, LuFileText, LuHeadset, LuLock, LuReceipt, LuRotateCcw, LuScale, LuTruck } from "react-icons/lu";
import { useSapi } from "@/components/store/api";
import { EmptyState } from "@/components/store/product-card";

const POLICIES: Record<string, { title: string; nav: string; sub: string; icon: React.ReactNode }> = {
  shipping: { title: "Shipping policy", nav: "Shipping", sub: "How and when your order reaches you.", icon: <LuTruck /> },
  returns: { title: "Return policy", nav: "Returns", sub: "Easy, fair returns when something is not right.", icon: <LuRotateCcw /> },
  refund: { title: "Refund policy", nav: "Refunds", sub: "How refunds are processed.", icon: <LuReceipt /> },
  cancellation: { title: "Cancellation policy", nav: "Cancellations", sub: "Changing your mind before dispatch.", icon: <LuBan /> },
  privacy: { title: "Privacy policy", nav: "Privacy", sub: "How we handle and protect your information.", icon: <LuLock /> },
  terms: { title: "Terms & conditions", nav: "Terms", sub: "The ground rules for using our store.", icon: <LuScale /> },
};

export default function Policy() {
  const { slug } = useParams<{ slug: string }>();
  const meta = POLICIES[slug] ?? { title: "Information", nav: "Information", sub: "", icon: <LuFileText /> };
  const { data, error } = useSapi(`/policies/${slug}`);
  return (
    <div className="pl">
      <section className="pl-hero">
        <span className="pl-orb o1" /><span className="pl-orb o2" />
        <span className="pl-ic">{meta.icon}</span>
        <h1>{meta.title}</h1>
        {meta.sub && <p>{meta.sub}</p>}
      </section>

      <div className="pl-g">
        <aside className="pl-nav" aria-label="Policies">
          <small>Policies</small>
          {Object.entries(POLICIES).map(([k, v]) => (
            <Link key={k} href={`/page/${k}`} className={k === slug ? "on" : ""} aria-current={k === slug ? "page" : undefined}><span>{v.icon}</span>{v.nav}<LuArrowRight /></Link>
          ))}
        </aside>

        <article className="pl-card">
          {error ? <EmptyState icon="📄" title="Page unavailable" text={error} /> : !data ? <div className="sf-sk" style={{ height: 260, borderRadius: 20 }} /> : (
            data.content ? <div className="pl-prose" dangerouslySetInnerHTML={{ __html: data.content }} /> : <p className="sf-mu">This policy has not been written yet.</p>
          )}
        </article>
      </div>

      <section className="pl-help">
        <LuHeadset />
        <div><h2>Still have a question?</h2><p>Our support team is happy to help.</p></div>
        <Link href="/contact" className="pl-btn">Contact us <LuArrowRight /></Link>
      </section>
    </div>
  );
}
