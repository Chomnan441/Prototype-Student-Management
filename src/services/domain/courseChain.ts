import type { CourseHourAllocation, CourseLifecycleStatus, DomainSnapshot, LearningRecord, StudentCourse, TargetHours } from "../../types/domain";
import { TARGET_HOURS } from "../../types/domain";
import { todayISO } from "../../utils/format";
import { addCalendarMonths, isMathOnlineName, selectPricingVersionForDate } from "./adminCatalog";
import { newAudit, touchAudit } from "./audit";
import { allocateCourseHours, deriveLifecycle, type EngineCourse, type EngineRecord, type RecordEffect } from "./courseHours";

const LEGACY_STATUS: Record<string, CourseLifecycleStatus> = {
  open: "planned",
  active: "in_progress",
  planned: "planned",
  in_progress: "in_progress",
  completed: "completed",
  expired: "expired",
  closed: "closed",
};

export function canonicalSubjectId(snapshot: DomainSnapshot, subjectId: string): string {
  const subject = snapshot.subjects.find((row) => row.id === subjectId && row.deletedAt === null);
  if (!subject || !isMathOnlineName(subject.name)) return subjectId;
  const math = snapshot.subjects.find((row) => row.deletedAt === null && row.name.trim().toLowerCase() === "math");
  return math?.id ?? subjectId;
}

function expiryMonths(snapshot: DomainSnapshot): number {
  return snapshot.systemConfiguration?.courseExpiryCalendarMonths ?? 5;
}

function defaultTarget(snapshot: DomainSnapshot): TargetHours {
  return snapshot.systemConfiguration?.defaultTargetHours ?? 20;
}

export function learningRecordDate(snapshot: DomainSnapshot, record: LearningRecord): string {
  const classStudent = snapshot.classStudents.find((row) => row.id === record.classStudentId && row.deletedAt === null);
  const session = snapshot.classSessions.find((row) => row.id === classStudent?.classSessionId && row.deletedAt === null);
  return session?.date ?? record.createdAt.slice(0, 10);
}

export function recordEffect(snapshot: DomainSnapshot, record: LearningRecord, asOf: string): RecordEffect {
  const date = learningRecordDate(snapshot, record);
  if (record.recordState === "planned" || (record.recordState !== "finalized" && date > asOf)) return "planned";
  const status = snapshot.attendanceStatuses.find((row) => row.id === record.attendanceStatusId && row.deletedAt === null);
  if (!status || status.code === "absent" || status.rateGroup === 3 || status.rateGroup === null) return "none";
  if (status.rateGroup === 2 || !status.countsTowardMainHours) return "additional";
  return "main";
}

function progressMain(snapshot: DomainSnapshot, courseId: string): number {
  return (snapshot.courseProgressOpenings ?? [])
    .filter((row) => row.deletedAt === null && row.studentCourseId === courseId)
    .reduce((sum, row) => sum + row.completedMainMinutes, 0);
}

function openingMain(snapshot: DomainSnapshot, courseId: string): number {
  return snapshot.openingBalances
    .filter((row) => row.deletedAt === null && row.studentCourseId === courseId)
    .reduce((sum, row) => sum + row.mainMinutes, 0);
}

function chainCourses(snapshot: DomainSnapshot, studentId: string, subjectId: string): StudentCourse[] {
  const canonical = canonicalSubjectId(snapshot, subjectId);
  return snapshot.studentCourses
    .filter((course) => course.deletedAt === null && course.studentId === studentId && canonicalSubjectId(snapshot, course.subjectId) === canonical)
    .sort((left, right) => left.courseNumber - right.courseNumber);
}

function chainRecords(snapshot: DomainSnapshot, studentId: string, subjectId: string): LearningRecord[] {
  const canonical = canonicalSubjectId(snapshot, subjectId);
  return snapshot.learningRecords.filter((record) => {
    if (record.deletedAt !== null) return false;
    const classStudent = snapshot.classStudents.find((row) => row.id === record.classStudentId && row.deletedAt === null);
    return classStudent?.studentId === studentId && canonicalSubjectId(snapshot, record.subjectId) === canonical;
  });
}

function emptyCourseFields(actorId: string): Pick<StudentCourse, "completionDate" | "closedAt" | "closedBy" | "closeReason" | "createdAt" | "createdBy" | "updatedAt" | "updatedBy" | "deletedAt" | "deletedBy"> {
  return { completionDate: null, closedAt: null, closedBy: null, closeReason: null, ...newAudit(actorId) };
}

