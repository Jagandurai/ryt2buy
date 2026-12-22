"use client";
import { useState } from "react";
import { LuCircleAlert } from "react-icons/lu";
import { sapi } from "./api";

type Errs = Partial<Record<"name" | "phone" | "line1" | "pincode" | "city" | "state" | "country", string>>;

export function AddressForm({ initial, onSaved, onCancel }: { initial?: any; onSaved: (a: any) => void; onCancel?: () => void }) {
  const [f, setF] = useState({ name: "", phone: "", line1: "", line2: "", city: "", state: "", pincode: "", country: "India", ...initial });
  const [err, setErr] = useState("");
  const [errs, setErrs] = useState<Errs>({});
  const [busy, setBusy] = useState(false);
  const set = (k: string) => (e: React.ChangeEvent<HTMLInputElement>) => { setF({ ...f, [k]: e.target.value }); if ((errs as any)[k]) setErrs({ ...errs, [k]: undefined }); };
  const E = ({ k }: { k: keyof Errs }) => (errs[k] ? <em className="ac-err"><LuCircleAlert /> {errs[k]}</em> : null);

  async function save(e: React.FormEvent) {
    e.preventDefault();
    const n: Errs = {};
    if (f.name.trim().length < 2) n.name = "Enter the full name.";
    const digits = String(f.phone).replace(/\D/g, "");
    if (!(digits.length === 10 || (digits.length === 12 && digits.startsWith("91")))) n.phone = "Enter a valid 10-digit mobile number.";
    if (f.line1.trim().length < 3) n.line1 = "Enter your house number and street.";
    if (!/^\d{6}$/.test(String(f.pincode).trim())) n.pincode = "PIN code must be 6 digits.";
    if (!f.city.trim()) n.city = "Enter your city.";
    if (!f.state.trim()) n.state = "Enter your state.";
    if (!f.country.trim()) n.country = "Enter your country.";
    setErrs(n);
    if (Object.keys(n).length) return;
    setBusy(true); setErr("");
    const { _id, customer, createdAt, updatedAt, __v, ...body } = f as any;
    try { onSaved(await sapi(initial?._id ? `/account/addresses/${initial._id}` : "/account/addresses", { method: initial?._id ? "PATCH" : "POST", body })); }
    catch (e: any) { setErr(e.details?.fieldErrors ? Object.values(e.details.fieldErrors).flat().join(" ") : e.message); }
    setBusy(false);
  }
  const bad = (k: keyof Errs) => (errs[k] ? "bad" : "");
  return (
    <form onSubmit={save} noValidate className="ac-card ac-aform">
      <div className="ac-ch"><h2>{initial?._id ? "Edit address" : "Add a new address"}</h2></div>
      {err && <div className="sf-err">{err}</div>}
      <div className="ac-g2">
        <label className="ac-f">Full name<input data-req className={bad("name")} value={f.name} onChange={set("name")} autoComplete="name" /><E k="name" /></label>
        <label className="ac-f">Mobile number<input data-req className={bad("phone")} inputMode="tel" value={f.phone} onChange={set("phone")} autoComplete="tel" placeholder="10-digit number" /><E k="phone" /></label>
      </div>
      <label className="ac-f">Address (house no., street)<input data-req className={bad("line1")} value={f.line1} onChange={set("line1")} autoComplete="address-line1" /><E k="line1" /></label>
      <label className="ac-f">Area / landmark (optional)<input value={f.line2} onChange={set("line2")} autoComplete="address-line2" /></label>
      <div className="ac-g2">
        <label className="ac-f">PIN code<input data-req className={bad("pincode")} inputMode="numeric" maxLength={6} value={f.pincode} onChange={set("pincode")} autoComplete="postal-code" /><E k="pincode" /></label>
        <label className="ac-f">City<input data-req className={bad("city")} value={f.city} onChange={set("city")} autoComplete="address-level2" /><E k="city" /></label>
        <label className="ac-f">State<input data-req className={bad("state")} value={f.state} onChange={set("state")} autoComplete="address-level1" /><E k="state" /></label>
        <label className="ac-f">Country<input data-req className={bad("country")} value={f.country} onChange={set("country")} /><E k="country" /></label>
      </div>
      <div className="ac-row"><button className="ac-btn" disabled={busy}>{busy ? "Saving…" : "Save address"}</button>{onCancel && <button type="button" className="ac-btn ghost" onClick={onCancel}>Cancel</button>}</div>
    </form>
  );
}
