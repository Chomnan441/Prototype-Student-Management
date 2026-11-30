import { useEffect, useId, useState } from "react";
import type { FormEvent } from "react";
import { createPortal } from "react-dom";
import { useDomain } from "../../hooks/useDomain";
import { inspectClass, type ClassDraft, type LearningDraft } from "../../services/domain/schedule";
import type { ClassTypeCode, LearningMode } from "../../types/domain";
import { displayName, formatSatang } from "../../utils/format";

const fieldClass =
  "mt-1 h-10 w-full rounded-lg border border-slate-300 bg-white px-3 text-sm text-slate-900 outline-none focus-visible:ring-2 focus-visible:ring-indigo-500";

const CLASS_LABEL: Record<ClassTypeCode, string> = { private: "Private", group: "Group", pri_g: "Pri. G." };

function blankRecord(studentId: string, staffUserId: string, start: string, end: string, subjectId: string): LearningDraft {
  return {
    id: "",
    studentId,
    subjectId,
    staffUserIds: staffUserId ? [staffUserId] : [],
    startTime: start,
    endTime: end,
    learningMode: "in_room",
    attendanceStatusId: "",
    linkedCourseId: null,
    notes: "",
    location: "",
    coversAbsenceId: null,
    seriesKey: null,
  };
}

