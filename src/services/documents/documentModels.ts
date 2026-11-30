import type { Student } from "../../types";
import type { DomainSnapshot, LearningRecord, StudentCourse } from "../../types/domain";
import { displayName, formatDate } from "../../utils/format";
import { selectAvailablePrepaidSatang, selectCourseMoney } from "../domain/billing";
import { presentCourse } from "../domain/courseChain";
import { formatHours, formatMoney, inDateRange, logoSource, modeLabel, personName, weekLabel } from "./documentFormat";

/**
 * Layout assumptions, because the client has not supplied final templates:
 * A4, Sarabun, institution name with an optional saved logo, and a page footer.
 * Parent learning statuses use the proposed labels below.
 * Statuses without one of those labels are omitted from the parent learning report.
 * Classmates, notes, salaries, audit logs, pricing tables, and rate-group ids stay out of parent PDFs.
 * A weekly schedule row includes the location saved on that student's learning record. A blank location means none was entered.
 * Receipt course lines and the amount received come from the stored receipt snapshot.
 * Invoice amounts come from the stored invoice items.
 * Allocations belong to a course, so a course balance is not split across invoices.
 * A blank date filter means every date. Outstanding balances stay current.
 * The signature area is a blank line. No signature image is stored.
 */
export const PARENT_STATUS_LABELS: Record<string, string> = {
  confirmed: "Attended",
  makeup: "Make-up class",
  extra: "Extra class",
  collab: "Collaboration",
  add: "Additional class",
  special: "Special class",
  absent: "Absent",
};

export interface SchedulePdfFilters {
  subjectId?: string;
  staffId?: string;
  classType?: string;
  mode?: string;
  statusId?: string;
}

export interface WeeklyScheduleRow {
  date: string;
  time: string;
  subject: string;
  teacher: string;
  mode: string;
  location: string;
  hours: string;
}

export interface WeeklyScheduleModel {
  institutionName: string;
  logoDataUrl: string | null;
  studentCode: string;
  studentName: string;
  week: string;
  rows: WeeklyScheduleRow[];
  totalHours: string;
}

export interface LearningCourseBlock {
  title: string;
  lines: string[];
}

export interface LearningHistoryRow {
  date: string;
  time: string;
  subject: string;
  course: string;
  status: string;
  mode: string;
  duration: string;
  detail: string;
}

export interface LearningReportModel {
  institutionName: string;
  logoDataUrl: string | null;
  studentCode: string;
  studentName: string;
  lines: string[];
  courses: LearningCourseBlock[];
  history: LearningHistoryRow[];
  absenceNotes: string[];
}

export interface MoneyLine {
  description: string;
  amount: string;
}

export interface InvoiceDocumentModel {
  institutionName: string;
  issuerName: string;
  issuerTitle: string;
  logoDataUrl: string | null;
  paymentInstructions: string;
  number: string;
  date: string;
  studentCode: string;
  studentName: string;
  payerName: string;
  tuition: MoneyLine[];
  additional: MoneyLine[];
  discounts: MoneyLine[];
  other: MoneyLine[];
  payments: MoneyLine[];
  credits: MoneyLine[];
  total: string;
  outstanding: string;
}

export interface ReceiptDocumentModel {
  institutionName: string;
  issuerName: string;
  issuerTitle: string;
  logoDataUrl: string | null;
  number: string;
  date: string;
  studentName: string;
  studentCode: string;
  method: string;
  reference: string;
  lines: MoneyLine[];
  total: string;
  status: string;
  linkedReceipt: string;
}

export interface ReportFilters {
  studentId: string;
  subjectId: string;
  from: string;
  to: string;
}

export interface ReportDocumentModel {
  institutionName: string;
  logoDataUrl: string | null;
  title: string;
  filterLine: string;
  columns: string[];
  rows: string[][];
  empty: string;
}

