"use client";
import { useParams } from "next/navigation";
import { LuMail, LuMapPin, LuPhone, LuWallet } from "react-icons/lu";
import { api, formatDate, formatMoney, label, toMinor, useApi } from "@/components/admin/api";
import { ViewLink } from "@/components/admin/list";
import { useBranding, useMe } from "@/components/admin/shell";
import { Badge, Empty, ErrorNote, PageHeader, Skeleton, useUi } from "@/components/admin/ui";

function Section({ title, count, action, children }: { title: string; count?: number; action?: React.ReactNode; children: React.ReactNode }) {
  return (
    <section className="card !p-0 overflow-hidden text-sm">
      <header className="flex items-center justify-between gap-2 border-b border-slate-100 px-5 py-3.5">
        <h2 className="flex items-center gap-2 text-base font-semibold text-slate-900">
          {title}{count !== undefined && <span className="rounded-full bg-slate-100 px-2 py-0.5 text-xs font-medium text-slate-600">{count}</span>}
        </h2>
        {action}
      </header>
      {children}
    </section>
  );
}

function Row({ children }: { children: React.ReactNode }) {
  return <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1 border-b border-slate-100 px-5 py-3 last:border-0 hover:bg-slate-50/60">{children}</div>;
}

function Stat({ title, value }: { title: string; value: React.ReactNode }) {
  return (
    <div className="rounded-xl border border-slate-200 bg-slate-50/70 px-3 py-2.5">
      <p className="text-xs text-slate-500">{title}</p>
      <p className="mt-0.5 text-lg font-semibold text-slate-900">{value}</p>
    </div>
  );
}

function Wallet({ customerId }: { customerId: string }) {
  const { data, error, reload } = useApi(`/admin/customers/${customerId}/wallet?limit=50`);
  const { can } = useMe();
  const { currency } = useBranding();
  const { ask, run } = useUi();

  async function adjust() {
    const amount = await ask({ title: "Adjust wallet", input: "Amount (negative to debit)", confirm: "Next" });
    if (!amount || !toMinor(amount)) return;
    const reason = await ask({ title: "Reason for the adjustment", input: "Reason", confirm: "Apply" });
    if (!reason) return;
    const body = { amount: toMinor(amount), reason, idempotencyKey: crypto.randomUUID() };
    if (await run(() => api(`/admin/customers/${customerId}/wallet/adjust`, { method: "POST", body }), "Wallet updated")) reload();
  }

  return (
    <section className="card !p-0 overflow-hidden text-sm">
      <div className="flex flex-wrap items-center justify-between gap-3 bg-gradient-to-r from-purple-900 via-fuchsia-800 to-fuchsia-600 px-5 py-5 text-white">
        <div>
          <p className="flex items-center gap-1.5 text-xs font-medium uppercase tracking-wide text-white/80"><LuWallet /> Wallet balance</p>
          <p className="mt-1 text-3xl font-bold">{data ? formatMoney(data.balance, currency) : "—"}</p>
        </div>
        {can("customers:approve") && <button type="button" className="btn !border-white/30 !bg-white/15 !text-white hover:!bg-white/25" onClick={adjust}>Adjust balance</button>}
      </div>
      <ErrorNote message={error} />
      {data && !data.items.length && <div className="p-5"><Empty /></div>}
      {data?.items.map((t: any) => (
        <Row key={t._id}>
          <span className="min-w-0">
            <b className="text-slate-900">{label(t.type)}</b>
            <span className="block text-xs text-slate-500">{formatDate(t.createdAt)}{t.order?.number && ` · ${t.order.number}`}{t.reason && ` · ${t.reason}`}</span>
          </span>
          <span className="text-right">
            <b className={t.amount > 0 ? "text-emerald-600" : "text-rose-600"}>{t.amount > 0 ? "+" : ""}{formatMoney(t.amount, currency)}</b>
            <span className="block text-xs text-slate-500">Balance {formatMoney(t.balanceAfter, currency)}</span>
          </span>
        </Row>
      ))}
    </section>
  );
}

