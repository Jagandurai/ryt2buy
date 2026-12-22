"use client";
import { useState } from "react";
import { LuArrowDown, LuArrowUp, LuCircleAlert, LuCircleCheck, LuActivity, LuBell, LuFileText, LuGlobe, LuMail, LuPlus, LuReceipt, LuSearch, LuSettings, LuStore, LuToggleRight, LuTrash2, LuTruck, LuWallet, LuWrench } from "react-icons/lu";
import { PageHero } from "@/components/admin/page-hero";
import { api, formatDate, label, toMajor, toMinor, useApi } from "@/components/admin/api";
import { type Field, FieldInput, fromForm, RichText, toForm, useForm } from "@/components/admin/form";
import { useQuery } from "@/components/admin/list";
import { useBranding, useMe } from "@/components/admin/shell";
import { ErrorNote, Skeleton, useUi, useUnsavedWarning } from "@/components/admin/ui";
import { POLICY_SLUGS } from "@/shared/constants";

const TABS = ["General", "Payments", "Shipping", "Tax & Invoice", "Notifications", "Policies", "Website", "SEO", "Maintenance", "Alerts", "Features", "System"];
const KEYS = ["general", "payments", "shipping", "tax", "notifications", "policies", "website", "seo", "maintenance", "alerts", "features", "system"];
const SECTIONS = [
  { icon: LuStore, note: "Name, brand colours, logo and contact details" },
  { icon: LuWallet, note: "Online payments, Cash on Delivery and wallet" },
  { icon: LuTruck, note: "Charges, delivery estimates and serviceable areas" },
  { icon: LuReceipt, note: "GST and invoice numbering" },
  { icon: LuMail, note: "Wording of the emails customers receive" },
  { icon: LuFileText, note: "Privacy, terms, returns and other pages" },
  { icon: LuGlobe, note: "Homepage sections, footer and social links" },
  { icon: LuSearch, note: "How the store appears in search results" },
  { icon: LuWrench, note: "Pause the store while you work on it" },
  { icon: LuBell, note: "Which alerts you receive, and where" },
  { icon: LuToggleRight, note: "Switch customer features on or off" },
  { icon: LuActivity, note: "Health of connected services and background tasks" },
];

const EMAILS = ["order_placed", "payment_success", "payment_failed", "order_accepted", "order_shipped", "order_delivered", "order_cancelled", "return_approved", "return_rejected", "refund_completed", "support_reply", "order_unavailable"];

const ALERT_TYPES = ["new_order", "cod_order", "payment_success", "reconciliation_failed", "return_requested", "refund_attention", "low_stock", "out_of_stock", "review_submitted", "ticket_created", "ticket_reply", "job_failed", "suspicious_login"];

