import type { Student } from "../../types";
import type { CourseLifecycleStatus, DomainSnapshot, LearningRecord, StudentCourse } from "../../types/domain";
import { todayISO } from "../../utils/format";
import { selectAvailablePrepaidSatang, selectInvoiceOutstandingSatang } from "./billing";
import { presentCourse, type CoursePresentation } from "./courseChain";
import { billingDiscrepancy } from "./schedule";

const CURRENT: ReadonlySet<CourseLifecycleStatus> = new Set(["planned", "in_progress"]);
const HISTORY: ReadonlySet<CourseLifecycleStatus> = new Set(["completed", "closed", "expired"]);

export interface HourSplit {
  confirmed: number;
  makeup: number;
  extra: number;
  collab: number;
  add: number;
  special: number;
}

export interface ProfileCourse {
  course: StudentCourse;
  subjectName: string;
  facts: CoursePresentation;
  hours: HourSplit;
  unknownMinutes: number;
  additionalFeesSatang: number | null;
  totalChargeSatang: number | null;
  chargeSource: string;
  rateSummary: string;
}

export interface ProfileSession {
  id: string;
  date: string;
  startTime: string;
  endTime: string;
  subjectName: string;
  teacherNames: string;
  learningMode: string;
  location: string;
  classmates: string;
  statusLabel: string;
  recordState: string;
}

export interface ProfileLearningRow {
  id: string;
  date: string;
  subjectId: string;
  subjectName: string;
  courseId: string;
  courseLabel: string;
  teacherIds: string[];
  teacherNames: string;
  statusId: string;
  statusLabel: string;
  learningMode: string;
  location: string;
  startTime: string;
  endTime: string;
  durationMinutes: number;
  rateLabel: string;
  mainMinutes: number;
  additionalMinutes: number;
  createdAt: string;
  createdBy: string;
  updatedAt: string;
  updatedBy: string;
}

export interface StudentProfileView {
  student: Student;
  currentCourses: ProfileCourse[];
  historyCourses: ProfileCourse[];
  upcoming: ProfileSession[];
  learning: ProfileLearningRow[];
  outstandingOpeningSatang: number | null;
  prepaidCreditSatang: number | null;
  invoiceOutstandingSatang: number;
  invoices: { id: string; issuedAt: string; totalSatang: number; descriptions: string }[];
  payments: { id: string; paidAt: string; amountSatang: number; allocatedSatang: number }[];
  receipts: { id: string; code: string; issuedAt: string; amountSatang: number; summary: string }[];
  discrepancies: string[];
}

export function selectStudentProfile(snapshot: DomainSnapshot, studentId: string, asOf = todayISO()): StudentProfileView | null {
  const student = snapshot.students.find((row) => row.id === studentId && row.deletedAt === null);
  if (!student) return null;
  const courses = snapshot.studentCourses
    .filter((course) => course.deletedAt === null && course.studentId === studentId)
    .map((course) => presentProfileCourse(snapshot, course, asOf));
  const learning = learningRows(snapshot, studentId);
  const finance = (snapshot.studentFinanceOpenings ?? []).find((row) => row.deletedAt === null && row.studentId === studentId);
  const invoices = snapshot.invoices
    .filter((invoice) => invoice.deletedAt === null && invoice.studentId === studentId)
    .map((invoice) => {
      const items = snapshot.invoiceItems.filter((item) => item.deletedAt === null && item.invoiceId === invoice.id);
      return {
        id: invoice.id,
        issuedAt: invoice.issuedAt,
        totalSatang: items.reduce((sum, item) => sum + item.amountSatang, 0),
        descriptions: items.map((item) => item.description).join(", ") || "No invoice lines",
      };
    });
  const payments = snapshot.payments
    .filter((payment) => payment.deletedAt === null && payment.studentId === studentId)
    .map((payment) => ({
      id: payment.id,
      paidAt: payment.paidAt,
      amountSatang: payment.amountSatang,
      allocatedSatang: snapshot.paymentAllocations
        .filter((row) => row.deletedAt === null && row.paymentId === payment.id)
        .reduce((sum, row) => sum + row.amountSatang, 0),
    }));
  const paymentIds = new Set(payments.map((payment) => payment.id));
  const receipts = snapshot.receipts
    .filter((receipt) => receipt.deletedAt === null && paymentIds.has(receipt.paymentId))
    .map((receipt) => ({
      id: receipt.id,
      code: receipt.receiptCode,
      issuedAt: receipt.issuedAt,
      amountSatang: receipt.amountSatang,
      summary: receipt.summarySnapshot,
    }));
  const availablePrepaid = selectAvailablePrepaidSatang(snapshot, studentId);
  const courseIds = new Set(courses.map((course) => course.course.id));
  const discrepancies = [
    ...(snapshot.financialImpactFlags ?? [])
      .filter((flag) => courseIds.has(flag.studentCourseId))
      .map((flag) => flag.summary),
    ...learning
      .map((row) => billingDiscrepancy(snapshot, row.id))
      .filter((warning): warning is string => Boolean(warning)),
  ];
  return {
    student,
    currentCourses: courses.filter((course) => CURRENT.has(course.course.lifecycleStatus)),
    historyCourses: courses.filter((course) => HISTORY.has(course.course.lifecycleStatus)),
    upcoming: upcomingSessions(snapshot, studentId, asOf),
    learning,
    outstandingOpeningSatang: finance?.outstandingBalanceSatang ?? null,
    prepaidCreditSatang: finance?.prepaidCreditSatang == null && availablePrepaid === 0 ? null : availablePrepaid,
    invoiceOutstandingSatang: selectInvoiceOutstandingSatang(snapshot, studentId),
    invoices,
    payments,
    receipts,
    discrepancies: [...new Set(discrepancies)],
  };
}

