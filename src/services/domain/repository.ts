import { DEMO_PERMISSIONS, DEMO_USERS, STAFF_DEFAULT_PERMISSIONS } from "../../data/staffUsers";
import type { AccountStatus, Student, StudentDraft, StudentStatus } from "../../types";
import type { ClassSession, DomainSnapshot, LearningMode, LearningRecord, StaffPermission, StaffUserRecord, TargetHours, TeacherType } from "../../types/domain";
import { TARGET_HOURS } from "../../types/domain";
import type { KeyValueStore } from "../storage";
import { browserStore } from "../storage";
import {
  createCoursePricingOverride as writeCoursePricingOverride,
  createPricingVersion as writePricingVersion,
  deactivateDiscount as writeDiscountDeactivation,
  deactivateSubject as writeSubjectDeactivation,
  saveAttendanceStatus as writeAttendanceStatus,
  saveDiscount as writeDiscount,
  saveSubject as writeSubject,
  saveSystemConfiguration as writeSystemConfiguration,
  upgradeAdminCatalog,
  type AttendanceDraft,
  type DiscountDraft,
  type PricingVersionDraft,
  type SystemConfigurationDraft,
} from "./adminCatalog";
import { actorAccount, assertAdmin, assertCan, assertCanEditClassSession, assertCanEditLearningRecord, ASSIGNABLE_PERMISSIONS, type PermissionCode } from "./access";
import { newAudit, touchAudit } from "./audit";
import { notifyDomainChanged } from "./events";
import type { LegacyStudentRow } from "./legacyStudents";
import { createExistingStudentRecord, createStudentRecord, type ExistingStudentExtras } from "./existingStudent";
import { describeCourseImpact, recalculateStudentSubject, refreshStoredCourses } from "./courseChain";
import {
  copyPreviousWeek as copyWeek,
  createMakeup as writeMakeup,
  finalizeSession as writeFinalize,
  saveClass as writeClass,
  upgradeSchedule,
  type ClassDraft,
} from "./schedule";
import {
  cancelReceipt as writeCancelReceipt,
  createInvoice as writeInvoice,
  issueReceipt as writeIssueReceipt,
  recordPayment as writeRecordPayment,
  replaceReceipt as writeReplaceReceipt,
  upgradeBilling,
  type RecordPaymentInput,
} from "./billing";
import { remapStudentIdentity } from "./studentIdentity";
import { buildSnapshot } from "./snapshot";
import { studentRepository } from "../studentRepository";
import { normalizePhone } from "../../utils/format";

