import { DEMO_PERMISSIONS, DEMO_USERS, STAFF_DEFAULT_PERMISSIONS } from "../../data/staffUsers";
import type { AccountStatus, Student, StudentDraft, StudentStatus } from "../../types";
import type { ClassSession, DomainSnapshot, LearningRecord, StaffPermission, StaffUserRecord } from "../../types/domain";
import type { KeyValueStore } from "../storage";
import { browserStore } from "../storage";
import { actorAccount, assertCan, assertCanEditClassSession, assertCanEditLearningRecord, type PermissionCode } from "./access";
import { newAudit, touchAudit } from "./audit";
import { notifyDomainChanged } from "./events";
import type { LegacyStudentRow } from "./legacyStudents";
import { createExistingStudentRecord, createStudentRecord, type ExistingStudentExtras } from "./existingStudent";
import { remapStudentIdentity } from "./studentIdentity";
import { buildSnapshot } from "./snapshot";
import { studentRepository } from "../studentRepository";
import { normalizePhone } from "../../utils/format";

const CONFIGURABLE_PERMISSIONS = new Set<PermissionCode>(["receipts.issue", "payments.record", "receipts.cancel"]);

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

function permissionId(staffUserId: string, code: string): string {
  return `PERM-${staffUserId}-${code}`;
}

function withLog(
  snapshot: DomainSnapshot,
  actorId: string,
  entityType: string,
  entityId: string,
  action: string,
  summary: string,
): DomainSnapshot {
  return {
    ...snapshot,
    auditLogs: [
      ...snapshot.auditLogs,
      {
        id: crypto.randomUUID(),
        entityType,
        entityId,
        action,
        at: new Date().toISOString(),
        actorId,
        summary,
      },
    ],
  };
}

function upgradeAccounts(snapshot: DomainSnapshot): { snapshot: DomainSnapshot; changed: boolean } {
  let changed = false;
  const incoming = snapshot.staffUsers.filter((row): row is StaffUserRecord => {
    return Boolean(row && typeof row.id === "string" && typeof row.email === "string");
  });
  const staffUsers: StaffUserRecord[] = DEMO_USERS.map((demo) => {
    const existing = incoming.find((row) => row.id === demo.id);
    if (!existing) {
      changed = true;
      return { ...demo, ...newAudit("migration", "2026-01-01T02:00:00.000Z") };
    }
    const accountStatus = existing.accountStatus ?? demo.accountStatus;
    if (
      existing.accountStatus !== accountStatus ||
      existing.role !== demo.role ||
      existing.name !== demo.name ||
      existing.email !== demo.email
    ) {
      changed = true;
    }
    return { ...existing, ...demo, accountStatus };
  });

  for (const row of incoming) {
    if (DEMO_USERS.some((demo) => demo.id === row.id)) continue;
    const accountStatus: AccountStatus = row.accountStatus ?? "pending";
    const role = row.role === "admin" ? "staff" : row.role;
    if (row.accountStatus !== accountStatus || row.role !== role) changed = true;
    staffUsers.push({ ...row, accountStatus, role });
  }

  const permissions = [...snapshot.staffPermissions];
  for (const [staffUserId, codes] of Object.entries(DEMO_PERMISSIONS)) {
    for (const code of codes) {
      const id = permissionId(staffUserId, code);
      const existing = permissions.find((permission) => permission.id === id || (permission.staffUserId === staffUserId && permission.code === code));
      if (!existing) {
        permissions.push({ id, staffUserId, code, ...newAudit("migration", "2026-01-01T02:00:00.000Z") });
        changed = true;
      }
    }
  }

  if (!changed) return { snapshot, changed: false };
  return {
    changed: true,
    snapshot: withLog(
      { ...snapshot, staffUsers, staffPermissions: permissions },
      "migration",
      "staff_user",
      "directory",
      "upgrade-accounts",
      "Added account status and demo staff permissions without replacing student records.",
    ),
  };
}