export function recalculateStudentSubject(
  snapshot: DomainSnapshot,
  studentId: string,
  subjectId: string,
  actorId: string,
  asOf = todayISO(),
): DomainSnapshot {
  const canonical = canonicalSubjectId(snapshot, subjectId);
  const existingCourses = chainCourses(snapshot, studentId, canonical);
  const records = chainRecords(snapshot, studentId, canonical);
  const courseIds = new Set(existingCourses.map((course) => course.id));
  const previousMain = new Map<string, number>();
  for (const course of existingCourses) {
    previousMain.set(
      course.id,
      snapshot.courseHourAllocations
        .filter((row) => row.deletedAt === null && row.studentCourseId === course.id && row.hourKind === "main")
        .reduce((sum, row) => sum + row.minutes, 0),
    );
  }

  const engineCourses: EngineCourse[] = existingCourses.map((course) => ({
    id: course.id,
    courseNumber: course.courseNumber,
    targetMinutes: course.targetHours * 60,
    openingMainMinutes: openingMain(snapshot, course.id),
    progressMainMinutes: progressMain(snapshot, course.id),
    closed: course.closedAt !== null,
  }));
  const engineRecords: EngineRecord[] = records.map((record) => ({
    id: record.id,
    date: learningRecordDate(snapshot, record),
    minutes: record.durationMinutes,
    effect: recordEffect(snapshot, record, asOf),
    linkedCourseId: record.linkedCourseId ?? null,
  }));
  const idByNumber = new Map<number, string>();
  const result = allocateCourseHours(engineCourses, engineRecords, defaultTarget(snapshot) * 60, (courseNumber) => {
    const id = crypto.randomUUID();
    idByNumber.set(courseNumber, id);
    return id;
  });

  const at = new Date().toISOString();
  const keptAllocations = snapshot.courseHourAllocations.map((row) => {
    if (row.deletedAt !== null || !courseIds.has(row.studentCourseId)) return row;
    return { ...row, ...touchAudit(actorId, at), deletedAt: at, deletedBy: actorId };
  });
  const freshAllocations: CourseHourAllocation[] = result.allocations.map((allocation) => ({
    id: crypto.randomUUID(),
    learningRecordId: allocation.learningRecordId,
    studentCourseId: allocation.courseId,
    hourKind: allocation.hourKind,
    minutes: allocation.minutes,
    ...newAudit(actorId, at),
  }));

  const created: StudentCourse[] = result.courses
    .filter((course) => result.createdCourseIds.includes(course.id))
    .map((course) => {
      const targetHours = TARGET_HOURS.includes(course.targetMinutes / 60 as TargetHours)
        ? (course.targetMinutes / 60 as TargetHours)
        : defaultTarget(snapshot);
      const blank: StudentCourse = {
        id: course.id,
        studentId,
        subjectId: canonical,
        courseNumber: course.courseNumber,
        targetHours,
        firstLearningDate: null,
        expiryDate: null,
        lifecycleStatus: "planned",
        purchasedMainMinutes: targetHours * 60,
        purchasedAdditionalMinutes: 0,
        rateVersionId: null,
        pricingVersionId: null,
        ...emptyCourseFields(actorId),
      };
      return blank;
    });

  const known = new Map<string, StudentCourse>([...existingCourses, ...created].map((course) => [course.id, course]));
  const months = expiryMonths(snapshot);
  const updatedCourses = result.courses.map((engineCourse) => {
    const course = known.get(engineCourse.id);
    if (!course) throw new Error("A calculated course was missing.");
    const mainDates = result.allocations
      .filter((allocation) => allocation.courseId === course.id && allocation.hourKind === "main")
      .map((allocation) => records.find((record) => record.id === allocation.learningRecordId))
      .map((record) => (record ? learningRecordDate(snapshot, record) : ""))
      .filter((date) => date.length > 0)
      .sort();
    const firstLearningDate = course.firstLearningDate ?? mainDates[0] ?? null;
    const expiryDate = firstLearningDate ? addCalendarMonths(firstLearningDate, months) : null;
    const completedMain = result.completedMainByCourse[course.id] ?? 0;
    const lifecycleStatus = deriveLifecycle({
      closedAt: course.closedAt,
      completedMainMinutes: completedMain,
      targetMinutes: course.targetHours * 60,
      firstLearningDate,
      expiryDate,
      asOf,
    });
    const completionDate = lifecycleStatus === "completed" || (course.closedAt && completedMain >= course.targetHours * 60)
      ? course.completionDate ?? result.completionDateByCourse[course.id] ?? firstLearningDate
      : null;
    const pricingVersionId = course.pricingVersionId ?? (firstLearningDate ? selectPricingVersionForDate(snapshot, firstLearningDate)?.id ?? null : null);
    return {
      ...course,
      subjectId: canonical,
      firstLearningDate,
      expiryDate: lifecycleStatus === "planned" ? null : expiryDate,
      lifecycleStatus,
      completionDate,
      pricingVersionId,
      ...touchAudit(actorId, at),
    };
  });

  const flags = [...(snapshot.financialImpactFlags ?? [])];
  for (const course of updatedCourses) {
    const nextMain = result.allocations
      .filter((allocation) => allocation.courseId === course.id && allocation.hourKind === "main")
      .reduce((sum, allocation) => sum + allocation.minutes, 0);
    const previous = previousMain.get(course.id);
    if (previous === undefined || previous === nextMain) continue;
    const hasInvoice = snapshot.invoiceItems.some((item) => item.deletedAt === null && item.studentCourseId === course.id);
    const hasPayment = snapshot.paymentAllocations.some((item) => item.deletedAt === null && item.studentCourseId === course.id);
    if (!hasInvoice && !hasPayment) continue;
    flags.push({
      id: crypto.randomUUID(),
      studentCourseId: course.id,
      summary: "Completed hours changed after a learning record was edited. Issued invoices and receipts were not modified.",
      createdAt: at,
      actorId,
    });
  }

  const replacedIds = new Set(updatedCourses.map((course) => course.id));
  return {
    ...snapshot,
    studentCourses: [
      ...snapshot.studentCourses.filter((course) => !replacedIds.has(course.id)),
      ...updatedCourses,
    ],
    courseHourAllocations: [...keptAllocations, ...freshAllocations],
    financialImpactFlags: flags,
    courseExpiryResolutions: snapshot.courseExpiryResolutions ?? [],
  };
}

