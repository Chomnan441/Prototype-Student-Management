import { useEffect, useId, useRef, useState } from "react";
import type { FormEvent, ReactNode } from "react";
import { createPortal } from "react-dom";
import { X } from "lucide-react";
import type { ExistingCourseDraft, ExistingStudentExtras } from "../../services/domain/existingStudent";
import type { StudentDraft, StudentFormErrors, StudentStatus } from "../../types";
import { TARGET_HOURS, type TargetHours } from "../../types/domain";
import { formatDate, todayISO } from "../../utils/format";
import { hasErrors, validateStudentDraft } from "../../utils/validation";

interface CourseRow {
  key: string;
  subjectId: string;
  courseNumber: string;
  targetHours: string;
  firstLearningDate: string;
  completedMainHours: string;
  completedAdditionalHours: string;
  presentCount: string;
  absentCount: string;
  lateCount: string;
  cancelledCount: string;
  onlineHours: string;
  onSiteHours: string;
  rateVersionId: string;
}

interface StudentFormModalProps {
  mode: "create" | "edit" | "existing";
  initial: StudentDraft;
  subjects: { id: string; name: string }[];
  rates: { id: string; label: string }[];
  availableHours?: readonly TargetHours[];
  defaultTargetHours?: TargetHours;
  audit: { createdAt: string; createdBy: string; updatedAt: string; updatedBy: string } | null;
  onClose: () => void;
  onSubmit: (draft: StudentDraft, extras: ExistingStudentExtras | null) => void;
}

const inputClass =
  "w-full rounded-lg border border-slate-300 bg-white px-3 text-sm text-slate-900 outline-none focus-visible:border-indigo-500 focus-visible:ring-2 focus-visible:ring-indigo-500/30";

function blankCourse(targetHours: TargetHours): CourseRow {
  return {
    key: crypto.randomUUID(),
    subjectId: "",
    courseNumber: "1",
    targetHours: String(targetHours),
    firstLearningDate: "",
    completedMainHours: "0",
    completedAdditionalHours: "0",
    presentCount: "",
    absentCount: "",
    lateCount: "",
    cancelledCount: "",
    onlineHours: "",
    onSiteHours: "",
    rateVersionId: "",
  };
}

function optionalNumber(value: string): number | null {
  const trimmed = value.trim();
  if (!trimmed) return null;
  const parsed = Number(trimmed);
  return Number.isFinite(parsed) ? parsed : Number.NaN;
}

