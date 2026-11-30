import assert from "node:assert/strict";
import test from "node:test";
import type { EngineCourse, EngineRecord } from "./courseHours";
import { allocateCourseHours, deriveLifecycle } from "./courseHours";
import { addCalendarMonths } from "./adminCatalog";
import { canonicalSubjectId, recalculateStudentSubject, recordEffect, refreshStoredCourses } from "./courseChain";
import { buildSnapshot } from "./snapshot";
import { domainRepository } from "./repository";
import type { DomainSnapshot } from "../../types/domain";

function course(id: string, courseNumber: number, targetMinutes: number, progressMainMinutes = 0, openingMainMinutes = 0): EngineCourse {
  return { id, courseNumber, targetMinutes, openingMainMinutes, progressMainMinutes, closed: false };
}

function record(id: string, minutes: number, effect: EngineRecord["effect"], linkedCourseId: string | null = null, date = "2026-11-01"): EngineRecord {
  return { id, date, minutes, effect, linkedCourseId };
}

function allocate(courses: EngineCourse[], records: EngineRecord[], defaultTargetMinutes = 1200) {
  return allocateCourseHours(courses, records, defaultTargetMinutes, (courseNumber) => `C-${courseNumber}`);
}

function minutesOn(result: ReturnType<typeof allocate>, recordId: string, courseId: string): number {
  return result.allocations
    .filter((row) => row.learningRecordId === recordId && row.courseId === courseId)
    .reduce((sum, row) => sum + row.minutes, 0);
}

test("a course completes when finalized hours reach the target", () => {
  const result = allocate([course("c1", 1, 120)], [record("r1", 120, "main")]);
  assert.equal(result.createdCourseIds.length, 0);
  assert.equal(result.completedMainByCourse.c1, 120);
  assert.equal(result.completionDateByCourse.c1, "2026-11-01");
  assert.equal(result.allocations.length, 1);
});

test("19 hours plus a 2 hour record overflows one hour into the next course", () => {
  const result = allocate([course("c2", 2, 1200, 19 * 60)], [record("lesson", 120, "main")]);
  assert.equal(minutesOn(result, "lesson", "c2"), 60);
  assert.equal(result.completedMainByCourse.c2, 20 * 60);
  assert.equal(result.completionDateByCourse.c2, "2026-11-01");
  assert.equal(minutesOn(result, "lesson", "C-3"), 60);
  assert.deepEqual(result.createdCourseIds, ["C-3"]);
});

test("one learning record can fill several following courses", () => {
  const result = allocate([course("c1", 1, 60)], [record("long", 200, "main")], 60);
  assert.equal(minutesOn(result, "long", "c1"), 60);
  assert.equal(minutesOn(result, "long", "C-2"), 60);
  assert.equal(minutesOn(result, "long", "C-3"), 60);
  assert.equal(minutesOn(result, "long", "C-4"), 20);
  assert.deepEqual(result.createdCourseIds, ["C-2", "C-3", "C-4"]);
});

test("a pre-created next course is reused", () => {
  const result = allocate(
    [course("c2", 2, 1200, 19 * 60), course("c3", 3, 1200)],
    [record("lesson", 120, "main")],
  );
  assert.equal(result.createdCourseIds.length, 0);
  assert.equal(minutesOn(result, "lesson", "c2"), 60);
  assert.equal(minutesOn(result, "lesson", "c3"), 60);
});

test("extra hours count toward the main course and additional statuses do not", () => {
  const extra = allocate([course("c1", 1, 1200)], [record("extra", 60, "main")]);
  const additional = allocate(
    [course("c1", 1, 1200), course("c2", 2, 1200)],
    [
      record("collab", 60, "additional", "c2"),
      record("add", 30, "additional"),
      record("special", 15, "additional"),
    ],
  );
  assert.equal(extra.completedMainByCourse.c1, 60);
  assert.equal(additional.completedMainByCourse.c1, 0);
  assert.equal(additional.allocations.find((row) => row.learningRecordId === "collab")?.courseId, "c2");
  assert.equal(additional.allocations.every((row) => row.hourKind === "additional"), true);
  assert.equal(additional.allocations.reduce((sum, row) => sum + row.minutes, 0), 105);
});

test("absence and other free records do not charge or deduct main hours", () => {
  const result = allocate(
    [course("c1", 1, 1200, 60)],
    [record("absent", 90, "none"), record("free", 30, "none"), record("future", 60, "planned")],
  );
  assert.equal(result.allocations.length, 0);
  assert.equal(result.completedMainByCourse.c1, 60);
  assert.equal(result.createdCourseIds.length, 0);
});

