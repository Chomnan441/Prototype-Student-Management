import { useMemo, useState } from "react";
import type { ReactElement } from "react";
import { Link } from "react-router-dom";
import type { KeyboardEvent } from "react";
import { CalendarDays, ClipboardList, GraduationCap, History, Receipt, UserRound } from "lucide-react";
import { PdfButtons } from "../documents/PdfButtons";
import { InvoicePdf, LearningReportPdf, ReceiptPdf, WeeklySchedulePdf } from "../documents/PdfDocuments";
import { useDomain } from "../../hooks/useDomain";
import { buildInvoiceDocument, buildLearningReport, buildReceiptDocument, buildWeeklyScheduleDocument } from "../../services/documents/documentModels";
import { selectStudentProfile, type ProfileCourse, type ProfileLearningRow, type StudentProfileView } from "../../services/domain/studentProfile";
import { startOfWeek } from "../../services/domain/schedule";
import type { Student } from "../../types";
import { cn } from "../../utils/cn";
import { displayValue, formatDate, formatSatang, todayISO } from "../../utils/format";
import { EmptyState } from "../ui/EmptyState";

type TabId = "overview" | "courses" | "schedule" | "learning" | "history" | "billing" | "documents";

const TABS: Array<{ id: TabId; label: string }> = [
  { id: "overview", label: "Overview" },
  { id: "courses", label: "Current Courses" },
  { id: "schedule", label: "Schedule" },
  { id: "learning", label: "Learning History" },
  { id: "history", label: "Course History" },
  { id: "billing", label: "Billing" },
  { id: "documents", label: "Documents" },
];

const STATUS_LABEL = {
  planned: "Planned",
  in_progress: "In Progress",
  completed: "Completed",
  expired: "Expired",
  closed: "Closed",
} as const;

export function StudentProfileTabs({
  student,
  canSchedule,
  canFinance,
  canIssue,
  canRecordPayment,
  canCancelReceipt,
}: {
  student: Student;
  canSchedule: boolean;
  canFinance: boolean;
  canIssue: boolean;
  canRecordPayment: boolean;
  canCancelReceipt: boolean;
}) {
  const { snapshot } = useDomain();
  const [active, setActive] = useState<TabId>("overview");
  const profile = useMemo(() => selectStudentProfile(snapshot, student.id), [snapshot, student.id]);

  function onKeyDown(event: KeyboardEvent<HTMLDivElement>) {
    const currentIndex = TABS.findIndex((tab) => tab.id === active);
    if (event.key !== "ArrowRight" && event.key !== "ArrowLeft" && event.key !== "Home" && event.key !== "End") return;
    event.preventDefault();
    const nextIndex =
      event.key === "Home" ? 0 : event.key === "End" ? TABS.length - 1 : (currentIndex + (event.key === "ArrowRight" ? 1 : -1) + TABS.length) % TABS.length;
    const next = TABS[nextIndex];
    if (!next) return;
    setActive(next.id);
    document.getElementById(`student-tab-${next.id}`)?.focus();
  }

  if (!profile) return null;

  return (
    <section className="mt-6 overflow-hidden rounded-xl border border-slate-200 bg-white shadow-sm">
      <div role="tablist" aria-label="Student profile sections" className="flex gap-1 overflow-x-auto border-b border-slate-200 px-2" onKeyDown={onKeyDown}>
        {TABS.map((tab) => {
          const selected = tab.id === active;
          return (
            <button
              key={tab.id}
              id={`student-tab-${tab.id}`}
              type="button"
              role="tab"
              aria-selected={selected}
              aria-controls={`student-panel-${tab.id}`}
              tabIndex={selected ? 0 : -1}
              className={cn(
                "shrink-0 border-b-2 px-3 py-3 text-sm font-medium outline-none focus-visible:ring-2 focus-visible:ring-indigo-500",
                selected ? "border-indigo-600 text-indigo-700" : "border-transparent text-slate-500 hover:text-slate-800",
              )}
              onClick={() => setActive(tab.id)}
            >
              {tab.label}
            </button>
          );
        })}
      </div>
      <div id={`student-panel-${active}`} role="tabpanel" aria-labelledby={`student-tab-${active}`} className="p-5">
        {active === "overview" ? <Overview profile={profile} /> : null}
        {active === "courses" ? <CourseList courses={profile.currentCourses} emptyTitle="No current courses" emptyDescription="Planned and in-progress courses will appear here." /> : null}
        {active === "schedule" ? <SchedulePanel profile={profile} allowed={canSchedule} /> : null}
        {active === "learning" ? <LearningPanel profile={profile} /> : null}
        {active === "history" ? <CourseList courses={profile.historyCourses} emptyTitle="No course history" emptyDescription="Completed, closed, and expired courses will appear here." history /> : null}
        {active === "billing" ? (
          <BillingPanel
            profile={profile}
            allowed={canFinance}
            canIssue={canIssue}
            canRecordPayment={canRecordPayment}
            canCancelReceipt={canCancelReceipt}
          />
        ) : null}
        {active === "documents" ? <DocumentsPanel profile={profile} canSchedule={canSchedule} canFinance={canFinance} /> : null}
      </div>
    </section>
  );
}

