"use client";
import { useState } from "react";
import { LuHistory, LuLogIn, LuPackage, LuSettings, LuTag } from "react-icons/lu";
import { formatDate } from "@/components/admin/api";
import { ExportButton, ResourceList } from "@/components/admin/list";
import { PageHero, Person } from "@/components/admin/page-hero";
import { useMe } from "@/components/admin/shell";
import { Modal } from "@/components/admin/ui";

export default function AuditLog() {
  const { can } = useMe();
  const [entry, setEntry] = useState<any>(null);
  return (
    <>
      <PageHero title="Activity History" subtitle="A permanent record of who changed what, and when." icon={LuHistory} endpoint="/admin/audit-logs"
        tiles={[
          { label: "All activity", icon: LuHistory, filter: {} },
          { label: "Sign-ins", icon: LuLogIn, filter: { action: "auth.login" } },
          { label: "Products", icon: LuPackage, filter: { entity: "product" } },
          { label: "Categories", icon: LuTag, filter: { entity: "category" } },
          { label: "Settings", icon: LuSettings, filter: { action: "settings.update" } },
        ]}>
        {can("audit:export") && <ExportButton path="/admin/audit-logs/export" />}
      </PageHero>
      <ResourceList
        endpoint="/admin/audit-logs" dates
        columns={[
          { header: "When", cell: (r) => formatDate(r.createdAt) },
          { header: "Administrator", cell: (r) => <Person name={r.actorName} /> },
          { header: "Action", cell: (r) => <span className="rounded-lg border border-slate-200 bg-slate-50 px-2 py-1 font-mono text-xs">{r.action}</span> },
          { header: "Record", cell: (r) => <>{r.entity}<br /><span className="text-xs text-slate-400">{r.entityId}</span></> },
          { header: "IP", cell: (r) => r.ip },
        ]}
        actions={(row) => <button className="btn" onClick={() => setEntry(row)}>Details</button>}
      />
      {entry && (
        <Modal wide title={entry.action} onClose={() => setEntry(null)}>
          {(["before", "after"] as const).map((k) => (
            <div key={k} className="mb-3">
              <p className="text-sm font-semibold capitalize">{k}</p>
              <pre className="max-h-64 overflow-auto rounded bg-slate-100 p-3 text-xs">{entry[k] ? JSON.stringify(entry[k], null, 2) : "—"}</pre>
            </div>
          ))}
        </Modal>
      )}
    </>
  );
}
