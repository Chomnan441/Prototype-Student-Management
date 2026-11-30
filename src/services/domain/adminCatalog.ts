import type { AuditFields } from "../../types";
import type {
  AttendanceRateGroup,
  AttendanceStatusDefinition,
  ClassCapacityReference,
  ClassTypeCode,
  CoursePricingOverride,
  Discount,
  DiscountKind,
  DomainSnapshot,
  Group2ChargeMode,
  MultipleTeacherPricingRule,
  PricingRateLine,
  PricingVersion,
  Subject,
  SystemConfiguration,
  TargetHours,
  TeacherType,
} from "../../types/domain";
import { TARGET_HOURS } from "../../types/domain";
import { todayISO } from "../../utils/format";
import { assertAdmin } from "./access";
import { newAudit, touchAudit } from "./audit";

const SAMPLE_ACTOR = "migration";
const SAMPLE_AT = "2026-01-01T02:00:00.000Z";

export function isMathOnlineName(name: string): boolean {
  return /math\s*online/i.test(name.trim());
}

export function isLegacySubstitution(status: { code: string; label: string }): boolean {
  return /substitut/i.test(status.code) || /substitut/i.test(status.label);
}

export function behaviorForGroup(group: AttendanceRateGroup | null, blocked: boolean): Pick<
  AttendanceStatusDefinition,
  "rateGroup" | "countsTowardMainHours" | "chargesTuition" | "tracksHoursSeparately" | "deductsMainHours" | "selectableForNewRecords"
> {
  if (group === 1) {
    return {
      rateGroup: 1,
      countsTowardMainHours: true,
      chargesTuition: true,
      tracksHoursSeparately: false,
      deductsMainHours: false,
      selectableForNewRecords: !blocked,
    };
  }
  if (group === 2) {
    return {
      rateGroup: 2,
      countsTowardMainHours: false,
      chargesTuition: true,
      tracksHoursSeparately: true,
      deductsMainHours: false,
      selectableForNewRecords: !blocked,
    };
  }
  if (group === 3) {
    return {
      rateGroup: 3,
      countsTowardMainHours: false,
      chargesTuition: false,
      tracksHoursSeparately: true,
      deductsMainHours: false,
      selectableForNewRecords: !blocked,
    };
  }
  return {
    rateGroup: null,
    countsTowardMainHours: false,
    chargesTuition: false,
    tracksHoursSeparately: false,
    deductsMainHours: false,
    selectableForNewRecords: false,
  };
}

export function attendanceStatus(
  id: string,
  code: string,
  label: string,
  group: AttendanceRateGroup | null,
  audit: AuditFields,
): AttendanceStatusDefinition {
  return {
    id,
    code,
    label,
    ...behaviorForGroup(group, isLegacySubstitution({ code, label })),
    ...audit,
  };
}

const CONFIRMED_STATUSES: { id: string; code: string; label: string; rateGroup: AttendanceRateGroup }[] = [
  { id: "ATT-CONFIRMED", code: "confirmed", label: "Confirmed", rateGroup: 1 },
  { id: "ATT-MAKEUP", code: "makeup", label: "Make-up class", rateGroup: 1 },
  { id: "ATT-EXTRA", code: "extra", label: "Extra", rateGroup: 1 },
  { id: "ATT-COLLAB", code: "collab", label: "Collab", rateGroup: 2 },
  { id: "ATT-ADD", code: "add", label: "Add", rateGroup: 2 },
  { id: "ATT-SPECIAL", code: "special", label: "Special", rateGroup: 2 },
  { id: "ATT-ABSENT", code: "absent", label: "Absent", rateGroup: 3 },
];

function sampleLine(
  id: string,
  classType: ClassTypeCode,
  teacherType: TeacherType,
  registeredStudentCount: number | null,
  group1Baht: number,
  group2Baht: number,
): PricingRateLine {
  return {
    id,
    classType,
    teacherType,
    registeredStudentCount,
    group1PricePerHourSatang: group1Baht * 100,
    group2PricePerHourSatang: group2Baht * 100,
    group2SurchargePerHourSatang: 15000,
  };
}