export function buildWeeklyScheduleDocument(
  snapshot: DomainSnapshot,
  studentId: string,
  weekStart: string,
  filters: SchedulePdfFilters = {},
): WeeklyScheduleModel | null {
  const student = liveStudent(snapshot, studentId);
  if (!student || !weekStart) return null;
  const weekEnd = shiftWeek(weekStart);
  let minutes = 0;
  const rows: WeeklyScheduleRow[] = [];
  for (const record of snapshot.learningRecords) {
    if (record.deletedAt !== null) continue;
    const membership = snapshot.classStudents.find((row) => row.id === record.classStudentId && row.deletedAt === null);
    if (!membership || membership.studentId !== student.id) continue;
    const session = snapshot.classSessions.find((row) => row.id === membership.classSessionId && row.deletedAt === null);
    if (!session || session.date < weekStart || session.date > weekEnd) continue;
    if (!passes(filters.subjectId, record.subjectId)) continue;
    if (!passes(filters.staffId, session.staffUserIds)) continue;
    if (!passes(filters.classType, session.classType)) continue;
    if (!passes(filters.mode, record.learningMode)) continue;
    if (!passes(filters.statusId, record.attendanceStatusId)) continue;
    minutes += record.durationMinutes;
    rows.push({
      date: formatDate(session.date),
      time: `${record.startTime}–${record.endTime}`,
      subject: subjectName(snapshot, record.subjectId),
      teacher: teacherNames(snapshot, record.staffUserIds),
      mode: modeLabel(record.learningMode),
      location: record.location?.trim() ?? "",
      hours: formatHours(record.durationMinutes),
    });
  }
  rows.sort((left, right) => left.date.localeCompare(right.date) || left.time.localeCompare(right.time));
  return {
    institutionName: institutionName(snapshot),
    logoDataUrl: logoSource(snapshot.systemConfiguration?.institution.logoDataUrl),
    studentCode: student.studentCode,
    studentName: displayName(student.nickname, student.firstName),
    week: weekLabel(weekStart),
    rows,
    totalHours: formatHours(minutes),
  };
}

export function buildLearningReport(snapshot: DomainSnapshot, studentId: string): LearningReportModel | null {
  const student = liveStudent(snapshot, studentId);
  if (!student) return null;
  const courses = snapshot.studentCourses
    .filter((course) => course.deletedAt === null && course.studentId === student.id)
    .map((course) => courseBlock(snapshot, course))
    .sort((left, right) => left.title.localeCompare(right.title));
  const history: LearningHistoryRow[] = [];
  const absenceNotes: string[] = [];
  for (const record of recordsForStudent(snapshot, student.id)) {
    const status = parentStatus(snapshot, record.attendanceStatusId);
    if (!status) continue;
    const placed = recordPlacement(snapshot, record);
    if (!placed) continue;
    const detail = makeupDetail(snapshot, student.id, record);
    history.push({
      date: formatDate(placed.date),
      time: `${record.startTime}–${record.endTime}`,
      subject: subjectName(snapshot, record.subjectId),
      course: placed.course,
      status: status.label,
      mode: modeLabel(record.learningMode),
      duration: formatHours(record.durationMinutes),
      detail,
    });
    if (status.code === "absent") absenceNotes.push(`Absent on ${formatDate(placed.date)}, ${subjectName(snapshot, record.subjectId)}.`);
    if (detail) absenceNotes.push(detail);
  }
  history.sort((left, right) => left.date.localeCompare(right.date) || left.time.localeCompare(right.time));
  return {
    institutionName: institutionName(snapshot),
    logoDataUrl: logoSource(snapshot.systemConfiguration?.institution.logoDataUrl),
    studentCode: student.studentCode,
    studentName: personName(student.nickname, student.firstName, student.lastName),
    lines: [
      `Registration ${formatDate(student.registrationDate)}`,
      `Payer ${student.parentName.trim() || "Not recorded"}`,
    ],
    courses,
    history,
    absenceNotes,
  };
}

