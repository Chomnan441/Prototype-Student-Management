import type { AuditFields } from "../../types";
import type {
  AttendanceStatusDefinition,
  ClassSession,
  ClassStudent,
  ClassTypeCode,
  DomainSnapshot,
  LearningMode,
  LearningRecord,
  RecordedSessionPrice,
} from "../../types/domain";
import { addDays, todayISO } from "../../utils/format";
import { isLegacySubstitution, quoteHourlySatang, selectPricingVersionForDate } from "./adminCatalog";
import { assertCan, assertCanEditClassSession, assertCanEditLearningRecord } from "./access";
import { newAudit, touchAudit } from "./audit";
import { recalculateStudentSubject } from "./courseChain";
import { canonicalStudentId } from "./studentCodes";

export interface LearningDraft {
  id: string;
  studentId: string;
  subjectId: string;
  staffUserIds: string[];
  startTime: string;
  endTime: string;
  learningMode: LearningMode;
  attendanceStatusId: string;
  linkedCourseId: string | null;
  notes: string;
  location: string;
  coversAbsenceId: string | null;
  seriesKey: string | null;
}

export interface ClassDraft {
  id: string;
  date: string;
  startTime: string;
  endTime: string;
  classType: ClassTypeCode;
  registeredCount: number;
  staffUserIds: string[];
  notes: string;
  records: LearningDraft[];
  repeatWeeks: number;
  editFuture: boolean;
}

export interface ScheduleInspection {
  warnings: string[];
  plannedMinutes: number;
  estimatedSatang: number | null;
  estimateNote: string;
}

const TIME_PATTERN = /^([01]\d|2[0-3]):[0-5]\d$/;

export function minutesBetween(start: string, end: string): number {
  if (!TIME_PATTERN.test(start) || !TIME_PATTERN.test(end)) throw new Error("Enter times as HH:MM.");
  const [startHour, startMinute] = start.split(":").map(Number);
  const [endHour, endMinute] = end.split(":").map(Number);
  const minutes = endHour * 60 + endMinute - (startHour * 60 + startMinute);
  if (!Number.isInteger(minutes) || minutes <= 0) throw new Error("The end time must be after the start time.");
  return minutes;
}

export function startOfWeek(iso: string): string {
  const [year, month, day] = iso.split("-").map(Number);
  if (!year || !month || !day) throw new Error("Enter a valid date.");
  const date = new Date(year, month - 1, day);
  const weekday = date.getDay();
  const delta = weekday === 0 ? -6 : 1 - weekday;
  date.setDate(date.getDate() + delta);
  return todayISO(date);
}

function rangesOverlap(leftStart: string, leftEnd: string, rightStart: string, rightEnd: string): boolean {
  return leftStart < rightEnd && rightStart < leftEnd;
}

function liveSessions(snapshot: DomainSnapshot): ClassSession[] {
  return snapshot.classSessions.filter((session) => session.deletedAt === null);
}

function liveRecords(snapshot: DomainSnapshot): LearningRecord[] {
  return snapshot.learningRecords.filter((record) => record.deletedAt === null);
}

function sessionOf(snapshot: DomainSnapshot, record: LearningRecord): ClassSession | undefined {
  const classStudent = snapshot.classStudents.find((row) => row.id === record.classStudentId && row.deletedAt === null);
  return snapshot.classSessions.find((session) => session.id === classStudent?.classSessionId && session.deletedAt === null);
}

function statusById(snapshot: DomainSnapshot, statusId: string): AttendanceStatusDefinition | undefined {
  return snapshot.attendanceStatuses.find((status) => status.id === statusId && status.deletedAt === null);
}

function isFinalized(record: LearningRecord, date: string, asOf: string): boolean {
  if (record.recordState === "finalized") return true;
  if (record.recordState === "planned") return false;
  return date <= asOf;
}

function teacherTypeFor(snapshot: DomainSnapshot, staffUserIds: string[]): { teacherType: "thai" | "foreign" | null; multiple: boolean } {
  const teachers = staffUserIds
    .map((id) => snapshot.staffUsers.find((staff) => staff.id === id && staff.deletedAt === null))
    .filter((staff) => staff !== undefined);
  return {
    teacherType: teachers.find((staff) => staff.teacherType)?.teacherType ?? null,
    multiple: teachers.length > 1,
  };
}

