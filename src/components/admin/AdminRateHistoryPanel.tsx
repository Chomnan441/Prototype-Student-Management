import { useState } from "react";
import type { FormEvent } from "react";
import { useDomain } from "../../hooks/useDomain";
import { useToast } from "../../hooks/useToast";
import { displayName, formatDate } from "../../utils/format";
import { adminCard, adminErrorMessage, adminField, adminPrimary } from "./adminStyles";

export function AdminRateHistoryPanel() {
  const { snapshot, createCoursePricingOverride } = useDomain();
  const { pushToast } = useToast();
  const [studentCourseId, setStudentCourseId] = useState("");
  const [appliesFromDate, setAppliesFromDate] = useState("");
  const [registeredStudentCount, setRegisteredStudentCount] = useState("2");
  const [note, setNote] = useState("");
  const [error, setError] = useState("");
  const versions = [...snapshot.pricingVersions].filter((version) => version.deletedAt === null).sort((left, right) => right.effectiveFrom.localeCompare(left.effectiveFrom));
  const courses = snapshot.studentCourses.filter((course) => course.deletedAt === null);
  const students = new Map(snapshot.students.map((student) => [student.id, student]));
  const subjects = new Map(snapshot.subjects.map((subject) => [subject.id, subject.name]));

  function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    try {
      createCoursePricingOverride({
        studentCourseId,
        appliesFromDate,
        registeredStudentCount: Number(registeredStudentCount),
        note,
      });
      setError("");
      setNote("");
      pushToast("Pri. G. override saved for the next session. Recorded prices were not changed.");
    } catch (caught) {
      const message = adminErrorMessage(caught);
      setError(message);
      pushToast(message, "error");
    }
  }

  return (
    <div className="space-y-4">
      <section className={adminCard}>
        <h2 className="text-base font-semibold text-slate-900">Rate versions</h2>
        <p className="mt-1 text-sm leading-6 text-slate-500">
          A new course uses the version in effect on its first learning date. A course that already has a version keeps
          that version. Recorded session prices are never rewritten by a later version.
        </p>
        <ul className="mt-4 divide-y divide-slate-100">
          {versions.map((version) => (
            <li key={version.id} className="py-3 text-sm">
              <p className="font-medium text-slate-900">
                {version.label} · from {formatDate(version.effectiveFrom)}
              </p>
              <p className="text-slate-500">
                {version.sample ? "Sample rates. " : ""}
                Group 2 is {version.group2Mode === "surcharge" ? "a surcharge" : "a separate rate"}. Multiple-teacher rule: {version.multipleTeacherRule}.
              </p>
            </li>
          ))}
        </ul>
      </section>
      <section className="overflow-x-auto rounded-xl border border-slate-200 bg-white shadow-sm">
        <table className="min-w-[760px] text-left text-sm">
          <thead className="border-b border-slate-200 text-xs uppercase tracking-wide text-slate-500">
            <tr>
              <th scope="col" className="px-4 py-3 font-medium">Course</th>
              <th scope="col" className="px-4 py-3 font-medium">First learning date</th>
              <th scope="col" className="px-4 py-3 font-medium">Kept rate</th>
            </tr>
          </thead>
          <tbody>
            {courses.map((course) => {
              const student = students.get(course.studentId);
              const pricing = versions.find((version) => version.id === course.pricingVersionId);
              const legacy = snapshot.rateVersions.find((version) => version.id === course.rateVersionId);
              return (
                <tr key={course.id} className="border-b border-slate-100 last:border-b-0">
                  <td className="px-4 py-3">
                    <p className="font-medium text-slate-900">
                      {student ? displayName(student.nickname, student.firstName) : "Student"} · {subjects.get(course.subjectId) ?? "Subject"} {course.courseNumber}
                    </p>
                  </td>
                  <td className="px-4 py-3 text-slate-600">{course.firstLearningDate ? formatDate(course.firstLearningDate) : "Unknown"}</td>
                  <td className="px-4 py-3 text-slate-600">
                    {pricing ? pricing.label : legacy ? `Original rate ${legacy.id}` : "No rate recorded"}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </section>
      <section className={adminCard}>
        <h2 className="text-base font-semibold text-slate-900">Pri. G. override</h2>
        <p className="mt-1 text-sm text-slate-500">
          This changes the registered student count from the next learning session. Prices already recorded stay as they are.
        </p>
        <form className="mt-4 grid gap-3 sm:grid-cols-2" onSubmit={onSubmit}>
          <label className="block text-sm font-medium text-slate-700 sm:col-span-2">
            Course
            <select className={adminField} value={studentCourseId} onChange={(event) => setStudentCourseId(event.target.value)} required>
              <option value="">Choose a course</option>
              {courses.map((course) => {
                const student = students.get(course.studentId);
                return (
                  <option key={course.id} value={course.id}>
                    {student ? displayName(student.nickname, student.firstName) : "Student"} · {subjects.get(course.subjectId) ?? "Subject"} {course.courseNumber}
                  </option>
                );
              })}
            </select>
          </label>
          <label className="block text-sm font-medium text-slate-700">
            Starts on
            <input className={adminField} type="date" value={appliesFromDate} onChange={(event) => setAppliesFromDate(event.target.value)} required />
          </label>
          <label className="block text-sm font-medium text-slate-700">
            Registered student count
            <input className={adminField} inputMode="numeric" value={registeredStudentCount} onChange={(event) => setRegisteredStudentCount(event.target.value)} />
          </label>
          <label className="block text-sm font-medium text-slate-700 sm:col-span-2">
            Note
            <input className={adminField} value={note} onChange={(event) => setNote(event.target.value)} />
          </label>
          {error ? <p className="text-sm text-rose-700 sm:col-span-2" role="alert">{error}</p> : null}
          <button type="submit" className={adminPrimary}>Save override</button>
        </form>
        {snapshot.coursePricingOverrides.length > 0 ? (
          <ul className="mt-4 space-y-2 text-sm text-slate-600">
            {snapshot.coursePricingOverrides
              .filter((override) => override.deletedAt === null)
              .map((override) => (
                <li key={override.id}>
                  From {formatDate(override.appliesFromDate)} · {override.registeredStudentCount} registered students
                  {override.note ? ` · ${override.note}` : ""}
                </li>
              ))}
          </ul>
        ) : null}
      </section>
    </div>
  );
}