test("a linked make-up class starts on the linked course", () => {
  const result = allocate(
    [course("c1", 1, 1200), course("c2", 2, 1200)],
    [record("makeup", 90, "main", "c2")],
  );
  assert.equal(minutesOn(result, "makeup", "c1"), 0);
  assert.equal(minutesOn(result, "makeup", "c2"), 90);
});

test("the same learning record is allocated once", () => {
  const result = allocate([course("c1", 1, 1200)], [record("r1", 60, "main"), record("r1", 60, "main")]);
  assert.equal(result.allocations.length, 1);
  assert.equal(result.completedMainByCourse.c1, 60);
});

test("opening balance adds room and progress openings count as completed hours", () => {
  const opened = allocate([course("c1", 1, 120, 0, 60)], [record("r1", 150, "main")]);
  assert.equal(opened.createdCourseIds.length, 0);
  assert.equal(opened.completedMainByCourse.c1, 150);
  assert.equal(opened.allocations[0]?.minutes, 150);

  const progressed = allocate([course("c1", 1, 120, 90)], [record("r2", 60, "main")]);
  assert.equal(progressed.completedMainByCourse.c1, 120);
  assert.equal(minutesOn(progressed, "r2", "c1"), 30);
  assert.equal(minutesOn(progressed, "r2", "C-2"), 30);
});

test("expiry is five calendar months after the first learning date", () => {
  assert.equal(addCalendarMonths("2025-06-02", 5), "2025-11-02");
  assert.equal(addCalendarMonths("2026-01-31", 5), "2026-06-30");
  const shared = {
    closedAt: null,
    completedMainMinutes: 60,
    targetMinutes: 1200,
    firstLearningDate: "2025-06-02",
    expiryDate: "2025-11-02",
  };
  assert.equal(deriveLifecycle({ ...shared, asOf: "2025-11-02" }), "in_progress");
  assert.equal(deriveLifecycle({ ...shared, asOf: "2025-11-03" }), "expired");
  assert.equal(
    deriveLifecycle({ ...shared, completedMainMinutes: 1200, asOf: "2025-11-03" }),
    "completed",
  );
  assert.equal(
    deriveLifecycle({
      closedAt: null,
      completedMainMinutes: 0,
      targetMinutes: 1200,
      firstLearningDate: null,
      expiryDate: null,
      asOf: "2026-11-30",
    }),
    "planned",
  );
});

function activeMinutes(snapshot: DomainSnapshot, recordId: string, courseId: string): number {
  return snapshot.courseHourAllocations
    .filter((row) => row.deletedAt === null && row.learningRecordId === recordId && row.studentCourseId === courseId)
    .reduce((sum, row) => sum + row.minutes, 0);
}