function estimateRecordSatang(snapshot: DomainSnapshot, draft: ClassDraft, record: LearningDraft): { satang: number | null; note: string } {
  const status = statusById(snapshot, record.attendanceStatusId);
  if (!status || status.rateGroup === null) return { satang: null, note: "This status has no confirmed rate group, so no price is estimated." };
  if (status.rateGroup === 3) return { satang: 0, note: "This status has no tuition charge." };
  const version = selectPricingVersionForDate(snapshot, draft.date);
  if (!version) return { satang: null, note: "No rate version is effective on this date." };
  const teacher = teacherTypeFor(snapshot, record.staffUserIds);
  if (teacher.multiple && version.multipleTeacherRule === "unconfirmed") {
    return { satang: null, note: "More than one teacher is assigned. The multiple-teacher price rule is not confirmed." };
  }
  if (!teacher.teacherType) return { satang: null, note: "Set a Thai or Foreign teacher type before a price can be estimated." };
  const count = draft.classType === "pri_g" ? draft.registeredCount : null;
  try {
    const hourly = quoteHourlySatang(version, {
      classType: draft.classType,
      teacherType: teacher.teacherType,
      registeredStudentCount: count,
      rateGroup: status.rateGroup,
    });
    const minutes = minutesBetween(record.startTime, record.endTime);
    return { satang: Math.round((hourly * minutes) / 60), note: version.sample ? "Sample rate for demonstration." : "Rate version effective on this date." };
  } catch (caught) {
    return { satang: null, note: caught instanceof Error ? caught.message : "No matching rate line." };
  }
}

export function inspectClass(snapshot: DomainSnapshot, draft: ClassDraft, ignoreSessionId = draft.id): ScheduleInspection {
  const warnings: string[] = [];
  const students = [...new Set(draft.records.map((record) => record.studentId))];
  const capacity = snapshot.systemConfiguration?.capacityReferences.find((row) => row.classType === draft.classType);
  if (capacity?.referenceCapacity !== null && capacity?.referenceCapacity !== undefined && students.length > capacity.referenceCapacity) {
    warnings.push(`The class has ${students.length} students. The ${capacity.referenceCapacity} capacity figure is only a reference and does not block saving.`);
  }
  for (const session of liveSessions(snapshot)) {
    if (session.id === ignoreSessionId || session.date !== draft.date) continue;
    const sessionStudents = snapshot.classStudents
      .filter((row) => row.deletedAt === null && row.classSessionId === session.id)
      .map((row) => row.studentId);
    const sessionRecords = liveRecords(snapshot).filter((record) => sessionStudents.length > 0 && sessionOf(snapshot, record)?.id === session.id);
    for (const staffId of draft.staffUserIds) {
      if (!session.staffUserIds.includes(staffId)) continue;
      if (rangesOverlap(draft.startTime, draft.endTime, session.startTime, session.endTime)) {
        const name = snapshot.staffUsers.find((staff) => staff.id === staffId)?.name ?? "A teacher";
        warnings.push(`${name} already has a class on ${draft.date} at ${session.startTime}–${session.endTime}. Overlap does not block saving.`);
      }
    }
    for (const record of draft.records) {
      const clash = sessionRecords.find(
        (existing) =>
          sessionOf(snapshot, existing)?.id === session.id &&
          snapshot.classStudents.find((row) => row.id === existing.classStudentId)?.studentId === record.studentId &&
          rangesOverlap(record.startTime, record.endTime, existing.startTime, existing.endTime),
      );
      if (!clash) continue;
      const student = snapshot.students.find((row) => row.id === record.studentId);
      warnings.push(`${student?.nickname ?? "A student"} already has learning at ${clash.startTime}–${clash.endTime}. Overlap does not block saving.`);
    }
  }
  let plannedMinutes = 0;
  let estimatedSatang = 0;
  let priced = true;
  const notes = new Set<string>();
  for (const record of draft.records) {
    plannedMinutes += minutesBetween(record.startTime, record.endTime);
    const estimate = estimateRecordSatang(snapshot, draft, record);
    notes.add(estimate.note);
    if (estimate.satang === null) priced = false;
    else estimatedSatang += estimate.satang;
  }
  return {
    warnings: [...new Set(warnings)],
    plannedMinutes,
    estimatedSatang: priced ? estimatedSatang : null,
    estimateNote: [...notes].join(" "),
  };
}

