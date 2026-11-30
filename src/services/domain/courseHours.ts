export type RecordEffect = "main" | "additional" | "none" | "planned";

export interface EngineCourse {
  id: string;
  courseNumber: number;
  targetMinutes: number;
  /** Extra room. These minutes are not completed learning. */
  openingMainMinutes: number;
  /** Completed hours already on the course before these records. */
  progressMainMinutes: number;
  closed: boolean;
}

export interface EngineRecord {
  id: string;
  date: string;
  minutes: number;
  effect: RecordEffect;
  linkedCourseId: string | null;
}

export interface EngineAllocation {
  learningRecordId: string;
  courseId: string;
  hourKind: "main" | "additional";
  minutes: number;
}

export interface EngineResult {
  courses: EngineCourse[];
  allocations: EngineAllocation[];
  createdCourseIds: string[];
  completionDateByCourse: Record<string, string | null>;
  completedMainByCourse: Record<string, number>;
}

function assertMinutes(minutes: number): void {
  if (!Number.isInteger(minutes) || minutes < 0) {
    throw new Error("Course hours must be whole minutes.");
  }
}

function roomFor(course: EngineCourse, allocatedMain: number): number {
  return Math.max(0, course.targetMinutes + course.openingMainMinutes - course.progressMainMinutes - allocatedMain);
}

/**
 * Splits finalized main hours across sequential courses.
 * Additional hours stay on one course. Planned, absent, and other free records allocate nothing.
 * The same record id is applied once.
 */
export function allocateCourseHours(
  courses: EngineCourse[],
  records: EngineRecord[],
  defaultTargetMinutes: number,
  createId: (courseNumber: number) => string,
): EngineResult {
  assertMinutes(defaultTargetMinutes);
  if (defaultTargetMinutes < 1) throw new Error("The next course needs a target of at least one minute.");
  const sequence = [...courses].sort((left, right) => left.courseNumber - right.courseNumber || left.id.localeCompare(right.id));
  const createdCourseIds: string[] = [];
  const allocatedMain = new Map<string, number>();
  const completionDateByCourse: Record<string, string | null> = {};
  const allocations: EngineAllocation[] = [];
  const seen = new Set<string>();

  function ensureNumber(courseNumber: number): EngineCourse {
    const existing = sequence.find((course) => course.courseNumber === courseNumber);
    if (existing) return existing;
    const created: EngineCourse = {
      id: createId(courseNumber),
      courseNumber,
      targetMinutes: defaultTargetMinutes,
      openingMainMinutes: 0,
      progressMainMinutes: 0,
      closed: false,
    };
    sequence.push(created);
    sequence.sort((left, right) => left.courseNumber - right.courseNumber || left.id.localeCompare(right.id));
    createdCourseIds.push(created.id);
    return created;
  }

  function currentCourse(): EngineCourse {
    if (sequence.length === 0) return ensureNumber(1);
    return sequence.find((course) => roomFor(course, allocatedMain.get(course.id) ?? 0) > 0) ?? sequence[sequence.length - 1] ?? ensureNumber(1);
  }

  const ordered = [...records].sort((left, right) => left.date.localeCompare(right.date) || left.id.localeCompare(right.id));
  for (const record of ordered) {
    if (seen.has(record.id)) continue;
    seen.add(record.id);
    assertMinutes(record.minutes);
    if (record.effect === "none" || record.effect === "planned" || record.minutes === 0) continue;

    if (record.effect === "additional") {
      const linked = record.linkedCourseId ? sequence.find((course) => course.id === record.linkedCourseId) : undefined;
      if (record.linkedCourseId && !linked) throw new Error("The linked course is not in this subject sequence.");
      const course = linked ?? currentCourse();
      allocations.push({ learningRecordId: record.id, courseId: course.id, hourKind: "additional", minutes: record.minutes });
      continue;
    }

    let remaining = record.minutes;
    let index = 0;
    if (record.linkedCourseId) {
      const linkedIndex = sequence.findIndex((course) => course.id === record.linkedCourseId);
      if (linkedIndex < 0) throw new Error("The linked course is not in this subject sequence.");
      index = linkedIndex;
    } else {
      const openIndex = sequence.findIndex((course) => roomFor(course, allocatedMain.get(course.id) ?? 0) > 0);
      index = openIndex === -1 ? sequence.length : openIndex;
    }

    while (remaining > 0) {
      if (index >= sequence.length) {
        const previousNumber = sequence.length === 0 ? 0 : sequence[sequence.length - 1]?.courseNumber ?? 0;
        ensureNumber(previousNumber + 1);
      }
      const course = sequence[index];
      if (!course) break;
      const available = roomFor(course, allocatedMain.get(course.id) ?? 0);
      if (available <= 0) {
        index += 1;
        continue;
      }
      const take = Math.min(available, remaining);
      allocations.push({ learningRecordId: record.id, courseId: course.id, hourKind: "main", minutes: take });
      const nextAllocated = (allocatedMain.get(course.id) ?? 0) + take;
      allocatedMain.set(course.id, nextAllocated);
      const completed = course.progressMainMinutes + nextAllocated;
      if (completionDateByCourse[course.id] === undefined && completed >= course.targetMinutes) {
        completionDateByCourse[course.id] = record.date;
      }
      remaining -= take;
    }
  }

  const completedMainByCourse: Record<string, number> = {};
  for (const course of sequence) {
    completedMainByCourse[course.id] = course.progressMainMinutes + (allocatedMain.get(course.id) ?? 0);
    if (completionDateByCourse[course.id] === undefined) completionDateByCourse[course.id] = null;
  }

  return { courses: sequence, allocations, createdCourseIds, completionDateByCourse, completedMainByCourse };
}

export function deriveLifecycle(input: {
  closedAt: string | null;
  completedMainMinutes: number;
  targetMinutes: number;
  firstLearningDate: string | null;
  expiryDate: string | null;
  asOf: string;
}): "planned" | "in_progress" | "completed" | "expired" | "closed" {
  if (input.closedAt) return "closed";
  if (input.targetMinutes > 0 && input.completedMainMinutes >= input.targetMinutes) return "completed";
  if (input.firstLearningDate && input.expiryDate && input.asOf > input.expiryDate) return "expired";
  if (input.firstLearningDate) return "in_progress";
  return "planned";
}