/** Demo prices only. They are stored here so screens can read them from the snapshot. */
export function samplePricingVersion(audit: AuditFields = newAudit(SAMPLE_ACTOR, SAMPLE_AT)): PricingVersion {
  return {
    id: "PRICE-SAMPLE-2026",
    effectiveFrom: "2026-01-01",
    label: "Sample rates for demonstration",
    sample: true,
    group2Mode: "separate_rate",
    multipleTeacherRule: "unconfirmed",
    lines: [
      sampleLine("LINE-PRIV-TH", "private", "thai", null, 500, 650),
      sampleLine("LINE-PRIV-FO", "private", "foreign", null, 700, 900),
      sampleLine("LINE-GROUP-TH", "group", "thai", null, 350, 480),
      sampleLine("LINE-GROUP-FO", "group", "foreign", null, 500, 680),
      sampleLine("LINE-PRIG-2-TH", "pri_g", "thai", 2, 450, 600),
      sampleLine("LINE-PRIG-2-FO", "pri_g", "foreign", 2, 600, 780),
      sampleLine("LINE-PRIG-3-TH", "pri_g", "thai", 3, 400, 540),
      sampleLine("LINE-PRIG-3-FO", "pri_g", "foreign", 3, 520, 680),
      sampleLine("LINE-PRIG-4-TH", "pri_g", "thai", 4, 350, 480),
      sampleLine("LINE-PRIG-4-FO", "pri_g", "foreign", 4, 450, 600),
    ],
    ...audit,
  };
}

export function defaultSystemConfiguration(): SystemConfiguration {
  return {
    defaultTargetHours: 20,
    availableTargetHours: [10, 20, 30, 40],
    courseExpiryCalendarMonths: 5,
    numbering: {
      invoicePrefix: "INV-2026",
      invoiceNext: 2,
      invoiceWidth: 4,
      receiptPrefix: "REC-2026",
      receiptNext: 1,
      receiptWidth: 4,
    },
    institution: {
      name: "BrightMind Academy",
      issuerName: "Kittisak Wongchai",
      issuerTitle: "",
      paymentInstructions: "",
      logoDataUrl: "",
    },
    notificationThresholds: {
      nearCompletionRemainingMinutes: 120,
      expiryWarningDays: 30,
    },
    capacityReferences: [
      {
        id: "CAP-PRIVATE",
        classType: "private",
        referenceCapacity: 1,
        note: "Reference only. This number does not block a class.",
      },
      {
        id: "CAP-GROUP",
        classType: "group",
        referenceCapacity: null,
        note: "Reference only. A group size limit is not confirmed.",
      },
      {
        id: "CAP-PRI-G",
        classType: "pri_g",
        referenceCapacity: null,
        note: "Reference only. Pri. G. price uses the registered student count.",
      },
    ],
  };
}

export function addCalendarMonths(isoDate: string, months: number): string {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(isoDate);
  if (!match || !Number.isInteger(months) || months < 0) throw new Error("Enter a valid date.");
  const year = Number(match[1]);
  const monthIndex = Number(match[2]) - 1;
  const day = Number(match[3]);
  const lastDay = new Date(year, monthIndex + months + 1, 0).getDate();
  return todayISO(new Date(year, monthIndex + months, Math.min(day, lastDay)));
}

export function formatDocumentNumber(prefix: string, sequence: number, width: number): string {
  return `${prefix}-${String(sequence).padStart(width, "0")}`;
}

export function selectPricingVersionForDate(snapshot: DomainSnapshot, isoDate: string): PricingVersion | null {
  const versions = (snapshot.pricingVersions ?? [])
    .filter((version) => version.deletedAt === null && version.effectiveFrom <= isoDate)
    .sort((left, right) => right.effectiveFrom.localeCompare(left.effectiveFrom) || right.createdAt.localeCompare(left.createdAt));
  return versions[0] ?? null;
}

export function statusesForNewRecords(snapshot: DomainSnapshot): AttendanceStatusDefinition[] {
  return snapshot.attendanceStatuses.filter(
    (status) => status.deletedAt === null && status.selectableForNewRecords && !isLegacySubstitution(status),
  );
}

function confirmedGroup(code: string): AttendanceRateGroup | null {
  return CONFIRMED_STATUSES.find((status) => status.code === code)?.rateGroup ?? null;
}

function normalizeStatus(status: AttendanceStatusDefinition): AttendanceStatusDefinition {
  const blocked = isLegacySubstitution(status);
  const known = confirmedGroup(status.code);
  const group = blocked ? status.rateGroup ?? null : known ?? status.rateGroup ?? null;
  return { ...status, ...behaviorForGroup(group, blocked || group === null) };
}

