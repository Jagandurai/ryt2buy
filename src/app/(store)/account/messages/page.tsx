"use client";
import Link from "next/link";
import { LuMessageSquare, LuPlus } from "react-icons/lu";
import { nice, useSapi, when } from "@/components/store/api";
import { EmptyState } from "@/components/store/product-card";

export default function Messages() {
  const { data } = useSapi("/support/tickets?limit=50&sort=updatedAt:desc");
  const unread = useSapi("/support/unread");
  const fresh = new Set((unread.data?.items ?? []).map((i: any) => i.id));
  const items = data?.items ?? [];
  return (
    <div className="ac-pg">
      <div className="ac-title">
        <div><h1>Messages</h1><p>Your conversations with our support team</p></div>
        <Link href="/contact" className="ac-btn"><LuPlus /> New message</Link>
      </div>
      {!data ? <div className="sf-sk" style={{ height: 140, borderRadius: 24 }} /> : !items.length ? (
        <EmptyState icon="💬" title="No messages yet" text="Send us a message and replies will appear here." href="/contact" cta="Contact us" />
      ) : (
        <div className="ms-list">
          {items.map((t: any) => (
            <Link key={t._id} href={`/account/messages/${t._id}`} className={fresh.has(t._id) ? "new" : ""}>
              <span className="ic"><LuMessageSquare /></span>
              <span className="tx"><b>{t.subject}</b><small>{t.number} · {when(t.updatedAt || t.createdAt)}</small></span>
              {fresh.has(t._id) && <em className="dot">New reply</em>}
              <i className={`st ${t.status}`}>{nice(t.status)}</i>
            </Link>
          ))}
        </div>
      )}
    </div>
  );
}
