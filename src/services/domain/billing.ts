import type { Student } from "../../types";
import type {
  Discount,
  DomainSnapshot,
  Invoice,
  InvoiceChargeKind,
  InvoiceItem,
  Payment,
  PaymentAllocation,
  PaymentFunding,
  Receipt,
  StudentCourse,
} from "../../types/domain";
import { displayName } from "../../utils/format";
import { formatDocumentNumber } from "./adminCatalog";
import { assertAdmin, assertCan } from "./access";
import { newAudit, touchAudit } from "./audit";

export const PAYMENT_METHODS = [
  { value: "", label: "Not specified" },
  { value: "cash", label: "Cash" },
  { value: "transfer", label: "Bank transfer" },
  { value: "other", label: "Other" },
] as const;

export interface CourseMoney {
  course: StudentCourse;
  subjectName: string;
  tuitionSatang: number;
  additionalSatang: number;
  expirySatang: number;
  unpricedMainMinutes: number;
  unpricedAdditionalMinutes: number;
  invoicedSatang: number;
  allocatedSatang: number;
  outstandingSatang: number;
  unbilledSatang: number;
  paymentStatus: "no_invoice" | "unpaid" | "partial" | "paid";
  futureOverrideNote: string | null;
}

export interface InvoicePreviewLine {
  studentCourseId: string;
  chargeKind: InvoiceChargeKind;
  description: string;
  amountSatang: number;
}

export interface InvoicePreview {
  lines: InvoicePreviewLine[];
  tuitionSatang: number;
  additionalSatang: number;
  expirySatang: number;
  discountSatang: number;
  totalSatang: number;
  priorAllocatedSatang: number;
  outstandingSatang: number;
  notes: string[];
}

export interface ManualAllocationInput {
  studentCourseId: string;
  amountSatang: number;
}

export interface RecordPaymentInput {
  studentId: string;
  amountSatang: number;
  paidOn: string;
  method: string | null;
  reference: string;
  notes: string;
  mode: "auto" | "manual";
  creditSatang: number;
  allocations: ManualAllocationInput[];
}

interface StoredReceiptLine {
  studentCourseId: string;
  description: string;
  amountSatang: number;
}

export function satangForMinutes(pricePerHourSatang: number, minutes: number): number {
  if (!Number.isInteger(pricePerHourSatang) || !Number.isInteger(minutes) || minutes < 0 || pricePerHourSatang < 0) {
    throw new Error("Hourly prices and minutes must be whole numbers.");
  }
  const product = pricePerHourSatang * minutes;
  const base = Math.trunc(product / 60);
  return base + (product % 60 >= 30 ? 1 : 0);
}

export function percentOfSatang(amountSatang: number, percent: number): number {
  if (!Number.isInteger(amountSatang) || amountSatang < 0 || !Number.isInteger(percent) || percent < 0 || percent > 100) {
    throw new Error("A percentage discount needs a whole percent from 0 to 100.");
  }
  const product = amountSatang * percent;
  const base = Math.trunc(product / 100);
  return base + (product % 100 >= 50 ? 1 : 0);
}

export function selectCourseMoney(snapshot: DomainSnapshot, courseId: string): CourseMoney | null {
  const course = snapshot.studentCourses.find((row) => row.id === courseId && row.deletedAt === null);
  if (!course) return null;
  return courseMoney(snapshot, course);
}

export function selectStudentCoursesMoney(snapshot: DomainSnapshot, studentId: string): CourseMoney[] {
  return snapshot.studentCourses
    .filter((course) => course.deletedAt === null && course.studentId === studentId)
    .map((course) => courseMoney(snapshot, course))
    .sort((left, right) => left.subjectName.localeCompare(right.subjectName) || left.course.courseNumber - right.course.courseNumber);
}

export function selectInvoiceOutstandingSatang(snapshot: DomainSnapshot, studentId: string): number {
  return selectStudentCoursesMoney(snapshot, studentId).reduce((sum, course) => sum + course.outstandingSatang, 0);
}

/** Spendable credit. An unknown opening balance is not treated as zero credit that can be spent. */
export function selectAvailablePrepaidSatang(snapshot: DomainSnapshot, studentId: string): number {
  const opening = openingPrepaid(snapshot, studentId);
  return (opening ?? 0) + receivedExcess(snapshot, studentId) - creditDrawn(snapshot, studentId);
}