function presentProfileCourse(snapshot: DomainSnapshot, course: StudentCourse, asOf: string): ProfileCourse {
  const facts = presentCourse(snapshot, course, asOf);
  const hours = emptyHours();
  const allocations = snapshot.courseHourAllocations.filter((row) => row.deletedAt === null && row.studentCourseId === course.id);
  let pricedAdditional = 0;
  let pricedAdditionalKnown = true;
  let pricedAll = 0;
  let pricedAllKnown = true;
  for (const allocation of allocations) {
    const record = snapshot.learningRecords.find((row) => row.id === allocation.learningRecordId && row.deletedAt === null);
    const status = snapshot.attendanceStatuses.find((row) => row.id === record?.attendanceStatusId);
    const code = status?.code;
    if (allocation.hourKind === "main" && (code === "confirmed" || code === "makeup" || code === "extra")) hours[code] += allocation.minutes;
    if (allocation.hourKind === "additional" && (code === "collab" || code === "add" || code === "special")) hours[code] += allocation.minutes;
    const price = (snapshot.recordedSessionPrices ?? []).find((row) => row.deletedAt === null && row.learningRecordId === allocation.learningRecordId);
    if (!price) {
      if (allocation.hourKind === "additional") pricedAdditionalKnown = false;
      pricedAllKnown = false;
      continue;
    }
    const satang = Math.round((price.pricePerHourSatang * allocation.minutes) / 60);
    pricedAll += satang;
    if (allocation.hourKind === "additional") pricedAdditional += satang;
  }
  const openings = (snapshot.courseProgressOpenings ?? []).filter((row) => row.deletedAt === null && row.studentCourseId === course.id);
  const unknownMinutes = openings.reduce((sum, row) => {
    const completed = row.completedMainMinutes + row.completedAdditionalMinutes;
    if (row.onlineMinutes === null && row.onSiteMinutes === null) return sum + completed;
    return sum + Math.max(0, completed - (row.onlineMinutes ?? 0) - (row.onSiteMinutes ?? 0));
  }, 0);
  const invoiced = snapshot.invoiceItems
    .filter((row) => row.deletedAt === null && row.studentCourseId === course.id)
    .reduce((sum, row) => sum + row.amountSatang, 0);
  const rate = snapshot.rateVersions.find((row) => row.id === course.rateVersionId);
  const pricing = (snapshot.pricingVersions ?? []).find((row) => row.id === course.pricingVersionId);
  const rateSummary = [
    rate ? `Original rate from ${rate.effectiveFrom}` : "No original rate version",
    pricing ? pricing.label : "No class-type price list",
    pricedAllKnown && pricedAll > 0 ? "Recorded session prices are on file" : "Some hours have no recorded price",
  ].join(" · ");
  return {
    course,
    subjectName: snapshot.subjects.find((subject) => subject.id === course.subjectId)?.name ?? "Subject",
    facts,
    hours,
    unknownMinutes,
    additionalFeesSatang: pricedAdditionalKnown || pricedAdditional > 0 ? pricedAdditional : null,
    totalChargeSatang: invoiced > 0 ? invoiced : pricedAllKnown || pricedAll > 0 ? pricedAll : null,
    chargeSource: invoiced > 0 ? "Invoiced amount" : "Recorded session prices",
    rateSummary,
  };
}

function emptyHours(): HourSplit {
  return { confirmed: 0, makeup: 0, extra: 0, collab: 0, add: 0, special: 0 };
}

