"use client";
import Link from "next/link";
import { useState } from "react";
import { LuArrowRight, LuCalendar, LuChevronLeft, LuChevronRight, LuUser } from "react-icons/lu";
import { imgOf, useSapi, when } from "@/components/store/api";
import { EmptyState } from "@/components/store/product-card";

const Meta = ({ b }: { b: any }) => (
  <div className="bl-meta"><span><LuCalendar />{when(b.publishedAt)}</span>{b.author && <span><LuUser />{b.author}</span>}</div>
);

export default function Blog() {
  const [page, setPage] = useState(1);
  const { data, error } = useSapi(`/blogs?limit=9&page=${page}&sort=publishedAt:desc`);
  const items: any[] = data?.items ?? [];
  const lead = undefined as any; // every post is shown in the same two-column grid
  const rest = items;
  return (
    <div className="bl">
      <section className="bl-hero">
        <span className="bl-orb o1" /><span className="bl-orb o2" />
        <span className="bl-eye">Our blog</span>
        <h1>Tips, trends <em>&amp; stories</em></h1>
        <p>Ideas, gift guides and shopping advice from our team.</p>
      </section>

      {error ? <div className="sf-err">{error}</div> : !data ? <div className="sf-sk" style={{ height: 320, borderRadius: 28 }} /> : !items.length ? <EmptyState icon="📝" title="No posts yet" text="Check back soon." /> : (
        <>
          {lead && (
            <Link href={`/blog/${lead.slug}`} className="bl-lead">
              <div className="img">{/* eslint-disable-next-line @next/next/no-img-element */}{lead.cover ? <img src={imgOf(lead.cover)} alt="" /> : <span className="ph">{lead.title.charAt(0)}</span>}<em>Latest</em></div>
              <div className="tx">
                <Meta b={lead} />
                <h2>{lead.title}</h2>
                {lead.shortDescription && <p>{lead.shortDescription}</p>}
                <span className="more">Read article <LuArrowRight /></span>
              </div>
            </Link>
          )}
          <div className="bl-grid">
            {rest.filter(Boolean).map((b: any) => (
              <Link key={b._id} href={`/blog/${b.slug}`} className="bl-card">
                <div className="img">{/* eslint-disable-next-line @next/next/no-img-element */}{b.cover ? <img src={imgOf(b.cover)} alt="" loading="lazy" /> : <span className="ph">{b.title.charAt(0)}</span>}</div>
                <div className="tx">
                  <Meta b={b} />
                  <h3>{b.title}</h3>
                  {b.shortDescription && <p>{b.shortDescription}</p>}
                  <span className="more">Read more <LuArrowRight /></span>
                </div>
              </Link>
            ))}
          </div>
          {data.pagination.pages > 1 && (
            <div className="bl-pg">
              <button disabled={page <= 1} onClick={() => { setPage(page - 1); window.scrollTo({ top: 0, behavior: "smooth" }); }} aria-label="Previous page"><LuChevronLeft /> Previous</button>
              <span>Page {page} of {data.pagination.pages}</span>
              <button disabled={page >= data.pagination.pages} onClick={() => { setPage(page + 1); window.scrollTo({ top: 0, behavior: "smooth" }); }} aria-label="Next page">Next <LuChevronRight /></button>
            </div>
          )}
        </>
      )}
    </div>
  );
}