export function selectBillingOverview(snapshot: DomainSnapshot): {
  outstandingSatang: number;
  prepaidSatang: number;
  invoiceCount: number;
  paymentCount: number;
  activeReceiptCount: number;
  discrepancyCount: number;
} {
  const students = snapshot.students.filter((student) => student.deletedAt === null);
  return {
    outstandingSatang: students.reduce((sum, student) => sum + selectInvoiceOutstandingSatang(snapshot, student.id), 0),
    prepaidSatang: students.reduce((sum, student) => sum + selectAvailablePrepaidSatang(snapshot, student.id), 0),
    invoiceCount: snapshot.invoices.filter((invoice) => invoice.deletedAt === null).length,
    paymentCount: snapshot.payments.filter((payment) => payment.deletedAt === null && paymentFunding(payment) === "received").length,
    activeReceiptCount: snapshot.receipts.filter((receipt) => receipt.deletedAt === null && !isCancelled(receipt)).length,
    discrepancyCount: snapshot.receipts.filter((receipt) => receipt.deletedAt === null && receiptDiscrepancy(snapshot, receipt)).length,
  };
}

export function previewInvoice(
  snapshot: DomainSnapshot,
  studentId: string,
  courseIds: string[],
  discountId: string | null,
): InvoicePreview {
  const student = requireStudent(snapshot, studentId);
  const selected = uniqueIds(courseIds).map((courseId) => {
    const money = selectCourseMoney(snapshot, courseId);
    if (!money || money.course.studentId !== student.id) throw new Error("Select a course for this student.");
    return money;
  });
  const notes: string[] = [];
  const lines: InvoicePreviewLine[] = [];
  for (const money of selected) {
    const room = billableRoom(money);
    if (room.total <= 0) {
      notes.push(`${money.subjectName} course ${money.course.courseNumber} has no unbilled charge.`);
      continue;
    }
    pushCharge(lines, money, "tuition", room.tuition, "Tuition");
    pushCharge(lines, money, "additional", room.additional, "Additional fees");
    pushCharge(lines, money, "expiry", room.expiry, "Recorded final charge");
    if (money.unpricedMainMinutes > 0 || money.unpricedAdditionalMinutes > 0) {
      notes.push(`${money.subjectName} course ${money.course.courseNumber} has hours with no recorded price. Those hours were not priced.`);
    }
    if (money.futureOverrideNote) notes.push(money.futureOverrideNote);
  }
  const subtotal = lines.reduce((sum, line) => sum + line.amountSatang, 0);
  const discount = discountId ? requireDiscount(snapshot, discountId, student.id, selected.map((row) => row.course.id)) : null;
  const discountSatang = discountAmount(discount, subtotal, notes);
  const discounted = applyDiscount(lines, discount, discountSatang);
  const priorAllocatedSatang = selected.reduce((sum, money) => sum + money.allocatedSatang, 0);
  const outstandingSatang = selected.reduce((sum, money) => sum + money.outstandingSatang, 0);
  return {
    lines: discounted,
    tuitionSatang: sumKind(discounted, "tuition"),
    additionalSatang: sumKind(discounted, "additional"),
    expirySatang: sumKind(discounted, "expiry"),
    discountSatang,
    totalSatang: discounted.reduce((sum, line) => sum + line.amountSatang, 0),
    priorAllocatedSatang,
    outstandingSatang,
    notes,
  };
}

export function createInvoice(
  snapshot: DomainSnapshot,
  actorId: string,
  input: { studentId: string; courseIds: string[]; discountId: string | null; notes: string; issuedOn: string },
): DomainSnapshot {
  assertAdmin(snapshot, actorId);
  const issuedOn = requireDate(input.issuedOn);
  const preview = previewInvoice(snapshot, input.studentId, input.courseIds, input.discountId);
  const positive = preview.lines.filter((line) => line.amountSatang > 0);
  if (positive.length === 0) throw new Error("There is no unbilled charge to invoice.");
  const numbered = takeDocumentNumber(snapshot, "invoice");
  const student = requireStudent(snapshot, input.studentId);
  const invoiceId = crypto.randomUUID();
  const audit = newAudit(actorId);
  const institution = snapshot.systemConfiguration?.institution;
  const invoice: Invoice = {
    id: invoiceId,
    studentId: student.id,
    issuedAt: `${issuedOn}T00:00:00.000Z`,
    documentNumber: numbered.code,
    studentNameSnapshot: recipientName(student),
    institutionNameSnapshot: institution?.name ?? "",
    issuerNameSnapshot: institution?.issuerName ?? "",
    discountId: input.discountId,
    discountSatang: preview.discountSatang,
    notes: input.notes.trim(),
    ...audit,
  };
  const items: InvoiceItem[] = preview.lines.map((line) => ({
    id: crypto.randomUUID(),
    invoiceId,
    studentCourseId: line.studentCourseId,
    description: line.description,
    amountSatang: line.amountSatang,
    chargeKind: line.chargeKind,
    ...audit,
  }));
  return { ...numbered.snapshot, invoices: [...snapshot.invoices, invoice], invoiceItems: [...snapshot.invoiceItems, ...items] };
}