export function upgradeAdminCatalog(snapshot: DomainSnapshot): { snapshot: DomainSnapshot; changed: boolean } {
  let changed = false;
  const audit = newAudit(SAMPLE_ACTOR, SAMPLE_AT);

  const staffUsers = snapshot.staffUsers.map((staff) => {
    if (staff.teacherType === "thai" || staff.teacherType === "foreign" || staff.teacherType === null) return staff;
    changed = true;
    return { ...staff, teacherType: null };
  });

  let subjects = snapshot.subjects.map((subject) => {
    const active = typeof subject.active === "boolean" ? subject.active : true;
    let name = subject.name;
    if (subject.id === "SUB-MATH" && name === "Mathematics") {
      name = "Math";
      changed = true;
    }
    if (isMathOnlineName(name) && active) changed = true;
    if (active !== subject.active || name !== subject.name) changed = true;
    return { ...subject, name, active: isMathOnlineName(name) ? false : active };
  });
  if (!subjects.some((subject) => subject.deletedAt === null && subject.name.trim().toLowerCase() === "math adv.")) {
    subjects = [...subjects, { id: "SUB-MATH-ADV", name: "Math Adv.", active: true, ...audit }];
    changed = true;
  }

  let attendanceStatuses = snapshot.attendanceStatuses.map((status) => {
    const next = normalizeStatus(status);
    if (
      next.rateGroup !== status.rateGroup ||
      next.selectableForNewRecords !== status.selectableForNewRecords ||
      next.countsTowardMainHours !== status.countsTowardMainHours ||
      next.chargesTuition !== status.chargesTuition ||
      next.deductsMainHours !== status.deductsMainHours
    ) {
      changed = true;
    }
    return next;
  });
  for (const confirmed of CONFIRMED_STATUSES) {
    if (attendanceStatuses.some((status) => status.code === confirmed.code)) continue;
    attendanceStatuses = [...attendanceStatuses, attendanceStatus(confirmed.id, confirmed.code, confirmed.label, confirmed.rateGroup, audit)];
    changed = true;
  }

  const discounts = snapshot.discounts.map((discount) => {
    if (discount.kind === "percentage" || discount.kind === "fixed_amount" || discount.kind === "custom_hourly_rate") {
      return discount;
    }
    changed = true;
    return {
      ...discount,
      kind: "fixed_amount" as const,
      amountSatang: typeof discount.amountSatang === "number" ? discount.amountSatang : null,
      percent: null,
      customHourlyRateSatang: null,
      studentId: null,
      studentCourseId: null,
    };
  });

  const pricingVersions = Array.isArray(snapshot.pricingVersions) ? snapshot.pricingVersions : [samplePricingVersion(audit)];
  const coursePricingOverrides = Array.isArray(snapshot.coursePricingOverrides) ? snapshot.coursePricingOverrides : [];
  const recordedSessionPrices = Array.isArray(snapshot.recordedSessionPrices) ? snapshot.recordedSessionPrices : [];
  const systemConfiguration = snapshot.systemConfiguration ?? defaultSystemConfiguration();
  if (!Array.isArray(snapshot.pricingVersions) || !Array.isArray(snapshot.coursePricingOverrides) || !Array.isArray(snapshot.recordedSessionPrices) || !snapshot.systemConfiguration) {
    changed = true;
  }

  if (!changed) return { snapshot, changed: false };
  return {
    changed: true,
    snapshot: {
      ...snapshot,
      staffUsers,
      subjects,
      attendanceStatuses,
      discounts,
      pricingVersions,
      coursePricingOverrides,
      recordedSessionPrices,
      systemConfiguration,
    },
  };
}

function requireDate(value: string, label: string): string {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) throw new Error(`Enter ${label}.`);
  return value;
}

function bahtFieldToSatang(value: number, label: string): number {
  if (!Number.isFinite(value) || value < 0) throw new Error(`${label} cannot be negative.`);
  const satang = Math.round(value * 100);
  if (Math.abs(value * 100 - satang) > 0.001) throw new Error(`${label} can use at most two decimal places.`);
  return satang;
}