export function buildInvoiceDocument(snapshot: DomainSnapshot, invoiceId: string): InvoiceDocumentModel | null {
  const invoice = snapshot.invoices.find((row) => row.id === invoiceId && row.deletedAt === null);
  if (!invoice) return null;
  const student = snapshot.students.find((row) => row.id === invoice.studentId);
  const items = snapshot.invoiceItems.filter((item) => item.deletedAt === null && item.invoiceId === invoice.id);
  const tuition: MoneyLine[] = [];
  const additional: MoneyLine[] = [];
  const discounts: MoneyLine[] = [];
  const other: MoneyLine[] = [];
  for (const item of items) {
    const line = { description: item.description, amount: formatMoney(Math.abs(item.amountSatang)) };
    if (item.chargeKind === "discount" || item.amountSatang < 0) discounts.push(line);
    else if (item.chargeKind === "additional") additional.push(line);
    else if (item.chargeKind === "expiry") other.push({ description: item.description || "Agreed final charge", amount: line.amount });
    else tuition.push(line);
  }
  const courseIds = [...new Set(items.map((item) => item.studentCourseId))];
  const payments: MoneyLine[] = [];
  const credits: MoneyLine[] = [];
  for (const allocation of snapshot.paymentAllocations) {
    if (allocation.deletedAt !== null || !courseIds.includes(allocation.studentCourseId)) continue;
    const payment = snapshot.payments.find((row) => row.id === allocation.paymentId && row.deletedAt === null);
    if (!payment || payment.studentId !== invoice.studentId) continue;
    const description = items.find((item) => item.studentCourseId === allocation.studentCourseId)?.description ?? "Course";
    const line = { description: `${formatDate(payment.paidAt.slice(0, 10))} · ${description}`, amount: formatMoney(allocation.amountSatang) };
    if (payment.funding === "prepaid_credit") credits.push(line);
    else payments.push(line);
  }
  const outstanding = courseIds.reduce((sum, courseId) => sum + (selectCourseMoney(snapshot, courseId)?.outstandingSatang ?? 0), 0);
  const institution = snapshot.systemConfiguration?.institution;
  return {
    institutionName: invoice.institutionNameSnapshot || institution?.name || institutionName(snapshot),
    issuerName: invoice.issuerNameSnapshot || institution?.issuerName || "",
    issuerTitle: institution?.issuerTitle ?? "",
    logoDataUrl: logoSource(institution?.logoDataUrl),
    paymentInstructions: institution?.paymentInstructions?.trim() ?? "",
    number: invoice.documentNumber || invoice.id,
    date: formatDate(invoice.issuedAt.slice(0, 10)),
    studentCode: student?.studentCode ?? "",
    studentName: invoice.studentNameSnapshot || (student ? personName(student.nickname, student.firstName, student.lastName) : "Student"),
    payerName: student?.parentName.trim() || invoice.studentNameSnapshot || "Not recorded",
    tuition,
    additional,
    discounts,
    other,
    payments,
    credits,
    total: formatMoney(items.reduce((sum, item) => sum + item.amountSatang, 0)),
    outstanding: formatMoney(outstanding),
  };
}

export function buildReceiptDocument(snapshot: DomainSnapshot, receiptId: string): ReceiptDocumentModel | null {
  const receipt = snapshot.receipts.find((row) => row.id === receiptId && row.deletedAt === null);
  if (!receipt) return null;
  const payment = snapshot.payments.find((row) => row.id === receipt.paymentId);
  const student = payment ? snapshot.students.find((row) => row.id === payment.studentId) : undefined;
  const stored = readSnapshotLines(receipt.allocationSnapshot);
  const lines = stored.length > 0
    ? stored.map((line) => ({ description: line.description, amount: formatMoney(line.amountSatang) }))
    : receipt.summarySnapshot.trim()
      ? [{ description: receipt.summarySnapshot.trim(), amount: formatMoney(receipt.amountSatang) }]
      : [];
  const original = receipt.replacesReceiptId
    ? snapshot.receipts.find((row) => row.id === receipt.replacesReceiptId)?.receiptCode ?? ""
    : "";
  const replacement = receipt.replacedByReceiptId
    ? snapshot.receipts.find((row) => row.id === receipt.replacedByReceiptId)?.receiptCode ?? ""
    : "";
  let status = "Issued";
  if (receipt.cancelledAt) status = `Cancelled ${formatDate(receipt.cancelledAt.slice(0, 10))}. ${receipt.cancellationReason ?? ""}`.trim();
  let linkedReceipt = "";
  if (original) linkedReceipt = `Replacement for ${original}`;
  else if (replacement) linkedReceipt = `Replaced by ${replacement}`;
  return {
    institutionName: receipt.institutionNameSnapshot || snapshot.systemConfiguration?.institution.name || "",
    issuerName: receipt.issuerNameSnapshot || snapshot.systemConfiguration?.institution.issuerName || "",
    issuerTitle: receipt.issuerTitleSnapshot || snapshot.systemConfiguration?.institution.issuerTitle || "",
    logoDataUrl: logoSource(snapshot.systemConfiguration?.institution.logoDataUrl),
    number: receipt.receiptCode,
    date: formatDate(receipt.issuedAt.slice(0, 10)),
    studentName: receipt.studentNameSnapshot,
    studentCode: student?.studentCode ?? "",
    method: methodLabel(payment?.method),
    reference: payment?.reference?.trim() ?? "",
    lines,
    total: formatMoney(receipt.amountSatang),
    status,
    linkedReceipt,
  };
}

