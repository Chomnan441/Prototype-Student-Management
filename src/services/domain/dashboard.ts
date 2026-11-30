import type { DomainSnapshot, NotificationThresholds, StudentCourse } from "../../types/domain";
import { addDays, displayName, todayISO } from "../../utils/format";
import { receiptDiscrepancy, selectCourseMoney, selectInvoiceOutstandingSatang } from "./billing";
import { presentCourse } from "./courseChain";

/** Prototype defaults. The school has not confirmed these notice thresholds. */
export const DEFAULT_NOTIFICATION_THRESHOLDS: NotificationThresholds = {
  nearCompletionRemainingMinutes: 120,
  expiryWarningDays: 30,
};

export type CourseAttention = "expiry" | "near" | "unresolved" | "billing";

export interface DashboardCourseRow {
  id: string;
  studentId: string;
  studentName: string;
  studentCode: string;
  label: string;
  detail: string;
}

export interface DashboardSessionRow {
  id: string;
  time: string;
  title: string;
  detail: string;
}

export interface DashboardPaymentRow {
  studentId: string;
  name: string;
  code: string;
  amountSatang: number;
}

export interface DashboardActivity {
  id: string;
  at: string;
  summary: string;
}

export interface DashboardDiscrepancy {
  id: string;
  summary: string;
  to: string;
}

export interface DashboardModel {
  thresholds: NotificationThresholds;
  activeStudents: number;
  todayClasses: number;
  activeCourses: number;
  completedCourses: number;
  approachingExpiry: number;
  expiredIncomplete: number;
  outstandingSatang: number;
  pendingApprovals: number;
  todaySchedule: DashboardSessionRow[];
  recentCompleted: DashboardCourseRow[];
  adminDecisions: DashboardCourseRow[];
  outstanding: DashboardPaymentRow[];
  activity: DashboardActivity[];
  discrepancies: DashboardDiscrepancy[];
  nearCompletion: DashboardCourseRow[];
  approaching: DashboardCourseRow[];
  expired: DashboardCourseRow[];
  readyForBilling: DashboardCourseRow[];
}

export function notificationThresholds(snapshot: DomainSnapshot): NotificationThresholds {
  const stored = snapshot.systemConfiguration?.notificationThresholds;
  return {
    nearCompletionRemainingMinutes: wholeOr(stored?.nearCompletionRemainingMinutes, DEFAULT_NOTIFICATION_THRESHOLDS.nearCompletionRemainingMinutes, 100000),
    expiryWarningDays: wholeOr(stored?.expiryWarningDays, DEFAULT_NOTIFICATION_THRESHOLDS.expiryWarningDays, 365),
  };
}

export function courseMatchesAttention(snapshot: DomainSnapshot, course: StudentCourse, attention: CourseAttention, asOf = todayISO()): boolean {
  if (course.deletedAt !== null) return false;
  const thresholds = notificationThresholds(snapshot);
  if (attention === "expiry") return isApproachingExpiry(course, thresholds.expiryWarningDays, asOf);
  if (attention === "near") return isNearCompletion(snapshot, course, thresholds.nearCompletionRemainingMinutes, asOf);
  if (attention === "unresolved") return isUnresolvedExpiry(snapshot, course);
  return isReadyForBilling(snapshot, course);
}

export function selectDashboard(snapshot: DomainSnapshot, asOf = todayISO()): DashboardModel {
  const thresholds = notificationThresholds(snapshot);
  const students = snapshot.students.filter((student) => student.deletedAt === null);
  const courses = snapshot.studentCourses.filter((course) => course.deletedAt === null);
  const todaySessions = snapshot.classSessions
    .filter((session) => session.deletedAt === null && session.date === asOf)
    .sort((left, right) => left.startTime.localeCompare(right.startTime));
  const nearCompletion = courses.filter((course) => isNearCompletion(snapshot, course, thresholds.nearCompletionRemainingMinutes, asOf)).map((course) => courseRow(snapshot, course, "Remaining main hours are within the prototype notice."));
  const approaching = courses.filter((course) => isApproachingExpiry(course, thresholds.expiryWarningDays, asOf)).map((course) => courseRow(snapshot, course, `Expiry ${course.expiryDate ?? ""}`));
  const expired = courses.filter((course) => course.lifecycleStatus === "expired").map((course) => courseRow(snapshot, course, "Expired before the target hours were completed."));
  const readyForBilling = courses.filter((course) => isReadyForBilling(snapshot, course)).map((course) => courseRow(snapshot, course, "Completed and not fully paid."));
  const outstanding = students
    .map((student) => ({
      studentId: student.id,
      name: displayName(student.nickname, student.firstName),
      code: student.studentCode,
      amountSatang: selectInvoiceOutstandingSatang(snapshot, student.id),
    }))
    .filter((row) => row.amountSatang > 0)
    .sort((left, right) => right.amountSatang - left.amountSatang);
  return {
    thresholds,
    activeStudents: students.filter((student) => student.status === "active").length,
    todayClasses: todaySessions.length,
    activeCourses: courses.filter((course) => course.lifecycleStatus === "in_progress").length,
    completedCourses: courses.filter((course) => course.lifecycleStatus === "completed").length,
    approachingExpiry: approaching.length,
    expiredIncomplete: expired.length,
    outstandingSatang: outstanding.reduce((sum, row) => sum + row.amountSatang, 0),
    pendingApprovals: snapshot.staffUsers.filter((staff) => staff.deletedAt === null && staff.accountStatus === "pending").length,
    todaySchedule: todaySessions.slice(0, 6).map((session) => ({
      id: session.id,
      time: `${session.startTime}–${session.endTime}`,
      title: classTitle(session.classType),
      detail: sessionStudents(snapshot, session.id),
    })),
    recentCompleted: courses
      .filter((course) => course.lifecycleStatus === "completed")
      .sort((left, right) => (right.completionDate ?? right.updatedAt).localeCompare(left.completionDate ?? left.updatedAt))
      .slice(0, 5)
      .map((course) => courseRow(snapshot, course, course.completionDate ? `Completed ${course.completionDate}` : "Completed")),
    adminDecisions: courses.filter((course) => isUnresolvedExpiry(snapshot, course)).map((course) => courseRow(snapshot, course, "Needs an admin final charge. Learned hours stay as recorded.")),
    outstanding: outstanding.slice(0, 5),
    activity: snapshot.auditLogs
      .slice()
      .sort((left, right) => right.at.localeCompare(left.at))
      .slice(0, 6)
      .map((log) => ({ id: log.id, at: log.at.slice(0, 10), summary: log.summary })),
    discrepancies: discrepancyRows(snapshot),
    nearCompletion,
    approaching,
    expired,
    readyForBilling,
  };
}

