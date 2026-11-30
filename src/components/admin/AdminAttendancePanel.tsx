import { useState } from "react";
import type { FormEvent } from "react";
import { isLegacySubstitution } from "../../services/domain/adminCatalog";
import { useDomain } from "../../hooks/useDomain";
import { useToast } from "../../hooks/useToast";
import type { AttendanceRateGroup } from "../../types/domain";
import { adminCard, adminErrorMessage, adminField, adminPrimary } from "./adminStyles";

const GROUP_LABEL: Record<string, string> = {
  "1": "Group 1 · main hours",
  "2": "Group 2 · additional fee",
  "3": "Group 3 · free",
};

function groupEffect(group: AttendanceRateGroup | null): string {
  if (group === 1) return "Counts toward main course hours and is charged.";
  if (group === 2) return "Does not complete main hours. Charged separately and tied to a course.";
  if (group === 3) return "No tuition. Hours are tracked separately and do not deduct main hours.";
  return "Unconfirmed. It is hidden from new records until a group is chosen.";
}

export function AdminAttendancePanel() {
  const { snapshot, saveAttendanceStatus } = useDomain();
  const { pushToast } = useToast();
  const [label, setLabel] = useState("");
  const [rateGroup, setRateGroup] = useState<string>("");
  const [error, setError] = useState("");
  const statuses = snapshot.attendanceStatuses.filter((status) => status.deletedAt === null);

  function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const group: AttendanceRateGroup | null = rateGroup === "1" || rateGroup === "2" || rateGroup === "3" ? Number(rateGroup) as AttendanceRateGroup : null;
    try {
      setError("");
      saveAttendanceStatus({ id: "", label, rateGroup: group });
      setLabel("");
      setRateGroup("");
      pushToast("Attendance status saved.");
    } catch (caught) {
      const message = adminErrorMessage(caught);
      setError(message);
      pushToast(message, "error");
    }
  }

  return (
    <div className="space-y-4">
      <section className={adminCard}>
        <h2 className="text-base font-semibold text-slate-900">Attendance statuses</h2>
        <div className="mt-2 space-y-2 text-sm leading-6 text-slate-600">
          <p>Group 1 is Confirmed, Make-up class, and Extra. Those hours count toward the main course.</p>
          <p>Group 2 is Collab, Add, and Special. Each status is counted on its own, charged as an additional fee, and the hours stay on a specific course.</p>
          <p>Group 3 is Absent and any other free status already stored. There is no tuition charge, and Absent does not deduct main course hours.</p>
          <p>Substitution is not offered for a new record. Change the subject on the learning record instead. A legacy substitution row, if one exists, stays on the old record.</p>
          <p>Statuses whose meaning is not confirmed stay configurable and are not given a group here.</p>
        </div>
        <form className="mt-4 grid gap-3 sm:grid-cols-[1fr_16rem_auto] sm:items-end" onSubmit={onSubmit}>
          <label className="block text-sm font-medium text-slate-700">
            New status name
            <input className={adminField} value={label} onChange={(event) => setLabel(event.target.value)} />
          </label>
          <label className="block text-sm font-medium text-slate-700">
            Rate group
            <select className={adminField} value={rateGroup} onChange={(event) => setRateGroup(event.target.value)}>
              <option value="">Unconfirmed</option>
              <option value="1">Group 1</option>
              <option value="2">Group 2</option>
              <option value="3">Group 3</option>
            </select>
          </label>
          <button type="submit" className={adminPrimary}>Add status</button>
        </form>
        {error ? <p className="mt-3 text-sm text-rose-700" role="alert">{error}</p> : null}
      </section>
      <section className="overflow-x-auto rounded-xl border border-slate-200 bg-white shadow-sm">
        <table className="min-w-[880px] text-left text-sm">
          <thead className="border-b border-slate-200 text-xs uppercase tracking-wide text-slate-500">
            <tr>
              <th scope="col" className="px-4 py-3 font-medium">Status</th>
              <th scope="col" className="px-4 py-3 font-medium">Rate group</th>
              <th scope="col" className="px-4 py-3 font-medium">Effect</th>
              <th scope="col" className="px-4 py-3 font-medium">New records</th>
              <th scope="col" className="px-4 py-3 font-medium">Configure</th>
            </tr>
          </thead>
          <tbody>
            {statuses.map((status) => {
              const legacy = isLegacySubstitution(status);
              const confirmed = ["confirmed", "makeup", "extra", "collab", "add", "special", "absent"].includes(status.code);
              return (
                <tr key={status.id} className="border-b border-slate-100 last:border-b-0">
                  <td className="px-4 py-3 font-medium text-slate-900">{status.label}</td>
                  <td className="px-4 py-3 text-slate-600">{status.rateGroup ? GROUP_LABEL[String(status.rateGroup)] : "Unconfirmed"}</td>
                  <td className="px-4 py-3 text-slate-600">{groupEffect(status.rateGroup)}</td>
                  <td className="px-4 py-3 text-slate-600">{status.selectableForNewRecords && !legacy ? "Offered" : "Hidden"}</td>
                  <td className="px-4 py-3">
                    {legacy ? (
                      <p className="text-xs text-slate-500">Legacy substitution stays hidden.</p>
                    ) : confirmed ? (
                      <p className="text-xs text-slate-500">Confirmed group.</p>
                    ) : (
                      <select
                        className="h-9 rounded-lg border border-slate-300 px-2 text-sm"
                        value={status.rateGroup ?? ""}
                        aria-label={`Rate group for ${status.label}`}
                        onChange={(event) => {
                          const value = event.target.value;
                          const group: AttendanceRateGroup | null =
                            value === "1" || value === "2" || value === "3" ? (Number(value) as AttendanceRateGroup) : null;
                          try {
                            saveAttendanceStatus({ id: status.id, label: status.label, rateGroup: group });
                            pushToast(`${status.label} updated.`);
                          } catch (caught) {
                            pushToast(adminErrorMessage(caught), "error");
                          }
                        }}
                      >
                        <option value="">Unconfirmed</option>
                        <option value="1">Group 1</option>
                        <option value="2">Group 2</option>
                        <option value="3">Group 3</option>
                      </select>
                    )}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </section>
    </div>
  );
}
