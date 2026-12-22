import Link from "next/link";

export default function NotFound() {
  return (
    <div className="sf-empty" style={{ marginTop: 20 }}>
      <div className="em">🧭</div><h3>We couldn’t find that page</h3><p>It may have moved or no longer exists.</p>
      <div style={{ display: "flex", gap: 10, justifyContent: "center" }}><Link href="/" className="sf-btn">Go home</Link><Link href="/products" className="sf-btn ghost">Shop products</Link></div>
    </div>
  );
}
