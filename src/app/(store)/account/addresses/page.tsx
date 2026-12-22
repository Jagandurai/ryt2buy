"use client";
import { useState } from "react";
import { LuBriefcase, LuHouse, LuMapPin, LuPencil, LuPhone, LuPlus, LuStar, LuTrash2 } from "react-icons/lu";
import { AddressForm } from "@/components/store/address-form";
import { sapi, useSapi } from "@/components/store/api";
import { EmptyState } from "@/components/store/product-card";
import { useStore } from "@/components/store/provider";

export default function Addresses() {
  const { toast } = useStore();
  const { data, reload } = useSapi("/account/addresses");
  const [edit, setEdit] = useState<any>(null);
  const [del, setDel] = useState<any>(null);
  const act = async (fn: () => Promise<unknown>) => { try { await fn(); reload(); } catch (e: any) { toast(e.message, true); } };
  return (
    <div className="ac-pg">
      <div className="ac-title">
        <div><h1>My addresses</h1><p>Saved places for faster checkout</p></div>
        <button className="ac-btn" onClick={() => setEdit({})}><LuPlus /> Add address</button>
      </div>
      {edit && <AddressForm initial={edit._id ? edit : undefined} onCancel={() => setEdit(null)} onSaved={() => (setEdit(null), reload(), toast("Address saved"))} />}
      {!data ? <div className="sf-sk" style={{ height: 140, borderRadius: 24 }} /> : !data.length && !edit ? <EmptyState icon="📍" title="No saved addresses" text="Add one to speed up checkout." /> : (
        <div className="ac-addr">
          {data.map((a: any, i: number) => (
            <article key={a._id} className={`ac-ad ${a.isDefault ? "def" : ""}`}>
              <div className="h"><span className="ic">{i % 2 ? <LuBriefcase /> : <LuHouse />}</span><b>{a.name}</b>{a.isDefault && <em><LuStar /> Default</em>}</div>
              <p><LuMapPin />{[a.line1, a.line2, a.city, a.state].filter(Boolean).join(", ")} – {a.pincode}</p>
              <p><LuPhone />{a.phone}</p>
              <div className="f">
                <button onClick={() => setEdit(a)}><LuPencil /> Edit</button>
                {!a.isDefault && <button onClick={() => act(() => sapi(`/account/addresses/${a._id}/default`, { method: "PATCH" }))}><LuStar /> Make default</button>}
                <button className="rm" onClick={() => setDel(a)}><LuTrash2 /> Delete</button>
              </div>
            </article>
          ))}
        </div>
      )}
      {del && (
        <div className="ac-modal" role="dialog" aria-modal="true" aria-label="Delete address" onClick={() => setDel(null)}>
          <div className="box" onClick={(e) => e.stopPropagation()}>
            <h2>Delete this address?</h2><p>{del.name} · {[del.line1, del.city].filter(Boolean).join(", ")}</p>
            <div className="row"><button className="ac-btn ghost" onClick={() => setDel(null)}>Keep it</button><button className="ac-btn danger-fill" onClick={() => act(async () => { await sapi(`/account/addresses/${del._id}`, { method: "DELETE" }); setDel(null); toast("Address deleted"); })}>Delete</button></div>
          </div>
        </div>
      )}
    </div>
  );
}