export function StudentFormModal({
  mode,
  initial,
  subjects,
  rates,
  availableHours = TARGET_HOURS,
  defaultTargetHours = 20,
  audit,
  onClose,
  onSubmit,
}: StudentFormModalProps) {
  const titleId = useId();
  const onCloseRef = useRef(onClose);
  const [draft, setDraft] = useState<StudentDraft>(initial);
  const [errors, setErrors] = useState<StudentFormErrors>({});
  const [courseError, setCourseError] = useState("");
  const [courses, setCourses] = useState<CourseRow[]>([]);
  const [outstanding, setOutstanding] = useState("");
  const [prepaid, setPrepaid] = useState("");
  const [submitted, setSubmitted] = useState(false);
  onCloseRef.current = onClose;

  useEffect(() => {
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    document.getElementById(mode === "existing" ? "student-code" : "student-first-name")?.focus();

    function onKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape") onCloseRef.current();
    }

    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.body.style.overflow = previousOverflow;
      document.removeEventListener("keydown", onKeyDown);
    };
  }, [mode]);

  function update<K extends keyof StudentDraft>(key: K, value: StudentDraft[K]) {
    const next = { ...draft, [key]: value };
    setDraft(next);
    if (submitted) setErrors(validateStudentDraft(next));
  }

  function updateCourse(key: string, patch: Partial<CourseRow>) {
    setCourses((current) => current.map((course) => (course.key === key ? { ...course, ...patch } : course)));
  }

  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const nextErrors = validateStudentDraft(draft);
    if (mode === "existing" && !draft.studentCode.trim()) nextErrors.studentCode = "Enter the existing student code.";
    setErrors(nextErrors);
    setSubmitted(true);
    const extras = mode === "existing" ? readExtras() : null;
    if (hasErrors(nextErrors) || (mode === "existing" && !extras)) {
      const firstInvalid = ["studentCode", "firstName", "lastName", "nickname", "parentName", "phone", "registrationDate", "note"].find(
        (field) => nextErrors[field as keyof StudentFormErrors],
      );
      if (firstInvalid) document.getElementById(fieldId(firstInvalid))?.focus();
      return;
    }
    onSubmit(draft, extras);
  }

  function readExtras(): ExistingStudentExtras | null {
    const parsedCourses: ExistingCourseDraft[] = [];
    for (const course of courses) {
      const touched = course.subjectId || course.firstLearningDate || course.completedMainHours.trim() !== "0";
      if (!touched && !course.subjectId) continue;
      if (!course.subjectId) {
        setCourseError("Choose a subject for each existing course, or remove the row.");
        return null;
      }
      const courseNumber = Number(course.courseNumber);
      const targetHours = Number(course.targetHours);
      if (!Number.isInteger(courseNumber) || courseNumber < 1) {
        setCourseError("Course number must be 1 or greater.");
        return null;
      }
      if (!availableHours.includes(targetHours as TargetHours)) {
        setCourseError("Target course hours must be one of the configured course lengths.");
        return null;
      }
      if (!course.firstLearningDate) {
        setCourseError("Enter the course start date.");
        return null;
      }
      const counts = [course.presentCount, course.absentCount, course.lateCount, course.cancelledCount, course.onlineHours, course.onSiteHours]
        .map(optionalNumber);
      if (counts.some((value) => Number.isNaN(value))) {
        setCourseError("Historical amounts must be numbers, or left blank when unknown.");
        return null;
      }
      const [presentCount, absentCount, lateCount, cancelledCount, onlineHours, onSiteHours] = counts;
      if (!Number.isFinite(Number(course.completedMainHours)) || Number(course.completedMainHours) < 0) {
        setCourseError("Main hours already completed must be zero or greater.");
        return null;
      }
      if (!Number.isFinite(Number(course.completedAdditionalHours)) || Number(course.completedAdditionalHours) < 0) {
        setCourseError("Additional hours already completed must be zero or greater.");
        return null;
      }
      parsedCourses.push({
        subjectId: course.subjectId,
        courseNumber,
        targetHours: targetHours as TargetHours,
        firstLearningDate: course.firstLearningDate,
        completedMainHours: Number(course.completedMainHours || 0),
        completedAdditionalHours: Number(course.completedAdditionalHours || 0),
        presentCount,
        absentCount,
        lateCount,
        cancelledCount,
        onlineHours,
        onSiteHours,
        rateVersionId: course.rateVersionId || null,
      });
    }
    const outstandingBalanceBaht = optionalNumber(outstanding);
    const prepaidCreditBaht = optionalNumber(prepaid);
    if (Number.isNaN(outstandingBalanceBaht) || Number.isNaN(prepaidCreditBaht)) {
      setCourseError("Balance and credit must be numbers, or left blank when unknown.");
      return null;
    }
    setCourseError("");
    return { courses: parsedCourses, outstandingBalanceBaht, prepaidCreditBaht };
  }

  const title = mode === "edit" ? "Edit Student" : mode === "existing" ? "Add Existing Student" : "Add New Student";
  const intro =
    mode === "edit"
      ? "Update this student record. The student code cannot be changed."
      : mode === "existing"
        ? "Enter the code this student already uses. Leave unknown history blank."
        : "Create a student record. The student code is assigned from the current sequence.";

  return createPortal(
    <div className="fixed inset-0 z-[60] flex justify-end">
      <button type="button" className="absolute inset-0 bg-slate-900/40" aria-label="Close student form" onClick={onClose} />
      <section
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        className={`relative flex h-full w-full flex-col bg-white shadow-xl ${mode === "existing" ? "max-w-2xl" : "max-w-md"}`}
      >
        <header className="flex items-start justify-between gap-4 border-b border-slate-200 px-5 py-4">
          <div>
            <h2 id={titleId} className="text-lg font-semibold text-slate-900">{title}</h2>
            <p className="mt-1 text-sm text-slate-500">{intro}</p>
          </div>
          <button
            type="button"
            className="rounded-lg p-2 text-slate-500 outline-none hover:bg-slate-100 focus-visible:ring-2 focus-visible:ring-indigo-500"
            onClick={onClose}
            aria-label="Close"
          >
            <X className="size-4" aria-hidden="true" />
          </button>
        </header>
        <form className="flex min-h-0 flex-1 flex-col" onSubmit={handleSubmit} noValidate>
          <div className="flex-1 space-y-4 overflow-y-auto px-5 py-5">
            <Field id="student-code" label="Student code" required={mode === "existing"} error={errors.studentCode}>
              <input
                id="student-code"
                className={`${inputClass} h-10 ${mode === "existing" ? "" : "bg-slate-50 text-slate-500"}`}
                value={draft.studentCode}
                readOnly={mode !== "existing"}
                onChange={(event) => update("studentCode", event.target.value)}
              />
            </Field>
            <Field id="student-nickname" label="Nickname" error={errors.nickname}>
              <input
                id="student-nickname"
                className={`${inputClass} h-10`}
                value={draft.nickname}
                onChange={(event) => update("nickname", event.target.value)}
                aria-invalid={Boolean(errors.nickname)}
                autoComplete="off"
              />
            </Field>
            <Field id="student-first-name" label="First Name" required error={errors.firstName}>
              <input
                id="student-first-name"
                className={`${inputClass} h-10`}
                value={draft.firstName}
                onChange={(event) => update("firstName", event.target.value)}
                aria-invalid={Boolean(errors.firstName)}
                autoComplete="off"
              />
            </Field>
            <p className="text-xs text-slate-500">The roster shows nickname and first name. Surname stays in the personal record.</p>
            <Field id="student-last-name" label="Surname" error={errors.lastName}>
              <input
                id="student-last-name"
                className={`${inputClass} h-10`}
                value={draft.lastName}
                onChange={(event) => update("lastName", event.target.value)}
                aria-invalid={Boolean(errors.lastName)}
                autoComplete="off"
              />
            </Field>
            <Field id="student-parent" label="Parent Name" error={errors.parentName}>
              <input
                id="student-parent"
                className={`${inputClass} h-10`}
                value={draft.parentName}
                onChange={(event) => update("parentName", event.target.value)}
                autoComplete="off"
              />
            </Field>
            <Field id="student-phone" label="Phone Number" error={errors.phone}>
              <input
                id="student-phone"
                className={`${inputClass} h-10`}
                value={draft.phone}
                onChange={(event) => update("phone", event.target.value)}
                placeholder="081-234-5678"
                inputMode="tel"
                autoComplete="off"
              />
            </Field>
            <Field id="student-registration-date" label="Registration Date" required error={errors.registrationDate}>
              <input
                id="student-registration-date"
                type="date"
                max={todayISO()}
                className={`${inputClass} h-10`}
                value={draft.registrationDate}
                onChange={(event) => update("registrationDate", event.target.value)}
              />
            </Field>
            <Field id="student-status" label="Status">
              <select
                id="student-status"
                className={`${inputClass} h-10`}
                value={draft.status}
                onChange={(event) => update("status", event.target.value as StudentStatus)}
              >
                <option value="active">Active</option>
                <option value="inactive">Inactive</option>
              </select>
            </Field>
            <Field id="student-note" label="Note" error={errors.note}>
              <textarea
                id="student-note"
                rows={4}
                className={`${inputClass} py-2`}
                value={draft.note}
                onChange={(event) => update("note", event.target.value)}
              />
            </Field>
            {mode === "existing" ? (
              <section className="space-y-4 border-t border-slate-200 pt-4">
                <header className="flex items-center justify-between gap-3">
                  <h3 className="text-sm font-semibold text-slate-900">Existing courses</h3>
                  <button
                    type="button"
                    className="text-sm font-medium text-indigo-700 outline-none hover:text-indigo-800 focus-visible:ring-2 focus-visible:ring-indigo-500"
                    onClick={() => setCourses((current) => [...current, blankCourse(defaultTargetHours)])}
                  >
                    Add course
                  </button>
                </header>
                {courses.length === 0 ? <p className="text-sm text-slate-500">No existing course entered.</p> : null}
                {courses.map((course, index) => (
                  <fieldset key={course.key} className="space-y-3 rounded-xl border border-slate-200 p-4">
                    <legend className="px-1 text-sm font-medium text-slate-700">Course {index + 1}</legend>
                    <Field id={`${course.key}-subject`} label="Subject">
                      <select
                        id={`${course.key}-subject`}
                        className={`${inputClass} h-10`}
                        value={course.subjectId}
                        onChange={(event) => updateCourse(course.key, { subjectId: event.target.value })}
                      >
                        <option value="">Choose a subject</option>
                        {subjects.map((subject) => (
                          <option key={subject.id} value={subject.id}>{subject.name}</option>
                        ))}
                      </select>
                    </Field>
                    <div className="grid gap-3 sm:grid-cols-2">
                      <Field id={`${course.key}-number`} label="Current course number">
                        <input id={`${course.key}-number`} className={`${inputClass} h-10`} inputMode="numeric" value={course.courseNumber} onChange={(event) => updateCourse(course.key, { courseNumber: event.target.value })} />
                      </Field>
                      <Field id={`${course.key}-hours`} label="Target course hours">
                        <select id={`${course.key}-hours`} className={`${inputClass} h-10`} value={course.targetHours} onChange={(event) => updateCourse(course.key, { targetHours: event.target.value })}>
                          {availableHours.map((hours) => (
                            <option key={hours} value={hours}>{hours}</option>
                          ))}
                        </select>
                      </Field>
                      <Field id={`${course.key}-start`} label="Course start date">
                        <input id={`${course.key}-start`} type="date" className={`${inputClass} h-10`} value={course.firstLearningDate} onChange={(event) => updateCourse(course.key, { firstLearningDate: event.target.value })} />
                      </Field>
                      <Field id={`${course.key}-rate`} label="Rate">
                        <select id={`${course.key}-rate`} className={`${inputClass} h-10`} value={course.rateVersionId} onChange={(event) => updateCourse(course.key, { rateVersionId: event.target.value })}>
                          <option value="">Unknown</option>
                          {rates.map((rate) => (
                            <option key={rate.id} value={rate.id}>{rate.label}</option>
                          ))}
                        </select>
                      </Field>
                      <Field id={`${course.key}-main`} label="Main hours already completed">
                        <input id={`${course.key}-main`} className={`${inputClass} h-10`} inputMode="decimal" value={course.completedMainHours} onChange={(event) => updateCourse(course.key, { completedMainHours: event.target.value })} />
                      </Field>
                      <Field id={`${course.key}-additional`} label="Additional hours already completed">
                        <input id={`${course.key}-additional`} className={`${inputClass} h-10`} inputMode="decimal" value={course.completedAdditionalHours} onChange={(event) => updateCourse(course.key, { completedAdditionalHours: event.target.value })} />
                      </Field>
                    </div>
                    <details className="rounded-lg border border-slate-200 px-3 py-2">
                      <summary className="cursor-pointer text-sm font-medium text-slate-700">Advanced history</summary>
                      <p className="mt-2 text-xs leading-5 text-slate-500">Leave a value blank when it is unknown. Blank values stay unknown and are not filled with a guess.</p>
                      <div className="mt-3 grid gap-3 sm:grid-cols-2">
                        <Field id={`${course.key}-present`} label="Present count"><input id={`${course.key}-present`} className={`${inputClass} h-10`} inputMode="numeric" value={course.presentCount} onChange={(event) => updateCourse(course.key, { presentCount: event.target.value })} /></Field>
                        <Field id={`${course.key}-absent`} label="Absent count"><input id={`${course.key}-absent`} className={`${inputClass} h-10`} inputMode="numeric" value={course.absentCount} onChange={(event) => updateCourse(course.key, { absentCount: event.target.value })} /></Field>
                        <Field id={`${course.key}-late`} label="Late count"><input id={`${course.key}-late`} className={`${inputClass} h-10`} inputMode="numeric" value={course.lateCount} onChange={(event) => updateCourse(course.key, { lateCount: event.target.value })} /></Field>
                        <Field id={`${course.key}-cancelled`} label="Cancelled count"><input id={`${course.key}-cancelled`} className={`${inputClass} h-10`} inputMode="numeric" value={course.cancelledCount} onChange={(event) => updateCourse(course.key, { cancelledCount: event.target.value })} /></Field>
                        <Field id={`${course.key}-online`} label="Online hours"><input id={`${course.key}-online`} className={`${inputClass} h-10`} inputMode="decimal" value={course.onlineHours} onChange={(event) => updateCourse(course.key, { onlineHours: event.target.value })} /></Field>
                        <Field id={`${course.key}-onsite`} label="On-site hours"><input id={`${course.key}-onsite`} className={`${inputClass} h-10`} inputMode="decimal" value={course.onSiteHours} onChange={(event) => updateCourse(course.key, { onSiteHours: event.target.value })} /></Field>
                      </div>
                    </details>
                    <button type="button" className="text-sm font-medium text-rose-700 outline-none hover:text-rose-800 focus-visible:ring-2 focus-visible:ring-rose-500" onClick={() => setCourses((current) => current.filter((item) => item.key !== course.key))}>
                      Remove course
                    </button>
                  </fieldset>
                ))}
                <div className="grid gap-3 sm:grid-cols-2">
                  <Field id="outstanding-balance" label="Existing outstanding balance (THB)">
                    <input id="outstanding-balance" className={`${inputClass} h-10`} inputMode="decimal" value={outstanding} onChange={(event) => setOutstanding(event.target.value)} placeholder="Unknown if blank" />
                  </Field>
                  <Field id="prepaid-credit" label="Existing prepaid credit (THB)">
                    <input id="prepaid-credit" className={`${inputClass} h-10`} inputMode="decimal" value={prepaid} onChange={(event) => setPrepaid(event.target.value)} placeholder="Unknown if blank" />
                  </Field>
                </div>
                {courseError ? <p className="text-sm text-rose-600" role="alert">{courseError}</p> : null}
              </section>
            ) : null}
            {audit ? (
              <dl className="grid gap-2 rounded-lg border border-slate-200 px-4 py-3 text-sm text-slate-600 sm:grid-cols-2">
                <div>
                  <dt className="text-xs font-medium uppercase tracking-wide text-slate-500">Created</dt>
                  <dd>{formatDate(audit.createdAt.slice(0, 10))} by {audit.createdBy}</dd>
                </div>
                <div>
                  <dt className="text-xs font-medium uppercase tracking-wide text-slate-500">Updated</dt>
                  <dd>{formatDate(audit.updatedAt.slice(0, 10))} by {audit.updatedBy}</dd>
                </div>
              </dl>
            ) : null}
          </div>
          <footer className="flex flex-col-reverse gap-2 border-t border-slate-200 px-5 py-4 sm:flex-row sm:justify-end">
            <button type="button" className="h-10 rounded-lg border border-slate-300 bg-white px-4 text-sm font-medium text-slate-700 outline-none hover:bg-slate-50 focus-visible:ring-2 focus-visible:ring-indigo-500" onClick={onClose}>
              Cancel
            </button>
            <button type="submit" className="h-10 rounded-lg bg-indigo-600 px-4 text-sm font-medium text-white outline-none hover:bg-indigo-700 focus-visible:ring-2 focus-visible:ring-indigo-500 focus-visible:ring-offset-2">
              Save Student
            </button>
          </footer>
        </form>
      </section>
    </div>,
    document.body,
  );
}

function fieldId(field: string): string {
  const ids: Record<string, string> = {
    studentCode: "student-code",
    firstName: "student-first-name",
    lastName: "student-last-name",
    nickname: "student-nickname",
    parentName: "student-parent",
    phone: "student-phone",
    registrationDate: "student-registration-date",
    note: "student-note",
  };
  return ids[field] ?? field;
}

function Field({
  id,
  label,
  required,
  error,
  children,
}: {
  id: string;
  label: string;
  required?: boolean;
  error?: string;
  children: ReactNode;
}) {
  return (
    <div>
      <label htmlFor={id} className="mb-1.5 block text-sm font-medium text-slate-700">
        {label}
        {required ? <span className="text-rose-600"> *</span> : null}
      </label>
      {children}
      {error ? (
        <p id={`${id}-error`} className="mt-1 text-sm text-rose-600" role="alert">{error}</p>
      ) : null}
    </div>
  );
}
