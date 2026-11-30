import { useState } from "react";
import { useSearchParams } from "react-router-dom";
import { useDomain } from "../hooks/useDomain";
import { useToast } from "../hooks/useToast";
import type { PermissionCode } from "../services/domain/access";
import type { AccountStatus } from "../types";
import { cn } from "../utils/cn";

const CONFIGURABLE: { code: PermissionCode; label: string; note: string }[] = [
  { code: "receipts.issue", label: "Issue receipt", note: "Confirmed permission" },
  { code: "payments.record", label: "Record payment", note: "Proposed default, off until granted" },
  { code: "receipts.cancel", label: "Cancel receipt", note: "Proposed default, off until granted" },
];

const STATUS_CLASS: Record<AccountStatus, string> = {
  pending: "bg-amber-50 text-amber-800",
  active: "bg-emerald-50 text-emerald-700",
  disabled: "bg-slate-100 text-slate-600",
  rejected: "bg-rose-50 text-rose-700",
};

export function StaffAccountsPage() {
  const { snapshot, setAccountStatus, setStaffPermission } = useDomain();
  const { pushToast } = useToast();
  const [error, setError] = useState("");
  const [params] = useSearchParams();
  const pendingOnly = params.get("status") === "pending";
  const accounts = snapshot.staffUsers.filter((staff) => staff.deletedAt === null && (!pendingOnly || staff.accountStatus === "pending"));

  function run(action: () => void) {
    try {
      setError("");
      action();
      pushToast("Staff account updated.");
    } catch (caught) {
      const message = caught instanceof Error ? caught.message : "That change was refused.";
      setError(message);
      pushToast(message, "error");
    }
  }

  function hasPermission(staffUserId: string, code: PermissionCode): boolean {
    return snapshot.staffPermissions.some(
      (permission) => permission.staffUserId === staffUserId && permission.code === code && permission.deletedAt === null,
    );
  }

  return (
    <div className="space-y-6 p-4 sm:p-6 lg:p-8">
      <header>
        <h1 className="text-2xl font-semibold tracking-tight text-slate-900">Staff accounts</h1>
        <p className="mt-1 max-w-2xl text-sm text-slate-500">
          Approve or reject registrations, disable active staff, and grant receipt permissions. Only an active admin can
          save these changes.
        </p>
        {pendingOnly ? <p className="mt-2 text-sm text-slate-600">Showing pending registrations.</p> : null}
      </header>
      {error ? (
        <p className="rounded-lg border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-700" role="alert">
          {error}
        </p>
      ) : null}
      <section className="overflow-x-auto rounded-xl border border-slate-200 bg-white shadow-sm">
        <table className="min-w-full text-left text-sm">
          <thead className="border-b border-slate-200 text-xs uppercase tracking-wide text-slate-500">
            <tr>
              <th scope="col" className="px-4 py-3 font-medium">Name</th>
              <th scope="col" className="px-4 py-3 font-medium">Status</th>
              <th scope="col" className="px-4 py-3 font-medium">Decision</th>
              <th scope="col" className="px-4 py-3 font-medium">Extra permissions</th>
            </tr>
          </thead>
          <tbody>
            {accounts.length === 0 ? <tr><td className="px-4 py-8 text-slate-500" colSpan={4}>No staff accounts match this filter.</td></tr> : null}
            {accounts.map((account) => (
              <tr key={account.id} className="border-b border-slate-100 last:border-b-0">
                <td className="px-4 py-3">
                  <p className="font-medium text-slate-900">{account.name}</p>
                  <p className="text-xs text-slate-500">{account.email}</p>
                  <p className="mt-1 text-xs uppercase tracking-wide text-slate-400">{account.role}</p>
                </td>
                <td className="px-4 py-3">
                  <span className={cn("rounded-full px-2 py-0.5 text-xs font-semibold uppercase", STATUS_CLASS[account.accountStatus])}>
                    {account.accountStatus}
                  </span>
                </td>
                <td className="px-4 py-3">
                  {account.role === "admin" ? (
                    <p className="text-xs text-slate-500">Admin account</p>
                  ) : (
                    <div className="flex flex-wrap gap-2">
                      {account.accountStatus === "pending" || account.accountStatus === "rejected" ? (
                        <button
                          type="button"
                          className="rounded-lg bg-indigo-600 px-3 py-1.5 text-xs font-medium text-white outline-none hover:bg-indigo-700 focus-visible:ring-2 focus-visible:ring-indigo-500"
                          onClick={() => run(() => setAccountStatus(account.id, "active"))}
                        >
                          Approve
                        </button>
                      ) : null}
                      {account.accountStatus === "pending" ? (
                        <button
                          type="button"
                          className="rounded-lg border border-rose-200 px-3 py-1.5 text-xs font-medium text-rose-700 outline-none hover:bg-rose-50 focus-visible:ring-2 focus-visible:ring-rose-500"
                          onClick={() => run(() => setAccountStatus(account.id, "rejected"))}
                        >
                          Reject
                        </button>
                      ) : null}
                      {account.accountStatus === "active" ? (
                        <button
                          type="button"
                          className="rounded-lg border border-slate-300 px-3 py-1.5 text-xs font-medium text-slate-700 outline-none hover:bg-slate-50 focus-visible:ring-2 focus-visible:ring-indigo-500"
                          onClick={() => run(() => setAccountStatus(account.id, "disabled"))}
                        >
                          Disable
                        </button>
                      ) : null}
                      {account.accountStatus === "disabled" ? (
                        <button
                          type="button"
                          className="rounded-lg border border-slate-300 px-3 py-1.5 text-xs font-medium text-slate-700 outline-none hover:bg-slate-50 focus-visible:ring-2 focus-visible:ring-indigo-500"
                          onClick={() => run(() => setAccountStatus(account.id, "active"))}
                        >
                          Enable
                        </button>
                      ) : null}
                    </div>
                  )}
                </td>
                <td className="px-4 py-3">
                  {account.role === "admin" ? (
                    <p className="text-xs text-slate-500">All permissions</p>
                  ) : (
                    <ul className="space-y-2">
                      {CONFIGURABLE.map((item) => (
                        <li key={item.code}>
                          <label className="flex items-start gap-2 text-sm text-slate-700">
                            <input
                              type="checkbox"
                              className="mt-1"
                              checked={hasPermission(account.id, item.code)}
                              onChange={(event) => run(() => setStaffPermission(account.id, item.code, event.target.checked))}
                            />
                            <span>
                              <span className="block font-medium">{item.label}</span>
                              <span className="block text-xs text-slate-500">{item.note}</span>
                            </span>
                          </label>
                        </li>
                      ))}
                    </ul>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </section>
    </div>
  );
}
