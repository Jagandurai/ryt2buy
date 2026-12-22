"use client";
import { LuUserCheck, LuUserX, LuUsers } from "react-icons/lu";
import { formatDate, formatMoney } from "@/components/admin/api";
import { ExportButton, ResourceList, ViewLink } from "@/components/admin/list";
import { useBranding, useMe } from "@/components/admin/shell";
import { PageHero, Person } from "@/components/admin/page-hero";
import { Badge } from "@/components/admin/ui";

export default function Customers() {
  const { can } = useMe();
  const { currency } = useBranding();
  return (
    <>
      <PageHero title="Customers" subtitle="Everyone who has an account with your store." icon={LuUsers} endpoint="/admin/customers"
        tiles={[
          { label: "All customers", icon: LuUsers, filter: {} },
          { label: "Active", icon: LuUserCheck, filter: { status: "active" } },
          { label: "Inactive", icon: LuUserX, filter: { status: "inactive" } },
        ]}>
        {can("customers:export") && <ExportButton path="/admin/customers/export" />}
      </PageHero>
      <ResourceList
        endpoint="/admin/customers"
        filters={[{ key: "status", label: "Status", options: ["active", "inactive"] }]}
        columns={[
          { header: "Name", sort: "name", cell: (r) => <Person name={r.name} detail={<ViewLink href={`/admin/customers/${r._id}`}>View profile</ViewLink>} /> },
          { header: "Email", cell: (r) => r.email },
          { header: "Phone", cell: (r) => r.phone || "—" },
          { header: "Paid orders", cell: (r) => r.orderCount },
          { header: "Total spent", cell: (r) => <b>{formatMoney(r.totalSpent, currency)}</b> },
          { header: "Joined", sort: "createdAt", cell: (r) => formatDate(r.createdAt) },
          { header: "Status", cell: (r) => <Badge value={r.status} /> },
        ]}
      />
    </>
  );
}