function Overview({ profile }: { profile: StudentProfileView }) {
  const { student } = profile;
  const items = [
    { label: "First name", value: student.firstName },
    { label: "Surname", value: displayValue(student.lastName) },
    { label: "Nickname", value: displayValue(student.nickname) },
    { label: "Student code", value: student.studentCode },
    { label: "Parent name", value: displayValue(student.parentName) },
    { label: "Parent phone", value: displayValue(student.phone) },
    { label: "Registration date", value: formatDate(student.registrationDate) },
    { label: "Active courses", value: String(profile.currentCourses.length) },
    { label: "Outstanding opening", value: moneyOrUnknown(profile.outstandingOpeningSatang) },
    { label: "Unpaid invoices", value: `${formatSatang(profile.invoiceOutstandingSatang)} THB` },
    { label: "Prepaid credit", value: moneyOrUnknown(profile.prepaidCreditSatang) },
  ];
  return (
    <div className="space-y-6">
      <section aria-label="Personal information">
        <h2 className="mb-3 flex items-center gap-2 text-sm font-medium text-slate-500"><UserRound className="size-4" aria-hidden="true" />Personal and parent information</h2>
        <dl className="grid gap-4 sm:grid-cols-2">
          {items.map((item) => (
            <div key={item.label} className="rounded-lg border border-slate-200 px-4 py-3">
              <dt className="text-xs font-medium uppercase tracking-wide text-slate-500">{item.label}</dt>
              <dd className="mt-1 text-sm font-medium text-slate-900">{item.value}</dd>
            </div>
          ))}
          <div className="rounded-lg border border-slate-200 px-4 py-3 sm:col-span-2">
            <dt className="text-xs font-medium uppercase tracking-wide text-slate-500">Internal notes</dt>
            <dd className="mt-1 text-sm leading-6 text-slate-700">{student.note.trim() ? student.note : "No notes recorded."}</dd>
          </div>
        </dl>
      </section>
      <section aria-label="Upcoming learning">
        <h2 className="text-sm font-semibold text-slate-900">Upcoming learning sessions</h2>
        {profile.upcoming.length === 0 ? <p className="mt-2 text-sm text-slate-500">No upcoming sessions.</p> : <SessionList rows={profile.upcoming.slice(0, 5)} />}
      </section>
    </div>
  );
}

function CourseList({ courses, emptyTitle, emptyDescription, history = false }: { courses: ProfileCourse[]; emptyTitle: string; emptyDescription: string; history?: boolean }) {
  if (courses.length === 0) return <EmptyState icon={history ? History : GraduationCap} title={emptyTitle} description={emptyDescription} />;
  return (
    <div className="grid gap-4 xl:grid-cols-2">
      {courses.map((item) => <CourseCard key={item.course.id} item={item} />)}
    </div>
  );
}

