"use client";
import Link from "next/link";
import { useParams } from "next/navigation";
import { useEffect, useState } from "react";
import { LuArrowLeft, LuArrowRight, LuCalendar, LuClock, LuLink2, LuMessageCircle, LuUser } from "react-icons/lu";
import { imgOf, useSapi, when } from "@/components/store/api";
import { EmptyState, ProductCard } from "@/components/store/product-card";
import { useStore } from "@/components/store/provider";

const readMins = (html: string) => Math.max(1, Math.round(String(html || "").replace(/<[^>]+>/g, " ").split(/\s+/).filter(Boolean).length / 200));

export default function Post() {
  const { slug } = useParams<{ slug: string }>();
  const { toast } = useStore();
  const { data: b, error } = useSapi(`/blogs/${slug}`);
  const more = useSapi("/blogs?limit=4&sort=publishedAt:desc");
  const [progress, setProgress] = useState(0);
  useEffect(() => {
    const on = () => {
      const h = document.documentElement;
      setProgress(Math.min(100, Math.max(0, (h.scrollTop / Math.max(1, h.scrollHeight - h.clientHeight)) * 100)));
    };
    window.addEventListener("scroll", on, { passive: true });
    return () => window.removeEventListener("scroll", on);
  }, []);

  if (error) return <EmptyState icon="📝" title="Article not found" text={error} href="/blog" cta="All articles" />;
  if (!b) return <div className="sf-sk" style={{ height: 360 }} />;
  const others = (more.data?.items ?? []).filter((x: any) => x.slug !== slug).slice(0, 3);
  const url = typeof window !== "undefined" ? window.location.href : "";
  const copy = async () => { try { await navigator.clipboard.writeText(url); toast("Link copied"); } catch { toast("Could not copy the link", true); } };

  return (
    <article className="bp">
      <div className="bp-bar" style={{ width: `${progress}%` }} aria-hidden="true" />
      <nav className="sf-crumb"><Link href="/">Home</Link>›<Link href="/blog">Blog</Link>›<span>{b.title}</span></nav>

      <header className="bp-head">
        <span className="bp-tag">Article</span>
        <h1>{b.title}</h1>
        {b.shortDescription && <p className="bp-lead">{b.shortDescription}</p>}
        <div className="bp-meta">
          <span><LuCalendar />{when(b.publishedAt)}</span>
          {b.author && <span><LuUser />{b.author}</span>}
          <span><LuClock />{readMins(b.content)} min read</span>
        </div>
        <div className="bp-share" role="group" aria-label="Share this article">
          <small>Share</small>
          <a href={`https://wa.me/?text=${encodeURIComponent(`${b.title} ${url}`)}`} target="_blank" rel="noopener noreferrer" aria-label="Share on WhatsApp"><LuMessageCircle /> WhatsApp</a>
          <button type="button" onClick={copy} aria-label="Copy link"><LuLink2 /> Copy link</button>
        </div>
      </header>

      {b.cover && /* eslint-disable-next-line @next/next/no-img-element */ <img className="bp-cover" src={imgOf(b.cover)} alt="" />}

      {String(b.content || "").replace(/<[^>]+>/g, "").trim() && <div className="bp-body">
        <div className="bp-prose sf-prose" dangerouslySetInnerHTML={{ __html: b.content }} />
      </div>}

      <div className="bp-end">
        <div className="bp-author">
          <span className="av">{String(b.author || "R").charAt(0).toUpperCase()}</span>
          <div><small>Written by</small><b>{b.author || "Our team"}</b></div>
        </div>
        <Link href="/blog" className="bp-back"><LuArrowLeft /> All articles</Link>
      </div>

      {b.relatedProducts?.length > 0 && (
        <section className="sf-sec"><div className="sf-sh"><h2>Products in this article</h2></div><div className="sf-grid c3">{b.relatedProducts.map((p: any) => <ProductCard key={p._id} p={p} />)}</div></section>
      )}

      {others.length > 0 && (
        <section className="bp-more">
          <h2>Keep reading</h2>
          <div>
            {others.map((o: any) => (
              <Link key={o._id} href={`/blog/${o.slug}`}>
                <span className="im">{/* eslint-disable-next-line @next/next/no-img-element */}{o.cover ? <img src={imgOf(o.cover)} alt="" loading="lazy" /> : <i>{o.title.charAt(0)}</i>}</span>
                <b>{o.title}</b><small>{when(o.publishedAt)}</small>
                <em>Read <LuArrowRight /></em>
              </Link>
            ))}
          </div>
        </section>
      )}
    </article>
  );
}
