import type { StudentStatus } from "../../types";

/** Shape stored in ssms.students.v1. It has no studentCode or deletion columns. */
export interface LegacyStudentRow {
  id: string;
  firstName: string;
  lastName: string;
  nickname: string;
  parentName: string;
  phone: string;
  registrationDate: string;
  status: StudentStatus;
  note: string;
  createdAt: string;
}

export function isLegacyStudentRow(value: unknown): value is LegacyStudentRow {
  if (!value || typeof value !== "object") return false;
  const student = value as Partial<LegacyStudentRow>;
  return (
    typeof student.id === "string" &&
    typeof student.firstName === "string" &&
    typeof student.lastName === "string" &&
    typeof student.nickname === "string" &&
    typeof student.parentName === "string" &&
    typeof student.phone === "string" &&
    typeof student.registrationDate === "string" &&
    (student.status === "active" || student.status === "inactive") &&
    typeof student.note === "string" &&
    typeof student.createdAt === "string"
  );
}
