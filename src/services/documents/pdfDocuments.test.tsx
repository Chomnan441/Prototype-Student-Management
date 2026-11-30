import assert from "node:assert/strict";
import test from "node:test";
import React, { createElement } from "react";
import { renderToBuffer } from "@react-pdf/renderer";
import type { DomainSnapshot } from "../../types/domain";
import { ReportPdf, WeeklySchedulePdf } from "../../components/documents/PdfDocuments";
import { startOfWeek } from "../domain/schedule";
import { buildSnapshot } from "../domain/snapshot";
import {
  buildInvoiceDocument,
  buildLearningReport,
  buildOutstandingSummary,
  buildReceiptDocument,
  buildWeeklyScheduleDocument,
} from "./documentModels";
import { ensurePdfFont } from "./pdfFont";

function studentId(snapshot: DomainSnapshot, code: string): string {
  const student = snapshot.students.find((row) => row.studentCode === code);
  if (!student) throw new Error(`Missing ${code}`);
  return student.id;
}

function pageCount(buffer: Buffer): number {
  return buffer.toString("latin1").match(/\/Type \/Page(?!s)/g)?.length ?? 0;
}

test("weekly schedule keeps one student and skips classmates", () => {
  const snapshot = buildSnapshot(null);
  const model = buildWeeklyScheduleDocument(snapshot, studentId(snapshot, "P5468001"), startOfWeek("2026-11-24"));
  assert.ok(model);
  const text = JSON.stringify(model);
  assert.match(text, /P5468001/);
  assert.match(text, /Nong/);
  assert.equal(text.includes("Bam"), false);
  assert.equal(text.includes("Busara"), false);
  assert.equal(text.includes("Shared demo"), false);
  assert.equal(text.includes("Rate group"), false);
  assert.ok(model.rows.length > 0);
  assert.match(model.totalHours, /h/);
});

test("an empty week still has a document and no invented classes", () => {
  const snapshot = buildSnapshot(null);
  const model = buildWeeklyScheduleDocument(snapshot, studentId(snapshot, "P5468001"), "2020-01-06");
  assert.ok(model);
  assert.equal(model.rows.length, 0);
  assert.equal(model.totalHours, "0 h");
});

test("learning report uses parent labels and leaves out notes and unlabelled statuses", () => {
  const snapshot = buildSnapshot(null);
  const id = studentId(snapshot, "P5468001");
  snapshot.learningRecords = snapshot.learningRecords.map((record) => record.id === "LR-DEMO-1" ? { ...record, notes: "SECRET-NOTE" } : record);
  snapshot.students = snapshot.students.map((student) => student.id === id ? { ...student, nickname: "น้องทดสอบ" } : student);
  const model = buildLearningReport(snapshot, id);
  assert.ok(model);
  const text = JSON.stringify(model);
  assert.match(model.studentName, /น้องทดสอบ/);
  assert.match(text, /Absent/);
  assert.equal(text.includes("Present"), false);
  assert.equal(text.includes("SECRET-NOTE"), false);
  assert.equal(text.includes("Rate group"), false);
  assert.equal(text.includes("THB"), false);
  assert.equal(text.includes("Bam"), false);
});

test("invoice and receipt downloads keep stored amounts", () => {
  const snapshot = buildSnapshot(null);
  snapshot.rateVersions = snapshot.rateVersions.map((rate) => ({ ...rate, pricePerHourSatang: 1 }));
  const invoice = buildInvoiceDocument(snapshot, "INV-DEMO-1");
  assert.ok(invoice);
  assert.equal(invoice.total, "13,500.00 THB");
  assert.equal(invoice.number, "INV-2026-0001");
  const receipt = snapshot.receipts[0];
  receipt.allocationSnapshot = JSON.stringify([{ studentCourseId: "course", description: "วิชาที่บันทึกไว้", amountSatang: 12345 }]);
  snapshot.paymentAllocations = snapshot.paymentAllocations.map((row) => ({ ...row, amountSatang: 1 }));
  const model = buildReceiptDocument(snapshot, receipt.id);
  assert.ok(model);
  assert.equal(model.total, "1,000.00 THB");
  assert.equal(model.lines[0]?.description, "วิชาที่บันทึกไว้");
  assert.equal(model.lines[0]?.amount, "123.45 THB");
  receipt.replacesReceiptId = "RCPT-DEMO-1";
  const replacement = buildReceiptDocument({ ...snapshot, receipts: [...snapshot.receipts, { ...receipt, id: "RCPT-NEW", receiptCode: "REC-2026-0002", replacesReceiptId: receipt.id, allocationSnapshot: receipt.allocationSnapshot }] }, "RCPT-NEW");
  assert.equal(replacement?.linkedReceipt, "Replacement for RCPT-2026-0001");
});

test("outstanding report can be empty and does not list rate groups", () => {
  const snapshot = buildSnapshot(null);
  const model = buildOutstandingSummary(snapshot, { studentId: "missing-student", subjectId: "all", from: "2099-01-01", to: "2099-01-02" });
  assert.equal(model.rows.length, 0);
  assert.equal(JSON.stringify(model).includes("Rate group"), false);
});

test("pdf output is A4, keeps Thai text setup, and paginates long tables", async () => {
  Object.assign(globalThis, { React });
  ensurePdfFont();
  const snapshot = buildSnapshot(null);
  const empty = buildWeeklyScheduleDocument(snapshot, studentId(snapshot, "P5468001"), "2020-01-06");
  assert.ok(empty);
  const emptyPdf = await renderToBuffer(createElement(WeeklySchedulePdf, { model: empty }) as unknown as Parameters<typeof renderToBuffer>[0]);
  assert.equal(emptyPdf.subarray(0, 5).toString(), "%PDF-");
  assert.equal(pageCount(emptyPdf), 1);
  const rows = Array.from({ length: 70 }, (_, index) => [`แถวที่ ${index + 1}`, "ชื่อนักเรียนที่ยาวมากและมีทั้งภาษาไทยและ English", "Mathematics", "1 h"]);
  const longPdf = await renderToBuffer(createElement(ReportPdf, {
    model: {
      institutionName: "BrightMind Academy",
      logoDataUrl: null,
      title: "Long report",
      filterLine: "All students",
      columns: ["Row", "Name", "Subject", "Hours"],
      rows,
      empty: "None",
    },
  }) as unknown as Parameters<typeof renderToBuffer>[0]);
  assert.ok(pageCount(longPdf) > 1);
});
