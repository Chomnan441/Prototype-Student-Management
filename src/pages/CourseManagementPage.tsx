import { useMemo, useState } from "react";
import type { FormEvent } from "react";
import { CircleAlert, Pencil, Plus, Trash2 } from "lucide-react";
import { Link, useSearchParams } from "react-router-dom";
import { ConfirmDialog } from "../components/ui/ConfirmDialog";
import { useDomain } from "../hooks/useDomain";
import { useSession } from "../hooks/useSession";
import { useToast } from "../hooks/useToast";
import { describeCourseImpact, presentCourse } from "../services/domain/courseChain";
import { courseMatchesAttention, type CourseAttention } from "../services/domain/dashboard";
import type { CourseLifecycleStatus, StudentCourse, TargetHours } from "../types/domain";
import { TARGET_HOURS } from "../types/domain";
import { displayName, formatDate, formatSatang } from "../utils/format";

const STATUS_LABEL: Record<CourseLifecycleStatus, string> = {
  planned: "Planned",
  in_progress: "In Progress",
  completed: "Completed",
  expired: "Expired",
  closed: "Closed",
};

const fieldClass =
  "mt-1 h-10 w-full rounded-lg border border-slate-300 bg-white px-3 text-sm text-slate-900 outline-none focus-visible:ring-2 focus-visible:ring-indigo-500";

const actionButton =
  "inline-flex h-8 w-full items-center gap-2 rounded-lg border border-slate-200 bg-white px-2.5 text-left text-xs font-medium text-slate-800 outline-none hover:bg-slate-50 focus-visible:ring-2 focus-visible:ring-indigo-500";

function formatHours(minutes: number): string {
  const hours = minutes / 60;
  return Number.isInteger(hours) ? String(hours) : hours.toFixed(1);
}

