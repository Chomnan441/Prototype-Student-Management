import type { Student, StudentDraft } from "../../types";
import type { CourseProgressOpening, DomainSnapshot, StudentCourse, StudentFinanceOpening, TargetHours } from "../../types/domain";
import { TARGET_HOURS } from "../../types/domain";
import { addCalendarMonths, isMathOnlineName, selectPricingVersionForDate } from "./adminCatalog";
import { refreshStoredCourses } from "./courseChain";
import { newAudit } from "./audit";
import { claimStudentCode, DEFAULT_STUDENT_CODE_SETTINGS } from "./studentCodes";
import { normalizePhone } from "../../utils/format";

export interface ExistingCourseDraft {
  subjectId: string;
  courseNumber: number;
  targetHours: TargetHours;
  firstLearningDate: string;
  completedMainHours: number;
  completedAdditionalHours: number;
  presentCount: number | null;
  absentCount: number | null;
  lateCount: number | null;
  cancelledCount: number | null;
  onlineHours: number | null;
  onSiteHours: number | null;
  rateVersionId: string | null;
}

export interface ExistingStudentExtras {
  courses: ExistingCourseDraft[];
  outstandingBalanceBaht: number | null;
  prepaidCreditBaht: number | null;
}

function hoursToMinutes(hours: number, label: string): number {
  if (!Number.isFinite(hours) || hours < 0) throw new Error(`${label} cannot be negative.`);
  return Math.round(hours * 60);
}

function bahtToSatang(amount: number, label: string): number {
  if (!Number.isFinite(amount) || amount < 0) throw new Error(`${label} cannot be negative.`);
  const satang = Math.round(amount * 100);
  if (Math.abs(amount * 100 - satang) > 0.001) throw new Error(`${label} can use at most two decimal places.`);
  return satang;
}

function buildStudent(draft: StudentDraft, studentCode: string, actorId: string): Student {
  return {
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
}

export function createStudentRecord(
  snapshot: DomainSnapshot,
  draft: StudentDraft,
  actorId: string,
): { snapshot: DomainSnapshot; student: Student } {
  const settings = snapshot.studentCodeSettings ?? DEFAULT_STUDENT_CODE_SETTINGS;
  const claimed = claimStudentCode(
    settings,
    snapshot.students.map((student) => student.studentCode),
    draft.studentCode,
  );
  const student = buildStudent(draft, claimed.studentCode, actorId);
  return {
    student,
    snapshot: { ...snapshot, studentCodeSettings: claimed.settings, students: [...snapshot.students, student] },
  };
}

export function createExistingStudentRecord(
  snapshot: DomainSnapshot,
  draft: StudentDraft,
  extras: ExistingStudentExtras,
  actorId: string,
): { snapshot: DomainSnapshot; student: Student } {
  let next = createStudentRecord(snapshot, draft, actorId);
  const student = next.student;
  const courses: StudentCourse[] = [];
  const progress: CourseProgressOpening[] = [];

  for (const course of extras.courses) {
    const subject = snapshot.subjects.find((row) => row.id === course.subjectId && row.deletedAt === null && row.active);
    if (!subject || isMathOnlineName(subject.name)) {
      throw new Error("Choose an active subject. Online is a learning mode, not a subject.");
    }
    if (!Number.isInteger(course.courseNumber) || course.courseNumber < 1) {
      throw new Error("Course number must be 1 or greater.");
    }
    const availableHours = snapshot.systemConfiguration?.availableTargetHours ?? TARGET_HOURS;
    if (!availableHours.includes(course.targetHours)) {
      throw new Error("Target course hours must be one of the configured course lengths.");
    }
    if (!/^\d{4}-\d{2}-\d{2}$/.test(course.firstLearningDate)) {
      throw new Error("Enter the course start date.");
    }
    if (course.rateVersionId && !snapshot.rateVersions.some((rate) => rate.id === course.rateVersionId && rate.deletedAt === null)) {
      throw new Error("That rate was not found.");
    }
    const courseId = crypto.randomUUID();
    courses.push({
      id: courseId,
      studentId: student.id,
      subjectId: course.subjectId,
      courseNumber: course.courseNumber,
      targetHours: course.targetHours,
      firstLearningDate: course.firstLearningDate,
      expiryDate: addCalendarMonths(course.firstLearningDate, snapshot.systemConfiguration?.courseExpiryCalendarMonths ?? 5),
      lifecycleStatus: "in_progress",
      purchasedMainMinutes: course.targetHours * 60,
      purchasedAdditionalMinutes: 0,
      rateVersionId: course.rateVersionId,
      pricingVersionId: selectPricingVersionForDate(snapshot, course.firstLearningDate)?.id ?? null,
      completionDate: null,
      closedAt: null,
      closedBy: null,
      closeReason: null,
      ...newAudit(actorId),
    });
    progress.push({
      id: crypto.randomUUID(),
      studentCourseId: courseId,
      completedMainMinutes: hoursToMinutes(course.completedMainHours, "Main hours already completed"),
      completedAdditionalMinutes: hoursToMinutes(course.completedAdditionalHours, "Additional hours already completed"),
      presentCount: course.presentCount,
      absentCount: course.absentCount,
      lateCount: course.lateCount,
      cancelledCount: course.cancelledCount,
      onlineMinutes: course.onlineHours === null ? null : hoursToMinutes(course.onlineHours, "Online hours"),
      onSiteMinutes: course.onSiteHours === null ? null : hoursToMinutes(course.onSiteHours, "On-site hours"),
      ...newAudit(actorId),
    });
  }

  const finance: StudentFinanceOpening[] = [];
  if (extras.outstandingBalanceBaht !== null || extras.prepaidCreditBaht !== null) {
    finance.push({
      id: crypto.randomUUID(),
      studentId: student.id,
      outstandingBalanceSatang:
        extras.outstandingBalanceBaht === null ? null : bahtToSatang(extras.outstandingBalanceBaht, "Outstanding balance"),
      prepaidCreditSatang:
        extras.prepaidCreditBaht === null ? null : bahtToSatang(extras.prepaidCreditBaht, "Prepaid credit"),
      ...newAudit(actorId),
    });
  }

  next = {
    student,
    snapshot: refreshStoredCourses({
      ...next.snapshot,
      studentCourses: [...next.snapshot.studentCourses, ...courses],
      courseProgressOpenings: [...next.snapshot.courseProgressOpenings, ...progress],
      studentFinanceOpenings: [...next.snapshot.studentFinanceOpenings, ...finance],
    }).snapshot,
  };
  return next;
}
