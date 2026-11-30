import assert from "node:assert/strict";
import test from "node:test";
import { buildSnapshot } from "./snapshot";
import { createMakeup, finalizeSession, saveClass, type ClassDraft } from "./schedule";
import { canonicalStudentId } from "./studentCodes";

function draft(overrides: Partial<ClassDraft>): ClassDraft {
  return {
    id: "",
    date: "2026-12-03",
    startTime: "10:00",
    endTime: "11:00",
    classType: "private",
    registeredCount: 1,
    staffUserIds: ["staff-1"],
    notes: "",
    repeatWeeks: 1,
    editFuture: false,
    records: [
      {
        id: "",
        studentId: canonicalStudentId("STU-0003"),
        subjectId: "SUB-MATH",
        staffUserIds: ["staff-1"],
        startTime: "10:00",
        endTime: "11:00",
        learningMode: "in_room",
        attendanceStatusId: "ATT-CONFIRMED",
        linkedCourseId: null,
        notes: "",
        location: "",
        coversAbsenceId: null,
        seriesKey: null,
      },
    ],
    ...overrides,
  };
}

test("a future class stays planned and overlap does not block saving", () => {
  const snapshot = buildSnapshot(null);
  const first = saveClass(snapshot, draft({ records: [{ ...draft({}).records[0], location: "Central Plaza" }] }), "admin-1", "2026-11-30");
  const created = first.snapshot.learningRecords.find((record) => record.recordState === "planned" && record.subjectId === "SUB-MATH" && record.startTime === "10:00");
  assert.ok(created);
  assert.equal(created.location, "Central Plaza");
  assert.equal(first.snapshot.courseHourAllocations.some((row) => row.learningRecordId === created.id && row.deletedAt === null), false);
  const second = saveClass(
    first.snapshot,
    draft({
      startTime: "10:30",
      endTime: "11:30",
      records: [{ ...draft({}).records[0], startTime: "10:30", endTime: "11:30", studentId: canonicalStudentId("STU-0004") }],
    }),
    "admin-1",
    "2026-11-30",
  );
  assert.ok(second.warnings.some((warning) => warning.includes("Overlap does not block")));
  assert.equal(second.snapshot.classSessions.filter((session) => session.deletedAt === null && session.date === "2026-12-03").length, 2);
});

test("finalizing a future class is refused and a completed class updates course hours", () => {
  const snapshot = buildSnapshot(null);
  const planned = saveClass(snapshot, draft({}), "admin-1", "2026-11-30");
  const future = planned.snapshot.classSessions.find((session) => session.deletedAt === null && session.date === "2026-12-03" && session.startTime === "10:00");
  assert.ok(future);
  assert.throws(() => finalizeSession(planned.snapshot, future.id, "admin-1", "2026-11-30"), /future class/i);
  const past = saveClass(snapshot, draft({ date: "2026-11-18" }), "admin-1", "2026-11-30");
  const session = past.snapshot.classSessions.find((row) => row.deletedAt === null && row.date === "2026-11-18" && row.startTime === "10:00");
  assert.ok(session);
  const finalized = finalizeSession(past.snapshot, session.id, "admin-1", "2026-11-30");
  const record = finalized.snapshot.learningRecords.find((row) => row.recordState === "finalized" && row.startTime === "10:00" && row.subjectId === "SUB-MATH" && row.durationMinutes === 60);
  assert.ok(record);
  const minutes = finalized.snapshot.courseHourAllocations
    .filter((row) => row.deletedAt === null && row.learningRecordId === record.id && row.hourKind === "main")
    .reduce((sum, row) => sum + row.minutes, 0);
  assert.equal(minutes, 60);
});

test("a make-up stays linked to the absence and cannot be duplicated", () => {
  const snapshot = buildSnapshot(null);
  const first = createMakeup(
    snapshot,
    "LR-ABSENT-1",
    { date: "2026-12-04", startTime: "16:00", endTime: "17:00", staffUserIds: ["staff-1"], learningMode: "online" },
    "admin-1",
    "2026-11-30",
  );
  const makeup = first.snapshot.learningRecords.find((record) => record.coversAbsenceId === "LR-ABSENT-1" && record.deletedAt === null);
  assert.ok(makeup);
  assert.equal(makeup.recordState, "planned");
  const absence = first.snapshot.learningRecords.find((record) => record.id === "LR-ABSENT-1");
  assert.equal(absence?.attendanceStatusId, "ATT-ABSENT");
  assert.equal(first.snapshot.courseHourAllocations.some((row) => row.learningRecordId === makeup.id && row.deletedAt === null), false);
  assert.throws(() => createMakeup(first.snapshot, "LR-ABSENT-1", { date: "2026-12-05", startTime: "16:00", endTime: "17:00", staffUserIds: ["staff-1"], learningMode: "in_room" }, "admin-1", "2026-11-30"), /already has a make-up/);
});