function validateDraft(snapshot: DomainSnapshot, draft: ClassDraft): void {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(draft.date)) throw new Error("Enter the class date.");
  minutesBetween(draft.startTime, draft.endTime);
  if (!["private", "group", "pri_g"].includes(draft.classType)) throw new Error("Choose Private, Group, or Pri. G.");
  if (draft.classType === "pri_g" && (!Number.isInteger(draft.registeredCount) || draft.registeredCount < 1)) {
    throw new Error("Enter the registered student count for Pri. G.");
  }
  if (draft.staffUserIds.length === 0) throw new Error("Choose at least one teacher.");
  if (draft.records.length === 0) throw new Error("Add a learning record for each student.");
  if (!Number.isInteger(draft.repeatWeeks) || draft.repeatWeeks < 1 || draft.repeatWeeks > 26) {
    throw new Error("Repeat for 1 to 26 weeks.");
  }
  const studentIds = new Set(draft.records.map((record) => record.studentId));
  for (const studentId of studentIds) {
    if (!snapshot.students.some((student) => student.id === studentId && student.deletedAt === null)) {
      throw new Error("One of the selected students was not found.");
    }
  }
  for (const record of draft.records) {
    minutesBetween(record.startTime, record.endTime);
    if (record.startTime < draft.startTime || record.endTime > draft.endTime) {
      throw new Error("Each student's time must sit inside the class time.");
    }
    if (!snapshot.subjects.some((subject) => subject.id === record.subjectId && subject.deletedAt === null && subject.active)) {
      throw new Error("Choose an active subject.");
    }
    if (record.staffUserIds.length === 0 || record.staffUserIds.some((id) => !draft.staffUserIds.includes(id))) {
      throw new Error("A learning record's teacher must also be assigned to the class.");
    }
    const status = statusById(snapshot, record.attendanceStatusId);
    if (!status || !status.selectableForNewRecords || isLegacySubstitution(status)) {
      throw new Error("That attendance status cannot be used for a new record. Change the subject instead of using substitution.");
    }
    if (record.linkedCourseId) {
      const course = snapshot.studentCourses.find((row) => row.id === record.linkedCourseId && row.deletedAt === null);
      if (!course || course.studentId !== record.studentId) throw new Error("The selected course does not belong to that student.");
    }
    if (record.coversAbsenceId) {
      const absence = snapshot.learningRecords.find((row) => row.id === record.coversAbsenceId && row.deletedAt === null);
      const absenceStatus = absence ? statusById(snapshot, absence.attendanceStatusId) : undefined;
      if (!absence || absenceStatus?.code !== "absent") throw new Error("A make-up must point at an absence.");
      const duplicate = snapshot.learningRecords.some(
        (row) => row.deletedAt === null && row.id !== record.id && row.coversAbsenceId === record.coversAbsenceId,
      );
      if (duplicate) throw new Error("That absence already has a make-up record.");
    }
  }
}

function blankAudit(actorId: string, at: string): AuditFields {
  return newAudit(actorId, at);
}

