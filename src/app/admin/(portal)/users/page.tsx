"use client";
import { useState } from "react";
import { LuShieldCheck, LuUserCheck, LuUserX, LuUsers } from "react-icons/lu";
import { api, formatDate, useApi } from "@/components/admin/api";
import type { Field } from "@/components/admin/form";
import { CrudPage, useQuery } from "@/components/admin/list";
import { PageHero, Person } from "@/components/admin/page-hero";
import { useMe } from "@/components/admin/shell";
import { Badge, Modal, Skeleton, Tabs, useUi } from "@/components/admin/ui";

const userFields = (record: any): Field[] => [
  { name: "name", label: "Name", required: true },
  { name: "email", label: "Email", type: "email", required: true },
  { name: "password", label: record._id ? "New password (optional)" : "Password", type: "password", required: !record._id, help: "At least 10 characters with a letter and a number." },
  { name: "role", label: "Role", type: "remote", required: true, from: { path: "/admin/roles", text: "name" } },
  { name: "status", label: "Status", type: "select", options: [{ value: "active", label: "Active" }, { value: "inactive", label: "Inactive" }] },
];

export default function Admins() {
  const { params, set } = useQuery();
  const tab = params.get("tab") === "roles" ? "Roles" : "Administrators";
  return (
    <>
      <Tabs tabs={["Administrators", "Roles"]} value={tab} onChange={(t) => set({ tab: t === "Roles" ? "roles" : "" })} />
      {tab === "Roles" ? <Roles /> : (
        <CrudPage
          hero={{
            title: "Admins", subtitle: "The people who can sign in to this panel.", icon: LuUsers, endpoint: "/admin/users",
            tiles: [
              { label: "All administrators", icon: LuUsers, filter: {} },
              { label: "Active", icon: LuUserCheck, filter: { status: "active" } },
              { label: "Inactive", icon: LuUserX, filter: { status: "inactive" } },
            ],
          }}
          title="Team Members" noun="administrator" module="admins" endpoint="/admin/users" fields={userFields}
          filters={[{ key: "status", label: "Status", options: ["active", "inactive"] }]}
          columns={[
            { header: "Name", sort: "name", cell: (r) => <Person name={r.name} detail={r.email} /> },
            { header: "Role", cell: (r) => r.role?.name },
            { header: "2FA", cell: (r) => (r.twoFactorEnabled ? "On" : "Off") },
            { header: "Last login", cell: (r) => formatDate(r.lastLoginAt) },
            { header: "Status", cell: (r) => <Badge value={r.status} /> },
          ]}
        />
      )}
    </>
  );
}

function Roles() {
  const { can } = useMe();
  const { ask, run } = useUi();
  const roles = useApi("/admin/roles");
  const permissions = useApi("/admin/permissions");
  const [editing, setEditing] = useState<any>(null);
  if (!roles.data || !permissions.data) return <Skeleton />;
  const toggle = (p: string) => setEditing({ ...editing, permissions: editing.permissions.includes(p) ? editing.permissions.filter((x: string) => x !== p) : [...editing.permissions, p] });

  return (
    <>
      <PageHero title="Roles" subtitle="What each kind of administrator is allowed to do." icon={LuShieldCheck}>
        {can("admins:create") && <button className="btn btn-primary" onClick={() => setEditing({ name: "", permissions: [] })}>Add role</button>}
      </PageHero>
      <div className="card">
      <ul className="divide-y divide-slate-100">
        {roles.data.map((r: any) => (
          <li key={r._id} className="flex flex-wrap items-center justify-between gap-2 py-3 text-sm">
            <span><b>{r.name}</b> · {r.permissions.includes("*") ? "Full access" : `${r.permissions.length} permissions`}</span>
            <span className="flex gap-2">
              {!r.permissions.includes("*") && can("admins:update") && <button className="btn" onClick={() => setEditing(r)}>Edit</button>}
              {!r.system && can("admins:delete") && (
                <button className="btn btn-danger" onClick={async () => {
                  if ((await ask({ title: "Delete this role?", danger: true })) === null) return;
                  if (await run(() => api(`/admin/roles/${r._id}`, { method: "DELETE" }), "Deleted")) roles.reload();
                }}>Delete</button>
              )}
            </span>
          </li>
        ))}
      </ul>
      {editing && (
        <Modal wide title={editing._id ? "Edit role" : "Add role"} onClose={() => setEditing(null)}>
          <form onSubmit={async (e) => {
            e.preventDefault();
            const body = { name: editing.name, permissions: editing.permissions };
            if (await run(() => api(`/admin/roles${editing._id ? `/${editing._id}` : ""}`, { method: editing._id ? "PATCH" : "POST", body }), "Saved")) {
              setEditing(null);
              roles.reload();
            }
          }}>
            <label className="block text-sm font-medium">Name<input className="input mt-1" required disabled={editing.system} value={editing.name} onChange={(e) => setEditing({ ...editing, name: e.target.value })} /></label>
            <div className="mt-3 overflow-x-auto">
              <table className="w-full text-xs">
                <thead><tr><th className="text-left">Module</th>{permissions.data.actions.map((a: string) => <th key={a} className="px-1 capitalize">{a}</th>)}</tr></thead>
                <tbody>
                  {permissions.data.modules.map((m: string) => (
                    <tr key={m} className="border-t border-slate-100">
                      <td className="py-1.5 capitalize">{m}</td>
                      {permissions.data.actions.map((a: string) => (
                        <td key={a} className="text-center"><input type="checkbox" aria-label={`${m} ${a}`} checked={editing.permissions.includes(`${m}:${a}`)} onChange={() => toggle(`${m}:${a}`)} /></td>
                      ))}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <div className="mt-4 flex justify-end"><button className="btn btn-primary">Save role</button></div>
          </form>
        </Modal>
      )}
      </div>
    </>
  );
}
