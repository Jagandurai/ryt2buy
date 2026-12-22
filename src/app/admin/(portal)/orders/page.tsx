"use client";
import { LuCircleCheck, LuClock, LuShoppingBag, LuTriangleAlert, LuTruck } from "react-icons/lu";
import { formatDate, formatMoney } from "@/components/admin/api";
import { ExportButton, ResourceList, useQuery, ViewLink } from "@/components/admin/list";
import { useMe } from "@/components/admin/shell";
import { PageHero, Person } from "@/components/admin/page-hero";
import { Badge } from "@/components/admin/ui";
import { ORDER_STATUSES, PAYMENT_STATUSES } from "@/shared/constants";

export default function Orders() {
  const { can } = useMe();
  const { params } = useQuery();
  return (
    <>
      <PageHero title="Orders" subtitle="Accept, pack and ship what customers bought." icon={LuShoppingBag} endpoint="/admin/orders"
        tiles={[
          { label: "All orders", icon: LuShoppingBag, filter: {} },
          { label: "To accept", icon: LuClock, filter: { view: "awaiting_acceptance" } },
          { label: "To ship", icon: LuTruck, filter: { view: "awaiting_shipment" } },
          { label: "Delivered", icon: LuCircleCheck, filter: { status: "delivered" } },
          { label: "Need attention", icon: LuTriangleAlert, filter: { view: "attention" } },
        ]}>
        {can("orders:export") && <ExportButton path={`/admin/orders/export?${params}`} />}
      </PageHero>
      <ResourceList
        endpoint="/admin/orders" dates
        filters={[
          { key: "status", label: "Status", options: ORDER_STATUSES },
          { key: "paymentStatus", label: "Payment", options: PAYMENT_STATUSES },
          { key: "paymentMethod", label: "Method", options: [{ value: "online", label: "Online" }, { value: "cod", label: "COD" }] },
        ]}
        columns={[
          { header: "Order", cell: (r) => <ViewLink href={`/admin/orders/${r._id}`}>{r.number}</ViewLink> },
          { header: "Date", sort: "createdAt", cell: (r) => formatDate(r.createdAt) },
          { header: "Customer", cell: (r) => <Person name={r.customerSnapshot?.name} detail={r.customerSnapshot?.email} /> },
          { header: "Total", sort: "total", cell: (r) => <b>{formatMoney(r.total, r.currency)}</b> },
          { header: "Payment", cell: (r) => <><Badge value={r.paymentStatus} /> <span className="text-xs">{r.paymentMethod.toUpperCase()}</span>{r.paymentMethod !== "cod" && ["pending", "failed"].includes(r.paymentStatus) && <span className="mt-0.5 block text-xs font-medium text-red-600">{r.paymentStatus === "failed" ? "Payment failed – do not ship" : "Awaiting payment – do not ship"}</span>}</> },
          { header: "Status", cell: (r) => <><Badge value={r.status} />{r.needsAttention && <p className="text-xs text-red-600">Needs attention</p>}</> },
        ]}
      />
    </>
  );
}