function writeSession(snapshot: DomainSnapshot, draft: ClassDraft, actorId: string, asOf: string): { snapshot: DomainSnapshot; sessionId: string; warnings: string[] } {
  validateDraft(snapshot, draft);
  const inspection = inspectClass(snapshot, draft);
  const at = new Date().toISOString();
  const creating = draft.id.trim().length === 0;
  if (creating) assertCan(snapshot, actorId, "schedules.manage.own");
  const account = snapshot.staffUsers.find((staff) => staff.id === actorId && staff.deletedAt === null);
  if (creating && account?.role !== "admin" && !draft.staffUserIds.includes(actorId)) {
    throw new Error("Include yourself as a teacher when you create a class.");
  }
  const sessionId = creating ? crypto.randomUUID() : draft.id;
  const existing = snapshot.classSessions.find((session) => session.id === sessionId && session.deletedAt === null);
  if (!creating && !existing) throw new Error("That class was not found.");
  if (existing) assertCanEditClassSession(snapshot, actorId, existing);
  const seriesId = existing?.seriesId ?? crypto.randomUUID();
  const registeredCount = draft.classType === "pri_g" ? draft.registeredCount : new Set(draft.records.map((record) => record.studentId)).size;
  const session: ClassSession = {
    ...(existing ?? { id: sessionId, ...blankAudit(actorId, at) }),
    id: sessionId,
    date: draft.date,
    startTime: draft.startTime,
    endTime: draft.endTime,
    classType: draft.classType,
    registeredCount,
    staffUserIds: [...draft.staffUserIds],
    notes: draft.notes.trim(),
    seriesId,
    ...(existing ? touchAudit(actorId, at) : {}),
  };
  const previousStudents = snapshot.classStudents.filter((row) => row.deletedAt === null && row.classSessionId === sessionId);
  const previousRecords = liveRecords(snapshot).filter((record) => previousStudents.some((row) => row.id === record.classStudentId));
  for (const record of previousRecords) {
    if (!draft.records.some((item) => item.id === record.id) && isFinalized(record, existing?.date ?? draft.date, asOf)) {
      throw new Error("A finalized learning record cannot be removed from this class.");
    }
  }
  let classStudents = snapshot.classStudents.map((row) => {
    if (row.classSessionId !== sessionId || row.deletedAt !== null) return row;
    if (draft.records.some((record) => record.studentId === row.studentId)) return row;
    return { ...row, ...touchAudit(actorId, at), deletedAt: at, deletedBy: actorId };
  });
  const studentRowId = new Map<string, string>();
  for (const studentId of new Set(draft.records.map((record) => record.studentId))) {
    const current = classStudents.find((row) => row.deletedAt === null && row.classSessionId === sessionId && row.studentId === studentId);
    if (current) {
      studentRowId.set(studentId, current.id);
      continue;
    }
    const created: ClassStudent = { id: crypto.randomUUID(), classSessionId: sessionId, studentId, ...blankAudit(actorId, at) };
    classStudents = [...classStudents, created];
    studentRowId.set(studentId, created.id);
  }
  const keptIds = new Set(draft.records.map((record) => record.id).filter((id) => id.trim().length > 0));
  let learningRecords = snapshot.learningRecords.map((row) => {
    if (row.deletedAt !== null || !previousRecords.some((record) => record.id === row.id) || keptIds.has(row.id)) return row;
    return { ...row, ...touchAudit(actorId, at), deletedAt: at, deletedBy: actorId };
  });
  const subjectsToRecalculate = new Map<string, Set<string>>();
  function markRecalc(studentId: string, subjectId: string) {
    const set = subjectsToRecalculate.get(studentId) ?? new Set<string>();
    set.add(subjectId);
    subjectsToRecalculate.set(studentId, set);
  }
  for (const record of draft.records) {
    const minutes = minutesBetween(record.startTime, record.endTime);
    const previous = learningRecords.find((row) => row.id === record.id && row.deletedAt === null);
    if (previous) {
      assertCanEditLearningRecord(snapshot, actorId, previous);
      const finalized = isFinalized(previous, existing?.date ?? draft.date, asOf);
      learningRecords = learningRecords.map((row) =>
        row.id === previous.id
          ? {
              ...row,
              classStudentId: studentRowId.get(record.studentId) ?? row.classStudentId,
              subjectId: record.subjectId,
              staffUserIds: [...record.staffUserIds],
              startTime: record.startTime,
              endTime: record.endTime,
              durationMinutes: minutes,
              learningMode: record.learningMode,
              attendanceStatusId: record.attendanceStatusId,
              notes: record.notes.trim(),
              location: cleanLocation(record.location),
              linkedCourseId: record.linkedCourseId,
              coversAbsenceId: record.coversAbsenceId,
              seriesKey: previous.seriesKey,
              recordState: previous.recordState ?? (finalized ? "finalized" : "planned"),
              ...touchAudit(actorId, at),
            }
          : row,
      );
      if (finalized) {
        markRecalc(record.studentId, previous.subjectId);
        markRecalc(record.studentId, record.subjectId);
      }
      continue;
    }
    const created: LearningRecord = {
      id: crypto.randomUUID(),
      classStudentId: studentRowId.get(record.studentId) ?? "",
      subjectId: record.subjectId,
      staffUserIds: [...record.staffUserIds],
      startTime: record.startTime,
      endTime: record.endTime,
      durationMinutes: minutes,
      attendanceStatusId: record.attendanceStatusId,
      learningMode: record.learningMode,
      notes: record.notes.trim(),
      location: cleanLocation(record.location),
      recordState: "planned",
      linkedCourseId: record.linkedCourseId,
      coversAbsenceId: record.coversAbsenceId,
      seriesKey: record.seriesKey ?? crypto.randomUUID(),
      ...blankAudit(actorId, at),
    };
    learningRecords = [...learningRecords, created];
  }
  let next: DomainSnapshot = {
    ...snapshot,
    classSessions: existing
      ? snapshot.classSessions.map((row) => (row.id === sessionId ? session : row))
      : [...snapshot.classSessions, session],
    classStudents,
    learningRecords,
  };
  for (const [studentId, subjects] of subjectsToRecalculate) {
    for (const subjectId of subjects) next = recalculateStudentSubject(next, studentId, subjectId, actorId, asOf);
  }
  if (draft.editFuture && seriesId) next = applyFuture(next, session, actorId, asOf);
  if (creating && draft.repeatWeeks > 1) {
    for (let week = 1; week < draft.repeatWeeks; week += 1) {
      next = copySessionToDate(next, sessionId, addDays(draft.date, week * 7), actorId, seriesId);
    }
  }
  return { snapshot: next, sessionId, warnings: inspection.warnings };
}

function applyFuture(snapshot: DomainSnapshot, source: ClassSession, actorId: string, asOf: string): DomainSnapshot {
  if (!source.seriesId) return snapshot;
  let next = snapshot;
  const later = liveSessions(next).filter((session) => session.seriesId === source.seriesId && session.date > source.date);
  for (const session of later) {
    const records = liveRecords(next).filter((record) => sessionOf(next, record)?.id === session.id);
    if (records.some((record) => isFinalized(record, session.date, asOf))) continue;
    const at = new Date().toISOString();
    next = {
      ...next,
      classSessions: next.classSessions.map((row) =>
        row.id === session.id
          ? {
              ...row,
              startTime: source.startTime,
              endTime: source.endTime,
              classType: source.classType,
              registeredCount: source.registeredCount,
              staffUserIds: [...source.staffUserIds],
              notes: source.notes,
              ...touchAudit(actorId, at),
            }
          : row,
      ),
    };
    const sourceRecords = liveRecords(next).filter((record) => sessionOf(next, record)?.id === source.id);
    for (const record of records) {
      const match = sourceRecords.find((item) => item.seriesKey && item.seriesKey === record.seriesKey);
      if (!match) continue;
      next = {
        ...next,
        learningRecords: next.learningRecords.map((row) =>
          row.id === record.id
            ? {
                ...row,
                subjectId: match.subjectId,
                staffUserIds: [...match.staffUserIds],
                startTime: match.startTime,
                endTime: match.endTime,
                durationMinutes: match.durationMinutes,
                learningMode: match.learningMode,
                attendanceStatusId: match.attendanceStatusId,
                notes: match.notes,
                location: match.location ?? "",
                linkedCourseId: match.linkedCourseId,
                recordState: "planned",
                ...touchAudit(actorId, at),
              }
            : row,
        ),
      };
    }
  }
  return next;
}