export function saveSubject(
  snapshot: DomainSnapshot,
  input: { id: string; name: string },
  actorId: string,
): DomainSnapshot {
  assertAdmin(snapshot, actorId);
  const name = input.name.trim();
  if (name.length < 2) throw new Error("Enter the subject name.");
  if (isMathOnlineName(name)) {
    throw new Error("Math Online is not a subject. Online and On-site are learning modes for every subject.");
  }
  const duplicate = snapshot.subjects.some(
    (subject) => subject.deletedAt === null && subject.id !== input.id && subject.name.trim().toLowerCase() === name.toLowerCase(),
  );
  if (duplicate) throw new Error("That subject name is already in use.");
  const existing = snapshot.subjects.find((subject) => subject.id === input.id);
  const subjects: Subject[] = existing
    ? snapshot.subjects.map((subject) => (subject.id === input.id ? { ...subject, name, ...touchAudit(actorId) } : subject))
    : [...snapshot.subjects, { id: crypto.randomUUID(), name, active: true, ...newAudit(actorId) }];
  return { ...snapshot, subjects };
}

export function deactivateSubject(snapshot: DomainSnapshot, subjectId: string, actorId: string): DomainSnapshot {
  assertAdmin(snapshot, actorId);
  const subject = snapshot.subjects.find((row) => row.id === subjectId && row.deletedAt === null);
  if (!subject) throw new Error("That subject was not found.");
  if (!subject.active) return snapshot;
  return {
    ...snapshot,
    subjects: snapshot.subjects.map((row) => (row.id === subjectId ? { ...row, active: false, ...touchAudit(actorId) } : row)),
  };
}

export interface AttendanceDraft {
  id: string;
  label: string;
  rateGroup: AttendanceRateGroup | null;
}

export function saveAttendanceStatus(snapshot: DomainSnapshot, draft: AttendanceDraft, actorId: string): DomainSnapshot {
  assertAdmin(snapshot, actorId);
  const label = draft.label.trim();
  if (label.length < 2) throw new Error("Enter the status name.");
  const existing = snapshot.attendanceStatuses.find((status) => status.id === draft.id);
  const code = existing?.code ?? label.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
  if (!code) throw new Error("Enter the status name.");
  const known = confirmedGroup(existing?.code ?? "");
  if (existing && known !== null && draft.rateGroup !== known) {
    throw new Error("That status already has a confirmed rate group.");
  }
  const blocked = isLegacySubstitution({ code, label });
  const next = {
    ...(existing ?? { id: crypto.randomUUID(), ...newAudit(actorId) }),
    code,
    label,
    ...behaviorForGroup(draft.rateGroup, blocked || draft.rateGroup === null),
    ...(existing ? touchAudit(actorId) : {}),
  };
  if (blocked) next.selectableForNewRecords = false;
  const attendanceStatuses = existing
    ? snapshot.attendanceStatuses.map((status) => (status.id === existing.id ? next : status))
    : [...snapshot.attendanceStatuses, next];
  return { ...snapshot, attendanceStatuses };
}

export interface PricingVersionDraft {
  effectiveFrom: string;
  label: string;
  sample: boolean;
  group2Mode: Group2ChargeMode;
  multipleTeacherRule: MultipleTeacherPricingRule;
  lines: PricingRateLine[];
}

function validateLines(lines: PricingRateLine[]): void {
  if (lines.length === 0) throw new Error("Add at least one price line.");
  const seen = new Set<string>();
  for (const line of lines) {
    if (line.group2PricePerHourSatang <= line.group1PricePerHourSatang) {
      throw new Error("Rate Group 2 must cost more than Rate Group 1.");
    }
    if (line.group2SurchargePerHourSatang <= 0) throw new Error("The Group 2 surcharge must be greater than zero.");
    if (line.classType === "pri_g") {
      if (!Number.isInteger(line.registeredStudentCount) || (line.registeredStudentCount ?? 0) < 1) {
        throw new Error("Pri. G. pricing needs the registered student count.");
      }
    } else if (line.registeredStudentCount !== null) {
      throw new Error("Registered student count is used for Pri. G. only.");
    }
    const key = `${line.classType}:${line.teacherType}:${line.registeredStudentCount ?? ""}`;
    if (seen.has(key)) throw new Error("Each class type, teacher type, and Pri. G. count can have one line.");
    seen.add(key);
  }
}

