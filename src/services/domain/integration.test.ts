import assert from "node:assert/strict";
import test from "node:test";
import type { StudentDraft } from "../../types";
import type { DomainSnapshot } from "../../types/domain";
import { displayName } from "../../utils/format";
import type { KeyValueStore } from "../storage";
import { assertCan, can } from "./access";
import { quoteHourlySatang, samplePricingVersion, statusesForNewRecords } from "./adminCatalog";
import { createExistingStudentRecord, createStudentRecord } from "./existingStudent";
import { domainRepository } from "./repository";
import { buildSnapshot } from "./snapshot";

function memoryStore(): KeyValueStore {
  const values = new Map<string, string>();
  return {
    getItem: (key) => values.get(key) ?? null,
    setItem: (key, value) => {
      values.set(key, value);
    },
  };
}

function draft(overrides: Partial<StudentDraft> = {}): StudentDraft {
  return {
    id: "",
    studentCode: "",
    firstName: "Ada",
    lastName: "Stone",
    nickname: "Dee",
    parentName: "Parent",
    phone: "",
    registrationDate: "2026-11-30",
    status: "active",
    note: "",
    ...overrides,
  };
}

function assertLinked(snapshot: DomainSnapshot): void {
  const students = new Set(snapshot.students.map((row) => row.id));
  const sessions = new Set(snapshot.classSessions.map((row) => row.id));
  const classStudents = new Set(snapshot.classStudents.map((row) => row.id));
  const courses = new Set(snapshot.studentCourses.map((row) => row.id));
  for (const row of snapshot.classStudents) {
    assert.ok(sessions.has(row.classSessionId));
    assert.ok(students.has(row.studentId));
  }
  for (const record of snapshot.learningRecords) {
    assert.ok(classStudents.has(record.classStudentId));
  }
  for (const course of snapshot.studentCourses) assert.ok(students.has(course.studentId));
  for (const item of snapshot.invoiceItems) assert.ok(courses.has(item.studentCourseId));
  for (const session of snapshot.classSessions) assert.equal(Object.hasOwn(session, "room"), false);
}

test("a new staff account stays pending until an admin approves it", () => {
  const snapshot = buildSnapshot(null);
  const registered = domainRepository.registerStaff(snapshot, {
    name: "Nicha Review",
    email: "nicha.review@brightmind.academy",
  });
  assert.equal(registered.staffUser.role, "staff");
  assert.equal(registered.staffUser.accountStatus, "pending");
  assert.throws(() => assertCan(registered.snapshot, registered.staffUser.id, "students.view"), /permission/);
  assert.throws(() => domainRepository.setAccountStatus(registered.snapshot, registered.staffUser.id, "active", "staff-1"), /permission/);
  const approved = domainRepository.setAccountStatus(registered.snapshot, registered.staffUser.id, "active", "admin-1");
  assert.equal(can(approved, registered.staffUser.id, "students.view"), true);
  assert.equal(can(approved, registered.staffUser.id, "receipts.issue"), false);
  const granted = domainRepository.setStaffPermission(approved, registered.staffUser.id, "receipts.issue", true, "admin-1");
  assert.equal(can(granted, registered.staffUser.id, "receipts.issue"), true);
  const revoked = domainRepository.setStaffPermission(granted, registered.staffUser.id, "receipts.issue", false, "admin-1");
  assert.equal(can(revoked, registered.staffUser.id, "receipts.issue"), false);
});

test("the next student code follows the last issued code and names use nickname plus first name", () => {
  const snapshot = buildSnapshot(null);
  assert.equal(snapshot.students.some((student) => student.studentCode === "P5469058"), true);
  const first = createStudentRecord(snapshot, draft(), "admin-1");
  assert.equal(first.student.studentCode, "P5469059");
  assert.equal(displayName(first.student.nickname, first.student.firstName), "Dee Ada");
  const second = createStudentRecord(first.snapshot, draft({ firstName: "Bea", nickname: "Bee" }), "admin-1");
  assert.equal(second.student.studentCode, "P5469060");
  assert.throws(() => createStudentRecord(second.snapshot, draft({ studentCode: "P5469059" }), "admin-1"), /already in use/);
});