function copySessionToDate(snapshot: DomainSnapshot, sessionId: string, date: string, actorId: string, seriesId: string): DomainSnapshot {
  const source = snapshot.classSessions.find((session) => session.id === sessionId && session.deletedAt === null);
  if (!source) return snapshot;
  const at = new Date().toISOString();
  const id = crypto.randomUUID();
  const students = snapshot.classStudents.filter((row) => row.deletedAt === null && row.classSessionId === source.id);
  const copies = new Map<string, string>();
  const classStudents: ClassStudent[] = students.map((row) => {
    const copyId = crypto.randomUUID();
    copies.set(row.id, copyId);
    return { ...row, id: copyId, classSessionId: id, ...newAudit(actorId, at) };
  });
  const records: LearningRecord[] = snapshot.learningRecords
    .filter((record) => record.deletedAt === null && copies.has(record.classStudentId))
    .map((record) => ({
      ...record,
      id: crypto.randomUUID(),
      classStudentId: copies.get(record.classStudentId) ?? record.classStudentId,
      recordState: "planned",
      seriesKey: record.seriesKey,
      ...newAudit(actorId, at),
    }));
  const session: ClassSession = { ...source, id, date, seriesId, ...newAudit(actorId, at) };
  return {
    ...snapshot,
    classSessions: [...snapshot.classSessions, session],
    classStudents: [...snapshot.classStudents, ...classStudents],
    learningRecords: [...snapshot.learningRecords, ...records],
  };
}

export function saveClass(snapshot: DomainSnapshot, draft: ClassDraft, actorId: string, asOf = todayISO()): { snapshot: DomainSnapshot; warnings: string[] } {
  const result = writeSession(snapshot, draft, actorId, asOf);
  return { snapshot: result.snapshot, warnings: result.warnings };
}

export function copyPreviousWeek(snapshot: DomainSnapshot, weekStart: string, actorId: string): { snapshot: DomainSnapshot; warnings: string[] } {
  assertCan(snapshot, actorId, "schedules.manage.own");
  const sourceStart = addDays(startOfWeek(weekStart), -7);
  const sourceEnd = addDays(sourceStart, 6);
  const account = snapshot.staffUsers.find((staff) => staff.id === actorId);
  const sessions = liveSessions(snapshot).filter((session) => session.date >= sourceStart && session.date <= sourceEnd);
  const own = account?.role === "admin" ? sessions : sessions.filter((session) => session.staffUserIds.length === 1 && session.staffUserIds[0] === actorId);
  let next = snapshot;
  const warnings: string[] = [];
  for (const session of own) {
    const date = addDays(session.date, 7);
    next = copySessionToDate(next, session.id, date, actorId, crypto.randomUUID());
    const copied = liveSessions(next).find((row) => row.date === date && row.seriesId !== session.seriesId && row.startTime === session.startTime);
    if (!copied) continue;
    const records = liveRecords(next).filter((record) => sessionOf(next, record)?.id === copied.id);
    warnings.push(
      ...inspectClass(next, {
        id: copied.id,
        date,
        startTime: copied.startTime,
        endTime: copied.endTime,
        classType: copied.classType,
        registeredCount: copied.registeredCount,
        staffUserIds: copied.staffUserIds,
        notes: copied.notes,
        repeatWeeks: 1,
        editFuture: false,
        records: records.map((record) => ({
          id: record.id,
          studentId: next.classStudents.find((row) => row.id === record.classStudentId)?.studentId ?? "",
          subjectId: record.subjectId,
          staffUserIds: record.staffUserIds,
          startTime: record.startTime,
          endTime: record.endTime,
          learningMode: record.learningMode,
          attendanceStatusId: record.attendanceStatusId,
          linkedCourseId: record.linkedCourseId ?? null,
          notes: record.notes,
          location: record.location ?? "",
          coversAbsenceId: record.coversAbsenceId,
          seriesKey: record.seriesKey,
        })),
      }).warnings,
    );
  }
  if (own.length === 0) warnings.push("The previous week has no class you can copy.");
  return { snapshot: next, warnings: [...new Set(warnings)] };
}