export function recordPayment(snapshot: DomainSnapshot, actorId: string, input: RecordPaymentInput): DomainSnapshot {
  assertCan(snapshot, actorId, "payments.record");
  const student = requireStudent(snapshot, input.studentId);
  const paidOn = requireDate(input.paidOn);
  const amountSatang = requireSatang(input.amountSatang, "The amount received");
  const creditSatang = requireSatang(input.creditSatang, "The prepaid credit");
  if (amountSatang === 0 && creditSatang === 0) throw new Error("Enter the amount received or prepaid credit to allocate.");
  if (creditSatang > selectAvailablePrepaidSatang(snapshot, student.id)) {
    throw new Error("That prepaid credit is not available.");
  }
  const charges = outstandingCharges(snapshot, student.id);
  const requested = input.mode === "auto" ? autoAllocations(charges, amountSatang) : manualAllocations(charges, input.allocations);
  const allocatedTotal = requested.reduce((sum, row) => sum + row.amountSatang, 0);
  if (creditSatang > allocatedTotal) throw new Error("Prepaid credit has to be allocated to a course.");
  if (allocatedTotal > amountSatang + creditSatang) throw new Error("The allocation is larger than the amount received and the prepaid credit.");
  const creditLeft = creditSatang;
  const creditRows: ManualAllocationInput[] = [];
  const cashRows: ManualAllocationInput[] = [];
  let creditRemaining = creditLeft;
  for (const row of requested) {
    const fromCredit = Math.min(creditRemaining, row.amountSatang);
    const fromCash = row.amountSatang - fromCredit;
    creditRemaining -= fromCredit;
    if (fromCredit > 0) creditRows.push({ studentCourseId: row.studentCourseId, amountSatang: fromCredit });
    if (fromCash > 0) cashRows.push({ studentCourseId: row.studentCourseId, amountSatang: fromCash });
  }
  let next = snapshot;
  const paidAt = `${paidOn}T00:00:00.000Z`;
  if (amountSatang > 0) {
    next = appendPayment(next, actorId, student.id, amountSatang, paidAt, "received", input, cashRows);
  }
  if (creditSatang > 0) {
    next = appendPayment(next, actorId, student.id, creditSatang, paidAt, "prepaid_credit", input, creditRows);
  }
  return next;
}

export function issueReceipt(snapshot: DomainSnapshot, actorId: string, paymentId: string): DomainSnapshot {
  assertCan(snapshot, actorId, "receipts.issue");
  const payment = requireReceivedPayment(snapshot, paymentId);
  if (activeReceiptForPayment(snapshot, payment.id)) throw new Error("This payment already has an issued receipt.");
  return appendReceipt(snapshot, actorId, payment, null);
}

export function cancelReceipt(snapshot: DomainSnapshot, actorId: string, receiptId: string, reason: string): DomainSnapshot {
  assertCan(snapshot, actorId, "receipts.cancel");
  const receipt = requireReceipt(snapshot, receiptId);
  if (isCancelled(receipt)) throw new Error("This receipt is already cancelled.");
  const note = reason.trim();
  if (note.length < 2) throw new Error("Enter the reason for cancelling the receipt.");
  const at = new Date().toISOString();
  return {
    ...snapshot,
    receipts: snapshot.receipts.map((row) =>
      row.id === receipt.id
        ? { ...row, ...touchAudit(actorId, at), cancelledAt: at, cancelledBy: actorId, cancellationReason: note }
        : row,
    ),
  };
}

