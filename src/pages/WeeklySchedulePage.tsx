import { useMemo, useState } from "react";
import { useSearchParams } from "react-router-dom";
import { useDomain } from "../hooks/useDomain";
import { useSession } from "../hooks/useSession";
import { useToast } from "../hooks/useToast";
import { useAccess } from "../hooks/useAccess";
import { PdfButtons } from "../components/documents/PdfButtons";
import { WeeklySchedulePdf } from "../components/documents/PdfDocuments";
import { ClassFormModal } from "../components/schedule/ClassFormModal";
import { buildWeeklyScheduleDocument } from "../services/documents/documentModels";
import { billingDiscrepancy, startOfWeek, type ClassDraft } from "../services/domain/schedule";
import type { ClassSession, ClassTypeCode, LearningMode, LearningRecord } from "../types/domain";
import { addDays, displayName, formatDate, todayISO } from "../utils/format";

const fieldClass =
  "mt-1 h-10 w-full rounded-lg border border-slate-300 bg-white px-3 text-sm text-slate-900 outline-none focus-visible:ring-2 focus-visible:ring-indigo-500";

const CLASS_LABEL: Record<ClassTypeCode, string> = { private: "Private", group: "Group", pri_g: "Pri. G." };
const WEEKDAYS = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"];

export function WeeklySchedulePage() {
  const { snapshot, copyPreviousWeek, finalizeSession, createMakeup } = useDomain();
  const { user } = useSession();
  const { can } = useAccess();
  const { pushToast } = useToast();
  const [params] = useSearchParams();
  const requestedDate = params.get("date");
  const [weekStart, setWeekStart] = useState(() => startOfWeek(requestedDate || todayISO()));
  const [seenDate, setSeenDate] = useState(requestedDate);
  if (requestedDate && requestedDate !== seenDate) {
    setSeenDate(requestedDate);
    setWeekStart(startOfWeek(requestedDate));
  }
  const [view, setView] = useState<"calendar" | "table">("calendar");
  const [staffId, setStaffId] = useState("all");
  const [studentId, setStudentId] = useState("all");
  const [subjectId, setSubjectId] = useState("all");
  const [classType, setClassType] = useState<ClassTypeCode | "all">("all");
  const [mode, setMode] = useState<LearningMode | "all">("all");
  const [statusId, setStatusId] = useState("all");
  const [draft, setDraft] = useState<ClassDraft | null>(null);
  const [selectedId, setSelectedId] = useState("");
  const [makeupDate, setMakeupDate] = useState(todayISO());
  const [makeupStart, setMakeupStart] = useState("16:00");
  const [makeupEnd, setMakeupEnd] = useState("17:00");
  const canManage = can("schedules.manage.own");
  const days = WEEKDAYS.map((label, index) => ({ label, date: addDays(weekStart, index) }));

  const sessions = useMemo(() => {
    const end = addDays(weekStart, 6);
    return snapshot.classSessions
      .filter((session) => session.deletedAt === null && session.date >= weekStart && session.date <= end)
      .filter((session) => staffId === "all" || session.staffUserIds.includes(staffId))
      .filter((session) => classType === "all" || session.classType === classType)
      .filter((session) => matchesRecordFilters(snapshot, session, studentId, subjectId, mode, statusId))
      .sort((left, right) => left.date.localeCompare(right.date) || left.startTime.localeCompare(right.startTime));
  }, [classType, mode, snapshot, staffId, statusId, studentId, subjectId, weekStart]);

  const selected = snapshot.classSessions.find((session) => session.id === selectedId && session.deletedAt === null);
  const selectedRecords = recordsFor(snapshot, selectedId);
  const classmates = snapshot.classStudents.filter((row) => row.deletedAt === null && row.classSessionId === selectedId);

  function run(action: () => string[], success: string) {
    try {
      const warnings = action();
      pushToast(warnings[0] ? `${success} ${warnings[0]}` : success);
    } catch (caught) {
      pushToast(caught instanceof Error ? caught.message : "That change was refused.", "error");
    }
  }

  function openCreate() {
    if (!user) return;
    setDraft({
      id: "",
      date: weekStart,
      startTime: "16:00",
      endTime: "17:00",
      classType: "private",
      registeredCount: 1,
      staffUserIds: [user.id],
      notes: "",
      records: [],
      repeatWeeks: 1,
      editFuture: false,
    });
  }

  function openEdit(session: ClassSession) {
    const records = recordsFor(snapshot, session.id);
    setDraft({
      id: session.id,
      date: session.date,
      startTime: session.startTime,
      endTime: session.endTime,
      classType: session.classType,
      registeredCount: session.registeredCount,
      staffUserIds: [...session.staffUserIds],
      notes: session.notes,
      repeatWeeks: 1,
      editFuture: false,
      records: records.map((record) => ({
        id: record.id,
        studentId: snapshot.classStudents.find((row) => row.id === record.classStudentId)?.studentId ?? "",
        subjectId: record.subjectId,
        staffUserIds: [...record.staffUserIds],
        startTime: record.startTime,
        endTime: record.endTime,
        learningMode: record.learningMode,
        attendanceStatusId: record.attendanceStatusId,
        linkedCourseId: record.linkedCourseId ?? null,
        notes: record.notes ?? "",
        location: record.location ?? "",
        coversAbsenceId: record.coversAbsenceId,
        seriesKey: record.seriesKey,
      })),
    });
  }

  return (
    <div className="space-y-6 p-4 sm:p-6 lg:p-8">
      <header className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-slate-900">Weekly Schedule</h1>
          <p className="mt-1 max-w-3xl text-sm text-slate-500">
            {formatDate(weekStart)} – {formatDate(addDays(weekStart, 6))}. A future class stays planned until learning is finalized.
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <button type="button" className="h-10 rounded-lg border border-slate-300 px-3 text-sm" onClick={() => setWeekStart(addDays(weekStart, -7))}>Previous week</button>
          <button type="button" className="h-10 rounded-lg border border-slate-300 px-3 text-sm" onClick={() => setWeekStart(startOfWeek(todayISO()))}>Today</button>
          <button type="button" className="h-10 rounded-lg border border-slate-300 px-3 text-sm" onClick={() => setWeekStart(addDays(weekStart, 7))}>Next week</button>
          <label className="text-sm font-medium text-slate-700">Date
            <input className="ml-2 h-10 rounded-lg border border-slate-300 px-3" type="date" value={weekStart} onChange={(event) => event.target.value && setWeekStart(startOfWeek(event.target.value))} />
          </label>
        </div>
      </header>

      <section className="grid gap-3 rounded-xl border border-slate-200 bg-white p-4 shadow-sm md:grid-cols-3 xl:grid-cols-6" aria-label="Schedule filters">
        <Filter label="Staff" value={staffId} onChange={setStaffId} options={[{ value: "all", label: "All staff" }, ...snapshot.staffUsers.filter((staff) => staff.deletedAt === null).map((staff) => ({ value: staff.id, label: staff.name }))]} />
        <Filter label="Student" value={studentId} onChange={setStudentId} options={[{ value: "all", label: "All students" }, ...snapshot.students.filter((student) => student.deletedAt === null).map((student) => ({ value: student.id, label: displayName(student.nickname, student.firstName) }))]} />
        <Filter label="Subject" value={subjectId} onChange={setSubjectId} options={[{ value: "all", label: "All subjects" }, ...snapshot.subjects.filter((subject) => subject.deletedAt === null).map((subject) => ({ value: subject.id, label: subject.name }))]} />
        <Filter label="Class type" value={classType} onChange={(value) => setClassType(value as ClassTypeCode | "all")} options={[{ value: "all", label: "All types" }, ...Object.entries(CLASS_LABEL).map(([value, label]) => ({ value, label }))]} />
        <Filter label="Learning mode" value={mode} onChange={(value) => setMode(value as LearningMode | "all")} options={[{ value: "all", label: "All modes" }, { value: "online", label: "Online" }, { value: "in_room", label: "On-site" }]} />
        <Filter label="Attendance" value={statusId} onChange={setStatusId} options={[{ value: "all", label: "All statuses" }, ...snapshot.attendanceStatuses.filter((status) => status.deletedAt === null).map((status) => ({ value: status.id, label: status.label }))]} />
      </section>

      <div className="flex flex-wrap gap-2">
        <button type="button" className={`h-10 rounded-lg px-3 text-sm ${view === "calendar" ? "bg-indigo-600 text-white" : "border border-slate-300"}`} onClick={() => setView("calendar")}>Calendar</button>
        <button type="button" className={`h-10 rounded-lg px-3 text-sm ${view === "table" ? "bg-indigo-600 text-white" : "border border-slate-300"}`} onClick={() => setView("table")}>Table</button>
        {canManage ? <button type="button" className="h-10 rounded-lg bg-indigo-600 px-3 text-sm font-medium text-white" onClick={openCreate}>New class</button> : null}
        {canManage ? (
          <button type="button" className="h-10 rounded-lg border border-slate-300 px-3 text-sm" onClick={() => run(() => copyPreviousWeek(weekStart), "Previous week copied.")}>
            Copy previous week
          </button>
        ) : null}
        <ScheduleDownload snapshot={snapshot} studentId={studentId} weekStart={weekStart} subjectId={subjectId} staffId={staffId} classType={classType} mode={mode} statusId={statusId} />
      </div>

      {view === "calendar" ? (
        <section className="grid gap-3 lg:grid-cols-7" aria-label="Week calendar">
          {days.map((day) => (
            <section key={day.date} className="rounded-xl border border-slate-200 bg-white p-3 shadow-sm">
              <h2 className="text-sm font-semibold text-slate-900">{day.label}</h2>
              <p className="text-xs text-slate-500">{formatDate(day.date)}</p>
              <ul className="mt-3 space-y-2">
                {sessions.filter((session) => session.date === day.date).map((session) => (
                  <li key={session.id}>
                    <button type="button" className="w-full rounded-lg border border-slate-200 px-2 py-2 text-left hover:border-indigo-300" onClick={() => setSelectedId(session.id)}>
                      <span className="block text-sm font-medium text-slate-900">{session.startTime}–{session.endTime}</span>
                      <span className="block text-xs text-slate-500">{CLASS_LABEL[session.classType]} · {names(snapshot, session)}</span>
                      {sessionPlaces(snapshot, session.id) ? <span className="block text-xs text-slate-500">{sessionPlaces(snapshot, session.id)}</span> : null}
                    </button>
                  </li>
                ))}
              </ul>
            </section>
          ))}
        </section>
      ) : (
        <section className="overflow-x-auto rounded-xl border border-slate-200 bg-white shadow-sm">
          <table className="min-w-[960px] text-left text-sm">
            <thead className="border-b border-slate-200 text-xs uppercase tracking-wide text-slate-500">
              <tr>
                <th className="px-4 py-3 font-medium" scope="col">When</th>
                <th className="px-4 py-3 font-medium" scope="col">Class</th>
                <th className="px-4 py-3 font-medium" scope="col">Student</th>
                <th className="px-4 py-3 font-medium" scope="col">Learning</th>
                <th className="px-4 py-3 font-medium" scope="col">State</th>
              </tr>
            </thead>
            <tbody>
              {sessions.flatMap((session) => recordsFor(snapshot, session.id).map((record) => ({ session, record }))).map(({ session, record }) => {
                const student = studentFor(snapshot, record);
                const subject = snapshot.subjects.find((item) => item.id === record.subjectId);
                const status = snapshot.attendanceStatuses.find((item) => item.id === record.attendanceStatusId);
                return (
                  <tr key={record.id} className="border-b border-slate-100 last:border-b-0">
                    <td className="px-4 py-3">{formatDate(session.date)}<br />{record.startTime}–{record.endTime}</td>
                    <td className="px-4 py-3">{CLASS_LABEL[session.classType]} · {session.registeredCount} registered</td>
                    <td className="px-4 py-3">{student ? displayName(student.nickname, student.firstName) : "Student"}</td>
                    <td className="px-4 py-3">{subject?.name} · {record.learningMode === "online" ? "Online" : "On-site"} · {status?.label}{record.location ? ` · ${record.location}` : ""}</td>
                    <td className="px-4 py-3">
                      <button type="button" className="font-medium text-indigo-700" onClick={() => setSelectedId(session.id)}>{record.recordState === "finalized" ? "Finalized" : "Planned"}</button>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </section>
      )}

      {selected ? (
        <section className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm" aria-label="Class details">
          <header className="flex flex-wrap items-start justify-between gap-3">
            <div>
              <h2 className="text-base font-semibold text-slate-900">{formatDate(selected.date)} · {selected.startTime}–{selected.endTime}</h2>
              <p className="text-sm text-slate-500">{CLASS_LABEL[selected.classType]} · {selected.registeredCount} registered · {teacherNames(snapshot, selected)}</p>
              {selected.notes ? <p className="mt-1 text-sm text-slate-600">{selected.notes}</p> : null}
            </div>
            <div className="flex flex-wrap gap-2">
              {canManage && canChange(user, selected) ? <button type="button" className="h-10 rounded-lg border border-slate-300 px-3 text-sm" onClick={() => openEdit(selected)}>Edit</button> : null}
              {canManage && canChange(user, selected) ? (
                <button type="button" className="h-10 rounded-lg bg-indigo-600 px-3 text-sm font-medium text-white" onClick={() => run(() => finalizeSession(selected.id), "Learning finalized.")}>
                  Finalize learning
                </button>
              ) : null}
            </div>
          </header>
          <h3 className="mt-4 text-sm font-semibold text-slate-900">Classmates</h3>
          <ul className="mt-1 flex flex-wrap gap-2">
            {classmates.map((row) => {
              const student = snapshot.students.find((item) => item.id === row.studentId);
              return <li key={row.id} className="rounded-full bg-slate-100 px-3 py-1 text-sm text-slate-700">{student ? displayName(student.nickname, student.firstName) : "Student"}</li>;
            })}
          </ul>
          <ul className="mt-4 space-y-3">
            {selectedRecords.map((record) => {
              const student = studentFor(snapshot, record);
              const subject = snapshot.subjects.find((item) => item.id === record.subjectId);
              const status = snapshot.attendanceStatuses.find((item) => item.id === record.attendanceStatusId);
              const discrepancy = billingDiscrepancy(snapshot, record.id);
              return (
                <li key={record.id} className="rounded-lg border border-slate-200 p-3">
                  <p className="text-sm font-medium text-slate-900">{student ? displayName(student.nickname, student.firstName) : "Student"} · {subject?.name}</p>
                  <p className="text-sm text-slate-600">{record.startTime}–{record.endTime} · {record.learningMode === "online" ? "Online" : "On-site"} · {status?.label} · {record.recordState === "finalized" ? "Finalized" : "Planned"}{record.location ? ` · ${record.location}` : ""}</p>
                  {discrepancy ? <p className="mt-1 text-sm text-amber-800">{discrepancy}</p> : null}
                  {status?.code === "absent" && canManage ? (
                    <form className="mt-3 flex flex-wrap items-end gap-2" onSubmit={(event) => {
                      event.preventDefault();
                      if (!user) return;
                      run(() => createMakeup(record.id, { date: makeupDate, startTime: makeupStart, endTime: makeupEnd, staffUserIds: [user.id], learningMode: record.learningMode }), "Make-up created.");
                    }}>
                      <label className="text-xs font-medium text-slate-600">Make-up date<input className={fieldClass} type="date" value={makeupDate} onChange={(event) => setMakeupDate(event.target.value)} /></label>
                      <label className="text-xs font-medium text-slate-600">Start<input className={fieldClass} type="time" value={makeupStart} onChange={(event) => setMakeupStart(event.target.value)} /></label>
                      <label className="text-xs font-medium text-slate-600">End<input className={fieldClass} type="time" value={makeupEnd} onChange={(event) => setMakeupEnd(event.target.value)} /></label>
                      <button type="submit" className="h-10 rounded-lg border border-slate-300 px-3 text-sm">Create make-up</button>
                    </form>
                  ) : null}
                </li>
              );
            })}
          </ul>
        </section>
      ) : null}

      {draft ? (
        <ClassFormModal
          draft={draft}
          onClose={() => setDraft(null)}
          onSaved={(warnings) => {
            setDraft(null);
            pushToast(warnings[0] ? `Class saved. ${warnings[0]}` : "Class saved. Course hours stay planned until you finalize learning.");
          }}
        />
      ) : null}
    </div>
  );
}

function ScheduleDownload({
  snapshot,
  studentId,
  weekStart,
  subjectId,
  staffId,
  classType,
  mode,
  statusId,
}: {
  snapshot: ReturnType<typeof useDomain>["snapshot"];
  studentId: string;
  weekStart: string;
  subjectId: string;
  staffId: string;
  classType: string;
  mode: string;
  statusId: string;
}) {
  if (studentId === "all") return <p className="self-center text-sm text-slate-500">Choose one student to download that week's schedule.</p>;
  const model = buildWeeklyScheduleDocument(snapshot, studentId, weekStart, { subjectId, staffId, classType, mode, statusId });
  if (!model) return null;
  return <PdfButtons filename={`${model.studentCode}-week.pdf`} title="Weekly schedule" document={<WeeklySchedulePdf model={model} />} downloadLabel="Download PDF" />;
}

function Filter({ label, value, onChange, options }: { label: string; value: string; onChange: (value: string) => void; options: { value: string; label: string }[] }) {
  return (
    <label className="block text-sm font-medium text-slate-700">
      {label}
      <select className={fieldClass} value={value} onChange={(event) => onChange(event.target.value)}>
        {options.map((option) => <option key={option.value} value={option.value}>{option.label}</option>)}
      </select>
    </label>
  );
}

function recordsFor(snapshot: ReturnType<typeof useDomain>["snapshot"], sessionId: string): LearningRecord[] {
  const studentIds = new Set(snapshot.classStudents.filter((row) => row.deletedAt === null && row.classSessionId === sessionId).map((row) => row.id));
  return snapshot.learningRecords.filter((record) => record.deletedAt === null && studentIds.has(record.classStudentId));
}

function studentFor(snapshot: ReturnType<typeof useDomain>["snapshot"], record: LearningRecord) {
  const classStudent = snapshot.classStudents.find((row) => row.id === record.classStudentId);
  return snapshot.students.find((student) => student.id === classStudent?.studentId);
}

function matchesRecordFilters(
  snapshot: ReturnType<typeof useDomain>["snapshot"],
  session: ClassSession,
  studentId: string,
  subjectId: string,
  mode: LearningMode | "all",
  statusId: string,
): boolean {
  if (studentId === "all" && subjectId === "all" && mode === "all" && statusId === "all") return true;
  return recordsFor(snapshot, session.id).some((record) => {
    const owner = snapshot.classStudents.find((row) => row.id === record.classStudentId)?.studentId;
    if (studentId !== "all" && owner !== studentId) return false;
    if (subjectId !== "all" && record.subjectId !== subjectId) return false;
    if (mode !== "all" && record.learningMode !== mode) return false;
    if (statusId !== "all" && record.attendanceStatusId !== statusId) return false;
    return true;
  });
}

function sessionPlaces(snapshot: ReturnType<typeof useDomain>["snapshot"], sessionId: string): string {
  const places = recordsFor(snapshot, sessionId)
    .map((record) => record.location?.trim() ?? "")
    .filter((place) => place.length > 0);
  return [...new Set(places)].join(", ");
}

function names(snapshot: ReturnType<typeof useDomain>["snapshot"], session: ClassSession): string {
  const students = snapshot.classStudents
    .filter((row) => row.deletedAt === null && row.classSessionId === session.id)
    .map((row) => snapshot.students.find((student) => student.id === row.studentId))
    .filter((student) => student !== undefined)
    .map((student) => displayName(student.nickname, student.firstName));
  return students.slice(0, 3).join(", ") || "No students";
}

function canChange(user: { id: string; role: string } | null, session: ClassSession): boolean {
  if (!user) return false;
  if (user.role === "admin") return true;
  return session.staffUserIds.length === 1 && session.staffUserIds[0] === user.id;
}

function teacherNames(snapshot: ReturnType<typeof useDomain>["snapshot"], session: ClassSession): string {
  return session.staffUserIds.map((id) => snapshot.staffUsers.find((staff) => staff.id === id)?.name ?? "Teacher").join(", ");
}