export function buildLearningSummary(snapshot: DomainSnapshot, filters: ReportFilters): ReportDocumentModel {
  const grouped = new Map<string, { code: string; name: string; subject: string; sessions: Set<string>; main: number; additional: number; online: number; onSite: number }>();
  for (const record of filteredRecords(snapshot, filters)) {
    const student = studentForRecord(snapshot, record);
    if (!student) continue;
    const subject = subjectName(snapshot, record.subjectId);
    const key = `${student.id}:${record.subjectId}`;
    const row = grouped.get(key) ?? { code: student.studentCode, name: displayName(student.nickname, student.firstName), subject, sessions: new Set<string>(), main: 0, additional: 0, online: 0, onSite: 0 };
    const sessionId = snapshot.classStudents.find((item) => item.id === record.classStudentId)?.classSessionId;
    if (sessionId) row.sessions.add(sessionId);
    if (record.learningMode === "online") row.online += record.durationMinutes;
    if (record.learningMode === "in_room") row.onSite += record.durationMinutes;
    for (const allocation of snapshot.courseHourAllocations) {
      if (allocation.deletedAt !== null || allocation.learningRecordId !== record.id) continue;
      if (allocation.hourKind === "main") row.main += allocation.minutes;
      else row.additional += allocation.minutes;
    }
    grouped.set(key, row);
  }
  const rows = [...grouped.values()]
    .sort((left, right) => left.code.localeCompare(right.code) || left.subject.localeCompare(right.subject))
    .map((row) => [row.code, row.name, row.subject, String(row.sessions.size), formatHours(row.main), formatHours(row.additional), formatHours(row.online), formatHours(row.onSite)]);
  return reportModel(snapshot, "Student learning summary", filters, ["Code", "Student", "Subject", "Classes", "Main", "Additional", "Online", "On-site"], rows, "No learning records match this selection.");
}

export function buildCourseSummary(snapshot: DomainSnapshot, filters: ReportFilters): ReportDocumentModel {
  const rows = snapshot.studentCourses
    .filter((course) => course.deletedAt === null && matchesStudent(filters, course.studentId) && matchesSubject(snapshot, filters, course.subjectId))
    .filter((course) => courseOverlaps(snapshot, course, filters))
    .map((course) => {
      const student = liveStudent(snapshot, course.studentId);
      const facts = presentCourse(snapshot, course);
      return [
        student?.studentCode ?? "",
        student ? displayName(student.nickname, student.firstName) : "Student",
        subjectName(snapshot, course.subjectId),
        String(course.courseNumber),
        lifecycleLabel(course.lifecycleStatus),
        course.firstLearningDate ? formatDate(course.firstLearningDate) : "Not started",
        course.expiryDate ? formatDate(course.expiryDate) : "Not set",
        formatHours(facts.completedMainMinutes),
        formatHours(facts.remainingMainMinutes),
        formatHours(facts.additionalMinutes),
        formatHours(facts.onlineMinutes),
        formatHours(facts.onSiteMinutes),
        facts.paymentLabel,
      ];
    })
    .sort((left, right) => left[0].localeCompare(right[0]) || left[2].localeCompare(right[2]) || left[3].localeCompare(right[3]));
  return reportModel(
    snapshot,
    "Course summary",
    filters,
    ["Code", "Student", "Subject", "No.", "Status", "Start", "Expiry", "Completed", "Remaining", "Additional", "Online", "On-site", "Payment"],
    rows,
    "No courses match this selection.",
  );
}