function CourseCard({ item }: { item: ProfileCourse }) {
  const percent = Math.min(100, Math.round((item.facts.completedMainMinutes / (item.course.targetHours * 60)) * 100));
  return (
    <article className="rounded-xl border border-slate-200 p-4">
      <header className="flex items-start justify-between gap-3">
        <h3 className="font-semibold text-slate-900">{item.subjectName} · Course {item.course.courseNumber}</h3>
        <span className="rounded-full bg-slate-100 px-2 py-0.5 text-xs font-medium text-slate-700">{STATUS_LABEL[item.course.lifecycleStatus]}</span>
      </header>
      <progress className="mt-3 h-2 w-full accent-indigo-600" max={item.course.targetHours * 60} value={Math.min(item.facts.completedMainMinutes, item.course.targetHours * 60)} aria-label={`${percent}% of main hours`} />
      <dl className="mt-3 grid gap-2 text-sm text-slate-600 sm:grid-cols-2">
        <Fact label="Target" value={`${item.course.targetHours} h`} />
        <Fact label="Completed" value={hours(item.facts.completedMainMinutes)} />
        <Fact label="Remaining" value={hours(item.facts.remainingMainMinutes)} />
        <Fact label="Payment" value={item.facts.paymentLabel} />
        <Fact label="First learning" value={item.course.firstLearningDate ? formatDate(item.course.firstLearningDate) : "Not started"} />
        <Fact label="Expiry" value={item.course.expiryDate ? formatDate(item.course.expiryDate) : "None"} />
      </dl>
      <h4 className="mt-4 text-xs font-semibold uppercase tracking-wide text-slate-500">Main hours</h4>
      <p className="mt-1 text-sm text-slate-700">Confirmed {hours(item.hours.confirmed)} · Make-up {hours(item.hours.makeup)} · Extra {hours(item.hours.extra)}</p>
      <h4 className="mt-3 text-xs font-semibold uppercase tracking-wide text-slate-500">Additional hours</h4>
      <p className="mt-1 text-sm text-slate-700">Collab {hours(item.hours.collab)} · Add {hours(item.hours.add)} · Special {hours(item.hours.special)}</p>
      <p className="mt-3 text-sm text-slate-700">Online {hours(item.facts.onlineMinutes)} · On-site {hours(item.facts.onSiteMinutes)} · Unknown history {hours(item.unknownMinutes)}</p>
      <p className="mt-2 text-sm text-slate-700">Additional fees {item.additionalFeesSatang === null ? "Not recorded" : `${formatSatang(item.additionalFeesSatang)} THB`}</p>
      <p className="text-sm text-slate-700">Total course charge {item.totalChargeSatang === null ? "Not recorded" : `${formatSatang(item.totalChargeSatang)} THB`} · {item.chargeSource}</p>
      <p className="mt-2 text-xs leading-5 text-slate-500">{item.rateSummary}</p>
    </article>
  );
}

function SchedulePanel({ profile, allowed }: { profile: StudentProfileView; allowed: boolean }) {
  const { snapshot } = useDomain();
  const schedule = buildWeeklyScheduleDocument(snapshot, profile.student.id, startOfWeek(todayISO()));
  if (!allowed) return <EmptyState icon={CalendarDays} title="Schedule is hidden" description="This account cannot view schedules." />;
  return (
    <div className="space-y-3">
      {schedule ? <div className="flex justify-end"><PdfButtons filename={`${profile.student.studentCode}-schedule.pdf`} title="Weekly schedule" document={<WeeklySchedulePdf model={schedule} />} downloadLabel="Download PDF" /></div> : null}
      {profile.upcoming.length === 0 ? <EmptyState icon={CalendarDays} title="No upcoming classes" description="Future classes from the weekly schedule will appear here." /> : <SessionList rows={profile.upcoming} />}
    </div>
  );
}

