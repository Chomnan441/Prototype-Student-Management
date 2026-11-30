import { useMemo, useState } from "react";
import { ASSIGNABLE_PERMISSIONS, type PermissionCode } from "../../services/domain/access";
import { useDomain } from "../../hooks/useDomain";
import { useToast } from "../../hooks/useToast";
import type { AccountStatus } from "../../types";
import type { TeacherType } from "../../types/domain";
import { cn } from "../../utils/cn";
import { adminCard, adminErrorMessage, adminField, adminQuiet } from "./adminStyles";

const PERMISSION_LABELS: Record<PermissionCode, string> = {
  "students.view": "View students",
  "schedules.view": "View schedules",
  "finance.view": "View finance",
  "students.create": "Create students",
  "students.update": "Edit students",
  "learning.manage.own": "Manage own learning records",
  "schedules.manage.own": "Manage own schedule",
  "learning.edit.own.history": "Edit own learning history",
  "students.delete": "Delete students",
  "courses.delete": "Delete courses",
  "receipts.issue": "Issue receipt",
  "payments.record": "Record payment",
  "receipts.cancel": "Cancel receipt",
  "staff.manage": "Manage staff",
  "pricing.configure": "Configure pricing",
  "settings.manage": "Manage settings",
};

const STATUS_CLASS: Record<AccountStatus, string> = {
  pending: "bg-amber-50 text-amber-800",
  active: "bg-emerald-50 text-emerald-700",
  disabled: "bg-slate-100 text-slate-600",
  rejected: "bg-rose-50 text-rose-700",
};

