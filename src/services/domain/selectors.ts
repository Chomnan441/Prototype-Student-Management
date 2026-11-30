import type { AttendanceRecord, AttendanceStatus, ClassSession, EnrollmentDetails, Student } from "../../types";
import type { CourseHourAllocation, DomainSnapshot, HourKind, InvoiceItem, PaymentAllocation } from "../../types/domain";
import { addDays } from "../../utils/format";

const ATTENDANCE_CYCLE: AttendanceStatus[] = ["present", "present", "late", "absent", "cancelled"];
const RECENT_ATTENDANCE_DATES = ["2026-10-06", "2026-10-20", "2026-11-03", "2026-11-10", "2026-11-17"];
const UPCOMING_DATES = ["2026-11-25", "2026-11-27", "2026-12-02", "2026-12-04", "2026-12-09"];
const TIME_SLOTS = [
  ["16:00", "17:30"],
  ["17:00", "18:30"],
  ["09:00", "10:30"],
  ["13:00", "14:30"],
  ["10:00", "11:30"],
] as const;
const ROOMS = ["Room A1", "Room B2", "Room C3", "Music Studio", "Online"];

export function selectVisibleStudents(snapshot: DomainSnapshot): Student[] {
  return snapshot.students.filter((student) => student.deletedAt === null);
}

export function selectDeletedStudents(snapshot: DomainSnapshot): Student[] {
  return snapshot.students.filter((student) => student.deletedAt !== null);
}

export interface StudentListFacts {
  courseCount: number;
  paymentCount: number;
  outstandingBalanceSatang: number | null;
  prepaidCreditSatang: number | null;
}

export function selectStudentListFacts(snapshot: DomainSnapshot, studentId: string): StudentListFacts {
  const courseCount = snapshot.studentCourses.filter((course) => course.studentId === studentId && course.deletedAt === null).length;
  const paymentCount = snapshot.payments.filter((payment) => payment.studentId === studentId && payment.deletedAt === null).length;
  const finance = snapshot.studentFinanceOpenings.find((row) => row.studentId === studentId && row.deletedAt === null);
  return {
    courseCount,
    paymentCount,
    outstandingBalanceSatang: finance?.outstandingBalanceSatang ?? null,
    prepaidCreditSatang: finance?.prepaidCreditSatang ?? null,
  };
}

export function selectStudent(snapshot: DomainSnapshot, id: string): Student | undefined {
  return selectVisibleStudents(snapshot).find((student) => student.id === id);
}

function legacyEnrollments(snapshot: DomainSnapshot, studentId: string): EnrollmentDetails[] {
  return snapshot.legacyEnrollments.flatMap((enrollment) => {
    if (enrollment.studentId !== studentId) return [];
    const course = snapshot.legacyCourses.find((item) => item.id === enrollment.courseId);
    if (!course) return [];
    return [
      {
        ...enrollment,
        courseName: course.name,
        instructor: course.instructor,
        subject: course.subject,
      },
    ];
  }).sort((left, right) => right.enrollmentDate.localeCompare(left.enrollmentDate));
}

export function selectLegacyCurrentCourses(snapshot: DomainSnapshot, studentId: string): EnrollmentDetails[] {
  return legacyEnrollments(snapshot, studentId).filter((enrollment) => enrollment.status === "active");
}

export function selectLegacyCourseHistory(snapshot: DomainSnapshot, studentId: string): EnrollmentDetails[] {
  return legacyEnrollments(snapshot, studentId).filter((enrollment) => enrollment.status === "completed");
}

export function selectLegacyAttendance(snapshot: DomainSnapshot, studentId: string): AttendanceRecord[] {
  const records: AttendanceRecord[] = [];
  legacyEnrollments(snapshot, studentId).forEach((enrollment, enrollmentIndex) => {
    RECENT_ATTENDANCE_DATES.forEach((date, dateIndex) => {
      if (date < enrollment.enrollmentDate) return;
      records.push({
        id: `${enrollment.id}-ATT-${dateIndex + 1}`,
        studentId,
        date,
        courseName: enrollment.courseName,
        instructor: enrollment.instructor,
        status: ATTENDANCE_CYCLE[(enrollmentIndex + dateIndex) % ATTENDANCE_CYCLE.length] ?? "present",
      });
    });
  });
  return records.sort((left, right) => right.date.localeCompare(left.date) || left.courseName.localeCompare(right.courseName));
}