export function CourseManagementPage() {
  const { snapshot, createNextCourse, updatePlannedCourse, resolveExpiredCourse, deleteCourse } = useDomain();
  const { user } = useSession();
  const { pushToast } = useToast();
  const [params, setParams] = useSearchParams();
  const requestedAttention = params.get("attention");
  const attention: CourseAttention | null = requestedAttention === "expiry" || requestedAttention === "near" || requestedAttention === "unresolved" || requestedAttention === "billing" ? requestedAttention : null;
  const requestedStatus = params.get("status");
  const urlStatus: CourseLifecycleStatus | "all" = requestedStatus === "planned" || requestedStatus === "in_progress" || requestedStatus === "completed" || requestedStatus === "expired" || requestedStatus === "closed" ? requestedStatus : "all";
  const [query, setQuery] = useState("");
  const [subjectId, setSubjectId] = useState("all");
  const [status, setStatusState] = useState<CourseLifecycleStatus | "all">(attention ? "all" : urlStatus);
  const filterKey = `${requestedStatus ?? ""}|${requestedAttention ?? ""}`;
  const [seenFilter, setSeenFilter] = useState(filterKey);
  if (filterKey !== seenFilter) {
    setSeenFilter(filterKey);
    setStatusState(attention ? "all" : urlStatus);
  }
  const [editId, setEditId] = useState("");
  const [editHours, setEditHours] = useState<TargetHours>(20);
  const [resolveId, setResolveId] = useState("");
  const [charge, setCharge] = useState("");
  const [reason, setReason] = useState("");
  const [deleteId, setDeleteId] = useState("");
  const isAdmin = user?.role === "admin" && user.accountStatus === "active";

  const subjects = snapshot.subjects.filter((subject) => subject.deletedAt === null);
  const students = snapshot.students.filter((student) => student.deletedAt === null);
  const courses = useMemo(() => {
    const needle = query.trim().toLowerCase();
    return snapshot.studentCourses
      .filter((course) => course.deletedAt === null)
      .filter((course) => subjectId === "all" || course.subjectId === subjectId)
      .filter((course) => attention ? courseMatchesAttention(snapshot, course, attention) : status === "all" || course.lifecycleStatus === status)
      .filter((course) => {
        if (!needle) return true;
        const student = students.find((row) => row.id === course.studentId);
        const subject = subjects.find((row) => row.id === course.subjectId);
        const haystack = `${student?.studentCode ?? ""} ${student ? displayName(student.nickname, student.firstName) : ""} ${student?.lastName ?? ""} ${subject?.name ?? ""}`.toLowerCase();
        return haystack.includes(needle);
      })
      .sort((left, right) => left.studentId.localeCompare(right.studentId) || left.subjectId.localeCompare(right.subjectId) || left.courseNumber - right.courseNumber);
  }, [attention, query, snapshot, status, students, subjectId, subjects]);

  const expired = snapshot.studentCourses.filter((course) => {
    if (course.deletedAt !== null || course.lifecycleStatus !== "expired") return false;
    return !(snapshot.courseExpiryResolutions ?? []).some((row) => row.deletedAt === null && row.studentCourseId === course.id);
  });

  function run(action: () => void, success: string) {
    try {
      action();
      pushToast(success);
    } catch (caught) {
      pushToast(caught instanceof Error ? caught.message : "That change was refused.", "error");
    }
  }

  function onEdit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    run(() => {
      updatePlannedCourse(editId, editHours);
      setEditId("");
    }, "Planned course updated.");
  }

  function onResolve(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const amount = Number(charge);
    run(() => {
      if (!Number.isFinite(amount) || amount < 0) throw new Error("Enter the final charge in baht.");
      resolveExpiredCourse(resolveId, Math.round(amount * 100), reason);
      setResolveId("");
      setCharge("");
      setReason("");
    }, "Expired course resolution saved. The full course amount was not charged automatically.");
  }

  const deleting = snapshot.studentCourses.find((course) => course.id === deleteId);

  return (
    <div className="space-y-6 p-4 sm:p-6 lg:p-8">
      <header>
        <h1 className="text-2xl font-semibold tracking-tight text-slate-900">Course Management</h1>
        <p className="mt-1 max-w-3xl text-sm text-slate-500">
          Hours come from finalized learning records. A future class stays planned until it is completed. Legacy session
          counts are not used.
        </p>
      </header>

      {isAdmin && expired.length > 0 ? (
        <section className="rounded-xl border border-amber-200 bg-amber-50 p-4" aria-label="Expired courses">
          <h2 className="text-sm font-semibold text-amber-900">Expired courses need an admin decision</h2>
          <p className="mt-1 text-sm text-amber-800">
            {expired.length} incomplete {expired.length === 1 ? "course has" : "courses have"} passed the five-month expiry.
            Learned hours stay as recorded. Enter a custom final charge. The full course amount is not charged automatically.
          </p>
        </section>
      ) : null}

      <section aria-label="Course filters" className="grid gap-3 rounded-xl border border-slate-200 bg-white p-4 shadow-sm sm:grid-cols-3">
        <label className="block text-sm font-medium text-slate-700">
          Student
          <input className={fieldClass} value={query} placeholder="Code, nickname, or name" onChange={(event) => setQuery(event.target.value)} />
        </label>
        <label className="block text-sm font-medium text-slate-700">
          Subject
          <select className={fieldClass} value={subjectId} onChange={(event) => setSubjectId(event.target.value)}>
            <option value="all">All subjects</option>
            {subjects.map((subject) => (
              <option key={subject.id} value={subject.id}>{subject.name}{subject.active ? "" : " (inactive)"}</option>
            ))}
          </select>
        </label>
        <label className="block text-sm font-medium text-slate-700">
          Status
          <select className={fieldClass} value={attention ? "all" : status} onChange={(event) => {
            const value = event.target.value as CourseLifecycleStatus | "all";
            setStatusState(value);
            const next = new URLSearchParams(params);
            next.delete("attention");
            if (value === "all") next.delete("status");
            else next.set("status", value);
            setParams(next, { replace: true });
          }}>
            <option value="all">All statuses</option>
            {Object.entries(STATUS_LABEL).map(([value, label]) => (
              <option key={value} value={value}>{label}</option>
            ))}
          </select>
        </label>
      </section>
      {attention ? <p className="text-sm text-slate-600">Showing the dashboard filter. Choose a status to clear it.</p> : null}

      <section className="overflow-x-auto rounded-xl border border-slate-200 bg-white shadow-sm">
        <table className="min-w-[1180px] text-left text-sm">
          <thead className="border-b border-slate-200 text-xs uppercase tracking-wide text-slate-500">
            <tr>
              <th scope="col" className="px-4 py-3 font-medium">Student</th>
              <th scope="col" className="px-4 py-3 font-medium">Course</th>
              <th scope="col" className="px-4 py-3 font-medium">Main hours</th>
              <th scope="col" className="px-4 py-3 font-medium">Additional</th>
              <th scope="col" className="px-4 py-3 font-medium">Dates</th>
              <th scope="col" className="px-4 py-3 font-medium">Payment</th>
              <th scope="col" className="px-4 py-3 font-medium">Actions</th>
            </tr>
          </thead>
          <tbody>
            {courses.length === 0 ? (
              <tr>
                <td className="px-4 py-8 text-slate-500" colSpan={7}>No courses match these filters.</td>
              </tr>
            ) : null}
            {courses.map((course) => (
              <CourseRow
                key={course.id}
                course={course}
                isAdmin={isAdmin}
                onEdit={() => {
                  setEditId(course.id);
                  setEditHours(course.targetHours);
                }}
                onResolve={() => setResolveId(course.id)}
                onDelete={() => setDeleteId(course.id)}
                onCreateNext={(hours) => run(() => createNextCourse(course.studentId, course.subjectId, hours), "Next course created.")}
              />
            ))}
          </tbody>
        </table>
      </section>

      {editId ? (
        <form className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm" onSubmit={onEdit}>
          <h2 className="text-base font-semibold text-slate-900">Edit planned course</h2>
          <label className="mt-3 block max-w-xs text-sm font-medium text-slate-700">
            Target hours
            <select className={fieldClass} value={editHours} onChange={(event) => setEditHours(Number(event.target.value) as TargetHours)}>
              {TARGET_HOURS.map((hours) => (
                <option key={hours} value={hours}>{hours}</option>
              ))}
            </select>
          </label>
          <div className="mt-4 flex gap-2">
            <button type="submit" className="h-10 rounded-lg bg-indigo-600 px-4 text-sm font-medium text-white">Save</button>
            <button type="button" className="h-10 rounded-lg border border-slate-300 px-4 text-sm" onClick={() => setEditId("")}>Cancel</button>
          </div>
        </form>
      ) : null}

      {resolveId ? (
        <form className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm" onSubmit={onResolve}>
          <h2 className="text-base font-semibold text-slate-900">Expired course resolution</h2>
          <p className="mt-1 text-sm text-slate-500">The learned hours stay. This charge is not written onto an issued invoice or receipt.</p>
          <div className="mt-3 grid gap-3 sm:grid-cols-2">
            <label className="block text-sm font-medium text-slate-700">
              Custom final charge (THB)
              <input className={fieldClass} inputMode="decimal" value={charge} onChange={(event) => setCharge(event.target.value)} />
            </label>
            <label className="block text-sm font-medium text-slate-700">
              Reason
              <input className={fieldClass} value={reason} onChange={(event) => setReason(event.target.value)} />
            </label>
          </div>
          <div className="mt-4 flex gap-2">
            <button type="submit" className="h-10 rounded-lg bg-indigo-600 px-4 text-sm font-medium text-white">Save resolution</button>
            <button type="button" className="h-10 rounded-lg border border-slate-300 px-4 text-sm" onClick={() => setResolveId("")}>Cancel</button>
          </div>
        </form>
      ) : null}

      <ConfirmDialog
        open={Boolean(deleting)}
        title="Delete course"
        description={deleting ? `Delete course ${deleting.courseNumber}? ${describeCourseImpact(snapshot, deleting.id)}` : ""}
        confirmLabel="Delete course"
        tone="danger"
        onConfirm={() => {
          if (!deleting) return;
          run(() => deleteCourse(deleting.id), "Course deleted. Hours were recalculated.");
          setDeleteId("");
        }}
        onCancel={() => setDeleteId("")}
      />
    </div>
  );
}

