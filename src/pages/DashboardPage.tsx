import type { ReactNode } from "react";
import { Link } from "react-router-dom";
import { Bell, BookOpen, CalendarDays, CircleAlert, CircleCheck, Clock3, GraduationCap, Receipt, UserCheck, Users } from "lucide-react";
import type { LucideIcon } from "lucide-react";
import { EmptyState } from "../components/ui/EmptyState";
import { useAccess } from "../hooks/useAccess";
import { useDomain } from "../hooks/useDomain";
import { useSession } from "../hooks/useSession";
import { selectDashboard, type DashboardCourseRow } from "../services/domain/dashboard";
import { formatDate, formatSatang, todayISO } from "../utils/format";

export function DashboardPage() {
  const { snapshot } = useDomain();
  const { user } = useSession();
  const { can } = useAccess();
  const today = todayISO();
  const model = selectDashboard(snapshot, today);
  const canFinance = can("finance.view");
  const canSchedule = can("schedules.view");
  const isAdmin = user?.role === "admin" && user.accountStatus === "active";

  return (
    <div className="space-y-6 p-4 sm:p-6 lg:p-8">
      <header>
        <h1 className="text-2xl font-semibold tracking-tight text-slate-900">Dashboard</h1>
        <p className="mt-1 max-w-3xl text-sm text-slate-500">
          Counts come from the shared records for {formatDate(today)}. Near completion means {model.thresholds.nearCompletionRemainingMinutes} remaining minutes or fewer, and expiry notices use {model.thresholds.expiryWarningDays} days. Both are prototype defaults.
        </p>
      </header>
      <section aria-label="Summary" className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <SummaryCard to="/students?status=active" label="Active students" value={String(model.activeStudents)} icon={UserCheck} />
        {canSchedule ? <SummaryCard to={`/schedule?date=${today}`} label="Today's classes" value={String(model.todayClasses)} icon={CalendarDays} /> : null}
        <SummaryCard to="/courses?status=in_progress" label="Active courses" value={String(model.activeCourses)} icon={BookOpen} />
        <SummaryCard to="/courses?status=completed" label="Completed courses" value={String(model.completedCourses)} icon={CircleCheck} />
        <SummaryCard to="/courses?attention=expiry" label="Approaching expiry" value={String(model.approachingExpiry)} icon={Clock3} />
        <SummaryCard to="/courses?status=expired" label="Expired incomplete" value={String(model.expiredIncomplete)} icon={CircleAlert} />
        {canFinance ? <SummaryCard to="/receipts?tab=outstanding" label="Outstanding tuition" value={`${formatSatang(model.outstandingSatang)} THB`} icon={Receipt} /> : null}
        {isAdmin ? <SummaryCard to="/staff?status=pending" label="Pending staff approvals" value={String(model.pendingApprovals)} icon={Users} /> : null}
      </section>
      <div className="grid gap-4 xl:grid-cols-2">
        {canSchedule ? (
          <Panel title="Today's schedule" empty={model.todaySchedule.length === 0} emptyTitle="No classes today" emptyDescription="Classes scheduled for today will appear here." icon={CalendarDays}>
            <ul className="divide-y divide-slate-100">
              {model.todaySchedule.map((row) => (
                <li key={row.id}>
                  <Link className="block px-4 py-3 hover:bg-slate-50" to={`/schedule?date=${today}`}>
                    <span className="block text-sm font-medium text-slate-900">{row.time} · {row.title}</span>
                    <span className="block text-sm text-slate-500">{row.detail}</span>
                  </Link>
                </li>
              ))}
            </ul>
          </Panel>
        ) : null}
        <Panel title="Recently completed courses" empty={model.recentCompleted.length === 0} emptyTitle="No completed courses" emptyDescription="Completed courses will appear here." icon={CircleCheck}>
          <CourseList rows={model.recentCompleted} to="/courses?status=completed" />
        </Panel>
        <Panel title="Courses requiring an admin decision" empty={model.adminDecisions.length === 0} emptyTitle="No unresolved expiry" emptyDescription="Expired courses without a final charge will appear here." icon={CircleAlert}>
          <CourseList rows={model.adminDecisions} to="/courses?attention=unresolved" />
        </Panel>
        {canFinance ? (
          <Panel title="Outstanding payments" empty={model.outstanding.length === 0} emptyTitle="No outstanding tuition" emptyDescription="Students with an unpaid invoice balance will appear here." icon={Receipt}>
            <ul className="divide-y divide-slate-100">
              {model.outstanding.map((row) => (
                <li key={row.studentId}>
                  <Link className="flex items-center justify-between gap-3 px-4 py-3 hover:bg-slate-50" to={`/receipts?tab=outstanding&student=${row.studentId}`}>
                    <span>
                      <span className="block text-sm font-medium text-slate-900">{row.name}</span>
                      <span className="block text-sm text-slate-500">{row.code}</span>
                    </span>
                    <span className="text-sm font-medium text-slate-900">{formatSatang(row.amountSatang)} THB</span>
                  </Link>
                </li>
              ))}
            </ul>
          </Panel>
        ) : null}
        <Panel title="Recent activity" empty={model.activity.length === 0} emptyTitle="No activity yet" emptyDescription="Audit entries from the shared records will appear here." icon={GraduationCap}>
          <ul className="divide-y divide-slate-100">
            {model.activity.map((row) => (
              <li key={row.id} className="px-4 py-3">
                <p className="text-sm text-slate-900">{row.summary}</p>
                <p className="text-xs text-slate-500">{formatDate(row.at)}</p>
              </li>
            ))}
          </ul>
        </Panel>
        {canFinance ? (
          <Panel title="Billing discrepancies" empty={model.discrepancies.length === 0} emptyTitle="No billing discrepancies" emptyDescription="Issued documents are left unchanged when learning or billing data moves." icon={Bell}>
            <ul className="divide-y divide-slate-100">
              {model.discrepancies.map((row) => (
                <li key={row.id}>
                  <Link className="block px-4 py-3 text-sm text-slate-800 hover:bg-slate-50" to={row.to}>{row.summary}</Link>
                </li>
              ))}
            </ul>
          </Panel>
        ) : null}
      </div>
      <section className="rounded-xl border border-slate-200 bg-white shadow-sm" aria-label="Course notifications">
        <header className="border-b border-slate-200 px-4 py-3">
          <h2 className="text-base font-semibold text-slate-900">Course notifications</h2>
        </header>
        <div className="grid gap-4 p-4 lg:grid-cols-2">
          <NoticeGroup title="Near completion" rows={model.nearCompletion} to="/courses?attention=near" />
          <NoticeGroup title="Approaching expiry" rows={model.approaching} to="/courses?attention=expiry" />
          <NoticeGroup title="Expired before completion" rows={model.expired} to="/courses?status=expired" />
          <NoticeGroup title="Completed and ready for billing" rows={model.readyForBilling} to="/courses?attention=billing" />
        </div>
      </section>
    </div>
  );
}

