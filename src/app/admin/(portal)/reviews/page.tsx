"use client";
import { LuCircleCheck, LuCircleX, LuClock, LuEyeOff, LuStar } from "react-icons/lu";
import { api, formatDate } from "@/components/admin/api";
import { ResourceList } from "@/components/admin/list";
import { PageHero, Person } from "@/components/admin/page-hero";
import { useMe } from "@/components/admin/shell";
import { Badge, useUi } from "@/components/admin/ui";

export default function Reviews() {
  const { can } = useMe();
  const { ask, run } = useUi();
  return (
    <>
      <PageHero title="Reviews" subtitle="Approve what customers say before it appears." icon={LuStar} endpoint="/admin/reviews"
        tiles={[
          { label: "All reviews", icon: LuStar, filter: {} },
          { label: "Pending", icon: LuClock, filter: { status: "pending" } },
          { label: "Approved", icon: LuCircleCheck, filter: { status: "approved" } },
          { label: "Hidden", icon: LuEyeOff, filter: { status: "hidden" } },
          { label: "Rejected", icon: LuCircleX, filter: { status: "rejected" } },
        ]} />
      <ResourceList
        endpoint="/admin/reviews"
        filters={[
          { key: "status", label: "Status", options: ["pending", "approved", "hidden", "rejected"] },
          { key: "rating", label: "Rating", options: ["5", "4", "3", "2", "1"] },
        ]}
        columns={[
          { header: "Product", cell: (r) => r.product?.name ?? "—" },
          { header: "Customer", cell: (r) => <Person name={r.customer?.name} detail={<span className="text-emerald-700">Verified purchase</span>} /> },
          { header: "Rating", sort: "rating", cell: (r) => <span aria-label={`${r.rating} out of 5`} className="whitespace-nowrap text-amber-500">{"★".repeat(r.rating)}<span className="text-slate-300">{"★".repeat(5 - r.rating)}</span></span> },
          {
            header: "Review",
            cell: (r) => (
              <div className="max-w-sm">
                <b>{r.title}</b>
                <p>{r.body}</p>
                <div className="mt-1 flex gap-1">
                  {r.images?.map((i: any) => (
                    // eslint-disable-next-line @next/next/no-img-element
                    <a key={i._id} href={i.url} target="_blank" rel="noreferrer"><img src={i.thumbnailUrl} alt="Review" className="h-10 w-10 rounded object-cover" /></a>
                  ))}
                </div>
                {r.reply?.text && <p className="mt-1 text-xs text-slate-500">Reply: {r.reply.text}</p>}
              </div>
            ),
          },
          { header: "Date", sort: "createdAt", cell: (r) => formatDate(r.createdAt) },
          { header: "Status", cell: (r) => <Badge value={r.status} /> },
        ]}
        actions={(row, reload) => {
          const set = async (status: string) => (await run(() => api(`/admin/reviews/${row._id}/status`, { method: "PATCH", body: { status } }), "Updated")) && reload();
          return (
            <>
              {can("reviews:approve") && row.status !== "approved" && <button className="btn" onClick={() => set("approved")}>Approve</button>}
              {can("reviews:approve") && row.status === "approved" && <button className="btn" onClick={() => set("hidden")}>Hide</button>}
              {can("reviews:approve") && row.status !== "rejected" && <button className="btn btn-danger" onClick={() => set("rejected")}>Reject</button>}
              {can("reviews:update") && (
                <button className="btn" onClick={async () => {
                  const text = await ask({ title: "Reply to review", input: "Your reply", confirm: "Post reply" });
                  if (text && (await run(() => api(`/admin/reviews/${row._id}/reply`, { method: "POST", body: { text } }), "Reply posted"))) reload();
                }}>Reply</button>
              )}
            </>
          );
        }}
      />
    </>
  );
}