export function createPricingVersion(
  snapshot: DomainSnapshot,
  draft: PricingVersionDraft,
  actorId: string,
): DomainSnapshot {
  assertAdmin(snapshot, actorId);
  const label = draft.label.trim();
  if (label.length < 2) throw new Error("Enter a name for this rate version.");
  const effectiveFrom = requireDate(draft.effectiveFrom, "the effective date");
  validateLines(draft.lines);
  const version: PricingVersion = {
    id: crypto.randomUUID(),
    effectiveFrom,
    label,
    sample: draft.sample,
    group2Mode: draft.group2Mode,
    multipleTeacherRule: draft.multipleTeacherRule,
    lines: draft.lines.map((line) => ({ ...line, id: crypto.randomUUID() })),
    ...newAudit(actorId),
  };
  return { ...snapshot, pricingVersions: [...(snapshot.pricingVersions ?? []), version] };
}

export function createCoursePricingOverride(
  snapshot: DomainSnapshot,
  input: { studentCourseId: string; appliesFromDate: string; registeredStudentCount: number; note: string },
  actorId: string,
): DomainSnapshot {
  assertAdmin(snapshot, actorId);
  const course = snapshot.studentCourses.find((row) => row.id === input.studentCourseId && row.deletedAt === null);
  if (!course) throw new Error("That course was not found.");
  if (!Number.isInteger(input.registeredStudentCount) || input.registeredStudentCount < 1) {
    throw new Error("Enter the registered student count for Pri. G.");
  }
  const appliesFromDate = requireDate(input.appliesFromDate, "the date the override starts");
  const linkedDates = snapshot.courseHourAllocations
    .filter((allocation) => allocation.studentCourseId === course.id && allocation.deletedAt === null)
    .map((allocation) => snapshot.learningRecords.find((record) => record.id === allocation.learningRecordId))
    .map((record) => snapshot.classStudents.find((row) => row.id === record?.classStudentId))
    .map((classStudent) => snapshot.classSessions.find((session) => session.id === classStudent?.classSessionId)?.date)
    .filter((date): date is string => Boolean(date));
  const latest = linkedDates.sort().at(-1);
  if (latest && appliesFromDate <= latest) {
    throw new Error("An override starts on the next learning session. Earlier recorded prices stay as they are.");
  }
  const override: CoursePricingOverride = {
    id: crypto.randomUUID(),
    studentCourseId: course.id,
    appliesFromDate,
    registeredStudentCount: input.registeredStudentCount,
    note: input.note.trim(),
    ...newAudit(actorId),
  };
  return { ...snapshot, coursePricingOverrides: [...(snapshot.coursePricingOverrides ?? []), override] };
}

export function quoteHourlySatang(
  version: PricingVersion,
  query: { classType: ClassTypeCode; teacherType: TeacherType; registeredStudentCount: number | null; rateGroup: AttendanceRateGroup },
): number {
  if (query.rateGroup === 3) return 0;
  const count = query.classType === "pri_g" ? query.registeredStudentCount : null;
  const line = version.lines.find(
    (item) => item.classType === query.classType && item.teacherType === query.teacherType && item.registeredStudentCount === count,
  );
  if (!line) throw new Error("No rate line matches that class type, teacher type, and registered count.");
  if (query.rateGroup === 1) return line.group1PricePerHourSatang;
  return version.group2Mode === "surcharge"
    ? line.group1PricePerHourSatang + line.group2SurchargePerHourSatang
    : line.group2PricePerHourSatang;
}

export interface DiscountDraft {
  id: string;
  name: string;
  kind: DiscountKind;
  amountBaht: number | null;
  percent: number | null;
  customHourlyBaht: number | null;
  studentId: string;
  studentCourseId: string;
}