function SummaryCard({ to, label, value, icon: Icon }: { to: string; label: string; value: string; icon: LucideIcon }) {
  return (
    <Link to={to} className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm outline-none hover:border-indigo-200 focus-visible:ring-2 focus-visible:ring-indigo-500">
      <span className="flex items-start justify-between gap-3">
        <span>
          <span className="block text-sm font-medium text-slate-500">{label}</span>
          <span className="mt-2 block text-3xl font-semibold tracking-tight text-slate-900">{value}</span>
        </span>
        <span className="flex size-10 items-center justify-center rounded-lg bg-indigo-50 text-indigo-600">
          <Icon className="size-5" aria-hidden="true" />
        </span>
      </span>
    </Link>
  );
}

function Panel({ title, children, empty, emptyTitle, emptyDescription, icon }: { title: string; children: ReactNode; empty: boolean; emptyTitle: string; emptyDescription: string; icon: LucideIcon }) {
  return (
    <section className="overflow-hidden rounded-xl border border-slate-200 bg-white shadow-sm">
      <header className="border-b border-slate-200 px-4 py-3">
        <h2 className="text-base font-semibold text-slate-900">{title}</h2>
      </header>
      {empty ? <EmptyState icon={icon} title={emptyTitle} description={emptyDescription} /> : children}
    </section>
  );
}

function CourseList({ rows, to }: { rows: DashboardCourseRow[]; to: string }) {
  return (
    <ul className="divide-y divide-slate-100">
      {rows.map((row) => (
        <li key={row.id}>
          <Link className="block px-4 py-3 hover:bg-slate-50" to={to}>
            <span className="block text-sm font-medium text-slate-900">{row.studentName} · {row.label}</span>
            <span className="block text-sm text-slate-500">{row.studentCode} · {row.detail}</span>
          </Link>
        </li>
      ))}
    </ul>
  );
}

function NoticeGroup({ title, rows, to }: { title: string; rows: DashboardCourseRow[]; to: string }) {
  return (
    <section>
      <h3 className="text-sm font-semibold text-slate-900">{title}</h3>
      {rows.length === 0 ? <p className="mt-2 text-sm text-slate-500">None for the current prototype thresholds.</p> : (
        <ul className="mt-2 space-y-2">
          {rows.slice(0, 4).map((row) => (
            <li key={row.id}>
              <Link className="block rounded-lg border border-slate-200 px-3 py-2 hover:bg-slate-50" to={to}>
                <span className="block text-sm font-medium text-slate-900">{row.studentName} · {row.label}</span>
                <span className="block text-xs text-slate-500">{row.detail}</span>
              </Link>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