function formatStamp(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso;
  return date.toLocaleString("en-GB", { day: "2-digit", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit" });
}

export function AdminStaffPanel() {
  const { snapshot, setAccountStatus, setStaffPermission, setTeacherType } = useDomain();
  const { pushToast } = useToast();
  const [query, setQuery] = useState("");
  const [status, setStatus] = useState<AccountStatus | "all">("all");
  const [error, setError] = useState("");
  const names = useMemo(
    () => Object.fromEntries(snapshot.staffUsers.map((staff) => [staff.id, staff.name])),
    [snapshot.staffUsers],
  );

  function run(action: () => void, success: string) {
    try {
      setError("");
      action();
      pushToast(success);
    } catch (caught) {
      const message = adminErrorMessage(caught);
      setError(message);
      pushToast(message, "error");
    }
  }

  const accounts = snapshot.staffUsers
    .filter((staff) => staff.deletedAt === null)
    .filter((staff) => status === "all" || staff.accountStatus === status)
    .filter((staff) => {
      const haystack = `${staff.name} ${staff.email} ${staff.role}`.toLowerCase();
      return haystack.includes(query.trim().toLowerCase());
    });

  function hasPermission(staffUserId: string, code: PermissionCode): boolean {
    return snapshot.staffPermissions.some(
      (permission) => permission.staffUserId === staffUserId && permission.code === code && permission.deletedAt === null,
    );
  }

  return (
    <div className="space-y-4">
      <section className={adminCard}>
        <h2 className="text-base font-semibold text-slate-900">Staff</h2>
        <p className="mt-1 text-sm text-slate-500">
          Approve, reject, enable, or disable accounts. Teacher type is Thai or Foreign. Admin-only permissions cannot
          be granted to staff.
        </p>
        <div className="mt-4 grid gap-3 sm:grid-cols-2">
          <label className="block text-sm font-medium text-slate-700">
            Search
            <input className={adminField} value={query} placeholder="Name or email" onChange={(event) => setQuery(event.target.value)} />
          </label>
          <label className="block text-sm font-medium text-slate-700">
            Status
            <select className={adminField} value={status} onChange={(event) => setStatus(event.target.value as AccountStatus | "all")}>
              <option value="all">All statuses</option>
              <option value="pending">Pending</option>
              <option value="active">Active</option>
              <option value="disabled">Disabled</option>
              <option value="rejected">Rejected</option>
            </select>
          </label>
        </div>
      </section>
      {error ? (
        <p className="rounded-lg border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-700" role="alert">
          {error}
        </p>
      ) : null}
      {accounts.length === 0 ? <p className="text-sm text-slate-500">No staff accounts match this filter.</p> : null}
      <ul className="space-y-4">
        {accounts.map((account) => {
          const logs = snapshot.auditLogs.filter((log) => log.entityId === account.id).slice(-4).reverse();
          return (
            <li key={account.id} className={adminCard}>
              <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
                <div>
                  <h3 className="text-base font-semibold text-slate-900">{account.name}</h3>
                  <p className="text-sm text-slate-500">{account.email}</p>
                  <p className="mt-2">
                    <span className={cn("rounded-full px-2 py-0.5 text-xs font-semibold uppercase", STATUS_CLASS[account.accountStatus])}>
                      {account.accountStatus}
                    </span>
                    <span className="ml-2 text-xs uppercase tracking-wide text-slate-400">{account.role}</span>
                  </p>
                </div>
                {account.role === "admin" ? (
                  <p className="text-sm text-slate-500">Admin account. All permissions.</p>
                ) : (
                  <div className="flex flex-wrap gap-2">
                    {account.accountStatus === "pending" || account.accountStatus === "rejected" ? (
                      <button type="button" className={adminQuiet} onClick={() => run(() => setAccountStatus(account.id, "active"), "Staff account approved.")}>
                        Approve
                      </button>
                    ) : null}
                    {account.accountStatus === "pending" ? (
                      <button type="button" className={adminQuiet} onClick={() => run(() => setAccountStatus(account.id, "rejected"), "Staff account rejected.")}>
                        Reject
                      </button>
                    ) : null}
                    {account.accountStatus === "active" ? (
                      <button type="button" className={adminQuiet} onClick={() => run(() => setAccountStatus(account.id, "disabled"), "Staff account disabled.")}>
                        Disable
                      </button>
                    ) : null}
                    {account.accountStatus === "disabled" ? (
                      <button type="button" className={adminQuiet} onClick={() => run(() => setAccountStatus(account.id, "active"), "Staff account enabled.")}>
                        Enable
                      </button>
                    ) : null}
                  </div>
                )}
              </div>
              {account.role === "admin" ? null : (
                <label className="mt-4 block max-w-xs text-sm font-medium text-slate-700">
                  Teacher type
                  <select
                    className={adminField}
                    value={account.teacherType ?? ""}
                    onChange={(event) => {
                      const value = event.target.value;
                      const teacherType: TeacherType | null = value === "thai" || value === "foreign" ? value : null;
                      run(() => setTeacherType(account.id, teacherType), "Teacher type saved.");
                    }}
                  >
                    <option value="">Not set</option>
                    <option value="thai">Thai</option>
                    <option value="foreign">Foreign</option>
                  </select>
                </label>
              )}
              {account.role === "admin" ? null : (
                <fieldset className="mt-4">
                  <legend className="text-sm font-medium text-slate-700">Individual permissions</legend>
                  <ul className="mt-2 grid gap-2 sm:grid-cols-2">
                    {ASSIGNABLE_PERMISSIONS.map((code) => (
                      <li key={code}>
                        <label className="flex items-start gap-2 text-sm text-slate-700">
                          <input
                            type="checkbox"
                            className="mt-1"
                            checked={hasPermission(account.id, code)}
                            onChange={(event) =>
                              run(() => setStaffPermission(account.id, code, event.target.checked), "Permission updated.")
                            }
                          />
                          <span>
                            <span className="block">{PERMISSION_LABELS[code]}</span>
                            {code === "receipts.issue" ? (
                              <span className="block text-xs text-slate-500">Confirmed permission</span>
                            ) : null}
                            {code === "payments.record" || code === "receipts.cancel" ? (
                              <span className="block text-xs text-slate-500">Proposed. Off until granted.</span>
                            ) : null}
                          </span>
                        </label>
                      </li>
                    ))}
                  </ul>
                </fieldset>
              )}
              <dl className="mt-4 grid gap-2 text-sm text-slate-600 sm:grid-cols-2">
                <div>
                  <dt className="text-xs font-medium uppercase tracking-wide text-slate-500">Created</dt>
                  <dd>{formatStamp(account.createdAt)} · {names[account.createdBy] ?? account.createdBy}</dd>
                </div>
                <div>
                  <dt className="text-xs font-medium uppercase tracking-wide text-slate-500">Updated</dt>
                  <dd>{formatStamp(account.updatedAt)} · {names[account.updatedBy] ?? account.updatedBy}</dd>
                </div>
              </dl>
              {logs.length > 0 ? (
                <ul className="mt-3 space-y-1 text-xs text-slate-500">
                  {logs.map((log) => (
                    <li key={log.id}>
                      {formatStamp(log.at)} · {names[log.actorId] ?? log.actorId}: {log.summary}
                    </li>
                  ))}
                </ul>
              ) : null}
            </li>
          );
        })}
      </ul>
    </div>
  );
}