test("historical edits and deletion reallocate later records without changing issued documents", () => {
  const snapshot = buildSnapshot(null);
  const student = snapshot.students.find((row) => row.studentCode === "P5468001");
  assert.ok(student);
  const opening = snapshot.openingBalances.find((row) => row.studentCourseId === "SC-STU0001-MATH-1");
  assert.ok(opening);
  opening.mainMinutes = 0;
  snapshot.courseProgressOpenings.push({
    id: "PROGRESS-TEST",
    studentCourseId: "SC-STU0001-MATH-1",
    completedMainMinutes: 19 * 60,
    completedAdditionalMinutes: 0,
    presentCount: null,
    absentCount: null,
    lateCount: null,
    cancelledCount: null,
    onlineMinutes: null,
    onSiteMinutes: null,
    createdAt: "2026-11-01T00:00:00.000Z",
    createdBy: "admin-1",
    updatedAt: "2026-11-01T00:00:00.000Z",
    updatedBy: "admin-1",
    deletedAt: null,
    deletedBy: null,
  });
  for (const record of snapshot.learningRecords) {
    if (record.id !== "LR-DEMO-1" && record.id !== "LR-DEMO-2") continue;
    record.attendanceStatusId = "ATT-CONFIRMED";
    record.recordState = "finalized";
  }
  const first = snapshot.learningRecords.find((row) => row.id === "LR-DEMO-1");
  const second = snapshot.learningRecords.find((row) => row.id === "LR-DEMO-2");
  assert.ok(first && second);
  first.durationMinutes = 120;
  second.durationMinutes = 60;
  const invoices = JSON.stringify(snapshot.invoices);
  const items = JSON.stringify(snapshot.invoiceItems);
  const payments = JSON.stringify(snapshot.payments);
  const receipts = JSON.stringify(snapshot.receipts);

  let next = recalculateStudentSubject(snapshot, student.id, "SUB-MATH", "admin-1", "2026-11-30");
  assert.equal(activeMinutes(next, "LR-DEMO-1", "SC-STU0001-MATH-1"), 60);
  assert.equal(activeMinutes(next, "LR-DEMO-1", "SC-STU0001-MATH-2"), 60);
  assert.equal(next.studentCourses.find((row) => row.id === "SC-STU0001-MATH-1")?.rateVersionId, "RATE-MATH-2026");

  next = recalculateStudentSubject(
    {
      ...next,
      learningRecords: next.learningRecords.map((row) => (row.id === "LR-DEMO-1" ? { ...row, durationMinutes: 30 } : row)),
    },
    student.id,
    "SUB-MATH",
    "admin-1",
    "2026-11-30",
  );
  assert.equal(activeMinutes(next, "LR-DEMO-1", "SC-STU0001-MATH-1"), 30);
  assert.equal(activeMinutes(next, "LR-DEMO-2", "SC-STU0001-MATH-1"), 30);
  assert.equal(activeMinutes(next, "LR-DEMO-2", "SC-STU0001-MATH-2"), 30);
  const flagsAfterEdit = next.financialImpactFlags.length;

  next = recalculateStudentSubject(next, student.id, "SUB-MATH", "admin-1", "2026-11-30");
  assert.equal(next.financialImpactFlags.length, flagsAfterEdit);

  next = recalculateStudentSubject(
    {
      ...next,
      learningRecords: next.learningRecords.map((row) =>
        row.id === "LR-DEMO-1" ? { ...row, deletedAt: "2026-11-30T00:00:00.000Z", deletedBy: "admin-1" } : row,
      ),
    },
    student.id,
    "SUB-MATH",
    "admin-1",
    "2026-11-30",
  );
  assert.equal(activeMinutes(next, "LR-DEMO-1", "SC-STU0001-MATH-1"), 0);
  assert.equal(activeMinutes(next, "LR-DEMO-2", "SC-STU0001-MATH-1"), 60);
  assert.equal(activeMinutes(next, "LR-DEMO-2", "SC-STU0001-MATH-2"), 0);
  assert.equal(JSON.stringify(next.invoices), invoices);
  assert.equal(JSON.stringify(next.invoiceItems), items);
  assert.equal(JSON.stringify(next.payments), payments);
  assert.equal(JSON.stringify(next.receipts), receipts);
  assert.ok(next.financialImpactFlags.length > flagsAfterEdit);
});

test("manual closure is kept and Math Online stays on Math while Math Adv. stays separate", () => {
  const snapshot = buildSnapshot(null);
  const student = snapshot.students.find((row) => row.studentCode === "P5468001");
  const math = snapshot.subjects.find((row) => row.id === "SUB-MATH");
  assert.ok(student && math);
  snapshot.subjects.push({ ...math, id: "SUB-MATH-ONLINE", name: "Math Online", active: false });
  const closed = snapshot.studentCourses.find((row) => row.id === "SC-STU0001-MATH-2");
  assert.ok(closed);
  closed.closedAt = "2026-11-01T00:00:00.000Z";
  closed.closedBy = "admin-1";
  closed.closeReason = "Family request";
  const online = snapshot.learningRecords.find((row) => row.id === "LR-DEMO-2");
  assert.ok(online);
  online.subjectId = "SUB-MATH-ONLINE";
  online.attendanceStatusId = "ATT-CONFIRMED";
  online.recordState = "finalized";
  online.durationMinutes = 45;

  let next = recalculateStudentSubject(snapshot, student.id, "SUB-MATH-ONLINE", "admin-1", "2026-11-30");
  const updated = next.studentCourses.find((row) => row.id === "SC-STU0001-MATH-2");
  assert.equal(updated?.lifecycleStatus, "closed");
  assert.equal(updated?.closeReason, "Family request");
  assert.equal(updated?.rateVersionId, "RATE-MATH-2026");
  assert.equal(activeMinutes(next, "LR-DEMO-2", "SC-STU0001-MATH-1"), 45);
  assert.equal(next.studentCourses.some((row) => row.subjectId === "SUB-MATH-ONLINE"), false);
  assert.equal(canonicalSubjectId(next, "SUB-MATH-ONLINE"), "SUB-MATH");
  assert.equal(canonicalSubjectId(next, "SUB-MATH-ADV"), "SUB-MATH-ADV");

  const advanced = structuredClone(online);
  advanced.id = "LR-MATH-ADV";
  advanced.subjectId = "SUB-MATH-ADV";
  next = {
    ...next,
    learningRecords: [...next.learningRecords, advanced],
  };
  next = recalculateStudentSubject(next, student.id, "SUB-MATH-ADV", "admin-1", "2026-11-30");
  const advancedCourse = next.studentCourses.find((row) => row.deletedAt === null && row.subjectId === "SUB-MATH-ADV");
  assert.ok(advancedCourse);
  assert.equal(activeMinutes(next, "LR-MATH-ADV", advancedCourse.id), 45);
  assert.equal(activeMinutes(next, "LR-MATH-ADV", "SC-STU0001-MATH-1"), 0);
});

