import type { Student } from "../../types";
import type { CourseHourAllocation, DomainSnapshot, HourKind, InvoiceItem, PaymentAllocation } from "../../types/domain";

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