export function ClassFormModal({
  draft,
  onClose,
  onSaved,
}: {
  draft: ClassDraft;
  onClose: () => void;
  onSaved: (warnings: string[]) => void;
}) {
  const { snapshot, saveClass } = useDomain();
  const titleId = useId();
  const [form, setForm] = useState(draft);
  const [error, setError] = useState("");
  const subjects = snapshot.subjects.filter((subject) => subject.deletedAt === null && subject.active);
  const students = snapshot.students.filter((student) => student.deletedAt === null);
  const teachers = snapshot.staffUsers.filter((staff) => staff.deletedAt === null && staff.accountStatus === "active");
  const statuses = snapshot.attendanceStatuses.filter((status) => status.deletedAt === null && status.selectableForNewRecords);
  const selectedStudents = [...new Set(form.records.map((record) => record.studentId))];
  const preview = safePreview(snapshot, form);

  useEffect(() => {
    const previous = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.body.style.overflow = previous;
    };
  }, []);

  function toggleStudent(studentId: string) {
    setForm((current) => {
      const has = current.records.some((record) => record.studentId === studentId);
      const records = has
        ? current.records.filter((record) => record.studentId !== studentId)
        : [...current.records, blankRecord(studentId, current.staffUserIds[0] ?? "", current.startTime, current.endTime, subjects[0]?.id ?? "")];
      return { ...current, records, registeredCount: current.classType === "pri_g" ? current.registeredCount : new Set(records.map((record) => record.studentId)).size };
    });
  }

  function toggleTeacher(staffId: string) {
    setForm((current) => {
      const staffUserIds = current.staffUserIds.includes(staffId)
        ? current.staffUserIds.filter((id) => id !== staffId)
        : [...current.staffUserIds, staffId];
      return { ...current, staffUserIds };
    });
  }

  function updateRecord(index: number, patch: Partial<LearningDraft>) {
    setForm((current) => ({
      ...current,
      records: current.records.map((record, recordIndex) => (recordIndex === index ? { ...record, ...patch } : record)),
    }));
  }

  function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    try {
      const warnings = saveClass({
        ...form,
        records: form.records.map((record) => ({
          ...record,
          attendanceStatusId: record.attendanceStatusId || statuses.find((status) => status.code === "confirmed")?.id || statuses[0]?.id || "",
        })),
      });
      onSaved(warnings);
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "The class could not be saved.");
    }
  }

  return createPortal(
    <div className="fixed inset-0 z-[70] flex items-end justify-center p-4 sm:items-center">
      <button type="button" className="absolute inset-0 bg-slate-900/40" aria-label="Close dialog" onClick={onClose} />
      <form
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        className="relative max-h-[90vh] w-full max-w-3xl overflow-y-auto rounded-2xl border border-slate-200 bg-white p-6 shadow-xl"
        onSubmit={onSubmit}
      >
        <header>
          <h2 id={titleId} className="text-lg font-semibold text-slate-900">{form.id ? "Edit class" : "Create class"}</h2>
          <p className="mt-1 text-sm text-slate-500">Start and end are the scheduled learning times.</p>
        </header>

        <section className="mt-5 grid gap-3 sm:grid-cols-3" aria-label="Date and time">
          <h3 className="sm:col-span-3 text-sm font-semibold text-slate-900">1. Date and overall time</h3>
          <label className="block text-sm font-medium text-slate-700">Date<input className={fieldClass} type="date" value={form.date} onChange={(event) => setForm({ ...form, date: event.target.value })} required /></label>
          <label className="block text-sm font-medium text-slate-700">Start<input className={fieldClass} type="time" value={form.startTime} onChange={(event) => setForm({ ...form, startTime: event.target.value })} required /></label>
          <label className="block text-sm font-medium text-slate-700">End<input className={fieldClass} type="time" value={form.endTime} onChange={(event) => setForm({ ...form, endTime: event.target.value })} required /></label>
          {form.id ? null : (
            <label className="block text-sm font-medium text-slate-700">Repeat weekly
              <input className={fieldClass} type="number" min={1} max={26} value={form.repeatWeeks} onChange={(event) => setForm({ ...form, repeatWeeks: Number(event.target.value) })} />
            </label>
          )}
        </section>

        <section className="mt-5" aria-label="Class type">
          <h3 className="text-sm font-semibold text-slate-900">2. Class type</h3>
          <div className="mt-2 flex flex-wrap gap-2">
            {(Object.keys(CLASS_LABEL) as ClassTypeCode[]).map((classType) => (
              <label key={classType} className="flex items-center gap-2 rounded-lg border border-slate-200 px-3 py-2 text-sm">
                <input type="radio" name="classType" checked={form.classType === classType} onChange={() => setForm({ ...form, classType })} />
                {CLASS_LABEL[classType]}
              </label>
            ))}
          </div>
          {form.classType === "pri_g" ? (
            <label className="mt-3 block max-w-xs text-sm font-medium text-slate-700">Registered count
              <input className={fieldClass} type="number" min={1} value={form.registeredCount} onChange={(event) => setForm({ ...form, registeredCount: Number(event.target.value) })} />
            </label>
          ) : (
            <p className="mt-2 text-sm text-slate-500">Registered count follows the students selected below. Capacity numbers do not block saving.</p>
          )}
        </section>

        <section className="mt-5" aria-label="Students">
          <h3 className="text-sm font-semibold text-slate-900">3. Students</h3>
          <ul className="mt-2 grid max-h-40 gap-1 overflow-y-auto sm:grid-cols-2">
            {students.map((student) => (
              <li key={student.id}>
                <label className="flex items-center gap-2 text-sm text-slate-700">
                  <input type="checkbox" checked={selectedStudents.includes(student.id)} onChange={() => toggleStudent(student.id)} />
                  {displayName(student.nickname, student.firstName)} <span className="text-slate-400">{student.studentCode}</span>
                </label>
              </li>
            ))}
          </ul>
        </section>

        <section className="mt-5" aria-label="Teachers">
          <h3 className="text-sm font-semibold text-slate-900">4. Teachers</h3>
          <ul className="mt-2 flex flex-wrap gap-3">
            {teachers.map((staff) => (
              <li key={staff.id}>
                <label className="flex items-center gap-2 text-sm text-slate-700">
                  <input type="checkbox" checked={form.staffUserIds.includes(staff.id)} onChange={() => toggleTeacher(staff.id)} />
                  {staff.name}
                </label>
              </li>
            ))}
          </ul>
        </section>

        <section className="mt-5 space-y-3" aria-label="Learning records">
          <h3 className="text-sm font-semibold text-slate-900">5. Learning records</h3>
          {form.records.map((record, index) => {
            const student = students.find((item) => item.id === record.studentId);
            const courses = snapshot.studentCourses.filter((course) => course.deletedAt === null && course.studentId === record.studentId && course.subjectId === record.subjectId);
            return (
              <article key={`${record.studentId}-${index}`} className="rounded-xl border border-slate-200 p-3">
                <h4 className="text-sm font-medium text-slate-900">{student ? displayName(student.nickname, student.firstName) : "Student"}</h4>
                <div className="mt-2 grid gap-2 sm:grid-cols-3">
                  <label className="block text-xs font-medium text-slate-600">Subject
                    <select className={fieldClass} value={record.subjectId} onChange={(event) => updateRecord(index, { subjectId: event.target.value, linkedCourseId: null })}>
                      {subjects.map((subject) => <option key={subject.id} value={subject.id}>{subject.name}</option>)}
                    </select>
                  </label>
                  <label className="block text-xs font-medium text-slate-600">Start<input className={fieldClass} type="time" value={record.startTime} onChange={(event) => updateRecord(index, { startTime: event.target.value })} /></label>
                  <label className="block text-xs font-medium text-slate-600">End<input className={fieldClass} type="time" value={record.endTime} onChange={(event) => updateRecord(index, { endTime: event.target.value })} /></label>
                  <label className="block text-xs font-medium text-slate-600">Teacher
                    <select className={fieldClass} value={record.staffUserIds[0] ?? ""} onChange={(event) => updateRecord(index, { staffUserIds: event.target.value ? [event.target.value] : [] })}>
                      <option value="">Choose</option>
                      {teachers.filter((staff) => form.staffUserIds.includes(staff.id)).map((staff) => <option key={staff.id} value={staff.id}>{staff.name}</option>)}
                    </select>
                  </label>
                  <label className="block text-xs font-medium text-slate-600">Mode
                    <select className={fieldClass} value={record.learningMode} onChange={(event) => updateRecord(index, { learningMode: event.target.value as LearningMode })}>
                      <option value="in_room">On-site</option>
                      <option value="online">Online</option>
                    </select>
                  </label>
                  <label className="block text-xs font-medium text-slate-600">Status
                    <select className={fieldClass} value={record.attendanceStatusId} onChange={(event) => updateRecord(index, { attendanceStatusId: event.target.value })}>
                      <option value="">Confirmed by default</option>
                      {statuses.map((status) => <option key={status.id} value={status.id}>{status.label}</option>)}
                    </select>
                  </label>
                  <label className="block text-xs font-medium text-slate-600 sm:col-span-2">Course
                    <select className={fieldClass} value={record.linkedCourseId ?? ""} onChange={(event) => updateRecord(index, { linkedCourseId: event.target.value || null })}>
                      <option value="">Assign when hours are finalized</option>
                      {courses.map((course) => <option key={course.id} value={course.id}>Course {course.courseNumber}</option>)}
                    </select>
                  </label>
                  <label className="block text-xs font-medium text-slate-600 sm:col-span-2">Location
                    <input className={fieldClass} value={record.location} maxLength={80} placeholder="Where this student attends" onChange={(event) => updateRecord(index, { location: event.target.value })} />
                  </label>
                  <label className="block text-xs font-medium text-slate-600">Notes<input className={fieldClass} value={record.notes} onChange={(event) => updateRecord(index, { notes: event.target.value })} /></label>
                </div>
                {selectedStudents.filter((id) => id === record.studentId).length > 0 ? (
                  <button type="button" className="mt-2 text-sm font-medium text-indigo-700" onClick={() => setForm({ ...form, records: [...form.records, blankRecord(record.studentId, record.staffUserIds[0] ?? "", record.endTime, form.endTime, subjects[0]?.id ?? "")] })}>
                    Add another subject
                  </button>
                ) : null}
              </article>
            );
          })}
        </section>

        <section className="mt-5 rounded-xl bg-slate-50 p-4" aria-label="Preview">
          <h3 className="text-sm font-semibold text-slate-900">6. Planned hours and estimated price</h3>
          {preview ? (
            <>
              <p className="mt-1 text-sm text-slate-700">{(preview.plannedMinutes / 60).toFixed(1)} planned hours. {preview.estimatedSatang === null ? "Price is not estimated." : `Estimated ${formatSatang(preview.estimatedSatang)} THB.`}</p>
              <p className="mt-1 text-xs text-slate-500">{preview.estimateNote} Saving does not finalize course hours.</p>
              {preview.warnings.length > 0 ? (
                <ul className="mt-2 list-disc pl-5 text-sm text-amber-800">
                  {preview.warnings.map((warning) => <li key={warning}>{warning}</li>)}
                </ul>
              ) : null}
            </>
          ) : (
            <p className="mt-1 text-sm text-slate-500">Add a complete learning time to see the preview.</p>
          )}
          {form.id ? (
            <label className="mt-3 flex items-center gap-2 text-sm text-slate-700">
              <input type="checkbox" checked={form.editFuture} onChange={(event) => setForm({ ...form, editFuture: event.target.checked })} />
              Also update later planned classes in this series. Finalized classes stay as they are.
            </label>
          ) : null}
          <label className="mt-3 block text-sm font-medium text-slate-700">Class notes
            <input className={fieldClass} value={form.notes} onChange={(event) => setForm({ ...form, notes: event.target.value })} />
          </label>
        </section>

        {error ? <p className="mt-3 text-sm text-rose-700" role="alert">{error}</p> : null}
        <div className="mt-5 flex justify-end gap-2">
          <button type="button" className="h-10 rounded-lg border border-slate-300 px-4 text-sm" onClick={onClose}>Cancel</button>
          <button type="submit" className="h-10 rounded-lg bg-indigo-600 px-4 text-sm font-medium text-white">Save class</button>
        </div>
      </form>
    </div>,
    document.body,
  );
}

function safePreview(snapshot: Parameters<typeof inspectClass>[0], draft: ClassDraft) {
  if (draft.records.length === 0 || draft.staffUserIds.length === 0) return null;
  try {
    return inspectClass(snapshot, {
      ...draft,
      records: draft.records.map((record) => ({
        ...record,
        attendanceStatusId: record.attendanceStatusId || snapshot.attendanceStatuses.find((status) => status.code === "confirmed")?.id || record.attendanceStatusId,
      })),
    });
  } catch {
    return null;
  }
}
