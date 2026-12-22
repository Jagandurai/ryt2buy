"use client";
import { useSapi } from "./api";
import { EmptyState } from "./product-card";

export function ContentPage({ path, title, children }: { path: string; title: string; children?: React.ReactNode }) {
  const { data, error } = useSapi(path);
  return (
    <div style={{ maxWidth: 1000, margin: "0 auto" }}>
      <div className="sf-banner"><h1>{title}</h1></div>
      {error ? <EmptyState icon="📄" title="Page unavailable" text={error} /> : !data ? <div className="sf-sk" style={{ height: 200 }} /> : (
        <div className="sf-box sf-prose">
          {data.content ? <div dangerouslySetInnerHTML={{ __html: data.content }} /> : <p className="sf-mu">This page has not been written yet.</p>}
        </div>
      )}
      {children}
    </div>
  );
}
