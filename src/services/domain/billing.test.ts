import assert from "node:assert/strict";
import test from "node:test";
import type { DomainSnapshot, RecordedSessionPrice } from "../../types/domain";
import { newAudit } from "./audit";
import {
  cancelReceipt,
  createInvoice,
  issueReceipt,
  parseBahtToSatang,
  percentOfSatang,
  previewInvoice,
  recordPayment,
  replaceReceipt,
  satangForMinutes,
  selectCourseMoney,
} from "./billing";
import { buildSnapshot } from "./snapshot";

const audit = newAudit("admin-1", "2026-11-01T00:00:00.000Z");

test("currency helpers use whole satang", () => {
  assert.equal(satangForMinutes(50000, 60), 50000);
  assert.equal(satangForMinutes(50000, 30), 25000);
  assert.equal(satangForMinutes(1, 30), 1);
  assert.equal(percentOfSatang(10001, 50), 5001);
  assert.equal(parseBahtToSatang("10.5", "Amount"), 1050);
  assert.throws(() => parseBahtToSatang("10.555", "Amount"), /two decimal places/);
});

test("recorded prices stay in place when a newer price list exists", () => {
  const snapshot = withEnglishPrice(buildSnapshot(null), 40000);
  const newer: DomainSnapshot = {
    ...snapshot,
    pricingVersions: [
      ...snapshot.pricingVersions,
      {
        ...snapshot.pricingVersions[0],
        id: "PRICE-LATER",
        effectiveFrom: "2026-12-01",
        lines: snapshot.pricingVersions[0].lines.map((line) => ({ ...line, group1PricePerHourSatang: 99900 })),
      },
    ],
  };
  const money = selectCourseMoney(newer, "SC-STU0002-ENG-1");
  assert.ok(money);
  assert.equal(money.tuitionSatang, 40000);
  assert.equal(money.course.lifecycleStatus === "paid" as string, false);
  assert.equal(money.paymentStatus, "no_invoice");
});

test("group 2 is separate and group 3 is free", () => {
  const snapshot = withEnglishPrice(buildSnapshot(null), 50000);
  const priced = selectCourseMoney(snapshot, "SC-STU0002-ENG-1");
  assert.equal(priced?.tuitionSatang, 50000);
  const additional = changeEnglish(snapshot, "ATT-COLLAB", "additional");
  assert.equal(selectCourseMoney(additional, "SC-STU0002-ENG-1")?.additionalSatang, 50000);
  assert.equal(selectCourseMoney(additional, "SC-STU0002-ENG-1")?.tuitionSatang, 0);
  const absent = changeEnglish(snapshot, "ATT-ABSENT", "main");
  assert.equal(selectCourseMoney(absent, "SC-STU0002-ENG-1")?.tuitionSatang, 0);
});

test("an invoice, partial payments, and a shared receipt stay independent of course status", () => {
  let snapshot = withEnglishPrice(buildSnapshot(null), 50000);
  snapshot = createInvoice(snapshot, "admin-1", {
    studentId: studentId(snapshot, "P5468002"),
    courseIds: ["SC-STU0002-ENG-1"],
    discountId: null,
    notes: "",
    issuedOn: "2026-11-30",
  });
  const invoice = snapshot.invoices.find((row) => row.documentNumber === "INV-2026-0002");
  assert.ok(invoice);
  assert.equal(selectCourseMoney(snapshot, "SC-STU0002-ENG-1")?.paymentStatus, "unpaid");
  snapshot = recordPayment(snapshot, "admin-1", paymentInput(studentId(snapshot, "P5468002"), 20000, "auto"));
  assert.equal(selectCourseMoney(snapshot, "SC-STU0002-ENG-1")?.paymentStatus, "partial");
  snapshot = recordPayment(snapshot, "admin-1", paymentInput(studentId(snapshot, "P5468002"), 30000, "auto"));
  const paid = selectCourseMoney(snapshot, "SC-STU0002-ENG-1");
  assert.equal(paid?.paymentStatus, "paid");
  assert.notEqual(paid?.course.lifecycleStatus, "paid");
  const payment = snapshot.payments.find((row) => row.amountSatang === 20000);
  assert.ok(payment);
  snapshot = issueReceipt(snapshot, "staff-receipt", payment.id);
  const receipt = snapshot.receipts.find((row) => row.paymentId === payment.id && !row.cancelledAt);
  assert.equal(receipt?.receiptCode, "REC-2026-0001");
  assert.throws(() => issueReceipt(snapshot, "admin-1", payment.id), /already has an issued receipt/);
});