test("attendance effects match the confirmed hour groups", () => {
  const snapshot = buildSnapshot(null);
  const sample = snapshot.learningRecords[0];
  assert.ok(sample);
  assert.equal(recordEffect(snapshot, { ...sample, attendanceStatusId: "ATT-EXTRA", recordState: "finalized" }, "2026-11-30"), "main");
  assert.equal(recordEffect(snapshot, { ...sample, attendanceStatusId: "ATT-MAKEUP", recordState: "finalized" }, "2026-11-30"), "main");
  assert.equal(recordEffect(snapshot, { ...sample, attendanceStatusId: "ATT-COLLAB", recordState: "finalized" }, "2026-11-30"), "additional");
  assert.equal(recordEffect(snapshot, { ...sample, attendanceStatusId: "ATT-ADD", recordState: "finalized" }, "2026-11-30"), "additional");
  assert.equal(recordEffect(snapshot, { ...sample, attendanceStatusId: "ATT-SPECIAL", recordState: "finalized" }, "2026-11-30"), "additional");
  assert.equal(recordEffect(snapshot, { ...sample, attendanceStatusId: "ATT-ABSENT", recordState: "finalized" }, "2026-11-30"), "none");
  assert.equal(recordEffect(snapshot, { ...sample, attendanceStatusId: "ATT-PRESENT", recordState: "finalized" }, "2026-11-30"), "none");
  assert.equal(recordEffect(snapshot, { ...sample, recordState: "planned" }, "2026-11-30"), "planned");
});

test("the next course is created once and an expired course keeps its learned hours", () => {
  const snapshot = refreshStoredCourses(buildSnapshot(null), "2026-11-30").snapshot;
  const student = snapshot.students.find((row) => row.studentCode === "P5468001");
  assert.ok(student);
  const created = domainRepository.createNextCourse(snapshot, student.id, "SUB-MATH", 20, "admin-1");
  const numbers = created.studentCourses
    .filter((row) => row.deletedAt === null && row.studentId === student.id && row.subjectId === "SUB-MATH")
    .map((row) => row.courseNumber)
    .sort((left, right) => left - right);
  assert.deepEqual(numbers, [1, 2, 3]);
  const planned = created.studentCourses.find((row) => row.courseNumber === 3 && row.studentId === student.id);
  assert.equal(planned?.lifecycleStatus, "planned");
  assert.equal(planned?.expiryDate, null);
  const edited = domainRepository.updatePlannedCourse(created, planned?.id ?? "", 30, "admin-1");
  assert.equal(edited.studentCourses.find((row) => row.id === planned?.id)?.targetHours, 30);
  const again = domainRepository.createNextCourse(edited, student.id, "SUB-MATH", 20, "admin-1");
  const after = again.studentCourses.filter(
    (row) => row.deletedAt === null && row.studentId === student.id && row.subjectId === "SUB-MATH",
  );
  assert.equal(after.filter((row) => row.courseNumber === 3).length, 1);
  assert.equal(after.some((row) => row.courseNumber === 4), true);

  const expired = again.studentCourses.find((row) => row.id === "SC-STU0001-MATH-1");
  assert.equal(expired?.lifecycleStatus, "expired");
  const learned = again.courseHourAllocations
    .filter((row) => row.deletedAt === null && row.studentCourseId === "SC-STU0001-MATH-1" && row.hourKind === "main")
    .reduce((sum, row) => sum + row.minutes, 0);
  const resolved = domainRepository.resolveExpiredCourse(again, "SC-STU0001-MATH-1", 150000, "Family stopped before completion", "admin-1");
  const learnedAfter = resolved.courseHourAllocations
    .filter((row) => row.deletedAt === null && row.studentCourseId === "SC-STU0001-MATH-1" && row.hourKind === "main")
    .reduce((sum, row) => sum + row.minutes, 0);
  assert.equal(learnedAfter, learned);
  assert.equal(resolved.invoices.length, again.invoices.length);
  const resolution = resolved.courseExpiryResolutions.find((row) => row.studentCourseId === "SC-STU0001-MATH-1");
  assert.equal(resolution?.finalChargeSatang, 150000);
  assert.equal(resolution?.createdBy, "admin-1");
});