export function selectLegacySchedule(snapshot: DomainSnapshot, studentId: string): ClassSession[] {
  const sessions: ClassSession[] = [];
  selectLegacyCurrentCourses(snapshot, studentId).forEach((enrollment, index) => {
    const slot = TIME_SLOTS[index % TIME_SLOTS.length] ?? TIME_SLOTS[0];
    [0, 2].forEach((offset, sessionIndex) => {
      const date = UPCOMING_DATES[(index + offset) % UPCOMING_DATES.length] ?? addDays("2026-11-25", offset * 3);
      sessions.push({
        id: `${enrollment.id}-SCH-${sessionIndex + 1}`,
        studentId,
        courseName: enrollment.courseName,
        instructor: enrollment.instructor,
        date,
        startTime: slot[0],
        endTime: slot[1],
        room: ROOMS[index % ROOMS.length] ?? "Room A1",
      });
    });
  });
  return sessions.sort(
    (left, right) => left.date.localeCompare(right.date) || left.startTime.localeCompare(right.startTime),
  );
}

export interface CourseHourBalance {
  purchasedMainMinutes: number;
  purchasedAdditionalMinutes: number;
  openingMainMinutes: number;
  openingAdditionalMinutes: number;
  allocatedMainMinutes: number;
  allocatedAdditionalMinutes: number;
  remainingMainMinutes: number;
  remainingAdditionalMinutes: number;
}

function allocatedMinutes(allocations: CourseHourAllocation[], courseId: string, kind: HourKind): number {
  return allocations
    .filter((allocation) => allocation.deletedAt === null && allocation.studentCourseId === courseId && allocation.hourKind === kind)
    .reduce((sum, allocation) => sum + allocation.minutes, 0);
}

/** Single place that derives course hour totals. Purchased and opening amounts stay stored facts. */
export function selectCourseHourBalance(snapshot: DomainSnapshot, studentCourseId: string): CourseHourBalance | null {
  const course = snapshot.studentCourses.find((item) => item.id === studentCourseId && item.deletedAt === null);
  if (!course) return null;
  const opening = snapshot.openingBalances.filter(
    (item) => item.deletedAt === null && item.studentCourseId === studentCourseId,
  );
  const openingMainMinutes = opening.reduce((sum, item) => sum + item.mainMinutes, 0);
  const openingAdditionalMinutes = opening.reduce((sum, item) => sum + item.additionalMinutes, 0);
  const allocatedMainMinutes = allocatedMinutes(snapshot.courseHourAllocations, studentCourseId, "main");
  const allocatedAdditionalMinutes = allocatedMinutes(snapshot.courseHourAllocations, studentCourseId, "additional");
  const progress = (snapshot.courseProgressOpenings ?? []).filter(
    (item) => item.deletedAt === null && item.studentCourseId === studentCourseId,
  );
  const completedMainMinutes = progress.reduce((sum, item) => sum + item.completedMainMinutes, 0);
  const completedAdditionalMinutes = progress.reduce((sum, item) => sum + item.completedAdditionalMinutes, 0);
  return {
    purchasedMainMinutes: course.purchasedMainMinutes,
    purchasedAdditionalMinutes: course.purchasedAdditionalMinutes,
    openingMainMinutes,
    openingAdditionalMinutes,
    allocatedMainMinutes,
    allocatedAdditionalMinutes,
    remainingMainMinutes: course.purchasedMainMinutes + openingMainMinutes - allocatedMainMinutes - completedMainMinutes,
    remainingAdditionalMinutes:
      course.purchasedAdditionalMinutes + openingAdditionalMinutes - allocatedAdditionalMinutes - completedAdditionalMinutes,
  };
}

function sumSatang(amounts: number[]): number {
  return amounts.reduce((sum, amount) => sum + amount, 0);
}

export function selectInvoiceTotalSatang(snapshot: DomainSnapshot, invoiceId: string): number {
  const items = snapshot.invoiceItems.filter(
    (item): item is InvoiceItem => item.deletedAt === null && item.invoiceId === invoiceId,
  );
  return sumSatang(items.map((item) => item.amountSatang));
}

export function selectPaymentAllocatedSatang(snapshot: DomainSnapshot, paymentId: string): number {
  const allocations = snapshot.paymentAllocations.filter(
    (item): item is PaymentAllocation => item.deletedAt === null && item.paymentId === paymentId,
  );
  return sumSatang(allocations.map((item) => item.amountSatang));
}

export function selectPaymentUnallocatedSatang(snapshot: DomainSnapshot, paymentId: string): number {
  const payment = snapshot.payments.find((item) => item.id === paymentId && item.deletedAt === null);
  if (!payment) return 0;
  return payment.amountSatang - selectPaymentAllocatedSatang(snapshot, paymentId);
}
