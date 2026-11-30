import assert from "node:assert/strict";
import test from "node:test";
import { selectInvoiceOutstandingSatang } from "./billing";
import { courseMatchesAttention, selectDashboard } from "./dashboard";
import { buildSnapshot } from "./snapshot";

const asOf = "2026-11-30";

test("dashboard totals come from the shared snapshot", () => {
  const snapshot = buildSnapshot(null);
  const model = selectDashboard(snapshot, asOf);
  const outstanding = snapshot.students
    .filter((student) => student.deletedAt === null)
    .reduce((sum, student) => sum + selectInvoiceOutstandingSatang(snapshot, student.id), 0);
  assert.equal(model.outstandingSatang, outstanding);
  assert.equal(model.activeStudents, snapshot.students.filter((student) => student.deletedAt === null && student.status === "active").length);
  assert.equal(model.thresholds.nearCompletionRemainingMinutes, 120);
  assert.equal(model.thresholds.expiryWarningDays, 30);
  assert.equal(
    model.approachingExpiry,
    snapshot.studentCourses.filter((course) => courseMatchesAttention(snapshot, course, "expiry", asOf)).length,
  );
});

test("today follows the supplied date and an empty roster is zero", () => {
  const snapshot = buildSnapshot(null);
  assert.ok(selectDashboard(snapshot, "2026-11-24").todayClasses >= 1);
  const empty = {
    ...snapshot,
    students: [],
    studentCourses: [],
    classSessions: [],
    classStudents: [],
    invoices: [],
    payments: [],
    receipts: [],
    auditLogs: [],
  };
  const model = selectDashboard(empty, asOf);
  assert.equal(model.activeStudents, 0);
  assert.equal(model.todayClasses, 0);
  assert.equal(model.outstandingSatang, 0);
  assert.equal(model.expiredIncomplete, 0);
});

test("a wider prototype expiry window can include more courses", () => {
  const snapshot = buildSnapshot(null);
  const narrow = structuredClone(snapshot);
  const wide = structuredClone(snapshot);
  if (!narrow.systemConfiguration || !wide.systemConfiguration) throw new Error("Missing configuration.");
  narrow.systemConfiguration.notificationThresholds = { nearCompletionRemainingMinutes: 120, expiryWarningDays: 0 };
  wide.systemConfiguration.notificationThresholds = { nearCompletionRemainingMinutes: 120, expiryWarningDays: 400 };
  assert.ok(selectDashboard(wide, asOf).approachingExpiry >= selectDashboard(narrow, asOf).approachingExpiry);
});