export default function CustomerDetail() {
  const { id } = useParams<{ id: string }>();
  const { data: c, error, reload } = useApi(`/admin/customers/${id}`);
  const orders = useApi(`/admin/customers/${id}/orders?limit=50`);
  const returns = useApi(`/admin/customers/${id}/returns?limit=50`);
  const { can } = useMe();
  const { currency } = useBranding();
  const { ask, run } = useUi();
  if (!c) return error ? <ErrorNote message={error} /> : <Skeleton rows={6} />;
  const next = c.status === "active" ? "inactive" : "active";
  const orderItems: any[] = orders.data?.items ?? [];
  const returnItems: any[] = returns.data?.items ?? [];

  return (
    <>
      <PageHeader title={c.name} crumbs={[["Customers", "/admin/customers"], [c.name]]}>
        {can("customers:update") && (
          <button className={`btn ${next === "inactive" ? "btn-danger" : ""}`} onClick={async () => {
            if ((await ask({ title: `${next === "inactive" ? "Deactivate" : "Activate"} this account?`, danger: next === "inactive" })) === null) return;
            if (await run(() => api(`/admin/customers/${id}/status`, { method: "PATCH", body: { status: next } }), "Updated")) reload();
          }}>{next === "inactive" ? "Deactivate" : "Activate"}</button>
        )}
      </PageHeader>
      <div className="grid items-start gap-5 lg:grid-cols-3">
        <div className="space-y-5">
          <section className="card text-sm">
            <div className="flex items-center gap-3">
              <span className="grid h-14 w-14 shrink-0 place-items-center rounded-full bg-fuchsia-100 text-xl font-bold text-fuchsia-800">{(c.name || "?").trim().charAt(0).toUpperCase()}</span>
              <div className="min-w-0">
                <p className="truncate text-base font-semibold text-slate-900">{c.name}</p>
                <Badge value={c.status} />
              </div>
            </div>
            <ul className="mt-4 space-y-2 text-slate-700">
              <li className="flex items-center gap-2 break-all"><LuMail className="shrink-0 text-slate-400" />{c.email}</li>
              <li className="flex items-center gap-2"><LuPhone className="shrink-0 text-slate-400" />{c.phone || "No phone"}</li>
            </ul>
            <p className="mt-3 text-xs text-slate-500">Joined {formatDate(c.createdAt)}</p>
            <div className="mt-4 grid grid-cols-2 gap-2">
              <Stat title="Paid orders" value={c.orderCount} />
              <Stat title="Total spent" value={formatMoney(c.totalSpent, currency)} />
            </div>
          </section>
          <Section title="Addresses" count={c.addresses.length}>
            {!c.addresses.length && <p className="px-5 py-4 text-slate-500">None saved.</p>}
            {c.addresses.map((a: any) => (
              <div key={a._id} className="flex gap-3 border-b border-slate-100 px-5 py-3 last:border-0">
                <LuMapPin className="mt-0.5 shrink-0 text-slate-400" />
                <p className="text-slate-700"><b className="text-slate-900">{a.name}</b><br />{a.line1} {a.line2}<br />{a.city}, {a.state} {a.pincode}<br /><span className="text-slate-500">{a.phone}</span></p>
              </div>
            ))}
          </Section>
        </div>
        <div className="space-y-5 lg:col-span-2">
          <Wallet customerId={id} />
          <Section title="Orders" count={orderItems.length}>
            {!orderItems.length ? <div className="p-5"><Empty /></div> : orderItems.map((o: any) => (
              <Row key={o._id}>
                <ViewLink href={`/admin/orders/${o._id}`}>{o.number}</ViewLink>
                <span className="text-slate-500">{formatDate(o.createdAt)}</span>
                <Badge value={o.status} />
                <b className="text-slate-900">{formatMoney(o.total, o.currency)}</b>
              </Row>
            ))}
          </Section>
          <Section title="Returns" count={returnItems.length}>
            {!returnItems.length ? <div className="p-5"><Empty /></div> : returnItems.map((r: any) => (
              <Row key={r._id}>
                <ViewLink href={`/admin/returns/${r._id}`}>{r.number}</ViewLink>
                <span className="text-slate-500">{r.order?.number}</span>
                <Badge value={r.status} />
                <span>{formatMoney(r.refundedAmount, currency)} refunded</span>
              </Row>
            ))}
          </Section>
        </div>
      </div>
    </>
  );
}
