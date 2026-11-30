import type { Student, StudentDraft, StudentStatus } from "../../types";
import type { DomainSnapshot } from "../../types/domain";
import type { KeyValueStore } from "../storage";
import { browserStore } from "../storage";
import { newAudit, touchAudit } from "./audit";
import type { LegacyStudentRow } from "./legacyStudents";
import { buildSnapshot } from "./snapshot";
import { studentRepository } from "../studentRepository";
import { normalizePhone } from "../../utils/format";

export const DOMAIN_STORAGE_KEY = "ssms.domain.v1";

const ARRAY_KEYS = [
  "students",
  "staffUsers",
  "staffPermissions",
  "subjects",
  "studentCourses",
  "openingBalances",
  "classSessions",
  "classStudents",
  "learningRecords",
  "courseHourAllocations",
  "attendanceStatuses",
  "rateTables",
  "rateVersions",
  "studentRateOverrides",
  "discounts",
  "invoices",
  "invoiceItems",
  "payments",
  "paymentAllocations",
  "receipts",
  "auditLogs",
  "legacyCourses",
  "legacyEnrollments",
] as const;

export interface LoadedDomain {
  snapshot: DomainSnapshot;
  warning: string | null;
  canPersist: boolean;
}

function isSnapshot(value: unknown): value is DomainSnapshot {
  if (!value || typeof value !== "object") return false;
  const snapshot = value as Partial<DomainSnapshot>;
  if (snapshot.version !== 1) return false;
  const record = snapshot as unknown as Record<string, unknown>;
  if (!ARRAY_KEYS.every((key) => Array.isArray(record[key]))) return false;
  const students = record.students;
  if (!Array.isArray(students)) return false;
  return students.every((student) => {
    if (!student || typeof student !== "object") return false;
    const row = student as Partial<DomainSnapshot["students"][number]>;
    return (
      typeof row.id === "string" &&
      typeof row.studentCode === "string" &&
      typeof row.firstName === "string" &&
      typeof row.lastName === "string" &&
      typeof row.createdAt === "string" &&
      typeof row.createdBy === "string" &&
      (row.deletedAt === null || typeof row.deletedAt === "string")
    );
  });
}

function readLegacyStudents(store: KeyValueStore): LegacyStudentRow[] | null {
  return studentRepository.readLegacy(store);
}

export const domainRepository = {
  load(store: KeyValueStore = browserStore): LoadedDomain {
    const raw = store.getItem(DOMAIN_STORAGE_KEY);
    if (raw) {
      try {
        const parsed: unknown = JSON.parse(raw);
        if (isSnapshot(parsed)) return { snapshot: parsed, warning: null, canPersist: true };
      } catch {
        // Fall through to the non-destructive warning path.
      }
      return {
        snapshot: buildSnapshot(readLegacyStudents(store)),
        warning:
          "The saved domain snapshot could not be read. It was left in this browser and was not replaced.",
        canPersist: false,
      };
    }

    const snapshot = buildSnapshot(readLegacyStudents(store));
    store.setItem(DOMAIN_STORAGE_KEY, JSON.stringify(snapshot));
    return { snapshot, warning: null, canPersist: true };
  },

  save(snapshot: DomainSnapshot, store: KeyValueStore = browserStore): void {
    store.setItem(DOMAIN_STORAGE_KEY, JSON.stringify(snapshot));
  },

  reset(store: KeyValueStore = browserStore): DomainSnapshot {
    const snapshot = buildSnapshot(null);
    store.setItem(DOMAIN_STORAGE_KEY, JSON.stringify(snapshot));
    return snapshot;
  },

  createStudent(snapshot: DomainSnapshot, draft: StudentDraft, actorId: string): { snapshot: DomainSnapshot; student: Student } {
    const studentCode = draft.studentCode.trim();
    if (snapshot.students.some((student) => student.studentCode === studentCode && student.deletedAt === null)) {
      throw new Error("That student code is already in use.");
    }
    const student: Student = {
      id: crypto.randomUUID(),
      studentCode,
      firstName: draft.firstName.trim(),
      lastName: draft.lastName.trim(),
      nickname: draft.nickname.trim(),
      parentName: draft.parentName.trim(),
      phone: draft.phone.trim() ? normalizePhone(draft.phone) : "",
      registrationDate: draft.registrationDate,
      status: draft.status,
      note: draft.note.trim(),
      ...newAudit(actorId),
    };
    return { snapshot: { ...snapshot, students: [...snapshot.students, student] }, student };
  },

  updateStudent(snapshot: DomainSnapshot, draft: StudentDraft, actorId: string): DomainSnapshot {
    return {
      ...snapshot,
      students: snapshot.students.map((student) => {
        if (student.id !== draft.id) return student;
        return {
          ...student,
          firstName: draft.firstName.trim(),
          lastName: draft.lastName.trim(),
          nickname: draft.nickname.trim(),
          parentName: draft.parentName.trim(),
          phone: draft.phone.trim() ? normalizePhone(draft.phone) : "",
          registrationDate: draft.registrationDate,
          status: draft.status,
          note: draft.note.trim(),
          ...touchAudit(student, actorId),
        };
      }),
    };
  },

  setStudentStatus(snapshot: DomainSnapshot, id: string, status: StudentStatus, actorId: string): DomainSnapshot {
    return {
      ...snapshot,
      students: snapshot.students.map((student) =>
        student.id === id ? { ...student, status, ...touchAudit(student, actorId) } : student,
      ),
    };
  },
};