const ASSIGNABLE = new Set<PermissionCode>(ASSIGNABLE_PERMISSIONS);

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
      return { ...demo, teacherType: null, ...newAudit("migration", "2026-01-01T02:00:00.000Z") };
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
          const identified = identity.changed
            ? withLog(
                identity.snapshot,
                "migration",
                "student",
                "directory",
                "student-identity",
                "Assigned internal ids and student codes. Financial records were kept.",
              )
            : identity.snapshot;
          const catalog = upgradeAdminCatalog(identified);
          const configured = catalog.changed
            ? withLog(
                catalog.snapshot,
                "migration",
                "configuration",
                "admin",
                "admin-catalog",
                "Added admin configuration. Existing rate versions, invoices, and receipts were kept.",
              )
            : catalog.snapshot;
          const refreshed = refreshStoredCourses(configured);
          const snapshot = refreshed.changed
            ? withLog(
                refreshed.snapshot,
                "migration",
                "student_course",
                "directory",
                "course-lifecycle",
                "Updated course start, expiry, and status from recorded hours. Legacy session counts were not used.",
              )
            : refreshed.snapshot;
          const scheduled = upgradeSchedule(snapshot);
          const scheduledSnapshot = scheduled.changed
            ? withLog(
                scheduled.snapshot,
                "migration",
                "class_session",
                "directory",
                "schedule-examples",
                "Added class type, notes, and synthetic schedule examples. Existing learning records were kept.",
              )
            : scheduled.snapshot;
          const billed = upgradeBilling(scheduledSnapshot);
          const ready = billed.changed
            ? withLog(
                billed.snapshot,
                "migration",
                "invoice",
                "directory",
                "billing-numbers",
                "Assigned invoice numbers that were missing. Issued receipts and payments were not changed.",
              )
            : billed.snapshot;
          if (accounts.changed || identity.changed || catalog.changed || refreshed.changed || scheduled.changed || billed.changed) {
            store.setItem(DOMAIN_STORAGE_KEY, JSON.stringify(ready));
          }
          return { snapshot: ready, warning: null, canPersist: true };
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
      teacherType: null,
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
    if (!ASSIGNABLE.has(code)) throw new Error("That permission stays with the admin role.");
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
    assertAdmin(snapshot, actorId);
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
    const impact = describeCourseImpact(snapshot, courseId);
    const at = new Date().toISOString();
    const removed: DomainSnapshot = {
      ...snapshot,
      studentCourses: snapshot.studentCourses.map((row) =>
        row.id === courseId ? { ...row, ...touchAudit(actorId, at), deletedAt: at, deletedBy: actorId } : row,
      ),
    };
    return withLog(
      recalculateStudentSubject(removed, course.studentId, course.subjectId, actorId),
      actorId,
      "student_course",
      courseId,
      "delete",
      `Deleted course ${course.courseNumber}. ${impact}`,
    );
  },

  createNextCourse(
    snapshot: DomainSnapshot,
    studentId: string,
    subjectId: string,
    targetHours: TargetHours,
    actorId: string,
  ): DomainSnapshot {
    assertCan(snapshot, actorId, "students.create");
    if (!snapshot.students.some((student) => student.id === studentId && student.deletedAt === null)) {
      throw new Error("That student was not found.");
    }
    const subject = snapshot.subjects.find((row) => row.id === subjectId && row.deletedAt === null && row.active);
    if (!subject) throw new Error("Choose an active subject.");
    if (!TARGET_HOURS.includes(targetHours)) throw new Error("Target course hours must be 10, 20, 30, or 40.");
    const siblings = snapshot.studentCourses.filter(
      (course) => course.deletedAt === null && course.studentId === studentId && course.subjectId === subject.id,
    );
    const nextNumber = siblings.reduce((max, course) => Math.max(max, course.courseNumber), 0) + 1;
    if (siblings.some((course) => course.courseNumber === nextNumber)) {
      throw new Error("The next course already exists.");
    }
    const course: DomainSnapshot["studentCourses"][number] = {
      id: crypto.randomUUID(),
      studentId,
      subjectId: subject.id,
      courseNumber: nextNumber,
      targetHours,
      firstLearningDate: null,
      expiryDate: null,
      lifecycleStatus: "planned",
      purchasedMainMinutes: targetHours * 60,
      purchasedAdditionalMinutes: 0,
      rateVersionId: null,
      pricingVersionId: null,
      completionDate: null,
      closedAt: null,
      closedBy: null,
      closeReason: null,
      ...newAudit(actorId),
    };
    return withLog(
      { ...snapshot, studentCourses: [...snapshot.studentCourses, course] },
      actorId,
      "student_course",
      course.id,
      "create-next",
      `Created planned ${subject.name} course ${nextNumber}.`,
    );
  },

  updatePlannedCourse(snapshot: DomainSnapshot, courseId: string, targetHours: TargetHours, actorId: string): DomainSnapshot {
    assertCan(snapshot, actorId, "students.create");
    const course = snapshot.studentCourses.find((row) => row.id === courseId && row.deletedAt === null);
    if (!course) throw new Error("That course was not found.");
    if (course.lifecycleStatus !== "planned" || course.firstLearningDate) {
      throw new Error("Only a planned course can be edited here.");
    }
    if (!TARGET_HOURS.includes(targetHours)) throw new Error("Target course hours must be 10, 20, 30, or 40.");
    return withLog(
      {
        ...snapshot,
        studentCourses: snapshot.studentCourses.map((row) =>
          row.id === courseId
            ? { ...row, targetHours, purchasedMainMinutes: targetHours * 60, ...touchAudit(actorId) }
            : row,
        ),
      },
      actorId,
      "student_course",
      courseId,
      "update-planned",
      `Updated planned course ${course.courseNumber} to ${targetHours} hours.`,
    );
  },

  resolveExpiredCourse(
    snapshot: DomainSnapshot,
    courseId: string,
    finalChargeSatang: number,
    reason: string,
    actorId: string,
  ): DomainSnapshot {
    assertAdmin(snapshot, actorId);
    const course = snapshot.studentCourses.find((row) => row.id === courseId && row.deletedAt === null);
    if (!course || course.lifecycleStatus !== "expired") throw new Error("That course is not expired.");
    const note = reason.trim();
    if (note.length < 2) throw new Error("Enter the reason for the final charge.");
    if (!Number.isInteger(finalChargeSatang) || finalChargeSatang < 0) {
      throw new Error("The final charge must be a whole number of satang and cannot be negative.");
    }
    const at = new Date().toISOString();
    return withLog(
      {
        ...snapshot,
        courseExpiryResolutions: [
          ...(snapshot.courseExpiryResolutions ?? []),
          {
            id: crypto.randomUUID(),
            studentCourseId: courseId,
            finalChargeSatang,
            reason: note,
            ...newAudit(actorId, at),
          },
        ],
      },
      actorId,
      "course_expiry_resolution",
      courseId,
      "resolve",
      "Recorded a custom final charge. Learned hours and issued documents were not changed.",
    );
  },

  saveClass(snapshot: DomainSnapshot, draft: ClassDraft, actorId: string): { snapshot: DomainSnapshot; warnings: string[] } {
    const result = writeClass(snapshot, draft, actorId);
    return {
      snapshot: withLog(result.snapshot, actorId, "class_session", draft.id || "new", draft.id ? "update" : "create", "Saved a class. Future learning stays planned until it is finalized."),
      warnings: result.warnings,
    };
  },

  copyPreviousWeek(snapshot: DomainSnapshot, weekStart: string, actorId: string): { snapshot: DomainSnapshot; warnings: string[] } {
    const result = copyWeek(snapshot, weekStart, actorId);
    return {
      snapshot: withLog(result.snapshot, actorId, "class_session", weekStart, "copy-week", "Copied classes from the previous week as planned sessions."),
      warnings: result.warnings,
    };
  },

  finalizeSession(snapshot: DomainSnapshot, sessionId: string, actorId: string): { snapshot: DomainSnapshot; warnings: string[] } {
    const result = writeFinalize(snapshot, sessionId, actorId);
    return {
      snapshot: withLog(result.snapshot, actorId, "learning_record", sessionId, "finalize", "Finalized learning records and recalculated course hours. Issued documents were not edited."),
      warnings: result.warnings,
    };
  },

  createMakeup(
    snapshot: DomainSnapshot,
    absenceRecordId: string,
    input: { date: string; startTime: string; endTime: string; staffUserIds: string[]; learningMode: LearningMode },
    actorId: string,
  ): { snapshot: DomainSnapshot; warnings: string[] } {
    const result = writeMakeup(snapshot, absenceRecordId, input, actorId);
    return {
      snapshot: withLog(result.snapshot, actorId, "learning_record", absenceRecordId, "makeup", "Created a linked make-up. The original absence stays free."),
      warnings: result.warnings,
    };
  },

  updateLearningRecord(
    snapshot: DomainSnapshot,
    recordId: string,
    patch: Partial<Pick<LearningRecord, "subjectId" | "startTime" | "endTime" | "durationMinutes" | "attendanceStatusId" | "learningMode" | "recordState" | "linkedCourseId">>,
    actorId: string,
  ): DomainSnapshot {
    const record = snapshot.learningRecords.find((row) => row.id === recordId && row.deletedAt === null);
    if (!record) throw new Error("That learning record was not found.");
    assertCanEditLearningRecord(snapshot, actorId, record);
    const classStudent = snapshot.classStudents.find((row) => row.id === record.classStudentId && row.deletedAt === null);
    let next: DomainSnapshot = {
      ...snapshot,
      learningRecords: snapshot.learningRecords.map((row) =>
        row.id === recordId ? { ...row, ...patch, staffUserIds: row.staffUserIds, ...touchAudit(actorId) } : row,
      ),
    };
    if (!classStudent) return next;
    const subjects = new Set([record.subjectId, patch.subjectId ?? record.subjectId]);
    for (const subjectId of subjects) {
      next = recalculateStudentSubject(next, classStudent.studentId, subjectId, actorId);
    }
    return next;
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

  setTeacherType(snapshot: DomainSnapshot, staffUserId: string, teacherType: TeacherType | null, actorId: string): DomainSnapshot {
    assertAdmin(snapshot, actorId);
    const target = snapshot.staffUsers.find((staff) => staff.id === staffUserId && staff.deletedAt === null);
    if (!target || target.role === "admin") throw new Error("That staff account cannot be changed.");
    if (teacherType !== null && teacherType !== "thai" && teacherType !== "foreign") {
      throw new Error("Choose Thai or Foreign.");
    }
    return withLog(
      {
        ...snapshot,
        staffUsers: snapshot.staffUsers.map((staff) =>
          staff.id === staffUserId ? { ...staff, teacherType, ...touchAudit(actorId) } : staff,
        ),
      },
      actorId,
      "staff_user",
      staffUserId,
      "teacher-type",
      `Set ${target.name} teacher type to ${teacherType ?? "not set"}.`,
    );
  },

  saveSubject(snapshot: DomainSnapshot, input: { id: string; name: string }, actorId: string): DomainSnapshot {
    const next = writeSubject(snapshot, input, actorId);
    const subject = next.subjects.find((row) => row.name === input.name.trim() && row.deletedAt === null);
    return withLog(next, actorId, "subject", subject?.id ?? input.id, input.id ? "update" : "create", `Saved subject ${input.name.trim()}.`);
  },

  deactivateSubject(snapshot: DomainSnapshot, subjectId: string, actorId: string): DomainSnapshot {
    const subject = snapshot.subjects.find((row) => row.id === subjectId);
    return withLog(
      writeSubjectDeactivation(snapshot, subjectId, actorId),
      actorId,
      "subject",
      subjectId,
      "deactivate",
      `Deactivated ${subject?.name ?? "subject"}. Historical courses still reference it.`,
    );
  },

  saveAttendanceStatus(snapshot: DomainSnapshot, draft: AttendanceDraft, actorId: string): DomainSnapshot {
    return withLog(
      writeAttendanceStatus(snapshot, draft, actorId),
      actorId,
      "attendance_status",
      draft.id || "new",
      "save",
      `Saved attendance status ${draft.label.trim()}.`,
    );
  },

  createPricingVersion(snapshot: DomainSnapshot, draft: PricingVersionDraft, actorId: string): DomainSnapshot {
    const next = writePricingVersion(snapshot, draft, actorId);
    return withLog(
      next,
      actorId,
      "pricing_version",
      next.pricingVersions.at(-1)?.id ?? "new",
      "create",
      `Created rate version ${draft.label.trim()} from ${draft.effectiveFrom}. Existing courses keep their current version.`,
    );
  },

  createCoursePricingOverride(
    snapshot: DomainSnapshot,
    input: { studentCourseId: string; appliesFromDate: string; registeredStudentCount: number; note: string },
    actorId: string,
  ): DomainSnapshot {
    return withLog(
      writeCoursePricingOverride(snapshot, input, actorId),
      actorId,
      "course_pricing_override",
      input.studentCourseId,
      "create",
      `Pri. G. override starts ${input.appliesFromDate}. Recorded prices were not changed.`,
    );
  },

  saveDiscount(snapshot: DomainSnapshot, draft: DiscountDraft, actorId: string): DomainSnapshot {
    return withLog(writeDiscount(snapshot, draft, actorId), actorId, "discount", draft.id || "new", "save", `Saved discount ${draft.name.trim()}.`);
  },

  deactivateDiscount(snapshot: DomainSnapshot, discountId: string, actorId: string): DomainSnapshot {
    return withLog(writeDiscountDeactivation(snapshot, discountId, actorId), actorId, "discount", discountId, "deactivate", "Deactivated a discount.");
  },

  saveSystemConfiguration(snapshot: DomainSnapshot, draft: SystemConfigurationDraft, actorId: string): DomainSnapshot {
    return withLog(
      writeSystemConfiguration(snapshot, draft, actorId),
      actorId,
      "system_configuration",
      "settings",
      "update",
      "Updated system settings.",
    );
  },

  saveAdminSettings(
    snapshot: DomainSnapshot,
    settings: DomainSnapshot["studentCodeSettings"],
    draft: SystemConfigurationDraft,
    actorId: string,
  ): DomainSnapshot {
    const coded = domainRepository.updateStudentCodeSettings(snapshot, settings, actorId);
    return domainRepository.saveSystemConfiguration(coded, draft, actorId);
  },

  createInvoice(
    snapshot: DomainSnapshot,
    input: { studentId: string; courseIds: string[]; discountId: string | null; notes: string; issuedOn: string },
    actorId: string,
  ): DomainSnapshot {
    return withLog(writeInvoice(snapshot, actorId, input), actorId, "invoice", input.studentId, "create", "Issued an invoice.");
  },

  recordPayment(snapshot: DomainSnapshot, input: RecordPaymentInput, actorId: string): DomainSnapshot {
    return withLog(writeRecordPayment(snapshot, actorId, input), actorId, "payment", input.studentId, "create", "Recorded a payment received outside the app.");
  },

  issueReceipt(snapshot: DomainSnapshot, paymentId: string, actorId: string): DomainSnapshot {
    return withLog(writeIssueReceipt(snapshot, actorId, paymentId), actorId, "receipt", paymentId, "issue", "Issued a receipt.");
  },

  cancelReceipt(snapshot: DomainSnapshot, receiptId: string, reason: string, actorId: string): DomainSnapshot {
    return withLog(writeCancelReceipt(snapshot, actorId, receiptId, reason), actorId, "receipt", receiptId, "cancel", "Cancelled a receipt without changing the payment.");
  },

  replaceReceipt(snapshot: DomainSnapshot, receiptId: string, reason: string, actorId: string): DomainSnapshot {
    return withLog(
      writeReplaceReceipt(snapshot, actorId, receiptId, reason),
      actorId,
      "receipt",
      receiptId,
      "replace",
      "Issued a replacement receipt. The original receipt and payment were kept.",
    );
  },

  prepareReceipt(snapshot: DomainSnapshot, actorId: string, action: "issue" | "payment" | "cancel"): void {
    const code: PermissionCode =
      action === "issue" ? "receipts.issue" : action === "payment" ? "payments.record" : "receipts.cancel";
    assertCan(snapshot, actorId, code);
  },
};