export function buildAttendanceSummary(snapshot: DomainSnapshot, filters: ReportFilters): ReportDocumentModel {
  const grouped = new Map<string, { code: string; name: string; subject: string; status: string; count: number; minutes: number }>();
  for (const record of filteredRecords(snapshot, filters)) {
    const student = studentForRecord(snapshot, record);
    const status = snapshot.attendanceStatuses.find((row) => row.id === record.attendanceStatusId && row.deletedAt === null);
    if (!student || !status) continue;
    const key = `${student.id}:${record.subjectId}:${status.id}`;
    const row = grouped.get(key) ?? {
      code: student.studentCode,
      name: displayName(student.nickname, student.firstName),
      subject: subjectName(snapshot, record.subjectId),
      status: status.label,
      count: 0,
      minutes: 0,
    };
    row.count += 1;
    row.minutes += record.durationMinutes;
    grouped.set(key, row);
  }
  const rows = [...grouped.values()]
    .sort((left, right) => left.code.localeCompare(right.code) || left.subject.localeCompare(right.subject) || left.status.localeCompare(right.status))
    .map((row) => [row.code, row.name, row.subject, row.status, String(row.count), formatHours(row.minutes)]);
  return reportModel(snapshot, "Attendance summary", filters, ["Code", "Student", "Subject", "Status", "Count", "Hours"], rows, "No attendance rows match this selection.");
}

export function buildModeSummary(snapshot: DomainSnapshot, filters: ReportFilters): ReportDocumentModel {
  const grouped = new Map<string, { code: string; name: string; subject: string; online: number; onSite: number }>();
  for (const record of filteredRecords(snapshot, filters)) {
    const student = studentForRecord(snapshot, record);
    if (!student) continue;
    const key = `${student.id}:${record.subjectId}`;
    const row = grouped.get(key) ?? {
      code: student.studentCode,
      name: displayName(student.nickname, student.firstName),
      subject: subjectName(snapshot, record.subjectId),
      online: 0,
      onSite: 0,
    };
    if (record.learningMode === "online") row.online += record.durationMinutes;
    if (record.learningMode === "in_room") row.onSite += record.durationMinutes;
    grouped.set(key, row);
  }
  const rows = [...grouped.values()]
    .sort((left, right) => left.code.localeCompare(right.code) || left.subject.localeCompare(right.subject))
    .map((row) => [row.code, row.name, row.subject, formatHours(row.online), formatHours(row.onSite)]);
  return reportModel(snapshot, "Online and on-site summary", filters, ["Code", "Student", "Subject", "Online", "On-site"], rows, "No learning modes match this selection.");
}

export function buildOutstandingSummary(snapshot: DomainSnapshot, filters: ReportFilters): ReportDocumentModel {
  const rows: string[][] = [];
  for (const student of snapshot.students) {
    if (student.deletedAt !== null || !matchesStudent(filters, student.id)) continue;
    const courses = snapshot.studentCourses.filter((course) => course.deletedAt === null && course.studentId === student.id && matchesSubject(snapshot, filters, course.subjectId));
    const outstanding = courses.reduce((sum, course) => sum + (selectCourseMoney(snapshot, course.id)?.outstandingSatang ?? 0), 0);
    const prepaid = selectAvailablePrepaidSatang(snapshot, student.id);
    if (outstanding === 0 && prepaid === 0) continue;
    rows.push([student.studentCode, displayName(student.nickname, student.firstName), formatMoney(outstanding), formatMoney(prepaid)]);
  }
  rows.sort((left, right) => left[0].localeCompare(right[0]));
  const model = reportModel(snapshot, "Outstanding payment summary", filters, ["Code", "Student", "Outstanding", "Prepaid credit"], rows, "No outstanding balances or prepaid credit match this selection.");
  return { ...model, filterLine: `${model.filterLine} Outstanding balances are current.` };
}