export function finalizeSession(snapshot: DomainSnapshot, sessionId: string, actorId: string, asOf = todayISO()): { snapshot: DomainSnapshot; warnings: string[] } {
  const session = snapshot.classSessions.find((row) => row.id === sessionId && row.deletedAt === null);
  if (!session) throw new Error("That class was not found.");
  if (session.date > asOf) throw new Error("A future class stays planned. Finalize it on or after the learning date.");
  assertCanEditClassSession(snapshot, actorId, session);
  const warnings: string[] = [];
  const at = new Date().toISOString();
  const records = liveRecords(snapshot).filter((record) => sessionOf(snapshot, record)?.id === sessionId);
  if (records.length === 0) throw new Error("This class has no learning records to finalize.");
  let learningRecords = snapshot.learningRecords;
  let prices = [...(snapshot.recordedSessionPrices ?? [])];
  const version = selectPricingVersionForDate(snapshot, session.date);
  for (const record of records) {
    assertCanEditLearningRecord(snapshot, actorId, record);
    learningRecords = learningRecords.map((row) => (row.id === record.id ? { ...row, recordState: "finalized", ...touchAudit(actorId, at) } : row));
    if (prices.some((price) => price.deletedAt === null && price.learningRecordId === record.id)) continue;
    const status = statusById(snapshot, record.attendanceStatusId);
    if (!status || status.rateGroup === null || !version) {
      warnings.push("A learning record was finalized without a recorded price because its rate is not confirmed.");
      continue;
    }
    const teacher = teacherTypeFor(snapshot, record.staffUserIds);
    if (teacher.multiple && version.multipleTeacherRule === "unconfirmed") {
      warnings.push("A learning record has more than one teacher. No price was recorded because that rule is not confirmed.");
      continue;
    }
    if (!teacher.teacherType) {
      warnings.push("A learning record was finalized without a price because the teacher type is not set.");
      continue;
    }
    try {
      const price: RecordedSessionPrice = {
        id: crypto.randomUUID(),
        learningRecordId: record.id,
        pricingVersionId: version.id,
        pricePerHourSatang: quoteHourlySatang(version, {
          classType: session.classType,
          teacherType: teacher.teacherType,
          registeredStudentCount: session.classType === "pri_g" ? session.registeredCount : null,
          rateGroup: status.rateGroup,
        }),
        classType: session.classType,
        teacherType: teacher.teacherType,
        rateGroup: status.rateGroup,
        registeredStudentCount: session.classType === "pri_g" ? session.registeredCount : null,
        ...newAudit(actorId, at),
      };
      prices = [...prices, price];
    } catch {
      warnings.push("A learning record was finalized without a recorded price because no rate line matched.");
    }
  }
  let next: DomainSnapshot = { ...snapshot, learningRecords, recordedSessionPrices: prices };
  const seen = new Set<string>();
  for (const record of records) {
    const studentId = snapshot.classStudents.find((row) => row.id === record.classStudentId)?.studentId;
    if (!studentId) continue;
    const key = `${studentId}:${record.subjectId}`;
    if (seen.has(key)) continue;
    seen.add(key);
    next = recalculateStudentSubject(next, studentId, record.subjectId, actorId, asOf);
  }
  return { snapshot: next, warnings };
}

export function createMakeup(
  snapshot: DomainSnapshot,
  absenceRecordId: string,
  input: { date: string; startTime: string; endTime: string; staffUserIds: string[]; learningMode: LearningMode },
  actorId: string,
  asOf = todayISO(),
): { snapshot: DomainSnapshot; warnings: string[] } {
  const absence = snapshot.learningRecords.find((row) => row.id === absenceRecordId && row.deletedAt === null);
  if (!absence) throw new Error("That absence was not found.");
  const absenceStatus = statusById(snapshot, absence.attendanceStatusId);
  if (absenceStatus?.code !== "absent") throw new Error("Choose an absence record.");
  if (snapshot.learningRecords.some((row) => row.deletedAt === null && row.coversAbsenceId === absence.id)) {
    throw new Error("That absence already has a make-up record.");
  }
  const classStudent = snapshot.classStudents.find((row) => row.id === absence.classStudentId && row.deletedAt === null);
  const session = snapshot.classSessions.find((row) => row.id === classStudent?.classSessionId && row.deletedAt === null);
  if (!classStudent || !session) throw new Error("The absence is not attached to a class.");
  const makeupStatus = snapshot.attendanceStatuses.find((status) => status.deletedAt === null && status.code === "makeup" && status.selectableForNewRecords);
  if (!makeupStatus) throw new Error("Make-up class is not available.");
  const draft: ClassDraft = {
    id: "",
    date: input.date,
    startTime: input.startTime,
    endTime: input.endTime,
    classType: session.classType,
    registeredCount: session.classType === "pri_g" ? session.registeredCount : 1,
    staffUserIds: input.staffUserIds,
    notes: "Make-up for an absence. The original absence stays free.",
    repeatWeeks: 1,
    editFuture: false,
    records: [
      {
        id: "",
        studentId: classStudent.studentId,
        subjectId: absence.subjectId,
        staffUserIds: input.staffUserIds,
        startTime: input.startTime,
        endTime: input.endTime,
        learningMode: input.learningMode,
        attendanceStatusId: makeupStatus.id,
        linkedCourseId: absence.linkedCourseId ?? null,
        notes: "",
        location: absence.location ?? "",
        coversAbsenceId: absence.id,
        seriesKey: null,
      },
    ],
  };
  const saved = saveClass(snapshot, draft, actorId, asOf);
  return { snapshot: saved.snapshot, warnings: ["The absence remains free. Finalize the make-up after it is completed.", ...saved.warnings] };
}

