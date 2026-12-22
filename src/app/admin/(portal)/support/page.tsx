"use client";
import { LuCircleCheck, LuInbox, LuLoader, LuMessageSquare, LuTriangleAlert } from "react-icons/lu";
import { formatDate } from "@/components/admin/api";
import { ResourceList, ViewLink } from "@/components/admin/list";
import { PageHero, Person } from "@/components/admin/page-hero";
import { Badge } from "@/components/admin/ui";

export default function Support() {
  return (
    <>
      <PageHero title="Help Requests" subtitle="Answer questions and close the loop with customers." icon={LuMessageSquare} endpoint="/admin/support/tickets"
        tiles={[
          { label: "All tickets", icon: LuMessageSquare, filter: {} },
          { label: "Open", icon: LuInbox, filter: { status: "open" } },
          { label: "In progress", icon: LuLoader, filter: { status: "in_progress" } },
          { label: "Resolved", icon: LuCircleCheck, filter: { status: "resolved" } },
          { label: "High priority", icon: LuTriangleAlert, filter: { priority: "high" } },
        ]} />
      <ResourceList
        endpoint="/admin/support/tickets"
        filters={[
          { key: "status", label: "Status", options: ["open", "in_progress", "resolved"] },
          { key: "priority", label: "Priority", options: ["low", "medium", "high"] },
          { key: "category", label: "Category", options: ["general", "order", "payment", "refund"] },
        ]}
        columns={[
          { header: "Ticket", cell: (r) => <ViewLink href={`/admin/support/${r._id}`}>{r.number}</ViewLink> },
          { header: "Subject", cell: (r) => r.subject },
          { header: "Customer", cell: (r) => <Person name={r.name} detail={r.email} /> },
          { header: "Priority", cell: (r) => <Badge value={r.priority} /> },
          { header: "Assigned", cell: (r) => r.assignee?.name ?? "—" },
          { header: "Opened", cell: (r) => formatDate(r.createdAt) },
          { header: "Status", cell: (r) => <Badge value={r.status} /> },
        ]}
      />
    </>
  );
}