export function saveDiscount(snapshot: DomainSnapshot, draft: DiscountDraft, actorId: string): DomainSnapshot {
  assertAdmin(snapshot, actorId);
  const name = draft.name.trim();
  if (name.length < 2) throw new Error("Enter a name for the discount.");
  const studentId = draft.studentId.trim() || null;
  const studentCourseId = draft.studentCourseId.trim() || null;
  if (studentId && !snapshot.students.some((student) => student.id === studentId && student.deletedAt === null)) {
    throw new Error("That student was not found.");
  }
  const course = studentCourseId
    ? snapshot.studentCourses.find((row) => row.id === studentCourseId && row.deletedAt === null)
    : undefined;
  if (studentCourseId && !course) throw new Error("That course was not found.");
  if (course && studentId && course.studentId !== studentId) throw new Error("That course belongs to a different student.");
  let amountSatang: number | null = null;
  let percent: number | null = null;
  let customHourlyRateSatang: number | null = null;
  if (draft.kind === "fixed_amount") {
    if (draft.amountBaht === null) throw new Error("Enter the fixed discount amount.");
    amountSatang = bahtFieldToSatang(draft.amountBaht, "The discount");
    if (amountSatang <= 0) throw new Error("The discount must be greater than zero.");
  } else if (draft.kind === "percentage") {
    if (draft.percent === null || !Number.isInteger(draft.percent) || draft.percent < 1 || draft.percent > 100) {
      throw new Error("Enter a whole percent from 1 to 100.");
    }
    percent = draft.percent;
  } else {
    if (draft.customHourlyBaht === null) throw new Error("Enter the custom hourly rate.");
    customHourlyRateSatang = bahtFieldToSatang(draft.customHourlyBaht, "The hourly rate");
    if (customHourlyRateSatang <= 0) throw new Error("The hourly rate must be greater than zero.");
  }
  const existing = snapshot.discounts.find((discount) => discount.id === draft.id);
  const next: Discount = {
    ...(existing ?? { id: crypto.randomUUID(), ...newAudit(actorId) }),
    name,
    kind: draft.kind,
    amountSatang,
    percent,
    customHourlyRateSatang,
    studentId: course?.studentId ?? studentId,
    studentCourseId,
    ...(existing ? touchAudit(actorId) : {}),
  };
  const discounts = existing
    ? snapshot.discounts.map((discount) => (discount.id === existing.id ? next : discount))
    : [...snapshot.discounts, next];
  return { ...snapshot, discounts };
}

export function deactivateDiscount(snapshot: DomainSnapshot, discountId: string, actorId: string): DomainSnapshot {
  assertAdmin(snapshot, actorId);
  const discount = snapshot.discounts.find((row) => row.id === discountId && row.deletedAt === null);
  if (!discount) throw new Error("That discount was not found.");
  const at = new Date().toISOString();
  return {
    ...snapshot,
    discounts: snapshot.discounts.map((row) =>
      row.id === discountId ? { ...row, ...touchAudit(actorId, at), deletedAt: at, deletedBy: actorId } : row,
    ),
  };
}

export interface SystemConfigurationDraft {
  defaultTargetHours: TargetHours;
  availableTargetHours: TargetHours[];
  courseExpiryCalendarMonths: number;
  numbering: SystemConfiguration["numbering"];
  institution: SystemConfiguration["institution"];
  capacityReferences: ClassCapacityReference[];
  notificationThresholds?: SystemConfiguration["notificationThresholds"];
}