export function billingDiscrepancy(snapshot: DomainSnapshot, recordId: string): string | null {
  const record = snapshot.learningRecords.find((row) => row.id === recordId && row.deletedAt === null);
  const session = record ? sessionOf(snapshot, record) : undefined;
  if (!record || !session || !isFinalized(record, session.date, todayISO())) return null;
  const recorded = (snapshot.recordedSessionPrices ?? []).find((price) => price.deletedAt === null && price.learningRecordId === record.id);
  const status = statusById(snapshot, record.attendanceStatusId);
  const version = selectPricingVersionForDate(snapshot, session.date);
  if (!recorded) return "No price was recorded for this finalized learning. Issued documents were not changed.";
  if (!status?.rateGroup || !version) return "The recorded price was kept. A current rate could not be compared.";
  const teacher = teacherTypeFor(snapshot, record.staffUserIds);
  if (teacher.multiple && version.multipleTeacherRule === "unconfirmed") {
    return "The recorded price was kept. Multiple-teacher pricing is not confirmed.";
  }
  if (!teacher.teacherType) return "The recorded price was kept. The teacher type is not set.";
  try {
    const hourly = quoteHourlySatang(version, {
      classType: session.classType,
      teacherType: teacher.teacherType,
      registeredStudentCount: session.classType === "pri_g" ? session.registeredCount : null,
      rateGroup: status.rateGroup,
    });
    if (hourly !== recorded.pricePerHourSatang) {
      return "The current rate differs from the price recorded for this learning. The recorded price and issued documents were not changed.";
    }
  } catch {
    return "The recorded price was kept because the current rate line could not be read.";
  }
  return null;
}

function cleanLocation(value: string | undefined): string {
  const location = (value ?? "").trim();
  if (location.length > 80) throw new Error("Location must be 80 characters or fewer.");
  return location;
}

function exampleAudit(at: string): AuditFields {
  return newAudit("migration", at);
}

