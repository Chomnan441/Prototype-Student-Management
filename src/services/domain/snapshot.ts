import { COURSES, ENROLLMENTS } from "../../data/academicRecords";
import { SEED_STUDENTS } from "../../data/seedStudents";
import { DEMO_PERMISSIONS, DEMO_USERS } from "../../data/staffUsers";
import type { Student } from "../../types";
import type { DomainSnapshot, StudentCourse } from "../../types/domain";
import { newAudit } from "./audit";
import type { LegacyStudentRow } from "./legacyStudents";
import { attendanceStatus, defaultSystemConfiguration, samplePricingVersion } from "./adminCatalog";
import { refreshStoredCourses } from "./courseChain";
import { upgradeSchedule } from "./schedule";
import { canonicalStudentId, DEFAULT_STUDENT_CODE_SETTINGS, legacyStudentCode, legacyStudentUuid } from "./studentCodes";

const MIGRATION_ACTOR = "migration";

function hoursToMinutes(hours: number): number {
  return hours * 60;
}

function upgradeStudent(row: LegacyStudentRow): Student {
  return {
    id: /^STU-\d+$/.test(row.id) ? legacyStudentUuid(row.id) : row.id,
    studentCode: legacyStudentCode(row.id) ?? row.id,
    firstName: row.firstName,
    nickname: row.nickname,
    lastName: row.lastName,
    parentName: row.parentName,
    phone: row.phone,
    registrationDate: row.registrationDate,
    status: row.status,
    note: row.note,
    createdAt: row.createdAt,
    createdBy: MIGRATION_ACTOR,
    updatedAt: row.createdAt,
    updatedBy: MIGRATION_ACTOR,
    deletedAt: null,
    deletedBy: null,
  };
}

function course(
  partial: Omit<StudentCourse, keyof ReturnType<typeof newAudit> | "completionDate" | "closedAt" | "closedBy" | "closeReason">,
): StudentCourse {
  return {
    ...partial,
    completionDate: null,
    closedAt: null,
    closedBy: null,
    closeReason: null,
    ...newAudit(MIGRATION_ACTOR, "2026-11-01T02:00:00.000Z"),
  };
}

/**
 * Builds the first domain snapshot.
 * Legacy remainingSessions are copied unchanged and are not converted into minutes.
 */