export function saveSystemConfiguration(
  snapshot: DomainSnapshot,
  draft: SystemConfigurationDraft,
  actorId: string,
): DomainSnapshot {
  assertAdmin(snapshot, actorId);
  const available = [...new Set(draft.availableTargetHours)].filter((hours): hours is TargetHours =>
    (TARGET_HOURS as readonly number[]).includes(hours),
  );
  if (available.length === 0) throw new Error("Choose at least one course length.");
  if (!available.includes(draft.defaultTargetHours)) throw new Error("The default course length must be one of the available lengths.");
  if (!Number.isInteger(draft.courseExpiryCalendarMonths) || draft.courseExpiryCalendarMonths < 1 || draft.courseExpiryCalendarMonths > 36) {
    throw new Error("Course expiry must be a whole number of calendar months from 1 to 36.");
  }
  const invoicePrefix = draft.numbering.invoicePrefix.trim();
  const receiptPrefix = draft.numbering.receiptPrefix.trim();
  if (!invoicePrefix || !receiptPrefix) throw new Error("Enter the invoice and receipt prefixes.");
  for (const [label, sequence, width] of [
    ["Invoice sequence", draft.numbering.invoiceNext, draft.numbering.invoiceWidth],
    ["Receipt sequence", draft.numbering.receiptNext, draft.numbering.receiptWidth],
  ] as const) {
    if (!Number.isInteger(sequence) || sequence < 1) throw new Error(`${label} must be 1 or more.`);
    if (!Number.isInteger(width) || width < 1 || width > 12) throw new Error("Number width must be from 1 to 12.");
  }
  const name = draft.institution.name.trim();
  if (name.length < 2) throw new Error("Enter the institution name.");
  const paymentInstructions = draft.institution.paymentInstructions?.trim() ?? "";
  if (paymentInstructions.length > 600) throw new Error("Payment instructions must be 600 characters or fewer.");
  const logoDataUrl = draft.institution.logoDataUrl?.trim() ?? "";
  if (logoDataUrl && !/^data:image\/(png|jpeg|gif|webp);base64,/i.test(logoDataUrl)) {
    throw new Error("The logo must be a PNG, JPEG, GIF, or WebP image.");
  }
  if (logoDataUrl.length > 180000) throw new Error("The logo image must be 120 KB or smaller.");
  const nearCompletionRemainingMinutes = draft.notificationThresholds?.nearCompletionRemainingMinutes ?? snapshot.systemConfiguration?.notificationThresholds?.nearCompletionRemainingMinutes ?? 120;
  const expiryWarningDays = draft.notificationThresholds?.expiryWarningDays ?? snapshot.systemConfiguration?.notificationThresholds?.expiryWarningDays ?? 30;
  if (!Number.isInteger(nearCompletionRemainingMinutes) || nearCompletionRemainingMinutes < 0 || nearCompletionRemainingMinutes > 100000) {
    throw new Error("The near-completion notice must be a whole number of minutes from 0 to 100000.");
  }
  if (!Number.isInteger(expiryWarningDays) || expiryWarningDays < 0 || expiryWarningDays > 365) {
    throw new Error("The expiry notice must be a whole number of days from 0 to 365.");
  }
  const capacityReferences = draft.capacityReferences.map((row) => {
    if (row.referenceCapacity !== null && (!Number.isInteger(row.referenceCapacity) || row.referenceCapacity < 1)) {
      throw new Error("A capacity reference must be a whole number of 1 or more, or blank.");
    }
    return { ...row, note: row.note.trim() };
  });
  const systemConfiguration: SystemConfiguration = {
    defaultTargetHours: draft.defaultTargetHours,
    availableTargetHours: available.sort((left, right) => left - right),
    courseExpiryCalendarMonths: draft.courseExpiryCalendarMonths,
    numbering: {
      invoicePrefix,
      invoiceNext: draft.numbering.invoiceNext,
      invoiceWidth: draft.numbering.invoiceWidth,
      receiptPrefix,
      receiptNext: draft.numbering.receiptNext,
      receiptWidth: draft.numbering.receiptWidth,
    },
    institution: {
      name,
      issuerName: draft.institution.issuerName.trim(),
      issuerTitle: draft.institution.issuerTitle.trim(),
      paymentInstructions,
      logoDataUrl,
    },
    capacityReferences,
    notificationThresholds: { nearCompletionRemainingMinutes, expiryWarningDays },
  };
  return { ...snapshot, systemConfiguration };
}

export function selectAdminOverview(snapshot: DomainSnapshot): {
  staffCount: number;
  pendingApprovals: number;
  activeStudents: number;
  courseCount: number;
  subjectCounts: { id: string; name: string; count: number }[];
} {
  const staff = snapshot.staffUsers.filter((row) => row.deletedAt === null);
  const courses = snapshot.studentCourses.filter((row) => row.deletedAt === null);
  const subjectCounts = snapshot.subjects
    .filter((subject) => subject.deletedAt === null)
    .map((subject) => ({
      id: subject.id,
      name: subject.name,
      count: courses.filter((course) => course.subjectId === subject.id).length,
    }))
    .filter((subject) => subject.count > 0 || subject.name === "Math" || subject.name === "Math Adv.");
  return {
    staffCount: staff.length,
    pendingApprovals: staff.filter((row) => row.accountStatus === "pending").length,
    activeStudents: snapshot.students.filter((student) => student.deletedAt === null && student.status === "active").length,
    courseCount: courses.length,
    subjectCounts,
  };
}

export function activeSubjects(snapshot: DomainSnapshot): Subject[] {
  return snapshot.subjects.filter((subject) => subject.deletedAt === null && subject.active && !isMathOnlineName(subject.name));
}