/** Cancels the issued receipt when needed, then issues a new number for the same payment. */
export function replaceReceipt(snapshot: DomainSnapshot, actorId: string, receiptId: string, reason: string): DomainSnapshot {
  assertCan(snapshot, actorId, "receipts.cancel");
  assertCan(snapshot, actorId, "receipts.issue");
  const receipt = requireReceipt(snapshot, receiptId);
  if (receipt.replacedByReceiptId) throw new Error("A replacement receipt already exists.");
  const payment = requireReceivedPayment(snapshot, receipt.paymentId);
  const cancelled = isCancelled(receipt) ? snapshot : cancelReceipt(snapshot, actorId, receipt.id, reason);
  const replaced = appendReceipt(cancelled, actorId, payment, receipt.id);
  const created = replaced.receipts.find((row) => row.replacesReceiptId === receipt.id);
  if (!created) return replaced;
  return {
    ...replaced,
    receipts: replaced.receipts.map((row) => (row.id === receipt.id ? { ...row, replacedByReceiptId: created.id } : row)),
  };
}

export function receiptDiscrepancy(snapshot: DomainSnapshot, receipt: Receipt): string | null {
  const lines = readReceiptLines(receipt);
  const courseIds = new Set(lines.map((line) => line.studentCourseId));
  const flag = (snapshot.financialImpactFlags ?? []).find((row) => courseIds.has(row.studentCourseId) && row.createdAt > receipt.issuedAt);
  if (flag) return flag.summary;
  const current = snapshot.paymentAllocations.filter((row) => row.deletedAt === null && row.paymentId === receipt.paymentId);
  const snapshotTotal = lines.reduce((sum, line) => sum + line.amountSatang, 0);
  const currentTotal = current.reduce((sum, row) => sum + row.amountSatang, 0);
  if (lines.length > 0 && snapshotTotal !== currentTotal) {
    return "The payment allocation changed after this receipt was issued. The receipt was not edited.";
  }
  return null;
}

export function receiptDocumentLines(snapshot: DomainSnapshot, receipt: Receipt): string[] {
  const payment = snapshot.payments.find((row) => row.id === receipt.paymentId);
  const lines = [
    receipt.receiptCode,
    receipt.institutionNameSnapshot || snapshot.systemConfiguration?.institution.name || "",
    `Issuer ${receipt.issuerNameSnapshot || snapshot.systemConfiguration?.institution.issuerName || ""}`,
    `Recipient ${receipt.studentNameSnapshot}`,
    `Amount received ${formatMoney(receipt.amountSatang)}`,
    `Issued ${receipt.issuedAt.slice(0, 10)}`,
    receipt.summarySnapshot,
  ];
  if (isCancelled(receipt)) lines.push(`Cancelled ${receipt.cancelledAt?.slice(0, 10) ?? ""} ${receipt.cancellationReason ?? ""}`);
  if (receipt.replacesReceiptId) {
    const original = snapshot.receipts.find((row) => row.id === receipt.replacesReceiptId);
    lines.push(`Replaces ${original?.receiptCode ?? receipt.replacesReceiptId}`);
  }
  if (payment?.reference) lines.push(`Reference ${payment.reference}`);
  return lines.filter((line) => line.trim().length > 0);
}

export function upgradeBilling(snapshot: DomainSnapshot): { snapshot: DomainSnapshot; changed: boolean } {
  let next = snapshot;
  let changed = false;
  for (const invoice of snapshot.invoices) {
    if (invoice.deletedAt !== null || invoice.documentNumber) continue;
    const numbered = takeDocumentNumber(next, "invoice");
    next = {
      ...numbered.snapshot,
      invoices: numbered.snapshot.invoices.map((row) => (row.id === invoice.id ? { ...row, documentNumber: numbered.code } : row)),
    };
    changed = true;
  }
  return { snapshot: next, changed };
}

