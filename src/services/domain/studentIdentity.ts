import type { DomainSnapshot } from "../../types/domain";
import {
  canonicalStudentId,
  DEFAULT_STUDENT_CODE_SETTINGS,
  isInternalStudentId,
  legacyStudentCode,
  peekNextStudentCode,
  sequenceFromCode,
} from "./studentCodes";

function mapStudentId(id: string): string {
  return canonicalStudentId(id);
}

/**
 * Gives every student a UUID and a student code, then points relationships at that UUID.
 * Existing rows stay in place. Financial rows are not removed.
 */
export function remapStudentIdentity(snapshot: DomainSnapshot): { snapshot: DomainSnapshot; changed: boolean } {
  let changed = false;
  const idMap = new Map<string, string>();
  const students = snapshot.students.map((student) => {
    let next = student;
    if (!isInternalStudentId(student.id)) {
      const id = mapStudentId(student.id);
      idMap.set(student.id, id);
      next = { ...next, id };
      changed = true;
    }
    const currentCode = next.studentCode;
    if (/^STU-\d+$/.test(currentCode)) {
      const code = legacyStudentCode(currentCode);
      if (code && code !== currentCode) {
        next = { ...next, studentCode: code };
        changed = true;
      }
    }
    return next;
  });

  const settings = snapshot.studentCodeSettings ?? DEFAULT_STUDENT_CODE_SETTINGS;
  if (!snapshot.studentCodeSettings) changed = true;
  let nextSequence = settings.nextSequence;
  for (const student of students) {
    const parsed = sequenceFromCode(student.studentCode, settings);
    if (parsed !== null && parsed >= nextSequence) nextSequence = parsed + 1;
  }
  if (nextSequence !== settings.nextSequence) changed = true;
  const studentCodeSettings = { ...settings, nextSequence };

  const courseProgressOpenings = Array.isArray(snapshot.courseProgressOpenings) ? snapshot.courseProgressOpenings : [];
  const studentFinanceOpenings = Array.isArray(snapshot.studentFinanceOpenings) ? snapshot.studentFinanceOpenings : [];
  if (!Array.isArray(snapshot.courseProgressOpenings) || !Array.isArray(snapshot.studentFinanceOpenings)) changed = true;

  const remap = (id: string) => idMap.get(id) ?? id;
  const studentCourses = snapshot.studentCourses.map((row) =>
    idMap.has(row.studentId) ? { ...row, studentId: remap(row.studentId) } : row,
  );
  const classStudents = snapshot.classStudents.map((row) =>
    idMap.has(row.studentId) ? { ...row, studentId: remap(row.studentId) } : row,
  );
  const studentRateOverrides = snapshot.studentRateOverrides.map((row) =>
    idMap.has(row.studentId) ? { ...row, studentId: remap(row.studentId) } : row,
  );
  const invoices = snapshot.invoices.map((row) =>
    idMap.has(row.studentId) ? { ...row, studentId: remap(row.studentId) } : row,
  );
  const payments = snapshot.payments.map((row) =>
    idMap.has(row.studentId) ? { ...row, studentId: remap(row.studentId) } : row,
  );
  const legacyEnrollments = snapshot.legacyEnrollments.map((row) =>
    idMap.has(row.studentId) ? { ...row, studentId: remap(row.studentId) } : row,
  );
  const finance = studentFinanceOpenings.map((row) =>
    idMap.has(row.studentId) ? { ...row, studentId: remap(row.studentId) } : row,
  );

  if (
    studentCourses !== snapshot.studentCourses ||
    classStudents !== snapshot.classStudents ||
    studentRateOverrides !== snapshot.studentRateOverrides ||
    invoices !== snapshot.invoices ||
    payments !== snapshot.payments ||
    legacyEnrollments !== snapshot.legacyEnrollments
  ) {
    changed = true;
  }

  if (!changed) return { snapshot, changed: false };
  return {
    changed: true,
    snapshot: {
      ...snapshot,
      students,
      studentCourses,
      classStudents,
      studentRateOverrides,
      invoices,
      payments,
      legacyEnrollments,
      studentCodeSettings,
      courseProgressOpenings,
      studentFinanceOpenings: finance,
    },
  };
}

export function describeNextCode(snapshot: DomainSnapshot): string {
  const settings = snapshot.studentCodeSettings ?? DEFAULT_STUDENT_CODE_SETTINGS;
  return peekNextStudentCode(
    settings,
    snapshot.students.map((student) => student.studentCode),
  );
}