export function filterLine(snapshot: DomainSnapshot, filters: ReportFilters): string {
  const student = filters.studentId === "all" ? "All students" : liveStudent(snapshot, filters.studentId)?.studentCode ?? "Student";
  const subject = filters.subjectId === "all" ? "All subjects" : subjectName(snapshot, filters.subjectId);
  const dates = !filters.from && !filters.to ? "All dates" : `${filters.from || "Start"} to ${filters.to || "End"}`;
  return `${student} · ${subject} · ${dates}`;
}

function reportModel(snapshot: DomainSnapshot, title: string, filters: ReportFilters, columns: string[], rows: string[][], empty: string): ReportDocumentModel {
  return {
    institutionName: institutionName(snapshot),
    logoDataUrl: logoSource(snapshot.systemConfiguration?.institution.logoDataUrl),
    title,
    filterLine: filterLine(snapshot, filters),
    columns,
    rows,
    empty,
  };
}

function courseBlock(snapshot: DomainSnapshot, course: StudentCourse): LearningCourseBlock {
  const facts = presentCourse(snapshot, course);
  return {
    title: `${subjectName(snapshot, course.subjectId)} · Course ${course.courseNumber}`,
    lines: [
      `Start ${course.firstLearningDate ? formatDate(course.firstLearningDate) : "Not started"} · Expiry ${course.expiryDate ? formatDate(course.expiryDate) : "Not set"}`,
      `Progress ${formatHours(facts.completedMainMinutes)} of ${course.targetHours} h · ${lifecycleLabel(course.lifecycleStatus)}`,
      `Main hours completed ${formatHours(facts.completedMainMinutes)} · Remaining ${formatHours(facts.remainingMainMinutes)}`,
      `Additional learning ${formatHours(facts.additionalMinutes)}`,
      `Online ${formatHours(facts.onlineMinutes)} · On-site ${formatHours(facts.onSiteMinutes)}`,
    ],
  };
}

function recordsForStudent(snapshot: DomainSnapshot, studentId: string): LearningRecord[] {
  const membershipIds = new Set(snapshot.classStudents.filter((row) => row.deletedAt === null && row.studentId === studentId).map((row) => row.id));
  return snapshot.learningRecords.filter((record) => record.deletedAt === null && membershipIds.has(record.classStudentId));
}

function filteredRecords(snapshot: DomainSnapshot, filters: ReportFilters): LearningRecord[] {
  return snapshot.learningRecords.filter((record) => {
    if (record.deletedAt !== null) return false;
    const student = studentForRecord(snapshot, record);
    const placed = recordPlacement(snapshot, record);
    if (!student || !placed) return false;
    if (!matchesStudent(filters, student.id)) return false;
    if (!matchesSubject(snapshot, filters, record.subjectId)) return false;
    return inDateRange(placed.date, filters.from, filters.to);
  });
}

function recordPlacement(snapshot: DomainSnapshot, record: LearningRecord): { date: string; course: string } | null {
  const membership = snapshot.classStudents.find((row) => row.id === record.classStudentId && row.deletedAt === null);
  const session = snapshot.classSessions.find((row) => row.id === membership?.classSessionId && row.deletedAt === null);
  if (!session) return null;
  const allocation = snapshot.courseHourAllocations.find((row) => row.deletedAt === null && row.learningRecordId === record.id);
  const course = snapshot.studentCourses.find((row) => row.id === (record.linkedCourseId || allocation?.studentCourseId) && row.deletedAt === null);
  return { date: session.date, course: course ? `Course ${course.courseNumber}` : "Not linked" };
}

function makeupDetail(snapshot: DomainSnapshot, studentId: string, record: LearningRecord): string {
  if (!record.coversAbsenceId) return "";
  const absence = snapshot.learningRecords.find((row) => row.id === record.coversAbsenceId && row.deletedAt === null);
  const owner = absence ? studentForRecord(snapshot, absence)?.id : undefined;
  const placed = absence ? recordPlacement(snapshot, absence) : null;
  if (!absence || owner !== studentId || !placed) return "";
  const own = recordPlacement(snapshot, record);
  return `Make-up on ${own ? formatDate(own.date) : "the class date"} covers the absence on ${formatDate(placed.date)}.`;
}