function courseMoney(snapshot: DomainSnapshot, course: StudentCourse): CourseMoney {
  let tuitionSatang = 0;
  let additionalSatang = 0;
  let unpricedMainMinutes = 0;
  let unpricedAdditionalMinutes = 0;
  const allocations = snapshot.courseHourAllocations.filter((row) => row.deletedAt === null && row.studentCourseId === course.id);
  for (const allocation of allocations) {
    const record = snapshot.learningRecords.find((row) => row.id === allocation.learningRecordId && row.deletedAt === null);
    const status = snapshot.attendanceStatuses.find((row) => row.id === record?.attendanceStatusId);
    const group = status?.rateGroup ?? null;
    if (group === 3) continue;
    const price = (snapshot.recordedSessionPrices ?? []).find((row) => row.deletedAt === null && row.learningRecordId === allocation.learningRecordId);
    if (!price || group === null) {
      if (allocation.hourKind === "main") unpricedMainMinutes += allocation.minutes;
      else unpricedAdditionalMinutes += allocation.minutes;
      continue;
    }
    const satang = satangForMinutes(price.pricePerHourSatang, allocation.minutes);
    if (group === 1 && allocation.hourKind === "main") tuitionSatang += satang;
    else if (group === 2) additionalSatang += satang;
    else if (allocation.hourKind === "main") unpricedMainMinutes += allocation.minutes;
    else unpricedAdditionalMinutes += allocation.minutes;
  }
  const rate = snapshot.rateVersions.find((row) => row.id === course.rateVersionId && row.deletedAt === null);
  const openings = (snapshot.courseProgressOpenings ?? []).filter((row) => row.deletedAt === null && row.studentCourseId === course.id);
  for (const opening of openings) {
    if (rate && opening.completedMainMinutes > 0) tuitionSatang += satangForMinutes(rate.pricePerHourSatang, opening.completedMainMinutes);
    else unpricedMainMinutes += opening.completedMainMinutes;
    unpricedAdditionalMinutes += opening.completedAdditionalMinutes;
  }
  const expiryRow = (snapshot.courseExpiryResolutions ?? []).find((row) => row.deletedAt === null && row.studentCourseId === course.id);
  const expirySatang = expiryRow?.finalChargeSatang ?? 0;
  const items = snapshot.invoiceItems.filter((row) => row.deletedAt === null && row.studentCourseId === course.id);
  const invoicedSatang = items.reduce((sum, row) => sum + row.amountSatang, 0);
  const allocatedSatang = snapshot.paymentAllocations
    .filter((row) => row.deletedAt === null && row.studentCourseId === course.id)
    .reduce((sum, row) => sum + row.amountSatang, 0);
  const outstandingSatang = Math.max(0, invoicedSatang - allocatedSatang);
  const unbilledSatang = billableRoom({
    course,
    subjectName: "",
    tuitionSatang,
    additionalSatang,
    expirySatang,
    unpricedMainMinutes,
    unpricedAdditionalMinutes,
    invoicedSatang,
    allocatedSatang,
    outstandingSatang,
    unbilledSatang: 0,
    paymentStatus: "no_invoice",
    futureOverrideNote: null,
  }).total;
  const paymentStatus = invoicedSatang <= 0 ? "no_invoice" : allocatedSatang <= 0 ? "unpaid" : allocatedSatang >= invoicedSatang ? "paid" : "partial";
  const override = (snapshot.coursePricingOverrides ?? []).find((row) => row.deletedAt === null && row.studentCourseId === course.id);
  return {
    course,
    subjectName: snapshot.subjects.find((subject) => subject.id === course.subjectId)?.name ?? "Subject",
    tuitionSatang,
    additionalSatang,
    expirySatang,
    unpricedMainMinutes,
    unpricedAdditionalMinutes,
    invoicedSatang,
    allocatedSatang,
    outstandingSatang,
    unbilledSatang,
    paymentStatus,
    futureOverrideNote: override
      ? `${override.appliesFromDate}: an approved future session override is stored and does not change recorded prices.`
      : null,
  };
}

function billableRoom(money: CourseMoney): { tuition: number; additional: number; expiry: number; total: number } {
  const positiveBilled = Math.max(0, money.invoicedSatang);
  let room = Math.max(0, money.tuitionSatang + money.additionalSatang + money.expirySatang - positiveBilled);
  const tuition = Math.min(room, money.tuitionSatang);
  room -= tuition;
  const additional = Math.min(room, money.additionalSatang);
  room -= additional;
  const expiry = Math.min(room, money.expirySatang);
  return { tuition, additional, expiry, total: tuition + additional + expiry };
}

function pushCharge(lines: InvoicePreviewLine[], money: CourseMoney, kind: InvoiceChargeKind, amount: number, label: string): void {
  if (amount <= 0) return;
  lines.push({
    studentCourseId: money.course.id,
    chargeKind: kind,
    description: `${money.subjectName} course ${money.course.courseNumber}: ${label}`,
    amountSatang: amount,
  });
}

function outstandingCharges(snapshot: DomainSnapshot, studentId: string): { studentCourseId: string; outstandingSatang: number; issuedAt: string }[] {
  return selectStudentCoursesMoney(snapshot, studentId)
    .filter((course) => course.outstandingSatang > 0)
    .map((course) => ({
      studentCourseId: course.course.id,
      outstandingSatang: course.outstandingSatang,
      issuedAt: oldestInvoiceDate(snapshot, course.course.id),
    }))
    .sort((left, right) => left.issuedAt.localeCompare(right.issuedAt) || left.studentCourseId.localeCompare(right.studentCourseId));
}

