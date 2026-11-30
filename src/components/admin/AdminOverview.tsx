import { selectAdminOverview } from "../../services/domain/adminCatalog";
import { useDomain } from "../../hooks/useDomain";
import { adminCard } from "./adminStyles";

export function AdminOverview() {
  const { snapshot } = useDomain();
  const overview = selectAdminOverview(snapshot);

  return (
    <div className="space-y-6">
      <section aria-label="Admin summary" className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <article className={adminCard}>
          <h2 className="text-sm font-medium text-slate-500">Total staff</h2>
          <p className="mt-2 text-3xl font-semibold text-slate-900">{overview.staffCount}</p>
        </article>
        <article className={adminCard}>
          <h2 className="text-sm font-medium text-slate-500">Pending approvals</h2>
          <p className="mt-2 text-3xl font-semibold text-slate-900">{overview.pendingApprovals}</p>
        </article>
        <article className={adminCard}>
          <h2 className="text-sm font-medium text-slate-500">Active students</h2>
          <p className="mt-2 text-3xl font-semibold text-slate-900">{overview.activeStudents}</p>
        </article>
        <article className={adminCard}>
          <h2 className="text-sm font-medium text-slate-500">Courses</h2>
          <p className="mt-2 text-3xl font-semibold text-slate-900">{overview.courseCount}</p>
        </article>
      </section>
      <section className={adminCard}>
        <h2 className="text-base font-semibold text-slate-900">Courses by subject</h2>
        <p className="mt-1 text-sm text-slate-500">Math and Math Adv. stay separate. Online is not a subject.</p>
        {overview.subjectCounts.length === 0 ? (
          <p className="mt-4 text-sm text-slate-500">No courses yet.</p>
        ) : (
          <ul className="mt-4 divide-y divide-slate-100">
            {overview.subjectCounts.map((subject) => (
              <li key={subject.id} className="flex items-center justify-between py-2 text-sm">
                <span className="font-medium text-slate-800">{subject.name}</span>
                <span className="text-slate-500">{subject.count}</span>
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}