test("auto allocation fills the oldest charge and keeps the excess as credit", () => {
  const snapshot = recordPayment(buildSnapshot(null), "admin-1", paymentInput(studentId(buildSnapshot(null), "P5468001"), 2_000_000, "auto"));
  const nong = studentId(snapshot, "P5468001");
  const math1 = selectCourseMoney(snapshot, "SC-STU0001-MATH-1");
  const math2 = selectCourseMoney(snapshot, "SC-STU0001-MATH-2");
  assert.equal(math1?.paymentStatus, "paid");
  assert.equal(math2?.paymentStatus, "paid");
  const received = snapshot.payments.filter((row) => row.studentId === nong && row.funding !== "prepaid_credit");
  const excess = received.reduce((sum, row) => {
    const allocated = snapshot.paymentAllocations.filter((item) => item.paymentId === row.id).reduce((total, item) => total + item.amountSatang, 0);
    return sum + row.amountSatang - allocated;
  }, 0);
  assert.ok(excess > 0);
  assert.throws(() => recordPayment(snapshot, "admin-1", { ...paymentInput(nong, 0, "manual"), creditSatang: excess + 1, allocations: [] }), /not available/);
});

test("manual allocation rejects over-allocation and duplicate courses", () => {
  const nong = studentId(buildSnapshot(null), "P5468001");
  assert.throws(
    () => recordPayment(buildSnapshot(null), "admin-1", {
      ...paymentInput(nong, 100, "manual"),
      allocations: [{ studentCourseId: "SC-STU0001-MATH-1", amountSatang: 9_000_000 }],
    }),
    /larger than the outstanding/,
  );
  assert.throws(
    () => recordPayment(buildSnapshot(null), "admin-1", {
      ...paymentInput(nong, 100, "manual"),
      allocations: [
        { studentCourseId: "SC-STU0001-MATH-1", amountSatang: 50 },
        { studentCourseId: "SC-STU0001-MATH-1", amountSatang: 50 },
      ],
    }),
    /only once/,
  );
});

test("one payment can cover two courses and one receipt keeps both allocations", () => {
  let snapshot = buildSnapshot(null);
  const nong = studentId(snapshot, "P5468001");
  snapshot = recordPayment(snapshot, "admin-1", {
    ...paymentInput(nong, 100000, "manual"),
    allocations: [
      { studentCourseId: "SC-STU0001-MATH-1", amountSatang: 60000 },
      { studentCourseId: "SC-STU0001-MATH-2", amountSatang: 40000 },
    ],
  });
  const payment = snapshot.payments.find((row) => row.amountSatang === 100000 && row.id !== "PAY-DEMO-1");
  assert.ok(payment);
  snapshot = issueReceipt(snapshot, "admin-1", payment.id);
  const receipt = snapshot.receipts.find((row) => row.paymentId === payment.id);
  assert.match(receipt?.summarySnapshot ?? "", /course 1/);
  assert.match(receipt?.summarySnapshot ?? "", /course 2/);
  assert.equal(snapshot.payments.filter((row) => row.id === payment.id).length, 1);
});

test("cancelling a receipt keeps the payment and the number is not reused", () => {
  let snapshot = buildSnapshot(null);
  const payment = snapshot.payments.find((row) => row.id === "PAY-DEMO-1");
  assert.ok(payment);
  const before = snapshot.payments.length;
  snapshot = cancelReceipt(snapshot, "admin-1", "RCPT-DEMO-1", "Wrong recipient name");
  snapshot = replaceReceipt(snapshot, "admin-1", "RCPT-DEMO-1", "Wrong recipient name");
  const original = snapshot.receipts.find((row) => row.id === "RCPT-DEMO-1");
  const replacement = snapshot.receipts.find((row) => row.replacesReceiptId === "RCPT-DEMO-1");
  assert.ok(original?.cancelledAt);
  assert.equal(original?.cancellationReason, "Wrong recipient name");
  assert.equal(replacement?.receiptCode, "REC-2026-0001");
  assert.equal(replacement?.paymentId, payment.id);
  assert.equal(original?.replacedByReceiptId, replacement?.id);
  assert.equal(snapshot.payments.length, before);
  assert.equal(snapshot.payments.find((row) => row.id === payment.id)?.amountSatang, payment.amountSatang);
  const nong = studentId(snapshot, "P5468001");
  snapshot = recordPayment(snapshot, "admin-1", paymentInput(nong, 100, "auto"));
  const extra = snapshot.payments.find((row) => row.amountSatang === 100);
  assert.ok(extra);
  snapshot = issueReceipt(snapshot, "admin-1", extra.id);
  assert.equal(snapshot.receipts.filter((row) => row.receiptCode === "RCPT-2026-0001").length, 1);
  assert.equal(snapshot.receipts.filter((row) => row.receiptCode === "REC-2026-0001").length, 1);
  assert.ok(snapshot.receipts.some((row) => row.receiptCode === "REC-2026-0002"));
});