function oldestInvoiceDate(snapshot: DomainSnapshot, courseId: string): string {
  const invoiceIds = new Set(
    snapshot.invoiceItems.filter((item) => item.deletedAt === null && item.studentCourseId === courseId).map((item) => item.invoiceId),
  );
  const dates = snapshot.invoices
    .filter((invoice) => invoice.deletedAt === null && invoiceIds.has(invoice.id))
    .map((invoice) => invoice.issuedAt)
    .sort();
  return dates[0] ?? "";
}

function autoAllocations(
  charges: { studentCourseId: string; outstandingSatang: number }[],
  amountSatang: number,
): ManualAllocationInput[] {
  const rows: ManualAllocationInput[] = [];
  let remaining = amountSatang;
  for (const charge of charges) {
    if (remaining <= 0) break;
    const amount = Math.min(remaining, charge.outstandingSatang);
    if (amount > 0) rows.push({ studentCourseId: charge.studentCourseId, amountSatang: amount });
    remaining -= amount;
  }
  return rows;
}

function manualAllocations(
  charges: { studentCourseId: string; outstandingSatang: number }[],
  allocations: ManualAllocationInput[],
): ManualAllocationInput[] {
  const seen = new Set<string>();
  const rows: ManualAllocationInput[] = [];
  for (const allocation of allocations) {
    const amount = requireSatang(allocation.amountSatang, "An allocation");
    if (amount === 0) continue;
    if (seen.has(allocation.studentCourseId)) throw new Error("A course can be allocated only once on this payment.");
    seen.add(allocation.studentCourseId);
    const charge = charges.find((row) => row.studentCourseId === allocation.studentCourseId);
    if (!charge) throw new Error("That course has no outstanding charge.");
    if (amount > charge.outstandingSatang) throw new Error("An allocation cannot be larger than the outstanding charge.");
    rows.push({ studentCourseId: allocation.studentCourseId, amountSatang: amount });
  }
  return rows;
}

function appendPayment(
  snapshot: DomainSnapshot,
  actorId: string,
  studentId: string,
  amountSatang: number,
  paidAt: string,
  funding: PaymentFunding,
  input: RecordPaymentInput,
  rows: ManualAllocationInput[],
): DomainSnapshot {
  const audit = newAudit(actorId);
  const payment: Payment = {
    id: crypto.randomUUID(),
    studentId,
    paidAt,
    amountSatang,
    discountId: null,
    funding,
    method: funding === "received" ? input.method || null : "prepaid_credit",
    reference: input.reference.trim(),
    notes: input.notes.trim(),
    ...audit,
  };
  const allocations: PaymentAllocation[] = rows.map((row) => ({
    id: crypto.randomUUID(),
    paymentId: payment.id,
    studentCourseId: row.studentCourseId,
    amountSatang: row.amountSatang,
    ...audit,
  }));
  return {
    ...snapshot,
    payments: [...snapshot.payments, payment],
    paymentAllocations: [...snapshot.paymentAllocations, ...allocations],
  };
}

function appendReceipt(snapshot: DomainSnapshot, actorId: string, payment: Payment, replacesReceiptId: string | null): DomainSnapshot {
  const numbered = takeDocumentNumber(snapshot, "receipt");
  const student = requireStudent(snapshot, payment.studentId);
  const institution = snapshot.systemConfiguration?.institution;
  const allocations = snapshot.paymentAllocations.filter((row) => row.deletedAt === null && row.paymentId === payment.id);
  const stored: StoredReceiptLine[] = allocations.map((allocation) => ({
    studentCourseId: allocation.studentCourseId,
    description: courseLabel(snapshot, allocation.studentCourseId),
    amountSatang: allocation.amountSatang,
  }));
  const summary = stored.map((line) => `${line.description}: ${formatMoney(line.amountSatang)}`).join("; ") || "No course allocation";
  const audit = newAudit(actorId);
  const receipt: Receipt = {
    id: crypto.randomUUID(),
    paymentId: payment.id,
    receiptCode: numbered.code,
    issuedAt: new Date().toISOString(),
    amountSatang: payment.amountSatang,
    studentNameSnapshot: recipientName(student),
    summarySnapshot: summary,
    cancelledAt: null,
    cancelledBy: null,
    cancellationReason: null,
    replacesReceiptId,
    replacedByReceiptId: null,
    institutionNameSnapshot: institution?.name ?? "",
    issuerNameSnapshot: institution?.issuerName ?? "",
    issuerTitleSnapshot: institution?.issuerTitle ?? "",
    allocationSnapshot: JSON.stringify(stored),
    ...audit,
  };
  return { ...numbered.snapshot, receipts: [...numbered.snapshot.receipts, receipt] };
}