export function upgradeSchedule(snapshot: DomainSnapshot): { snapshot: DomainSnapshot; changed: boolean } {
  let changed = false;
  const classSessions = snapshot.classSessions.map((session) => {
    if (session.classType && session.notes !== undefined && session.seriesId !== undefined && session.registeredCount) return session;
    changed = true;
    const count = snapshot.classStudents.filter((row) => row.deletedAt === null && row.classSessionId === session.id).length;
    return {
      ...session,
      classType: session.classType ?? (session.id === "SES-DEMO-1" ? "group" : "private"),
      registeredCount: session.registeredCount || Math.max(1, count),
      notes: session.notes ?? (session.id === "SES-DEMO-1" ? "Shared demo class with two teachers." : ""),
      seriesId: session.seriesId ?? null,
    };
  });
  const learningRecords = snapshot.learningRecords.map((record) => {
    if (record.notes !== undefined && record.coversAbsenceId !== undefined && record.seriesKey !== undefined) return record;
    changed = true;
    return { ...record, notes: record.notes ?? "", coversAbsenceId: record.coversAbsenceId ?? null, seriesKey: record.seriesKey ?? null };
  });
  let next: DomainSnapshot = { ...snapshot, classSessions, learningRecords };
  const audit = exampleAudit("2026-11-30T02:00:00.000Z");
  const student1 = canonicalStudentId("STU-0001");
  const student2 = canonicalStudentId("STU-0002");
  const student3 = canonicalStudentId("STU-0003");
  const additions: Array<{ session: ClassSession; students: ClassStudent[]; records: LearningRecord[] }> = [];
  if (!next.classSessions.some((session) => session.id === "SES-WEEK-PRIG")) {
    additions.push({
      session: {
        id: "SES-WEEK-PRIG",
        date: "2026-12-01",
        startTime: "15:00",
        endTime: "17:00",
        classType: "pri_g",
        registeredCount: 3,
        staffUserIds: ["staff-1", "admin-1"],
        notes: "Pri. G. example. Students study different subjects and times.",
        seriesId: "SERIES-WEEK-PRIG",
        ...audit,
      },
      students: [
        { id: "CS-PRIG-1", classSessionId: "SES-WEEK-PRIG", studentId: student1, ...audit },
        { id: "CS-PRIG-2", classSessionId: "SES-WEEK-PRIG", studentId: student2, ...audit },
      ],
      records: [
        recordExample("LR-PRIG-1", "CS-PRIG-1", "SUB-MATH", "15:00", "16:00", 60, "ATT-CONFIRMED", "online", ["staff-1"], "KEY-PRIG-1", audit),
        recordExample("LR-PRIG-2", "CS-PRIG-1", "SUB-ENG", "16:00", "17:00", 60, "ATT-CONFIRMED", "in_room", ["admin-1"], "KEY-PRIG-2", audit),
        recordExample("LR-PRIG-3", "CS-PRIG-2", "SUB-ENG", "15:30", "16:30", 60, "ATT-CONFIRMED", "in_room", ["staff-1"], "KEY-PRIG-3", audit),
      ],
    });
  }
  if (!next.classSessions.some((session) => session.id === "SES-WEEK-OVERLAP")) {
    additions.push({
      session: {
        id: "SES-WEEK-OVERLAP",
        date: "2026-12-01",
        startTime: "15:30",
        endTime: "16:30",
        classType: "private",
        registeredCount: 1,
        staffUserIds: ["staff-1"],
        notes: "Overlaps the Pri. G. class for the same teacher.",
        seriesId: null,
        ...audit,
      },
      students: [{ id: "CS-OVERLAP-1", classSessionId: "SES-WEEK-OVERLAP", studentId: student3, ...audit }],
      records: [recordExample("LR-OVERLAP-1", "CS-OVERLAP-1", "SUB-MATH", "15:30", "16:30", 60, "ATT-CONFIRMED", "in_room", ["staff-1"], null, audit)],
    });
  }
  if (!next.classSessions.some((session) => session.id === "SES-WEEK-STUDENT")) {
    additions.push({
      session: {
        id: "SES-WEEK-STUDENT",
        date: "2026-12-01",
        startTime: "16:00",
        endTime: "17:00",
        classType: "private",
        registeredCount: 1,
        staffUserIds: ["admin-1"],
        notes: "Overlaps the same student's English time in the Pri. G. class.",
        seriesId: null,
        ...audit,
      },
      students: [{ id: "CS-STUDENT-OVERLAP", classSessionId: "SES-WEEK-STUDENT", studentId: student1, ...audit }],
      records: [recordExample("LR-STUDENT-OVERLAP", "CS-STUDENT-OVERLAP", "SUB-MATH", "16:00", "17:00", 60, "ATT-EXTRA", "online", ["admin-1"], null, audit)],
    });
  }
  if (!next.classSessions.some((session) => session.id === "SES-ABSENT-1")) {
    additions.push({
      session: {
        id: "SES-ABSENT-1",
        date: "2026-11-20",
        startTime: "16:00",
        endTime: "17:00",
        classType: "private",
        registeredCount: 1,
        staffUserIds: ["staff-1"],
        notes: "Absence available for a make-up. It has no tuition charge.",
        seriesId: null,
        ...audit,
      },
      students: [{ id: "CS-ABSENT-1", classSessionId: "SES-ABSENT-1", studentId: student1, ...audit }],
      records: [
        {
          ...recordExample("LR-ABSENT-1", "CS-ABSENT-1", "SUB-MATH", "16:00", "17:00", 60, "ATT-ABSENT", "in_room", ["staff-1"], null, audit),
          recordState: "finalized",
        },
      ],
    });
  }
  if (additions.length > 0) changed = true;
  if (!changed) return { snapshot, changed: false };
  return {
    changed: true,
    snapshot: {
      ...next,
      classSessions: [...next.classSessions, ...additions.flatMap((item) => [item.session])],
      classStudents: [...next.classStudents, ...additions.flatMap((item) => item.students)],
      learningRecords: [...next.learningRecords, ...additions.flatMap((item) => item.records)],
    },
  };
}

function recordExample(
  id: string,
  classStudentId: string,
  subjectId: string,
  startTime: string,
  endTime: string,
  durationMinutes: number,
  attendanceStatusId: string,
  learningMode: LearningMode,
  staffUserIds: string[],
  seriesKey: string | null,
  audit: AuditFields,
): LearningRecord {
  return {
    id,
    classStudentId,
    subjectId,
    startTime,
    endTime,
    durationMinutes,
    attendanceStatusId,
    learningMode,
    staffUserIds,
    notes: "",
    recordState: "planned",
    linkedCourseId: null,
    coversAbsenceId: null,
    seriesKey,
    ...audit,
  };
}