function SessionList({ rows }: { rows: StudentProfileView["upcoming"] }) {
  return (
    <div className="overflow-x-auto">
      <table className="min-w-[760px] w-full text-left text-sm">
        <thead className="border-b border-slate-200 text-xs uppercase tracking-wide text-slate-500">
          <tr>
            <th className="py-2 pr-4 font-medium" scope="col">Date</th>
            <th className="py-2 pr-4 font-medium" scope="col">Time</th>
            <th className="py-2 pr-4 font-medium" scope="col">Subject</th>
            <th className="py-2 pr-4 font-medium" scope="col">Teacher</th>
            <th className="py-2 pr-4 font-medium" scope="col">Mode</th>
            <th className="py-2 pr-4 font-medium" scope="col">Location</th>
            <th className="py-2 font-medium" scope="col">Classmates</th>
          </tr>
        </thead>
        <tbody className="divide-y divide-slate-100">
          {rows.map((row) => (
            <tr key={row.id}>
              <td className="py-3 pr-4">{formatDate(row.date)}</td>
              <td className="py-3 pr-4">{row.startTime}–{row.endTime}</td>
              <td className="py-3 pr-4 font-medium text-slate-900">{row.subjectName}</td>
              <td className="py-3 pr-4">{row.teacherNames}</td>
              <td className="py-3 pr-4">{row.learningMode}</td>
              <td className="py-3 pr-4">{row.location || "—"}</td>
              <td className="py-3">{row.classmates}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function LearningPanel({ profile }: { profile: StudentProfileView }) {
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const [subjectId, setSubjectId] = useState("all");
  const [courseId, setCourseId] = useState("all");
  const [teacherId, setTeacherId] = useState("all");
  const [statusId, setStatusId] = useState("all");
  const [mode, setMode] = useState("all");
  const subjects = unique(profile.learning.map((row) => ({ value: row.subjectId, label: row.subjectName })));
  const courses = unique(profile.learning.filter((row) => row.courseId).map((row) => ({ value: row.courseId, label: row.courseLabel })));
  const teachers = unique(profile.learning.flatMap((row) => row.teacherIds.map((id, index) => ({ value: id, label: row.teacherNames.split(", ")[index] ?? id }))));
  const statuses = unique(profile.learning.map((row) => ({ value: row.statusId, label: row.statusLabel })));
  const rows = profile.learning.filter((row) => {
    if (from && row.date < from) return false;
    if (to && row.date > to) return false;
    if (subjectId !== "all" && row.subjectId !== subjectId) return false;
    if (courseId !== "all" && row.courseId !== courseId) return false;
    if (teacherId !== "all" && !row.teacherIds.includes(teacherId)) return false;
    if (statusId !== "all" && row.statusId !== statusId) return false;
    if (mode !== "all" && row.learningMode !== mode) return false;
    return true;
  });
  return (
    <div className="space-y-4">
      <div className="grid gap-3 md:grid-cols-3">
        <label className="text-sm font-medium text-slate-700">From<input className="mt-1 h-10 w-full rounded-lg border border-slate-300 px-3" type="date" value={from} onChange={(event) => setFrom(event.target.value)} /></label>
        <label className="text-sm font-medium text-slate-700">To<input className="mt-1 h-10 w-full rounded-lg border border-slate-300 px-3" type="date" value={to} onChange={(event) => setTo(event.target.value)} /></label>
        <Select label="Subject" value={subjectId} onChange={setSubjectId} options={[{ value: "all", label: "All subjects" }, ...subjects]} />
        <Select label="Course" value={courseId} onChange={setCourseId} options={[{ value: "all", label: "All courses" }, ...courses]} />
        <Select label="Teacher" value={teacherId} onChange={setTeacherId} options={[{ value: "all", label: "All teachers" }, ...teachers]} />
        <Select label="Status" value={statusId} onChange={setStatusId} options={[{ value: "all", label: "All statuses" }, ...statuses]} />
        <Select label="Learning mode" value={mode} onChange={setMode} options={[{ value: "all", label: "All modes" }, { value: "Online", label: "Online" }, { value: "On-site", label: "On-site" }]} />
      </div>
      {rows.length === 0 ? <EmptyState icon={ClipboardList} title="No learning records" description="Records that match these filters will appear here." /> : (
        <div className="overflow-x-auto">
          <table className="min-w-[980px] w-full text-left text-sm">
            <thead className="border-b border-slate-200 text-xs uppercase tracking-wide text-slate-500">
              <tr>
                <th className="py-2 pr-3 font-medium" scope="col">Date</th>
                <th className="py-2 pr-3 font-medium" scope="col">Learning</th>
                <th className="py-2 pr-3 font-medium" scope="col">Duration</th>
                <th className="py-2 pr-3 font-medium" scope="col">Rate</th>
                <th className="py-2 pr-3 font-medium" scope="col">Hours</th>
                <th className="py-2 font-medium" scope="col">Audit</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {rows.map((row) => <LearningRow key={row.id} row={row} />)}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}

function LearningRow({ row }: { row: ProfileLearningRow }) {
  return (
    <tr>
      <td className="py-3 pr-3">{formatDate(row.date)}<br />{row.startTime}–{row.endTime}</td>
      <td className="py-3 pr-3">{row.subjectName} · {row.courseLabel}<br />{row.teacherNames} · {row.learningMode} · {row.statusLabel}{row.location ? <><br />{row.location}</> : null}</td>
      <td className="py-3 pr-3">{hours(row.durationMinutes)}</td>
      <td className="py-3 pr-3">{row.rateLabel}</td>
      <td className="py-3 pr-3">Main {hours(row.mainMinutes)}<br />Additional {hours(row.additionalMinutes)}</td>
      <td className="py-3 text-xs text-slate-500">Created {formatDate(row.createdAt.slice(0, 10))} by {row.createdBy}<br />Updated {formatDate(row.updatedAt.slice(0, 10))} by {row.updatedBy}</td>
    </tr>
  );
}

function BillingPanel({
  profile,
  allowed,
  canIssue,
  canRecordPayment,
  canCancelReceipt,
}: {
  profile: StudentProfileView;
  allowed: boolean;
  canIssue: boolean;
  canRecordPayment: boolean;
  canCancelReceipt: boolean;
}) {
  if (!allowed) return <EmptyState icon={Receipt} title="Billing is hidden" description="This account cannot view financial information." />;
  return (
    <div className="space-y-6">
      <dl className="grid gap-3 sm:grid-cols-3">
        <Fact label="Outstanding opening" value={moneyOrUnknown(profile.outstandingOpeningSatang)} />
        <Fact label="Unpaid invoices" value={`${formatSatang(profile.invoiceOutstandingSatang)} THB`} />
        <Fact label="Prepaid credit" value={moneyOrUnknown(profile.prepaidCreditSatang)} />
      </dl>
      {profile.discrepancies.length > 0 ? (
        <section className="rounded-lg border border-amber-200 bg-amber-50 p-3" aria-label="Financial warnings">
          <h2 className="text-sm font-semibold text-amber-900">Discrepancy warnings</h2>
          <ul className="mt-2 list-disc pl-5 text-sm text-amber-800">{profile.discrepancies.map((warning) => <li key={warning}>{warning}</li>)}</ul>
        </section>
      ) : null}
      <RecordList title="Invoices" empty="No invoices." rows={profile.invoices.map((invoice) => `${formatDate(invoice.issuedAt.slice(0, 10))} · ${formatSatang(invoice.totalSatang)} THB · ${invoice.descriptions}`)} />
      <RecordList title="Payments" empty="No payments." rows={profile.payments.map((payment) => `${formatDate(payment.paidAt.slice(0, 10))} · ${formatSatang(payment.amountSatang)} THB · allocated ${formatSatang(payment.allocatedSatang)} THB`)} />
      <RecordList title="Receipts" empty="No receipts." rows={profile.receipts.map((receipt) => `${receipt.code} · ${formatDate(receipt.issuedAt.slice(0, 10))} · ${formatSatang(receipt.amountSatang)} THB · ${receipt.summary}`)} />
      <div className="flex flex-wrap gap-2">
        {canIssue ? <Link className="inline-flex h-10 items-center rounded-lg border border-slate-300 px-3 text-sm" to={`/receipts?student=${profile.student.id}&tab=receipts`}>Issue receipt</Link> : null}
        {canRecordPayment ? <Link className="inline-flex h-10 items-center rounded-lg border border-slate-300 px-3 text-sm" to={`/receipts?student=${profile.student.id}&tab=payments`}>Record payment</Link> : null}
        {canCancelReceipt ? <Link className="inline-flex h-10 items-center rounded-lg border border-slate-300 px-3 text-sm" to={`/receipts?student=${profile.student.id}&tab=receipts`}>Cancel receipt</Link> : null}
      </div>
    </div>
  );
}

function DocumentsPanel({ profile, canSchedule, canFinance }: { profile: StudentProfileView; canSchedule: boolean; canFinance: boolean }) {
  const { snapshot } = useDomain();
  const schedule = canSchedule ? buildWeeklyScheduleDocument(snapshot, profile.student.id, startOfWeek(todayISO())) : null;
  const learning = buildLearningReport(snapshot, profile.student.id);
  const invoices = canFinance ? snapshot.invoices.filter((invoice) => invoice.deletedAt === null && invoice.studentId === profile.student.id) : [];
  const receiptIds = new Set(profile.receipts.map((receipt) => receipt.id));
  const receipts = canFinance ? snapshot.receipts.filter((receipt) => receipt.deletedAt === null && receiptIds.has(receipt.id)) : [];
  return (
    <div className="space-y-4">
      {schedule ? <DocumentRow label={`Weekly schedule · ${schedule.week}`} filename={`${profile.student.studentCode}-schedule.pdf`} title="Weekly schedule" document={<WeeklySchedulePdf model={schedule} />} /> : <p className="text-sm text-slate-500">The weekly schedule PDF needs schedule permission.</p>}
      {learning ? <DocumentRow label="Learning report" filename={`${profile.student.studentCode}-learning.pdf`} title="Learning report" document={<LearningReportPdf model={learning} />} /> : null}
      {canFinance ? invoices.map((invoice) => {
        const model = buildInvoiceDocument(snapshot, invoice.id);
        return model ? <DocumentRow key={invoice.id} label={`Invoice ${model.number}`} filename={`${model.number}.pdf`} title={model.number} document={<InvoicePdf model={model} />} /> : null;
      }) : <p className="text-sm text-slate-500">Invoices and receipts need finance permission.</p>}
      {canFinance && invoices.length === 0 ? <p className="text-sm text-slate-500">No invoices.</p> : null}
      {receipts.map((receipt) => {
        const model = buildReceiptDocument(snapshot, receipt.id);
        return model ? <DocumentRow key={receipt.id} label={`Receipt ${model.number}${receipt.cancelledAt ? " · Cancelled" : ""}`} filename={`${model.number}.pdf`} title={model.number} document={<ReceiptPdf model={model} />} /> : null;
      })}
    </div>
  );
}

function DocumentRow({ label, filename, title, document }: { label: string; filename: string; title: string; document: ReactElement }) {
  return (
    <article className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-200 px-4 py-3">
      <h2 className="text-sm font-medium text-slate-800">{label}</h2>
      <PdfButtons filename={filename} title={title} document={document} />
    </article>
  );
}

function RecordList({ title, rows, empty }: { title: string; rows: string[]; empty: string }) {
  return (
    <section>
      <h2 className="text-sm font-semibold text-slate-900">{title}</h2>
      {rows.length === 0 ? <p className="mt-1 text-sm text-slate-500">{empty}</p> : <ul className="mt-2 space-y-1 text-sm text-slate-700">{rows.map((row) => <li key={row}>{row}</li>)}</ul>}
    </section>
  );
}

function Select({ label, value, onChange, options }: { label: string; value: string; onChange: (value: string) => void; options: { value: string; label: string }[] }) {
  return (
    <label className="text-sm font-medium text-slate-700">{label}
      <select className="mt-1 h-10 w-full rounded-lg border border-slate-300 bg-white px-3" value={value} onChange={(event) => onChange(event.target.value)}>
        {options.map((option) => <option key={option.value} value={option.value}>{option.label}</option>)}
      </select>
    </label>
  );
}

function Fact({ label, value }: { label: string; value: string }) {
  return <div className="flex justify-between gap-3"><dt>{label}</dt><dd className="text-right text-slate-900">{value}</dd></div>;
}

function hours(minutes: number): string {
  const value = minutes / 60;
  return `${Number.isInteger(value) ? value : value.toFixed(1)} h`;
}

function moneyOrUnknown(satang: number | null): string {
  return satang === null ? "Not recorded" : `${formatSatang(satang)} THB`;
}

function unique(options: { value: string; label: string }[]): { value: string; label: string }[] {
  const seen = new Set<string>();
  return options.filter((option) => {
    if (!option.value || seen.has(option.value)) return false;
    seen.add(option.value);
    return true;
  });
}