export function refreshStoredCourses(snapshot: DomainSnapshot, asOf = todayISO()): { snapshot: DomainSnapshot; changed: boolean } {
  let changed = false;
  const resolutions = Array.isArray(snapshot.courseExpiryResolutions) ? snapshot.courseExpiryResolutions : [];
  const flags = Array.isArray(snapshot.financialImpactFlags) ? snapshot.financialImpactFlags : [];
  if (!Array.isArray(snapshot.courseExpiryResolutions) || !Array.isArray(snapshot.financialImpactFlags)) changed = true;
  const months = expiryMonths(snapshot);
  const studentCourses = snapshot.studentCourses.map((course) => {
    const legacy = LEGACY_STATUS[course.lifecycleStatus] ?? "planned";
    const completed = progressMain(snapshot, course.id) + snapshot.courseHourAllocations
      .filter((row) => row.deletedAt === null && row.studentCourseId === course.id && row.hourKind === "main")
      .reduce((sum, row) => sum + row.minutes, 0);
    const mainDates = snapshot.courseHourAllocations
      .filter((row) => row.deletedAt === null && row.studentCourseId === course.id && row.hourKind === "main")
      .map((row) => snapshot.learningRecords.find((record) => record.id === row.learningRecordId))
      .filter((record): record is LearningRecord => Boolean(record))
      .map((record) => learningRecordDate(snapshot, record))
      .sort();
    const firstLearningDate = course.firstLearningDate ?? mainDates[0] ?? null;
    const expiryDate = firstLearningDate ? addCalendarMonths(firstLearningDate, months) : null;
    const lifecycleStatus = deriveLifecycle({
      closedAt: course.closedAt ?? null,
      completedMainMinutes: completed,
      targetMinutes: course.targetHours * 60,
      firstLearningDate,
      expiryDate,
      asOf,
    });
    const storedExpiry = lifecycleStatus === "planned" ? null : expiryDate;
    const completionDate = lifecycleStatus === "completed" ? course.completionDate ?? firstLearningDate : course.closedAt ? course.completionDate : null;
    const next = {
      ...course,
      lifecycleStatus,
      firstLearningDate,
      expiryDate: storedExpiry,
      completionDate,
      closedAt: course.closedAt ?? null,
      closedBy: course.closedBy ?? null,
      closeReason: course.closeReason ?? null,
    };
    if (
      legacy !== course.lifecycleStatus ||
      next.lifecycleStatus !== course.lifecycleStatus ||
      next.firstLearningDate !== course.firstLearningDate ||
      next.expiryDate !== course.expiryDate ||
      next.completionDate !== course.completionDate ||
      next.closedAt !== course.closedAt
    ) {
      changed = true;
    }
    return next;
  });
  if (!changed) return { snapshot, changed: false };
  return { changed: true, snapshot: { ...snapshot, studentCourses, courseExpiryResolutions: resolutions, financialImpactFlags: flags } };
}

export interface CoursePresentation {
  completedMainMinutes: number;
  remainingMainMinutes: number;
  additionalMinutes: number;
  additionalByStatus: { label: string; minutes: number }[];
  onlineMinutes: number;
  onSiteMinutes: number;
  plannedMinutes: number;
  paymentLabel: string;
}

