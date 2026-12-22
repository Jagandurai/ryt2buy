"use client";
import { LuCircleCheck, LuClock, LuInbox, LuRotateCcw, LuSearchCheck } from "react-icons/lu";
import { formatDate, formatMoney } from "@/components/admin/api";
import { ResourceList, ViewLink } from "@/components/admin/list";
import { useBranding } from "@/components/admin/shell";
import { PageHero, Person } from "@/components/admin/page-hero";
import { Badge } from "@/components/admin/ui";

export default function Returns() {
  const { currency } = useBranding();
  return (
    <>
      <PageHero title="Returns" subtitle="Review requests, inspect goods and refund." icon={LuRotateCcw} endpoint="/admin/returns"
        tiles={[
          { label: "All returns", icon: LuRotateCcw, filter: {} },
          { label: "Open", icon: LuInbox, filter: { view: "open" } },
          { label: "Awaiting approval", icon: LuClock, filter: { status: "requested" } },
          { label: "Inspected", icon: LuSearchCheck, filter: { status: "inspected" } },
          { label: "Refunded", icon: LuCircleCheck, filter: { status: "refunded" } },
        ]} />
      <ResourceList
        endpoint="/admin/returns"
        filters={[{ key: "status", label: "Status", options: ["requested", "approved", "rejected", "pickup_scheduled", "received", "inspected", "refunded"] }]}
        columns={[
          { header: "Return", cell: (r) => <ViewLink href={`/admin/returns/${r._id}`}>{r.number}</ViewLink> },
          { header: "Order", cell: (r) => r.order?.number },
          { header: "Items", cell: (r) => <span className="text-slate-600">{r.items?.length ?? 0} item{(r.items?.length ?? 0) === 1 ? "" : "s"}</span> },
          { header: "Reason", cell: (r) => <span className="line-clamp-2 max-w-[220px] text-slate-600" title={r.reason}>{r.reason || "—"}</span> },
          { header: "Customer", cell: (r) => <Person name={r.customer?.name} detail={r.customer?.email} /> },
          { header: "Refundable", cell: (r) => <b>{formatMoney(r.refundableAmount, currency)}</b> },
          { header: "Requested", cell: (r) => formatDate(r.createdAt) },
          { header: "Status", cell: (r) => <Badge value={r.status} /> },
        ]}
      />
    </>
  );
}