const FIELDS: Record<string, Field[]> = {
  features: ["coupons", "reviews", "wishlist", "blog", "support", "returns"].map((name) => ({ name, label: `Customers can use ${name}`, type: "checkbox" as const })),
  general: [
    { name: "businessName", label: "Business name" },
    { name: "primaryColor", label: "Primary colour", help: "Hex code, for example #1a2b3c. Used for the sidebar and buttons." },
    { name: "accentColor", label: "Accent colour", help: "Hex code. Used for highlights and links." },
    { name: "supportEmail", label: "Support email", type: "email" },
    { name: "phone", label: "Phone number" },
    { name: "currency", label: "Currency code", help: "Three letters, for example INR." },
    { name: "timeZone", label: "Time zone", help: "For example Asia/Kolkata." },
    { name: "address", label: "Business address", type: "textarea" },
    { name: "logo", label: "Logo", type: "image", profile: "logo" },
    { name: "favicon", label: "Favicon", type: "image", profile: "favicon" },
  ],
  payments: [
    { name: "onlineEnabled", label: "Accept online payments", type: "checkbox" },
    { name: "codEnabled", label: "Enable Cash on Delivery", type: "checkbox", help: "Each product must also allow COD." },
    { name: "codCharge", label: "COD handling charge", type: "money" },
    { name: "reservationMinutes", label: "Hold stock for unpaid orders (minutes)", type: "number" },
    { name: "codMin", label: "COD minimum order", type: "money", help: "0 means no minimum." },
    { name: "codMax", label: "COD maximum order", type: "money", help: "0 means no maximum." },
    { name: "codPincodes", label: "COD PIN codes", type: "lines", help: "One per line. Empty means all serviceable codes." },
    { name: "walletComplianceConfirmed", label: "Client approval and regulatory and payment-provider compliance for the wallet are confirmed", type: "checkbox" },
    { name: "walletEnabled", label: "Enable customer wallet", type: "checkbox", help: "Turning this off keeps balances and lets customers spend them." },
    { name: "walletTopupEnabled", label: "Enable wallet top-up", type: "checkbox" },
    { name: "walletTopupMin", label: "Minimum top-up", type: "money" },
    { name: "walletTopupMax", label: "Maximum top-up", type: "money" },
    { name: "autoRefundOutOfStock", label: "Refund automatically when a paid order is out of stock", type: "checkbox", help: "Off: an administrator approves each refund." },
    { name: "notifyCustomerOnRefund", label: "Email customers when a refund completes", type: "checkbox" },
  ],
  shipping: [
    { name: "charge", label: "Shipping charge", type: "money" },
    { name: "freeThreshold", label: "Free shipping from", type: "money", help: "0 means never free." },
    { name: "estimateMinDays", label: "Delivery estimate: minimum days", type: "number" },
    { name: "estimateMaxDays", label: "Delivery estimate: maximum days", type: "number" },
    { name: "pincodes", label: "Serviceable PIN codes", type: "lines", help: "One per line. Empty means you deliver everywhere." },
  ],
  tax: [
    { name: "pricesIncludeTax", label: "Product prices include GST", type: "checkbox" },
    { name: "gstin", label: "GSTIN" },
    { name: "invoicePrefix", label: "Invoice prefix" },
    { name: "invoiceStart", label: "Invoice numbering starts at", type: "number" },
    { name: "businessInfo", label: "Business information on invoices", type: "textarea" },
  ],
  website: [
    { name: "storefrontUrl", label: "Storefront address", help: "Used by the View Storefront link.", wide: true },
    { name: "about", label: "About Us", type: "richtext" },
    { name: "footer", label: "Footer text", type: "textarea" },
    { name: "contact", label: "Contact information", type: "textarea" },
  ],
  seo: [
    { name: "title", label: "Website title" },
    { name: "analyticsId", label: "Google Analytics ID" },
    { name: "description", label: "Meta description", type: "textarea" },
    { name: "ogImage", label: "Social sharing image", type: "image", profile: "social" },
    { name: "sitemapEnabled", label: "Publish an XML sitemap", type: "checkbox" },
  ],
  maintenance: [
    { name: "enabled", label: "Maintenance mode", type: "checkbox" },
    { name: "storeOpen", label: "Store is accepting orders", type: "checkbox" },
    { name: "message", label: "Maintenance message", type: "textarea" },
  ],
};

const GROUPS: Record<string, { title: string; note?: string; names: string[] }[]> = {
  general: [
    { title: "Business details", note: "Shown on invoices and in customer emails.", names: ["businessName", "supportEmail", "phone", "currency", "timeZone", "address"] },
    { title: "Brand", note: "Colours and images used across the admin and storefront.", names: ["primaryColor", "accentColor", "logo", "favicon"] },
  ],
  payments: [
    { title: "Online payments", names: ["onlineEnabled", "reservationMinutes"] },
    { title: "Cash on Delivery", names: ["codEnabled", "codCharge", "codMin", "codMax", "codPincodes"] },
    { title: "Customer wallet", note: "Requires client approval and provider compliance.", names: ["walletComplianceConfirmed", "walletEnabled", "walletTopupEnabled", "walletTopupMin", "walletTopupMax"] },
    { title: "Refunds", names: ["autoRefundOutOfStock", "notifyCustomerOnRefund"] },
  ],
  shipping: [
    { title: "Charges", names: ["charge", "freeThreshold"] },
    { title: "Delivery", names: ["estimateMinDays", "estimateMaxDays", "pincodes"] },
  ],
  tax: [
    { title: "GST", names: ["pricesIncludeTax", "gstin"] },
    { title: "Invoices", names: ["invoicePrefix", "invoiceStart", "businessInfo"] },
  ],
  website: [{ title: "Content", names: ["storefrontUrl", "about", "footer", "contact"] }],
  seo: [
    { title: "Search results", names: ["title", "description", "analyticsId", "sitemapEnabled"] },
    { title: "Social sharing", names: ["ogImage"] },
  ],
  maintenance: [{ title: "Store status", names: ["enabled", "storeOpen", "message"] }],
  features: [{ title: "Customer features", note: "Turn off anything you do not want customers to see.", names: ["coupons", "reviews", "wishlist", "blog", "support", "returns"] }],
};

