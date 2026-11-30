import { useState } from "react";
import type { FormEvent } from "react";
import { useDomain } from "../../hooks/useDomain";
import { useToast } from "../../hooks/useToast";
import type { DiscountKind } from "../../types/domain";
import { displayName, formatSatang } from "../../utils/format";
import { adminCard, adminErrorMessage, adminField, adminPrimary, adminQuiet } from "./adminStyles";

export function AdminDiscountsPanel() {
  const { snapshot, saveDiscount, deactivateDiscount } = useDomain();
  const { pushToast } = useToast();
  const [name, setName] = useState("");
  const [kind, setKind] = useState<DiscountKind>("percentage");
  const [amount, setAmount] = useState("");
  const [studentId, setStudentId] = useState("");
  const [studentCourseId, setStudentCourseId] = useState("");
  const [error, setError] = useState("");
  const discounts = snapshot.discounts.filter((discount) => discount.deletedAt === null);
  const courses = snapshot.studentCourses.filter((course) => course.deletedAt === null && (!studentId || course.studentId === studentId));

  function describe(kindName: DiscountKind, amountSatang: number | null, percent: number | null, hourly: number | null): string {
    if (kindName === "percentage") return percent === null ? "Percentage" : `${percent}%`;
    if (kindName === "custom_hourly_rate") return hourly === null ? "Custom hourly rate" : `${formatSatang(hourly)} THB per hour`;
    return amountSatang === null ? "Fixed amount" : `${formatSatang(amountSatang)} THB`;
  }

  function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const numeric = amount.trim() === "" ? null : Number(amount);
    try {
      saveDiscount({
        id: "",
        name,
        kind,
        amountBaht: kind === "fixed_amount" ? numeric : null,
        percent: kind === "percentage" ? numeric : null,
        customHourlyBaht: kind === "custom_hourly_rate" ? numeric : null,
        studentId,
        studentCourseId,
      });
      setError("");
      setName("");
      setAmount("");
      setStudentId("");
      setStudentCourseId("");
      pushToast("Discount saved.");
    } catch (caught) {
      const message = adminErrorMessage(caught);
      setError(message);
      pushToast(message, "error");
    }
  }

  return (
    <div className="space-y-4">
      <section className={adminCard}>
        <h2 className="text-base font-semibold text-slate-900">Discounts</h2>
        <p className="mt-1 text-sm text-slate-500">Percentage, fixed amount, or a custom hourly rate. A discount can apply to one student or one course.</p>
        <form className="mt-4 grid gap-3 sm:grid-cols-2" onSubmit={onSubmit}>
          <label className="block text-sm font-medium text-slate-700">
            Name
            <input className={adminField} value={name} onChange={(event) => setName(event.target.value)} />
          </label>
          <label className="block text-sm font-medium text-slate-700">
            Kind
            <select className={adminField} value={kind} onChange={(event) => setKind(event.target.value as DiscountKind)}>
              <option value="percentage">Percentage</option>
              <option value="fixed_amount">Fixed amount</option>
              <option value="custom_hourly_rate">Custom hourly rate</option>
            </select>
          </label>
          <label className="block text-sm font-medium text-slate-700">
            {kind === "percentage" ? "Percent" : "Amount in THB"}
            <input className={adminField} inputMode="decimal" value={amount} onChange={(event) => setAmount(event.target.value)} />
          </label>
          <label className="block text-sm font-medium text-slate-700">
            Student
            <select className={adminField} value={studentId} onChange={(event) => { setStudentId(event.target.value); setStudentCourseId(""); }}>
              <option value="">Any student</option>
              {snapshot.students.filter((student) => student.deletedAt === null).map((student) => (
                <option key={student.id} value={student.id}>{displayName(student.nickname, student.firstName)} · {student.studentCode}</option>
              ))}
            </select>
          </label>
          <label className="block text-sm font-medium text-slate-700 sm:col-span-2">
            Course
            <select className={adminField} value={studentCourseId} onChange={(event) => setStudentCourseId(event.target.value)}>
              <option value="">Any course</option>
              {courses.map((course) => {
                const student = snapshot.students.find((row) => row.id === course.studentId);
                const subject = snapshot.subjects.find((row) => row.id === course.subjectId);
                return (
                  <option key={course.id} value={course.id}>
                    {student ? displayName(student.nickname, student.firstName) : "Student"} · {subject?.name ?? "Subject"} {course.courseNumber}
                  </option>
                );
              })}
            </select>
          </label>
          {error ? <p className="text-sm text-rose-700 sm:col-span-2" role="alert">{error}</p> : null}
          <button type="submit" className={adminPrimary}>Save discount</button>
        </form>
      </section>
      <ul className="space-y-3">
        {discounts.map((discount) => {
          const student = snapshot.students.find((row) => row.id === discount.studentId);
          const course = snapshot.studentCourses.find((row) => row.id === discount.studentCourseId);
          const subject = snapshot.subjects.find((row) => row.id === course?.subjectId);
          return (
            <li key={discount.id} className={`${adminCard} flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between`}>
              <div>
                <h3 className="font-medium text-slate-900">{discount.name}</h3>
                <p className="text-sm text-slate-500">
                  {describe(discount.kind, discount.amountSatang, discount.percent, discount.customHourlyRateSatang)}
                  {student ? ` · ${displayName(student.nickname, student.firstName)}` : ""}
                  {course ? ` · ${subject?.name ?? "Course"} ${course.courseNumber}` : ""}
                </p>
              </div>
              <button
                type="button"
                className={adminQuiet}
                onClick={() => {
                  try {
                    deactivateDiscount(discount.id);
                    pushToast("Discount deactivated.");
                  } catch (caught) {
                    pushToast(adminErrorMessage(caught), "error");
                  }
                }}
              >
                Deactivate
              </button>
            </li>
          );
        })}
      </ul>
    </div>
  );
}
