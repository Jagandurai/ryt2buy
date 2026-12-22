"use client";
import Link from "next/link";
import { useParams } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { LuArrowLeft, LuSend } from "react-icons/lu";
import { nice, sapi, useSapi } from "@/components/store/api";
import { useStore } from "@/components/store/provider";

const time = (v: string) => new Date(v).toLocaleString("en-IN", { day: "numeric", month: "short", hour: "numeric", minute: "2-digit" });

export default function Conversation() {
  const { id } = useParams<{ id: string }>();
  const { toast } = useStore();
  const { data: t, reload } = useSapi(`/support/tickets/${id}`);
  const [text, setText] = useState("");
  const [err, setErr] = useState("");
  const [busy, setBusy] = useState(false);
  const end = useRef<HTMLDivElement>(null);
  useEffect(() => { end.current?.scrollIntoView({ block: "end" }); }, [t?.messages?.length]);
  useEffect(() => { const i = setInterval(() => !document.hidden && reload(), 3000); return () => clearInterval(i); }, [reload]);

  async function send(e: React.FormEvent) {
    e.preventDefault();
    const m = text.trim();
    if (m.length < 2) return setErr("Please type your message.");
    setBusy(true); setErr("");
    try { await sapi(`/support/tickets/${id}/reply`, { method: "POST", body: { message: m } }); setText(""); reload(); }
    catch (x: any) { toast(x.message, true); }
    setBusy(false);
  }

  if (!t) return <div className="ac-pg"><div className="sf-sk" style={{ height: 300, borderRadius: 24 }} /></div>;
  return (
    <div className="ac-pg">
      <Link href="/account/messages" className="ms-back"><LuArrowLeft /> All messages</Link>
      <div className="ac-title"><div><h1>{t.subject}</h1><p>{t.number} · <i className={`st ${t.status}`}>{nice(t.status)}</i></p></div></div>
      <div className="ms-thread">
        {t.messages.map((m: any) => (
          <div key={m._id} className={`ms-b ${m.from}`}>
            <small>{m.from === "admin" ? `${m.authorName || "Support"} · Support team` : "You"} · {time(m.createdAt)}</small>
            <p>{m.body}</p>
            {m.attachments?.map((a: any) => /* eslint-disable-next-line @next/next/no-img-element */ <a key={a._id} href={a.url} target="_blank" rel="noreferrer"><img src={a.thumbnailUrl || a.url} alt="Attachment" /></a>)}
          </div>
        ))}
        <div ref={end} />
      </div>
      <form className="ms-form" onSubmit={send} noValidate>
        <textarea rows={3} value={text} onChange={(e) => { setText(e.target.value); setErr(""); }} placeholder="Write a reply…" maxLength={4000} aria-invalid={!!err} />
        {err && <small className="bad">{err}</small>}
        <button className="ac-btn" disabled={busy}><LuSend /> {busy ? "Sending…" : "Send"}</button>
      </form>
    </div>
  );
}