export function presentCourse(snapshot: DomainSnapshot, course: StudentCourse, asOf = todayISO()): CoursePresentation {
  const progress = progressMain(snapshot, course.id);
  const mainAllocations = snapshot.courseHourAllocations.filter(
    (row) => row.deletedAt === null && row.studentCourseId === course.id && row.hourKind === "main",
  );
  const additionalAllocations = snapshot.courseHourAllocations.filter(
    (row) => row.deletedAt === null && row.studentCourseId === course.id && row.hourKind === "additional",
  );
  const progressAdditional = (snapshot.courseProgressOpenings ?? [])
    .filter((row) => row.deletedAt === null && row.studentCourseId === course.id)
    .reduce((sum, row) => sum + row.completedAdditionalMinutes, 0);
  const completedMainMinutes = progress + mainAllocations.reduce((sum, row) => sum + row.minutes, 0);
  const byStatus = new Map<string, number>();
  for (const allocation of additionalAllocations) {
    const record = snapshot.learningRecords.find((row) => row.id === allocation.learningRecordId);
    const status = snapshot.attendanceStatuses.find((row) => row.id === record?.attendanceStatusId);
    const label = status?.label ?? "Additional";
    byStatus.set(label, (byStatus.get(label) ?? 0) + allocation.minutes);
  }
  let onlineMinutes = 0;
  let onSiteMinutes = 0;
  for (const allocation of [...mainAllocations, ...additionalAllocations]) {
    const record = snapshot.learningRecords.find((row) => row.id === allocation.learningRecordId);
    if (!record) continue;
    if (record.learningMode === "online") onlineMinutes += allocation.minutes;
    else onSiteMinutes += allocation.minutes;
  }
  const openings = (snapshot.courseProgressOpenings ?? []).filter((row) => row.deletedAt === null && row.studentCourseId === course.id);
  onlineMinutes += openings.reduce((sum, row) => sum + (row.onlineMinutes ?? 0), 0);
  onSiteMinutes += openings.reduce((sum, row) => sum + (row.onSiteMinutes ?? 0), 0);
  const canonical = canonicalSubjectId(snapshot, course.subjectId);
  const sequence = chainCourses(snapshot, course.studentId, canonical);
  const receiver = sequence.find((row) => row.lifecycleStatus === "in_progress" || row.lifecycleStatus === "planned") ?? sequence[sequence.length - 1];
  const plannedMinutes = chainRecords(snapshot, course.studentId, canonical)
    .filter((record) => recordEffect(snapshot, record, asOf) === "planned")
    .filter((record) => record.linkedCourseId === course.id || (!record.linkedCourseId && receiver?.id === course.id))
    .reduce((sum, record) => sum + record.durationMinutes, 0);
  const invoiced = snapshot.invoiceItems
    .filter((row) => row.deletedAt === null && row.studentCourseId === course.id)
    .reduce((sum, row) => sum + row.amountSatang, 0);
  const paid = snapshot.paymentAllocations
    .filter((row) => row.deletedAt === null && row.studentCourseId === course.id)
    .reduce((sum, row) => sum + row.amountSatang, 0);
  const paymentLabel = invoiced === 0 && paid === 0 ? "No invoice" : paid >= invoiced && invoiced > 0 ? "Paid" : paid > 0 ? "Partial" : "Unpaid";
  return {
    completedMainMinutes,
    remainingMainMinutes: Math.max(0, course.targetHours * 60 - completedMainMinutes),
    additionalMinutes: progressAdditional + additionalAllocations.reduce((sum, row) => sum + row.minutes, 0),
    additionalByStatus: [...byStatus.entries()].map(([label, minutes]) => ({ label, minutes })),
    onlineMinutes,
    onSiteMinutes,
    plannedMinutes,
    paymentLabel,
  };
}

export function describeCourseImpact(snapshot: DomainSnapshot, courseId: string): string {
  const allocations = snapshot.courseHourAllocations.filter((row) => row.deletedAt === null && row.studentCourseId === courseId).length;
  const invoices = snapshot.invoiceItems.filter((row) => row.deletedAt === null && row.studentCourseId === courseId).length;
  const payments = snapshot.paymentAllocations.filter((row) => row.deletedAt === null && row.studentCourseId === courseId).length;
  return `${allocations} hour allocation${allocations === 1 ? "" : "s"}, ${invoices} invoice item${invoices === 1 ? "" : "s"}, and ${payments} payment allocation${payments === 1 ? "" : "s"}. Issued invoices and receipts stay as they are. Remaining hours are recalculated on the surviving courses.`;
}