function takeDocumentNumber(snapshot: DomainSnapshot, kind: "invoice" | "receipt"): { snapshot: DomainSnapshot; code: string } {
  const numbering = snapshot.systemConfiguration?.numbering;
  if (!numbering) throw new Error("Document numbering is not configured.");
  const prefix = kind === "invoice" ? numbering.invoicePrefix : numbering.receiptPrefix;
  const width = kind === "invoice" ? numbering.invoiceWidth : numbering.receiptWidth;
  let sequence = kind === "invoice" ? numbering.invoiceNext : numbering.receiptNext;
  const used = usedDocumentCodes(snapshot);
  let code = formatDocumentNumber(prefix, sequence, width);
  while (used.has(code)) {
    sequence += 1;
    code = formatDocumentNumber(prefix, sequence, width);
  }
  const nextNumbering = {
    ...numbering,
    invoiceNext: kind === "invoice" ? sequence + 1 : numbering.invoiceNext,
    receiptNext: kind === "receipt" ? sequence + 1 : numbering.receiptNext,
  };
  return {
    code,
    snapshot: {
      ...snapshot,
      systemConfiguration: { ...snapshot.systemConfiguration, numbering: nextNumbering },
    },
  };
}

function usedDocumentCodes(snapshot: DomainSnapshot): Set<string> {
  const codes = new Set<string>();
  for (const invoice of snapshot.invoices) if (invoice.documentNumber) codes.add(invoice.documentNumber);
  for (const receipt of snapshot.receipts) codes.add(receipt.receiptCode);
  return codes;
}

function discountAmount(discount: Discount | null, subtotal: number, notes: string[]): number {
  if (!discount || subtotal <= 0) return 0;
  if (discount.kind === "custom_hourly_rate") {
    notes.push("The custom hourly discount does not replace prices already recorded on learning records.");
    return 0;
  }
  if (discount.kind === "fixed_amount") return Math.min(subtotal, discount.amountSatang ?? 0);
  return percentOfSatang(subtotal, discount.percent ?? 0);
}

function applyDiscount(lines: InvoicePreviewLine[], discount: Discount | null, discountSatang: number): InvoicePreviewLine[] {
  if (!discount || discountSatang <= 0) return lines;
  const next = [...lines];
  let remaining = discountSatang;
  const courseIds = [...new Set(lines.map((line) => line.studentCourseId))];
  for (const courseId of courseIds) {
    if (remaining <= 0) break;
    const courseTotal = next.filter((line) => line.studentCourseId === courseId && line.amountSatang > 0).reduce((sum, line) => sum + line.amountSatang, 0);
    const amount = Math.min(remaining, courseTotal);
    if (amount <= 0) continue;
    next.push({
      studentCourseId: courseId,
      chargeKind: "discount",
      description: `Discount: ${discount.name}`,
      amountSatang: -amount,
    });
    remaining -= amount;
  }
  return next;
}

function requireDiscount(snapshot: DomainSnapshot, discountId: string, studentId: string, courseIds: string[]): Discount {
  const discount = snapshot.discounts.find((row) => row.id === discountId && row.deletedAt === null);
  if (!discount) throw new Error("That discount was not found.");
  if (discount.studentId && discount.studentId !== studentId) throw new Error("That discount belongs to another student.");
  if (discount.studentCourseId && !courseIds.includes(discount.studentCourseId)) {
    throw new Error("That discount applies to a course that is not on this invoice.");
  }
  return discount;
}

function requireStudent(snapshot: DomainSnapshot, studentId: string): Student {
  const student = snapshot.students.find((row) => row.id === studentId && row.deletedAt === null);
  if (!student) throw new Error("That student was not found.");
  return student;
}

function requireReceivedPayment(snapshot: DomainSnapshot, paymentId: string): Payment {
  const payment = snapshot.payments.find((row) => row.id === paymentId && row.deletedAt === null);
  if (!payment) throw new Error("That payment was not found.");
  if (paymentFunding(payment) !== "received") throw new Error("A receipt can be issued only for money received.");
  return payment;
}