test("an existing student keeps the old code and opening course facts", () => {
  const snapshot = buildSnapshot(null);
  const created = createExistingStudentRecord(
    snapshot,
    draft({ studentCode: "OLD-100", nickname: "Old", firstName: "Student" }),
    {
      courses: [
        {
          subjectId: "SUB-MATH",
          courseNumber: 2,
          targetHours: 20,
          firstLearningDate: "2026-01-15",
          completedMainHours: 4,
          completedAdditionalHours: 1,
          presentCount: null,
          absentCount: null,
          lateCount: null,
          cancelledCount: null,
          onlineHours: 3,
          onSiteHours: 1,
          rateVersionId: "RATE-MATH-2026",
        },
      ],
      outstandingBalanceBaht: 100,
      prepaidCreditBaht: 50,
    },
    "admin-1",
  );
  assert.equal(created.student.studentCode, "OLD-100");
  const course = created.snapshot.studentCourses.find((row) => row.studentId === created.student.id && row.deletedAt === null);
  assert.equal(course?.courseNumber, 2);
  assert.equal(course?.expiryDate, "2026-06-15");
  const progress = created.snapshot.courseProgressOpenings.find((row) => row.studentCourseId === course?.id);
  assert.equal(progress?.completedMainMinutes, 240);
  assert.equal(progress?.onlineMinutes, 180);
  const finance = created.snapshot.studentFinanceOpenings.find((row) => row.studentId === created.student.id);
  assert.equal(finance?.outstandingBalanceSatang, 10000);
  assert.equal(finance?.prepaidCreditSatang, 5000);
});

test("Pri. G. pricing uses the registered count and ignores learning mode", () => {
  const version = samplePricingVersion();
  const three = quoteHourlySatang(version, { classType: "pri_g", teacherType: "thai", registeredStudentCount: 3, rateGroup: 1 });
  const two = quoteHourlySatang(version, { classType: "pri_g", teacherType: "thai", registeredStudentCount: 2, rateGroup: 1 });
  const foreign = quoteHourlySatang(version, { classType: "pri_g", teacherType: "foreign", registeredStudentCount: 3, rateGroup: 1 });
  assert.equal(three, 40000);
  assert.equal(two, 45000);
  assert.notEqual(three, foreign);
  assert.equal(version.lines.some((line) => line.classType === "pri_g" && "learningMode" in line), false);
});

test("new records cannot select substitution and a fresh snapshot has no room catalog", () => {
  const snapshot = buildSnapshot(null);
  const labels = statusesForNewRecords(snapshot).map((status) => status.label.toLowerCase());
  assert.equal(labels.includes("substitution"), false);
  assert.equal(snapshot.legacyCourses.length, 0);
  assert.equal(snapshot.legacyEnrollments.length, 0);
  assertLinked(snapshot);
});

test("reset and soft delete keep related rows reachable", () => {
  const store = memoryStore();
  const reset = domainRepository.reset(store);
  assertLinked(reset);
  assert.equal(reset.legacyEnrollments.length, 0);
  const student = reset.students.find((row) => row.studentCode === "P5468001");
  assert.ok(student);
  const invoiceId = reset.invoices.find((row) => row.studentId === student.id)?.id;
  assert.ok(invoiceId);
  const deleted = domainRepository.deleteStudent(reset, student.id, "admin-1");
  assert.equal(deleted.students.find((row) => row.id === student.id)?.deletedAt === null, false);
  assert.equal(deleted.invoices.some((row) => row.id === invoiceId && row.studentId === student.id), true);
  assert.equal(deleted.receipts.some((row) => row.deletedAt === null), true);
});