function parentStatus(snapshot: DomainSnapshot, statusId: string): { code: string; label: string } | null {
  const status = snapshot.attendanceStatuses.find((row) => row.id === statusId && row.deletedAt === null);
  if (!status) return null;
  const label = PARENT_STATUS_LABELS[status.code];
  return label ? { code: status.code, label } : null;
}

function courseOverlaps(snapshot: DomainSnapshot, course: StudentCourse, filters: ReportFilters): boolean {
  if (!filters.from && !filters.to) return true;
  if (course.firstLearningDate && inDateRange(course.firstLearningDate, filters.from, filters.to)) return true;
  return recordsForStudent(snapshot, course.studentId).some((record) => {
    if (record.subjectId !== course.subjectId && snapshot.subjects.find((subject) => subject.id === record.subjectId)?.name !== subjectName(snapshot, course.subjectId)) return false;
    const placed = recordPlacement(snapshot, record);
    return placed ? inDateRange(placed.date, filters.from, filters.to) : false;
  });
}

function matchesSubject(snapshot: DomainSnapshot, filters: ReportFilters, subjectId: string): boolean {
  if (filters.subjectId === "all") return true;
  if (subjectId === filters.subjectId) return true;
  const selected = subjectName(snapshot, filters.subjectId);
  return subjectName(snapshot, subjectId) === selected;
}

function studentForRecord(snapshot: DomainSnapshot, record: LearningRecord): Student | undefined {
  const membership = snapshot.classStudents.find((row) => row.id === record.classStudentId && row.deletedAt === null);
  return membership ? liveStudent(snapshot, membership.studentId) : undefined;
}

function liveStudent(snapshot: DomainSnapshot, studentId: string): Student | undefined {
  return snapshot.students.find((student) => student.id === studentId && student.deletedAt === null);
}

function matchesStudent(filters: ReportFilters, studentId: string): boolean {
  return filters.studentId === "all" || filters.studentId === studentId;
}

function passes(filter: string | undefined, value: string | readonly string[]): boolean {
  if (!filter || filter === "all") return true;
  return Array.isArray(value) ? value.includes(filter) : value === filter;
}

function subjectName(snapshot: DomainSnapshot, subjectId: string): string {
  return snapshot.subjects.find((subject) => subject.id === subjectId)?.name ?? "Subject";
}

function teacherNames(snapshot: DomainSnapshot, staffIds: readonly string[]): string {
  const names = staffIds.map((id) => snapshot.staffUsers.find((staff) => staff.id === id)?.name ?? "Teacher");
  return names.join(", ") || "Teacher";
}

function institutionName(snapshot: DomainSnapshot): string {
  return snapshot.systemConfiguration?.institution.name ?? "";
}

function methodLabel(method: string | null | undefined): string {
  if (method === "cash") return "Cash";
  if (method === "transfer") return "Bank transfer";
  if (method === "other") return "Other";
  return "Not specified";
}

function lifecycleLabel(status: StudentCourse["lifecycleStatus"]): string {
  if (status === "in_progress") return "In progress";
  if (status === "planned") return "Planned";
  if (status === "completed") return "Completed";
  if (status === "expired") return "Expired";
  return "Closed";
}

function shiftWeek(weekStart: string): string {
  const [year, month, day] = weekStart.split("-").map(Number);
  const date = new Date(year, (month || 1) - 1, day || 1);
  date.setDate(date.getDate() + 6);
  const nextMonth = String(date.getMonth() + 1).padStart(2, "0");
  const nextDay = String(date.getDate()).padStart(2, "0");
  return `${date.getFullYear()}-${nextMonth}-${nextDay}`;
}

function readSnapshotLines(value: string | undefined): { description: string; amountSatang: number }[] {
  if (!value) return [];
  try {
    const parsed: unknown = JSON.parse(value);
    if (!Array.isArray(parsed)) return [];
    return parsed.flatMap((line) => {
      if (!line || typeof line !== "object") return [];
      const row = line as { description?: unknown; amountSatang?: unknown };
      if (typeof row.description !== "string" || typeof row.amountSatang !== "number") return [];
      return [{ description: row.description, amountSatang: row.amountSatang }];
    });
  } catch {
    return [];
  }
}