function Toggle({ checked, onChange, title, help }: { checked: boolean; onChange: (v: boolean) => void; title: string; help?: string }) {
  return (
    <div className="flex items-start justify-between gap-4 rounded-xl border border-slate-200 bg-slate-50/60 px-4 py-3">
      <div className="min-w-0 text-sm">
        <p className="font-medium text-slate-800">{title}</p>
        {help && <p className="mt-0.5 text-xs text-slate-500">{help}</p>}
      </div>
      <button type="button" role="switch" aria-checked={checked} aria-label={title} onClick={() => onChange(!checked)}
        className={`relative mt-0.5 h-6 w-11 shrink-0 cursor-pointer rounded-full transition ${checked ? "bg-accent" : "bg-slate-300"}`}>
        <span className={`absolute top-0.5 left-0.5 h-5 w-5 rounded-full bg-white shadow transition-transform ${checked ? "translate-x-5" : ""}`} />
      </button>
    </div>
  );
}

function Group({ title, note, children }: { title: string; note?: string; children: React.ReactNode }) {
  return (
    <section className="card space-y-4">
      <header>
        <h3 className="text-sm font-semibold text-slate-900">{title}</h3>
        {note && <p className="mt-0.5 text-xs text-slate-500">{note}</p>}
      </header>
      {children}
    </section>
  );
}

function Fields({ fields, values, set }: { fields: Field[]; values: Record<string, any>; set: (n: string, v: any) => void }) {
  const toggles = fields.filter((f) => f.type === "checkbox");
  const inputs = fields.filter((f) => f.type !== "checkbox");
  return (
    <>
      {toggles.length > 0 && <div className="grid gap-2">{toggles.map((f) => <Toggle key={f.name} checked={Boolean(values[f.name])} onChange={(c) => set(f.name, c)} title={f.label} help={f.help} />)}</div>}
      {inputs.length > 0 && (
        <div className="grid items-start gap-4 sm:grid-cols-2">
          {inputs.map((f) => (
            <div key={f.name} className={f.wide || ["textarea", "richtext", "image", "lines"].includes(f.type ?? "") ? "sm:col-span-2" : ""}>
              <FieldInput field={f} value={values[f.name]} values={values} onChange={(v) => set(f.name, v)} />
            </div>
          ))}
        </div>
      )}
    </>
  );
}

function Badge({ ok, children }: { ok: boolean; children: React.ReactNode }) {
  return (
    <span className={`inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-xs font-semibold ${ok ? "bg-emerald-100 text-emerald-700" : "bg-amber-100 text-amber-800"}`}>
      {ok ? <LuCircleCheck size={13} /> : <LuCircleAlert size={13} />}{children}
    </span>
  );
}

function Notice({ ok, children }: { ok: boolean; children: React.ReactNode }) {
  return (
    <div className={`flex items-start gap-2 rounded-xl border px-4 py-3 text-sm ${ok ? "border-emerald-200 bg-emerald-50 text-emerald-900" : "border-amber-200 bg-amber-50 text-amber-900"}`}>
      {ok ? <LuCircleCheck className="mt-0.5 shrink-0" /> : <LuCircleAlert className="mt-0.5 shrink-0" />}<div>{children}</div>
    </div>
  );
}

export default function Settings() {
  const { params, set } = useQuery();
  const { data, error, reload } = useApi("/admin/settings");
  const key = KEYS.includes(params.get("tab") ?? "") ? params.get("tab")! : "general";
  const index = KEYS.indexOf(key);
  return (
    <>
      <PageHero title="Store Settings" subtitle="Everything that controls how your store behaves." icon={LuSettings} />
      <ErrorNote message={error} />
      <div className="grid items-start gap-5 lg:grid-cols-[17rem_minmax(0,1fr)]">
        <nav role="tablist" aria-label="Settings sections" className="card flex gap-1 overflow-x-auto !p-2 lg:sticky lg:top-22 lg:flex-col lg:overflow-visible">
          {TABS.map((tab, i) => {
            const Icon = SECTIONS[i].icon;
            const on = i === index;
            return (
              <button key={tab} type="button" role="tab" aria-selected={on} onClick={() => set({ tab: KEYS[i] })}
                className={`flex shrink-0 cursor-pointer items-center gap-3 rounded-xl px-3 py-2.5 text-left text-sm font-medium whitespace-nowrap transition ${on ? "brand-panel text-white shadow-md" : "text-slate-600 hover:bg-slate-100"}`}>
                <span className={`grid h-8 w-8 shrink-0 place-items-center rounded-lg ${on ? "bg-white/15" : "bg-slate-100 text-slate-500"}`}><Icon size={16} /></span>
                {tab}
              </button>
            );
          })}
        </nav>
        <div className="min-w-0 space-y-4">
          <div>
            <h2 className="text-lg font-semibold text-slate-900">{TABS[index]}</h2>
            <p className="text-sm text-slate-500">{SECTIONS[index].note}</p>
          </div>
          {key === "system" ? <SystemStatus /> : !data ? <Skeleton rows={6} /> : <SectionForm key={key} section={key} data={data} onSaved={reload} />}
        </div>
      </div>
    </>
  );
}