export function buildSnapshot(legacyStudents: LegacyStudentRow[] | null): DomainSnapshot {
  const source = legacyStudents ?? SEED_STUDENTS;
  const students = source.map((row) => upgradeStudent(row));
  const audit = newAudit(MIGRATION_ACTOR, "2026-11-01T02:00:00.000Z");

  const mathCourse1 = course({
    id: "SC-STU0001-MATH-1",
    studentId: canonicalStudentId("STU-0001"),
    subjectId: "SUB-MATH",
    courseNumber: 1,
    targetHours: 20,
    firstLearningDate: "2025-06-02",
    expiryDate: "2026-06-01",
    lifecycleStatus: "in_progress",
    purchasedMainMinutes: hoursToMinutes(20),
    purchasedAdditionalMinutes: hoursToMinutes(2),
    rateVersionId: "RATE-MATH-2026",
  });
  const mathCourse2 = course({
    id: "SC-STU0001-MATH-2",
    studentId: canonicalStudentId("STU-0001"),
    subjectId: "SUB-MATH",
    courseNumber: 2,
    targetHours: 10,
    firstLearningDate: null,
    expiryDate: "2026-12-01",
    lifecycleStatus: "planned",
    purchasedMainMinutes: hoursToMinutes(10),
    purchasedAdditionalMinutes: 0,
    rateVersionId: "RATE-MATH-2026",
  });
  const englishCourse = course({
    id: "SC-STU0002-ENG-1",
    studentId: canonicalStudentId("STU-0002"),
    subjectId: "SUB-ENG",
    courseNumber: 1,
    targetHours: 20,
    firstLearningDate: "2025-01-10",
    expiryDate: "2026-01-09",
    lifecycleStatus: "in_progress",
    purchasedMainMinutes: hoursToMinutes(20),
    purchasedAdditionalMinutes: 0,
    rateVersionId: "RATE-ENG-2026",
  });

  return refreshStoredCourses(upgradeSchedule({
    version: 1,
    students,
    staffUsers: DEMO_USERS.map((user) => ({
      ...user,
      teacherType: null,
      ...newAudit(MIGRATION_ACTOR, "2026-01-01T02:00:00.000Z"),
    })),
    staffPermissions: Object.entries(DEMO_PERMISSIONS).flatMap(([staffUserId, codes]) =>
      codes.map((code) => ({
        id: `PERM-${staffUserId}-${code}`,
        staffUserId,
        code,
        ...audit,
      })),
    ),
    subjects: [
      { id: "SUB-MATH", name: "Math", active: true, ...audit },
      { id: "SUB-MATH-ADV", name: "Math Adv.", active: true, ...audit },
      { id: "SUB-ENG", name: "English", active: true, ...audit },
    ],
    studentCourses: [mathCourse1, mathCourse2, englishCourse],
    openingBalances: [
      {
        id: "OPEN-STU0001-MATH-1",
        studentCourseId: mathCourse1.id,
        mainMinutes: 120,
        additionalMinutes: 0,
        note: "Manual opening balance. Legacy remainingSessions were not converted into hours.",
        ...audit,
      },
    ],
    classSessions: [
      {
        id: "SES-DEMO-1",
        date: "2026-11-24",
        startTime: "16:00",
        endTime: "17:30",
        classType: "group",
        registeredCount: 2,
        staffUserIds: ["staff-1", "admin-1"],
        notes: "Shared demo class with two teachers.",
        seriesId: null,
        ...audit,
      },
    ],
    classStudents: [
      { id: "CS-DEMO-1", classSessionId: "SES-DEMO-1", studentId: canonicalStudentId("STU-0001"), ...audit },
      { id: "CS-DEMO-2", classSessionId: "SES-DEMO-1", studentId: canonicalStudentId("STU-0002"), ...audit },
    ],
    learningRecords: [
      {
        id: "LR-DEMO-1",
        classStudentId: "CS-DEMO-1",
        subjectId: "SUB-MATH",
        startTime: "16:00",
        endTime: "17:30",
        durationMinutes: 90,
        attendanceStatusId: "ATT-PRESENT",
        learningMode: "in_room",
        staffUserIds: ["staff-1"],
        notes: "",
        coversAbsenceId: null,
        seriesKey: null,
        ...audit,
      },
      {
        id: "LR-DEMO-2",
        classStudentId: "CS-DEMO-1",
        subjectId: "SUB-MATH",
        startTime: "17:30",
        endTime: "18:00",
        durationMinutes: 30,
        attendanceStatusId: "ATT-PRESENT",
        learningMode: "in_room",
        staffUserIds: ["staff-1"],
        notes: "",
        coversAbsenceId: null,
        seriesKey: null,
        ...audit,
      },
      {
        id: "LR-DEMO-3",
        classStudentId: "CS-DEMO-2",
        subjectId: "SUB-ENG",
        startTime: "16:00",
        endTime: "17:00",
        durationMinutes: 60,
        attendanceStatusId: "ATT-PRESENT",
        learningMode: "online",
        staffUserIds: ["admin-1"],
        notes: "",
        coversAbsenceId: null,
        seriesKey: null,
        ...audit,
      },
    ],
    courseHourAllocations: [
      {
        id: "ALLOC-1",
        learningRecordId: "LR-DEMO-1",
        studentCourseId: mathCourse1.id,
        hourKind: "main",
        minutes: 60,
        ...audit,
      },
      {
        id: "ALLOC-2",
        learningRecordId: "LR-DEMO-1",
        studentCourseId: mathCourse2.id,
        hourKind: "main",
        minutes: 30,
        ...audit,
      },
      {
        id: "ALLOC-3",
        learningRecordId: "LR-DEMO-2",
        studentCourseId: mathCourse1.id,
        hourKind: "additional",
        minutes: 30,
        ...audit,
      },
      {
        id: "ALLOC-4",
        learningRecordId: "LR-DEMO-3",
        studentCourseId: englishCourse.id,
        hourKind: "main",
        minutes: 60,
        ...audit,
      },
    ],
    attendanceStatuses: [
      attendanceStatus("ATT-PRESENT", "present", "Present", null, audit),
      attendanceStatus("ATT-LATE", "late", "Late", null, audit),
      attendanceStatus("ATT-CANCELLED", "cancelled", "Cancelled", null, audit),
      attendanceStatus("ATT-CONFIRMED", "confirmed", "Confirmed", 1, audit),
      attendanceStatus("ATT-MAKEUP", "makeup", "Make-up class", 1, audit),
      attendanceStatus("ATT-EXTRA", "extra", "Extra", 1, audit),
      attendanceStatus("ATT-COLLAB", "collab", "Collab", 2, audit),
      attendanceStatus("ATT-ADD", "add", "Add", 2, audit),
      attendanceStatus("ATT-SPECIAL", "special", "Special", 2, audit),
      attendanceStatus("ATT-ABSENT", "absent", "Absent", 3, audit),
    ],
    rateTables: [
      { id: "RT-MATH", subjectId: "SUB-MATH", name: "Mathematics standard", ...audit },
      { id: "RT-ENG", subjectId: "SUB-ENG", name: "English standard", ...audit },
    ],
    rateVersions: [
      { id: "RATE-MATH-2026", rateTableId: "RT-MATH", effectiveFrom: "2026-01-01", pricePerHourSatang: 45000, ...audit },
      { id: "RATE-ENG-2026", rateTableId: "RT-ENG", effectiveFrom: "2026-01-01", pricePerHourSatang: 40000, ...audit },
    ],
    studentRateOverrides: [
      { id: "OVR-STU0001-MATH", studentId: canonicalStudentId("STU-0001"), subjectId: "SUB-MATH", rateVersionId: "RATE-MATH-2026", ...audit },
    ],
    discounts: [
      {
        id: "DISC-500",
        name: "Synthetic sibling discount",
        kind: "fixed_amount",
        amountSatang: 5000,
        percent: null,
        customHourlyRateSatang: null,
        studentId: null,
        studentCourseId: null,
        ...audit,
      },
    ],
    invoices: [
      {
        id: "INV-DEMO-1",
        studentId: canonicalStudentId("STU-0001"),
        issuedAt: "2026-11-01T02:00:00.000Z",
        documentNumber: "INV-2026-0001",
        studentNameSnapshot: "Nong Ananda",
        institutionNameSnapshot: "BrightMind Academy",
        issuerNameSnapshot: "Kittisak Wongchai",
        discountId: null,
        discountSatang: 0,
        notes: "",
        ...audit,
      },
    ],
    invoiceItems: [
      {
        id: "INV-ITEM-1",
        invoiceId: "INV-DEMO-1",
        studentCourseId: mathCourse1.id,
        description: "Mathematics course 1",
        amountSatang: 900000,
        ...audit,
      },
      {
        id: "INV-ITEM-2",
        invoiceId: "INV-DEMO-1",
        studentCourseId: mathCourse2.id,
        description: "Mathematics course 2",
        amountSatang: 450000,
        ...audit,
      },
    ],
    payments: [
      {
        id: "PAY-DEMO-1",
        studentId: canonicalStudentId("STU-0001"),
        paidAt: "2026-11-02T02:00:00.000Z",
        amountSatang: 100000,
        discountId: "DISC-500",
        ...audit,
      },
    ],
    paymentAllocations: [
      { id: "PAY-ALLOC-1", paymentId: "PAY-DEMO-1", studentCourseId: mathCourse1.id, amountSatang: 60000, ...audit },
      { id: "PAY-ALLOC-2", paymentId: "PAY-DEMO-1", studentCourseId: mathCourse2.id, amountSatang: 40000, ...audit },
    ],
    receipts: [
      {
        id: "RCPT-DEMO-1",
        paymentId: "PAY-DEMO-1",
        receiptCode: "RCPT-2026-0001",
        issuedAt: "2026-11-02T02:00:00.000Z",
        amountSatang: 100000,
        studentNameSnapshot: "Ananda Chaiyaporn",
        summarySnapshot: "Mathematics course 1: 600.00 THB; Mathematics course 2: 400.00 THB",
        ...audit,
      },
    ],
    auditLogs: [
      {
        id: "LOG-MIGRATION",
        entityType: "DomainSnapshot",
        entityId: "ssms.domain.v1",
        action: "migrated",
        at: new Date().toISOString(),
        actorId: MIGRATION_ACTOR,
        summary: legacyStudents
          ? "Copied existing student rows into the domain snapshot. IDs and student codes were preserved. remainingSessions were not converted."
          : "Created the domain snapshot from the fictional seed. remainingSessions were not converted.",
      },
    ],
    legacyCourses: COURSES.map((item) => ({ ...item })),
    legacyEnrollments: ENROLLMENTS.map((item) => ({
      ...item,
      studentId: canonicalStudentId(item.studentId),
      unit: "sessions" as const,
    })),
    studentCodeSettings: DEFAULT_STUDENT_CODE_SETTINGS,
    courseProgressOpenings: [],
    studentFinanceOpenings: [],
    pricingVersions: [samplePricingVersion(audit)],
    coursePricingOverrides: [],
    recordedSessionPrices: [],
    systemConfiguration: defaultSystemConfiguration(),
    courseExpiryResolutions: [],
    financialImpactFlags: [],
  }).snapshot).snapshot;
}