function CourseRow({
  course,
  isAdmin,
  onEdit,
  onResolve,
  onDelete,
  onCreateNext,
}: {
  course: StudentCourse;
  isAdmin: boolean;
  onEdit: () => void;
  onResolve: () => void;
  onDelete: () => void;
  onCreateNext: (hours: TargetHours) => void;
}) {
  const { snapshot } = useDomain();
  const facts = presentCourse(snapshot, course);
  const student = snapshot.students.find((row) => row.id === course.studentId);
  const subject = snapshot.subjects.find((row) => row.id === course.subjectId);
  const resolution = (snapshot.courseExpiryResolutions ?? []).find((row) => row.deletedAt === null && row.studentCourseId === course.id);
  const flagged = (snapshot.financialImpactFlags ?? []).some((flag) => flag.studentCourseId === course.id);
  const siblings = snapshot.studentCourses.filter(
    (row) => row.deletedAt === null && row.studentId === course.studentId && row.subjectId === course.subjectId,
  );
  const isLatest = siblings.every((row) => row.courseNumber <= course.courseNumber);
  const percent = Math.min(100, Math.round((facts.completedMainMinutes / (course.targetHours * 60)) * 100));

  return (
    <tr className="border-b border-slate-100 align-top last:border-b-0">
      <td className="px-4 py-3">
        {student ? (
          <Link className="font-medium text-indigo-700" to={`/students/${student.id}`}>
            {displayName(student.nickname, student.firstName)}
          </Link>
        ) : (
          "Student"
        )}
        <p className="text-xs text-slate-500">{student?.studentCode}</p>
      </td>
      <td className="px-4 py-3">
        <p className="font-medium text-slate-900">{subject?.name ?? "Subject"} · Course {course.courseNumber}</p>
        <p className="text-xs text-slate-500">{STATUS_LABEL[course.lifecycleStatus]} · target {course.targetHours}h</p>
      </td>
      <td className="px-4 py-3">
        <progress className="h-2 w-36 accent-indigo-600" max={course.targetHours * 60} value={Math.min(facts.completedMainMinutes, course.targetHours * 60)} aria-label={`${percent}% of main hours`} />
        <p className="mt-1 text-slate-700">{formatHours(facts.completedMainMinutes)} / {course.targetHours} completed</p>
        <p className="text-xs text-slate-500">{formatHours(facts.remainingMainMinutes)} remaining · planned {formatHours(facts.plannedMinutes)}</p>
        <p className="text-xs text-slate-500">Online {formatHours(facts.onlineMinutes)} · On-site {formatHours(facts.onSiteMinutes)}</p>
      </td>
      <td className="px-4 py-3 text-slate-700">
        <p>{formatHours(facts.additionalMinutes)} h</p>
        {facts.additionalByStatus.map((item) => (
          <p key={item.label} className="text-xs text-slate-500">{item.label} {formatHours(item.minutes)}</p>
        ))}
      </td>
      <td className="px-4 py-3 text-xs leading-5 text-slate-600">
        <p>Start {course.firstLearningDate ? formatDate(course.firstLearningDate) : "Not started"}</p>
        <p>Expiry {course.expiryDate ? formatDate(course.expiryDate) : "None"}</p>
        <p>Completed {course.completionDate ? formatDate(course.completionDate) : "—"}</p>
      </td>
      <td className="px-4 py-3">
        <p>{facts.paymentLabel}</p>
        {flagged ? <p className="text-xs text-amber-700">Issued documents were not changed.</p> : null}
        {resolution ? <p className="text-xs text-slate-500">Final charge {formatSatang(resolution.finalChargeSatang)} THB</p> : null}
      </td>
      <td className="px-4 py-3">
        <div className="flex w-44 flex-col gap-1.5">
          {isLatest ? (
            <button type="button" className={actionButton} onClick={() => onCreateNext(snapshot.systemConfiguration?.defaultTargetHours ?? 20)}>
              <Plus className="size-3.5 shrink-0 text-indigo-600" aria-hidden="true" />
              Create next course
            </button>
          ) : null}
          {course.lifecycleStatus === "planned" ? (
            <button type="button" className={actionButton} onClick={onEdit}>
              <Pencil className="size-3.5 shrink-0 text-slate-500" aria-hidden="true" />
              Edit planned course
            </button>
          ) : null}
          {isAdmin && course.lifecycleStatus === "expired" && !resolution ? (
            <button type="button" className={`${actionButton} border-amber-200 bg-amber-50 text-amber-900 hover:bg-amber-100`} onClick={onResolve}>
              <CircleAlert className="size-3.5 shrink-0" aria-hidden="true" />
              Resolve expiry
            </button>
          ) : null}
          <button type="button" className={`${actionButton} border-rose-200 bg-rose-50 text-rose-700 hover:bg-rose-100`} onClick={onDelete}>
            <Trash2 className="size-3.5 shrink-0" aria-hidden="true" />
            Delete
          </button>
        </div>
      </td>
    </tr>
  );
}