export const domainRepository = {
  load(store: KeyValueStore = browserStore): LoadedDomain {
    const raw = store.getItem(DOMAIN_STORAGE_KEY);
    if (raw) {
      try {
        const parsed: unknown = JSON.parse(raw);
        if (isSnapshot(parsed)) {
          const accounts = upgradeAccounts(parsed);
          const identity = remapStudentIdentity(accounts.snapshot);
          const snapshot = identity.changed
            ? withLog(
                identity.snapshot,
                "migration",
                "student",
                "directory",
                "student-identity",
                "Assigned internal ids and student codes. Financial records were kept.",
              )
            : identity.snapshot;
          if (accounts.changed || identity.changed) store.setItem(DOMAIN_STORAGE_KEY, JSON.stringify(snapshot));
          return { snapshot, warning: null, canPersist: true };
        }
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
    notifyDomainChanged();
  },

  reset(store: KeyValueStore = browserStore): DomainSnapshot {
    const snapshot = buildSnapshot(null);
    store.setItem(DOMAIN_STORAGE_KEY, JSON.stringify(snapshot));
    notifyDomainChanged();
    return snapshot;
  },

  registerStaff(snapshot: DomainSnapshot, input: { name: string; email: string }): { snapshot: DomainSnapshot; staffUser: StaffUserRecord } {
    const name = input.name.trim();
    const email = input.email.trim().toLowerCase();
    if (name.length < 2) throw new Error("Enter the staff member's name.");
    if (!email.includes("@") || email.startsWith("@") || email.endsWith("@")) {
      throw new Error("Enter a valid email address.");
    }
    if (snapshot.staffUsers.some((staff) => staff.deletedAt === null && staff.email.toLowerCase() === email)) {
      throw new Error("That email is already registered.");
    }
    const staffUser: StaffUserRecord = {
      id: crypto.randomUUID(),
      name,
      email,
      role: "staff",
      accountStatus: "pending",
      ...newAudit("self-registration"),
    };
    return {
      staffUser,
      snapshot: withLog(
        { ...snapshot, staffUsers: [...snapshot.staffUsers, staffUser] },
        staffUser.id,
        "staff_user",
        staffUser.id,
        "register",
        `${name} registered and is waiting for admin approval.`,
      ),
    };
  },

  setAccountStatus(
    snapshot: DomainSnapshot,
    staffUserId: string,
    status: AccountStatus,
    actorId: string,
  ): DomainSnapshot {
    assertCan(snapshot, actorId, "staff.manage");
    const target = snapshot.staffUsers.find((staff) => staff.id === staffUserId && staff.deletedAt === null);
    if (!target) throw new Error("That staff account was not found.");
    if (target.role === "admin") throw new Error("The admin account cannot be changed here.");
    let next = {
      ...snapshot,
      staffUsers: snapshot.staffUsers.map((staff) =>
        staff.id === staffUserId ? { ...staff, accountStatus: status, ...touchAudit(actorId) } : staff,
      ),
    };
    if (status === "active" && !next.staffPermissions.some((permission) => permission.staffUserId === staffUserId && permission.deletedAt === null)) {
      const granted: StaffPermission[] = STAFF_DEFAULT_PERMISSIONS.map((code) => ({
        id: permissionId(staffUserId, code),
        staffUserId,
        code,
        ...newAudit(actorId),
      }));
      next = { ...next, staffPermissions: [...next.staffPermissions, ...granted] };
    }
    return withLog(next, actorId, "staff_user", staffUserId, `account-${status}`, `Set ${target.name} to ${status}.`);
  },

  setStaffPermission(
    snapshot: DomainSnapshot,
    staffUserId: string,
    code: PermissionCode,
    granted: boolean,
    actorId: string,
  ): DomainSnapshot {
    assertCan(snapshot, actorId, "staff.manage");
    if (!CONFIGURABLE_PERMISSIONS.has(code)) throw new Error("That permission is not configurable.");
    const target = snapshot.staffUsers.find((staff) => staff.id === staffUserId && staff.deletedAt === null);
    if (!target || target.role === "admin") throw new Error("That staff account cannot be changed.");
    const existing = snapshot.staffPermissions.find(
      (permission) => permission.staffUserId === staffUserId && permission.code === code,
    );
    let staffPermissions = snapshot.staffPermissions;
    if (granted) {
      if (existing && existing.deletedAt === null) return snapshot;
      staffPermissions = existing
        ? snapshot.staffPermissions.map((permission) =>
            permission === existing
              ? { ...permission, ...touchAudit(actorId), deletedAt: null, deletedBy: null }
              : permission,
          )
        : [...snapshot.staffPermissions, { id: permissionId(staffUserId, code), staffUserId, code, ...newAudit(actorId) }];
    } else if (existing && existing.deletedAt === null) {
      const at = new Date().toISOString();
      staffPermissions = snapshot.staffPermissions.map((permission) =>
        permission === existing
          ? { ...permission, ...touchAudit(actorId, at), deletedAt: at, deletedBy: actorId }
          : permission,
      );
    } else {
      return snapshot;
    }
    return withLog(
      { ...snapshot, staffPermissions },
      actorId,
      "staff_permission",
      staffUserId,
      granted ? "grant" : "revoke",
      `${granted ? "Granted" : "Revoked"} ${code} for ${target.name}.`,
    );
  },

  createStudent(snapshot: DomainSnapshot, draft: StudentDraft, actorId: string): { snapshot: DomainSnapshot; student: Student } {
    assertCan(snapshot, actorId, "students.create");
    return createStudentRecord(snapshot, draft, actorId);
  },

  createExistingStudent(
    snapshot: DomainSnapshot,
    draft: StudentDraft,
    extras: ExistingStudentExtras,
    actorId: string,
  ): { snapshot: DomainSnapshot; student: Student } {
    assertCan(snapshot, actorId, "students.create");
    const result = createExistingStudentRecord(snapshot, draft, extras, actorId);
    return {
      student: result.student,
      snapshot: withLog(
        result.snapshot,
        actorId,
        "student",
        result.student.id,
        "create-existing",
        `Added existing student ${result.student.studentCode}.`,
      ),
    };
  },

  updateStudentCodeSettings(
    snapshot: DomainSnapshot,
    settings: DomainSnapshot["studentCodeSettings"],
    actorId: string,
  ): DomainSnapshot {
    assertCan(snapshot, actorId, "settings.manage");
    const prefix = settings.prefix.trim();
    if (!prefix || prefix.length > 12) throw new Error("Enter a student code prefix.");
    if (!Number.isInteger(settings.sequenceWidth) || settings.sequenceWidth < 1 || settings.sequenceWidth > 12) {
      throw new Error("Sequence width must be a whole number from 1 to 12.");
    }
    if (!Number.isInteger(settings.nextSequence) || settings.nextSequence < 1) {
      throw new Error("The next sequence must be a whole number of 1 or more.");
    }
    return withLog(
      { ...snapshot, studentCodeSettings: { prefix, sequenceWidth: settings.sequenceWidth, nextSequence: settings.nextSequence } },
      actorId,
      "student_code_settings",
      "settings",
      "update",
      "Updated the student code prefix and sequence.",
    );
  },

  updateStudent(snapshot: DomainSnapshot, draft: StudentDraft, actorId: string): DomainSnapshot {
    assertCan(snapshot, actorId, "students.update");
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
          ...touchAudit(actorId),
        };
      }),
    };
  },

  setStudentStatus(snapshot: DomainSnapshot, id: string, status: StudentStatus, actorId: string): DomainSnapshot {
    assertCan(snapshot, actorId, "students.update");
    return {
      ...snapshot,
      students: snapshot.students.map((student) =>
        student.id === id ? { ...student, status, ...touchAudit(actorId) } : student,
      ),
    };
  },

  deleteStudent(snapshot: DomainSnapshot, id: string, actorId: string): DomainSnapshot {
    assertCan(snapshot, actorId, "students.delete");
    const student = snapshot.students.find((row) => row.id === id && row.deletedAt === null);
    if (!student) throw new Error("That student was not found.");
    const at = new Date().toISOString();
    return withLog(
      {
        ...snapshot,
        students: snapshot.students.map((row) =>
          row.id === id ? { ...row, ...touchAudit(actorId, at), deletedAt: at, deletedBy: actorId } : row,
        ),
      },
      actorId,
      "student",
      id,
      "delete",
      `Deleted ${student.studentCode}. Financial records were kept.`,
    );
  },

  restoreStudent(snapshot: DomainSnapshot, id: string, actorId: string): DomainSnapshot {
    const account = actorAccount(snapshot, actorId);
    if (!account || account.role !== "admin" || account.accountStatus !== "active") {
      throw new Error("Only an active admin can restore a deleted student. Restore is a proposed action.");
    }
    const student = snapshot.students.find((row) => row.id === id && row.deletedAt !== null);
    if (!student) throw new Error("That deleted student was not found.");
    return withLog(
      {
        ...snapshot,
        students: snapshot.students.map((row) =>
          row.id === id ? { ...row, ...touchAudit(actorId), deletedAt: null, deletedBy: null } : row,
        ),
      },
      actorId,
      "student",
      id,
      "restore",
      `Restored ${student.studentCode}. This restore action is proposed, not a confirmed rule.`,
    );
  },

  deleteCourse(snapshot: DomainSnapshot, courseId: string, actorId: string): DomainSnapshot {
    assertCan(snapshot, actorId, "courses.delete");
    const course = snapshot.studentCourses.find((row) => row.id === courseId && row.deletedAt === null);
    if (!course) throw new Error("That course was not found.");
    const at = new Date().toISOString();
    return withLog(
      {
        ...snapshot,
        studentCourses: snapshot.studentCourses.map((row) =>
          row.id === courseId ? { ...row, ...touchAudit(actorId, at), deletedAt: at, deletedBy: actorId } : row,
        ),
      },
      actorId,
      "student_course",
      courseId,
      "delete",
      `Deleted course ${courseId}.`,
    );
  },

  updateLearningRecord(
    snapshot: DomainSnapshot,
    recordId: string,
    patch: Partial<Pick<LearningRecord, "subjectId" | "startTime" | "endTime" | "durationMinutes" | "attendanceStatusId" | "learningMode">>,
    actorId: string,
  ): DomainSnapshot {
    const record = snapshot.learningRecords.find((row) => row.id === recordId && row.deletedAt === null);
    if (!record) throw new Error("That learning record was not found.");
    assertCanEditLearningRecord(snapshot, actorId, record);
    return {
      ...snapshot,
      learningRecords: snapshot.learningRecords.map((row) =>
        row.id === recordId ? { ...row, ...patch, staffUserIds: row.staffUserIds, ...touchAudit(actorId) } : row,
      ),
    };
  },

  updateClassSession(
    snapshot: DomainSnapshot,
    sessionId: string,
    patch: Partial<Pick<ClassSession, "date" | "startTime" | "endTime">>,
    actorId: string,
  ): DomainSnapshot {
    const session = snapshot.classSessions.find((row) => row.id === sessionId && row.deletedAt === null);
    if (!session) throw new Error("That class session was not found.");
    assertCanEditClassSession(snapshot, actorId, session);
    return {
      ...snapshot,
      classSessions: snapshot.classSessions.map((row) =>
        row.id === sessionId ? { ...row, ...patch, staffUserIds: row.staffUserIds, ...touchAudit(actorId) } : row,
      ),
    };
  },

  prepareReceipt(snapshot: DomainSnapshot, actorId: string, action: "issue" | "payment" | "cancel"): void {
    const code: PermissionCode =
      action === "issue" ? "receipts.issue" : action === "payment" ? "payments.record" : "receipts.cancel";
    assertCan(snapshot, actorId, code);
  },
};