function learningRows(snapshot: DomainSnapshot, studentId: string): ProfileLearningRow[] {
  return snapshot.learningRecords.flatMap((record) => {
    if (record.deletedAt !== null) return [];
    const classStudent = snapshot.classStudents.find((row) => row.id === record.classStudentId && row.deletedAt === null);
    if (classStudent?.studentId !== studentId) return [];
    const session = snapshot.classSessions.find((row) => row.id === classStudent.classSessionId && row.deletedAt === null);
    if (!session) return [];
    const allocations = snapshot.courseHourAllocations.filter((row) => row.deletedAt === null && row.learningRecordId === record.id);
    const course = snapshot.studentCourses.find((row) => row.id === (record.linkedCourseId ?? allocations[0]?.studentCourseId) && row.deletedAt === null);
    const price = (snapshot.recordedSessionPrices ?? []).find((row) => row.deletedAt === null && row.learningRecordId === record.id);
    return [
      {
        id: record.id,
        date: session.date,
        subjectId: record.subjectId,
        subjectName: snapshot.subjects.find((subject) => subject.id === record.subjectId)?.name ?? "Subject",
        courseId: course?.id ?? "",
        courseLabel: course ? `Course ${course.courseNumber}` : "No course yet",
        teacherIds: record.staffUserIds,
        teacherNames: names(snapshot, record.staffUserIds),
        statusId: record.attendanceStatusId,
        statusLabel: snapshot.attendanceStatuses.find((status) => status.id === record.attendanceStatusId)?.label ?? "Status",
        learningMode: record.learningMode === "online" ? "Online" : "On-site",
        location: record.location?.trim() ?? "",
        startTime: record.startTime,
        endTime: record.endTime,
        durationMinutes: record.durationMinutes,
        rateLabel: price ? `${(price.pricePerHourSatang / 100).toFixed(2)} THB/hour recorded` : "No recorded rate",
        mainMinutes: allocations.filter((row) => row.hourKind === "main").reduce((sum, row) => sum + row.minutes, 0),
        additionalMinutes: allocations.filter((row) => row.hourKind === "additional").reduce((sum, row) => sum + row.minutes, 0),
        createdAt: record.createdAt,
        createdBy: staffName(snapshot, record.createdBy),
        updatedAt: record.updatedAt,
        updatedBy: staffName(snapshot, record.updatedBy),
      },
    ];
  }).sort((left, right) => right.date.localeCompare(left.date) || right.startTime.localeCompare(left.startTime));
}

function upcomingSessions(snapshot: DomainSnapshot, studentId: string, asOf: string): ProfileSession[] {
  const memberships = snapshot.classStudents.filter((row) => row.deletedAt === null && row.studentId === studentId);
  const rows: ProfileSession[] = [];
  for (const membership of memberships) {
    const session = snapshot.classSessions.find((row) => row.id === membership.classSessionId && row.deletedAt === null);
    if (!session || session.date < asOf) continue;
    const records = snapshot.learningRecords.filter((record) => record.deletedAt === null && record.classStudentId === membership.id);
    const classmates = snapshot.classStudents
      .filter((row) => row.deletedAt === null && row.classSessionId === session.id && row.studentId !== studentId)
      .map((row) => snapshot.students.find((student) => student.id === row.studentId))
      .filter((student) => student !== undefined)
      .map((student) => [student.nickname, student.firstName].filter(Boolean).join(" "));
    if (records.length === 0) {
      rows.push({
        id: session.id,
        date: session.date,
        startTime: session.startTime,
        endTime: session.endTime,
        subjectName: "No subject yet",
        teacherNames: names(snapshot, session.staffUserIds),
        learningMode: "Not set",
        location: "",
        classmates: classmates.join(", ") || "None",
        statusLabel: "Planned",
        recordState: "planned",
      });
    }
    for (const record of records) rows.push(sessionRow(snapshot, session, record, classmates));
  }
  return rows.sort((left, right) => left.date.localeCompare(right.date) || left.startTime.localeCompare(right.startTime));
}

function sessionRow(snapshot: DomainSnapshot, session: { id: string; date: string }, record: LearningRecord, classmates: string[]): ProfileSession {
  return {
    id: record.id,
    date: session.date,
    startTime: record.startTime,
    endTime: record.endTime,
    subjectName: snapshot.subjects.find((subject) => subject.id === record.subjectId)?.name ?? "Subject",
    teacherNames: names(snapshot, record.staffUserIds),
    learningMode: record.learningMode === "online" ? "Online" : "On-site",
    location: record.location?.trim() ?? "",
    classmates: classmates.join(", ") || "None",
    statusLabel: snapshot.attendanceStatuses.find((status) => status.id === record.attendanceStatusId)?.label ?? "Status",
    recordState: record.recordState === "finalized" ? "Finalized" : "Planned",
  };
}

function names(snapshot: DomainSnapshot, ids: string[]): string {
  return ids.map((id) => staffName(snapshot, id)).join(", ") || "Unassigned";
}

function staffName(snapshot: DomainSnapshot, id: string): string {
  return snapshot.staffUsers.find((staff) => staff.id === id)?.name ?? id;
}