function requireReceipt(snapshot: DomainSnapshot, receiptId: string): Receipt {
  const receipt = snapshot.receipts.find((row) => row.id === receiptId && row.deletedAt === null);
  if (!receipt) throw new Error("That receipt was not found.");
  return receipt;
}

function activeReceiptForPayment(snapshot: DomainSnapshot, paymentId: string): Receipt | undefined {
  return snapshot.receipts.find((row) => row.deletedAt === null && row.paymentId === paymentId && !isCancelled(row));
}

function isCancelled(receipt: Receipt): boolean {
  return Boolean(receipt.cancelledAt);
}

function paymentFunding(payment: Payment): PaymentFunding {
  return payment.funding ?? "received";
}

function openingPrepaid(snapshot: DomainSnapshot, studentId: string): number | null {
  const row = (snapshot.studentFinanceOpenings ?? []).find((item) => item.deletedAt === null && item.studentId === studentId);
  return row?.prepaidCreditSatang ?? null;
}

function receivedExcess(snapshot: DomainSnapshot, studentId: string): number {
  return snapshot.payments
    .filter((payment) => payment.deletedAt === null && payment.studentId === studentId && paymentFunding(payment) === "received")
    .reduce((sum, payment) => sum + payment.amountSatang - allocatedToPayment(snapshot, payment.id), 0);
}

function creditDrawn(snapshot: DomainSnapshot, studentId: string): number {
  return snapshot.payments
    .filter((payment) => payment.deletedAt === null && payment.studentId === studentId && paymentFunding(payment) === "prepaid_credit")
    .reduce((sum, payment) => sum + payment.amountSatang, 0);
}

function allocatedToPayment(snapshot: DomainSnapshot, paymentId: string): number {
  return snapshot.paymentAllocations
    .filter((row) => row.deletedAt === null && row.paymentId === paymentId)
    .reduce((sum, row) => sum + row.amountSatang, 0);
}

function readReceiptLines(receipt: Receipt): StoredReceiptLine[] {
  if (!receipt.allocationSnapshot) return [];
  try {
    const parsed: unknown = JSON.parse(receipt.allocationSnapshot);
    if (!Array.isArray(parsed)) return [];
    return parsed.flatMap((line) => {
      if (!line || typeof line !== "object") return [];
      const row = line as Partial<StoredReceiptLine>;
      if (typeof row.studentCourseId !== "string" || typeof row.description !== "string" || typeof row.amountSatang !== "number") return [];
      return [{ studentCourseId: row.studentCourseId, description: row.description, amountSatang: row.amountSatang }];
    });
  } catch {
    return [];
  }
}

function courseLabel(snapshot: DomainSnapshot, courseId: string): string {
  const course = snapshot.studentCourses.find((row) => row.id === courseId);
  const subject = snapshot.subjects.find((row) => row.id === course?.subjectId)?.name ?? "Course";
  return `${subject} course ${course?.courseNumber ?? ""}`.trim();
}

function recipientName(student: Student): string {
  const preferred = displayName(student.nickname, student.firstName);
  return student.lastName.trim() ? `${preferred} ${student.lastName.trim()}` : preferred;
}

function uniqueIds(ids: string[]): string[] {
  return [...new Set(ids.map((id) => id.trim()).filter(Boolean))];
}

function requireDate(value: string): string {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) throw new Error("Enter a valid date.");
  return value;
}

function requireSatang(value: number, label: string): number {
  if (!Number.isInteger(value) || value < 0) throw new Error(`${label} must be a whole number of satang, including zero.`);
  return value;
}

function sumKind(lines: InvoicePreviewLine[], kind: InvoiceChargeKind): number {
  return lines.filter((line) => line.chargeKind === kind).reduce((sum, line) => sum + line.amountSatang, 0);
}

export function parseBahtToSatang(value: string, label: string): number {
  const trimmed = value.trim();
  if (!/^\d+(\.\d{1,2})?$/.test(trimmed)) throw new Error(`${label} must be a baht amount with at most two decimal places.`);
  const [baht, fraction = ""] = trimmed.split(".");
  return Number(baht) * 100 + Number(fraction.padEnd(2, "0"));
}

export function formatMoney(satang: number): string {
  const sign = satang < 0 ? "-" : "";
  const absolute = Math.abs(satang);
  const baht = Math.trunc(absolute / 100);
  const fraction = String(absolute % 100).padStart(2, "0");
  return `${sign}${baht.toLocaleString("en-GB")}.${fraction} THB`;
}