function SystemStatus() {
  const { can } = useMe();
  const { run } = useUi();
  const health = useApi("/admin/system/health");
  const jobs = useApi("/admin/system/jobs");
  if (health.error) return <ErrorNote message={health.error} />;
  if (!health.data) return <Skeleton rows={6} />;
  const h = health.data;
  const status: [string, string][] = [
    ["Environment", h.environment], ["Database", h.database], ["Redis", h.redis],
    ...Object.entries(h.integrations).map(([k, v]) => [label(k), v ? "configured" : "not configured"] as [string, string]),
    ["Failed webhooks", String(h.failedWebhooks)],
  ];
  const okValue = (v: string) => ["ok", "connected", "configured", "production", "development", "up"].includes(String(v).toLowerCase());
  return (
    <div className="grid gap-4 lg:grid-cols-2">
      <Group title="Health" note="Connected services and integrations.">
        <ul className="divide-y divide-slate-100 text-sm">
          {status.map(([name, value]) => (
            <li key={name} className="flex items-center justify-between gap-3 py-2"><span className="text-slate-600">{name}</span>{name === "Environment" || name === "Failed webhooks" ? <b>{value}</b> : <Badge ok={okValue(value)}>{value}</Badge>}</li>
          ))}
        </ul>
      </Group>
      <Group title="Scheduled jobs" note="Last run of each background job.">
        {h.scheduledRuns.length === 0 && <p className="text-sm text-slate-500">No scheduled job has run yet.</p>}
        <ul className="divide-y divide-slate-100 text-sm">
          {h.scheduledRuns.map((r: any) => <li key={r.job} className="flex items-center justify-between gap-3 py-2"><span className="font-medium">{label(r.job)}</span><span className="text-right text-xs text-slate-500">{r.status} · {formatDate(r.at)}</span></li>)}
        </ul>
      </Group>
      <div className="lg:col-span-2">
        <Group title="Failed background tasks">
          {jobs.data?.items.length === 0 && <Notice ok>No failed tasks.</Notice>}
          <ul className="divide-y divide-slate-100 text-sm">
            {jobs.data?.items.map((job: any) => (
              <li key={job._id} className="flex items-center justify-between gap-3 py-2.5">
                <p className="min-w-0 truncate"><b>{label(job.type)}</b> · {job.status} · <span className="text-slate-500">{job.lastError}</span></p>
                {can("settings:update") && <button type="button" className="btn" onClick={async () => (await run(() => api(`/admin/system/jobs/${job._id}/retry`, { method: "POST" }), "Task retried")) && jobs.reload()}>Retry</button>}
              </li>
            ))}
          </ul>
        </Group>
      </div>
    </div>
  );
}

function initial(section: string, data: any) {
  const current = { ...data[section] };
  if (section === "general") Object.assign(current, { logo: data.general.logo && { _id: data.general.logo, url: data.assets.logo }, favicon: data.general.favicon && { _id: data.general.favicon, url: data.assets.favicon } });
  if (section === "seo") current.ogImage = data.seo.ogImage && { _id: data.seo.ogImage, url: data.assets.ogImage };
  if (section === "policies") return Object.fromEntries(POLICY_SLUGS.map((s) => [s, current[s] ?? ""]));
  if (section === "notifications") return Object.fromEntries(EMAILS.map((e) => [e, { subject: "", body: "", ...current[e] }]));
  if (section === "alerts") return { recipients: (current.recipients ?? []).join("\n"), disabled: current.disabled ?? [] };
  const values = toForm(FIELDS[section], current);
  if (section === "website") Object.assign(values, { social: current.social ?? [], sections: current.sections ?? [] });
  return values;
}