function discrepancyRows(snapshot: DomainSnapshot): DashboardDiscrepancy[] {
  const flags = (snapshot.financialImpactFlags ?? []).map((flag) => ({
    id: flag.id,
    summary: flag.summary,
    to: "/courses?attention=billing",
  }));
  const receipts = snapshot.receipts.flatMap((receipt) => {
    if (receipt.deletedAt !== null) return [];
    const summary = receiptDiscrepancy(snapshot, receipt);
    return summary ? [{ id: receipt.id, summary: `${receipt.receiptCode}: ${summary}`, to: "/receipts?tab=receipts" }] : [];
  });
  return [...flags, ...receipts].slice(0, 6);
}

function isApproachingExpiry(course: StudentCourse, days: number, asOf: string): boolean {
  if (course.lifecycleStatus !== "in_progress" || !course.expiryDate) return false;
  if (course.expiryDate < asOf) return false;
  return course.expiryDate <= addDays(asOf, days);
}

function isNearCompletion(snapshot: DomainSnapshot, course: StudentCourse, remainingMinutes: number, asOf: string): boolean {
  if (course.lifecycleStatus !== "in_progress") return false;
  const remaining = presentCourse(snapshot, course, asOf).remainingMainMinutes;
  return remaining > 0 && remaining <= remainingMinutes;
}

function isUnresolvedExpiry(snapshot: DomainSnapshot, course: StudentCourse): boolean {
  if (course.lifecycleStatus !== "expired") return false;
  return !(snapshot.courseExpiryResolutions ?? []).some((row) => row.deletedAt === null && row.studentCourseId === course.id);
}

function isReadyForBilling(snapshot: DomainSnapshot, course: StudentCourse): boolean {
  if (course.lifecycleStatus !== "completed") return false;
  const money = selectCourseMoney(snapshot, course.id);
  if (!money) return false;
  return money.paymentStatus !== "paid" || money.unbilledSatang > 0 || money.outstandingSatang > 0;
}

function courseRow(snapshot: DomainSnapshot, course: StudentCourse, detail: string): DashboardCourseRow {
  const student = snapshot.students.find((row) => row.id === course.studentId);
  const subject = snapshot.subjects.find((row) => row.id === course.subjectId)?.name ?? "Subject";
  return {
    id: course.id,
    studentId: course.studentId,
    studentName: student ? displayName(student.nickname, student.firstName) : "Student",
    studentCode: student?.studentCode ?? "",
    label: `${subject} · Course ${course.courseNumber}`,
    detail,
  };
}

function sessionStudents(snapshot: DomainSnapshot, sessionId: string): string {
  const names = snapshot.classStudents
    .filter((row) => row.deletedAt === null && row.classSessionId === sessionId)
    .map((row) => snapshot.students.find((student) => student.id === row.studentId))
    .filter((student) => student !== undefined)
    .map((student) => displayName(student.nickname, student.firstName));
  return names.join(", ") || "No students";
}

function classTitle(classType: string): string {
  if (classType === "pri_g") return "Pri. G.";
  if (classType === "group") return "Group";
  return "Private";
}

function wholeOr(value: number | undefined, fallback: number, max: number): number {
  if (typeof value !== "number" || !Number.isInteger(value) || value < 0 || value > max) return fallback;
  return value;
}