test("permissions stay separate", () => {
  const snapshot = buildSnapshot(null);
  const nong = studentId(snapshot, "P5468001");
  assert.throws(() => createInvoice(snapshot, "staff-1", { studentId: nong, courseIds: ["SC-STU0001-MATH-1"], discountId: null, notes: "", issuedOn: "2026-11-30" }), /admin/);
  assert.throws(() => recordPayment(snapshot, "staff-1", paymentInput(nong, 100, "auto")), /permission/);
  assert.throws(() => issueReceipt(snapshot, "staff-1", "PAY-DEMO-1"), /permission/);
  const paid = recordPayment(snapshot, "admin-1", paymentInput(nong, 100, "auto"));
  const payment = paid.payments.find((row) => row.amountSatang === 100);
  assert.ok(payment);
  const issued = issueReceipt(paid, "staff-receipt", payment.id);
  assert.ok(issued.receipts.some((row) => row.paymentId === payment.id && row.receiptCode === "REC-2026-0001"));
  assert.throws(() => cancelReceipt(issued, "staff-receipt", issued.receipts.find((row) => row.receiptCode === "REC-2026-0001")?.id ?? "", "No"), /permission/);
});

test("a custom hourly discount does not rewrite a recorded price", () => {
  let snapshot = withEnglishPrice(buildSnapshot(null), 50000);
  snapshot = {
    ...snapshot,
    discounts: [
      ...snapshot.discounts,
      {
        id: "DISC-CUSTOM",
        name: "Custom hour",
        kind: "custom_hourly_rate",
        amountSatang: null,
        percent: null,
        customHourlyRateSatang: 100,
        studentId: null,
        studentCourseId: null,
        ...audit,
      },
    ],
  };
  const preview = previewInvoice(snapshot, studentId(snapshot, "P5468002"), ["SC-STU0002-ENG-1"], "DISC-CUSTOM");
  assert.equal(preview.discountSatang, 0);
  assert.equal(preview.tuitionSatang, 50000);
  assert.match(preview.notes.join(" "), /does not replace prices already recorded/);
});

function paymentInput(studentIdValue: string, amountSatang: number, mode: "auto" | "manual") {
  return {
    studentId: studentIdValue,
    amountSatang,
    paidOn: "2026-11-30",
    method: "cash",
    reference: "SLIP-1",
    notes: "Received at the desk",
    mode,
    creditSatang: 0,
    allocations: [],
  };
}

function studentId(snapshot: DomainSnapshot, code: string): string {
  const student = snapshot.students.find((row) => row.studentCode === code);
  if (!student) throw new Error(code);
  return student.id;
}

function withEnglishPrice(snapshot: DomainSnapshot, pricePerHourSatang: number): DomainSnapshot {
  const price: RecordedSessionPrice = {
    id: "PRICE-ENG-TEST",
    learningRecordId: "LR-DEMO-3",
    pricingVersionId: snapshot.pricingVersions[0]?.id ?? "PRICE-SAMPLE-2026",
    pricePerHourSatang,
    classType: "private",
    teacherType: "thai",
    rateGroup: 1,
    registeredStudentCount: null,
    ...audit,
  };
  return {
    ...snapshot,
    learningRecords: snapshot.learningRecords.map((record) =>
      record.id === "LR-DEMO-3" ? { ...record, attendanceStatusId: "ATT-CONFIRMED" } : record,
    ),
    recordedSessionPrices: [...snapshot.recordedSessionPrices, price],
  };
}

function changeEnglish(snapshot: DomainSnapshot, statusId: string, hourKind: "main" | "additional"): DomainSnapshot {
  return {
    ...snapshot,
    learningRecords: snapshot.learningRecords.map((record) =>
      record.id === "LR-DEMO-3" ? { ...record, attendanceStatusId: statusId } : record,
    ),
    recordedSessionPrices: snapshot.recordedSessionPrices.map((price) =>
      price.learningRecordId === "LR-DEMO-3" ? { ...price, rateGroup: statusId === "ATT-ABSENT" ? 3 : statusId === "ATT-COLLAB" ? 2 : 1 } : price,
    ),
    courseHourAllocations: snapshot.courseHourAllocations.map((allocation) =>
      allocation.learningRecordId === "LR-DEMO-3" ? { ...allocation, hourKind } : allocation,
    ),
  };
}