function SectionForm({ section, data, onSaved }: { section: string; data: any; onSaved: () => void }) {
  const { can } = useMe();
  const brand = useBranding();
  const { run } = useUi();
  const form = useForm(initial(section, data));
  const { values: v, set } = form;
  const [saving, setSaving] = useState(false);
  const [policy, setPolicy] = useState<(typeof POLICY_SLUGS)[number]>(POLICY_SLUGS[0]);
  useUnsavedWarning(form.dirty);
  const fields = FIELDS[section];
  const integrations = data.integrations;

  const rows = (name: "social" | "sections", columns: [string, string][], blank: object) => (
    <div className="space-y-2">
      {v[name].length === 0 && <p className="rounded-xl border border-dashed border-slate-300 py-4 text-center text-sm text-slate-500">Nothing added yet.</p>}
      {v[name].map((row: any, i: number) => {
        const update = (patch: object) => set(name, v[name].map((r: any, j: number) => (j === i ? { ...r, ...patch } : r)));
        const move = (to: number) => { const next = [...v[name]]; [next[to], next[i]] = [next[i], next[to]]; set(name, next); };
        return (
          <div key={i} className="flex flex-wrap items-center gap-2 rounded-xl border border-slate-200 bg-slate-50/60 p-2">
            {columns.map(([key, placeholder]) => <input key={key} className="input min-w-40 flex-1 !w-auto" required={key !== "title"} placeholder={placeholder} aria-label={placeholder} value={row[key]} onChange={(e) => update({ [key]: e.target.value })} />)}
            {name === "sections" && (
              <>
                <label className="flex items-center gap-2 px-1 text-sm"><input type="checkbox" className="h-4 w-4 accent-[var(--color-accent)]" checked={row.visible} onChange={(e) => update({ visible: e.target.checked })} /> Visible</label>
                <button type="button" className="btn !px-2.5" aria-label="Move up" disabled={i === 0} onClick={() => move(i - 1)}><LuArrowUp /></button>
                <button type="button" className="btn !px-2.5" aria-label="Move down" disabled={i === v[name].length - 1} onClick={() => move(i + 1)}><LuArrowDown /></button>
              </>
            )}
            <button type="button" className="btn btn-danger !px-2.5" aria-label="Remove" onClick={() => set(name, v[name].filter((_: unknown, j: number) => j !== i))}><LuTrash2 /></button>
          </div>
        );
      })}
      <button type="button" className="btn" onClick={() => set(name, [...v[name], blank])}><LuPlus /> Add</button>
    </div>
  );

  async function save(e: React.FormEvent) {
    e.preventDefault();
    let body: any = v;
    if (fields) {
      body = fromForm(fields, v);
      // Empty money inputs mean zero.
      for (const f of fields) if (f.type === "money") body[f.name] = toMinor(v[f.name] || toMajor(0));
      if (section === "website") Object.assign(body, { social: v.social, sections: v.sections });
    }
    if (section === "alerts") body = { recipients: v.recipients.split(/[\s,]+/).filter(Boolean), disabled: v.disabled };
    setSaving(true);
    if (await run(() => api(`/admin/settings/${section}`, { method: "PATCH", body }), "Settings saved")) {
      form.reset(v);
      brand.reload();
      onSaved();
    }
    setSaving(false);
  }

  const groups = GROUPS[section] ?? (fields ? [{ title: TABS[KEYS.indexOf(section)], names: fields.map((f) => f.name) }] : []);
  return (
    <form onSubmit={save} className="space-y-4 pb-2">
      {section === "payments" && (
        <Notice ok={Boolean(integrations.paymentConfigured && integrations.webhookConfigured)}>
          Payment gateway ({integrations.paymentProvider}): <b>{integrations.paymentConfigured ? "configured" : "not configured"}</b>. Webhook secret: <b>{integrations.webhookConfigured ? "set" : "missing"}</b>. Keys are set as server environment variables and are never shown here.
        </Notice>
      )}
      {section === "notifications" && (
        <Group title="Email templates" note={"Leave a field empty to use the default text. Placeholders: {{store}}, {{number}}, {{link}}, {{message}}."}>
          <Notice ok={Boolean(integrations.emailConfigured)}>Email sending is <b>{integrations.emailConfigured ? "configured" : "not configured"}</b>.</Notice>
          <div className="space-y-2">
            {EMAILS.map((event) => (
              <details key={event} className="rounded-xl border border-slate-200 bg-white open:bg-slate-50/60">
                <summary className="flex cursor-pointer items-center justify-between gap-2 px-4 py-3 text-sm font-medium">
                  {label(event)}
                  {(v[event].subject || v[event].body) && <span className="rounded-full bg-blue-100 px-2 py-0.5 text-xs font-semibold text-blue-700">Customised</span>}
                </summary>
                <div className="space-y-2 px-4 pb-4">
                  <input className="input" placeholder="Subject" aria-label={`${event} subject`} value={v[event].subject} onChange={(e) => set(event, { ...v[event], subject: e.target.value })} />
                  <textarea className="input" rows={4} placeholder="Body" aria-label={`${event} body`} value={v[event].body} onChange={(e) => set(event, { ...v[event], body: e.target.value })} />
                </div>
              </details>
            ))}
          </div>
        </Group>
      )}
      {section === "alerts" && (
        <>
          <Group title="Recipients" note="Everyone listed here receives the alerts you leave switched on.">
            <label className="block text-sm font-medium">Email addresses (one per line)
              <textarea className="input mt-1.5" rows={3} value={v.recipients} onChange={(e) => set("recipients", e.target.value)} />
            </label>
          </Group>
          <Group title="Alert types">
            <div className="grid gap-2 sm:grid-cols-2">
              {ALERT_TYPES.map((type) => (
                <Toggle key={type} title={label(type)} checked={!v.disabled.includes(type)} onChange={(on) => set("disabled", on ? v.disabled.filter((t: string) => t !== type) : [...v.disabled, type])} />
              ))}
            </div>
          </Group>
        </>
      )}
      {section === "policies" && (
        <>
          <div role="tablist" aria-label="Policies" className="flex gap-1 overflow-x-auto rounded-xl border border-slate-200 bg-slate-50 p-1">
            {POLICY_SLUGS.map((slug) => {
              const on = slug === policy;
              return (
                <button key={slug} type="button" role="tab" aria-selected={on} onClick={() => setPolicy(slug)}
                  className={`flex items-center gap-1.5 whitespace-nowrap rounded-lg px-3.5 py-2 text-sm font-medium transition ${on ? "bg-white text-slate-900 shadow-sm" : "text-slate-600 hover:bg-white/60"}`}>
                  {label(slug)}
                  <span className={`h-1.5 w-1.5 rounded-full ${v[slug] ? "bg-emerald-500" : "bg-slate-300"}`} title={v[slug] ? "Has content" : "Empty"} />
                </button>
              );
            })}
          </div>
          <Group key={policy} title={`${label(policy)} policy`} note="Shown to customers on the storefront. Policies you leave empty are not shown.">
            <RichText value={v[policy]} onChange={(html) => set(policy, html)} />
          </Group>
        </>
      )}
      {fields && groups.map((g) => {
        const subset = fields.filter((f) => g.names.includes(f.name));
        return subset.length ? <Group key={g.title} title={g.title} note={g.note}><Fields fields={subset} values={v} set={set} /></Group> : null;
      })}
      {section === "website" && (
        <>
          <Group title="Homepage sections" note="Order and visibility. Banners with placement “hero” (or blank) form the top slider; any other placement shows as promo tiles.">
            <p className="rounded-lg bg-slate-100 px-3 py-2 text-xs text-slate-600"><b>Section keys:</b> banners, categories, promo, featuredCategories, newArrivals, featured, topSelling, offers, blog, recent, promise.</p>
            {rows("sections", [["key", "Section key"], ["title", "Heading"]], { key: "", title: "", visible: true })}
          </Group>
          <Group title="Social media links">{rows("social", [["label", "Network"], ["url", "https://…"]], { label: "", url: "" })}</Group>
        </>
      )}
      {can("settings:update") && (
        <div className="sticky bottom-3 z-10 flex items-center justify-between gap-3 rounded-2xl border border-slate-200 bg-white/95 px-4 py-3 shadow-lg backdrop-blur">
          <p className={`flex items-center gap-2 text-sm ${form.dirty ? "font-medium text-amber-700" : "text-slate-500"}`}>
            {form.dirty ? <><LuCircleAlert /> You have unsaved changes</> : <><LuCircleCheck className="text-emerald-600" /> All changes saved</>}
          </p>
          <button className="btn btn-primary" disabled={saving || !form.dirty}>{saving ? "Saving…" : "Save changes"}</button>
        </div>
      )}
    </form>
  );
}
