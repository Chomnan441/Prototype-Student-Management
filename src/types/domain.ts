import type { AccountStatus, AuditFields, EnrollmentStatus, Role, Student } from "./index";

export const TARGET_HOURS = [10, 20, 30, 40] as const;
export type TargetHours = (typeof TARGET_HOURS)[number];
export const DEFAULT_TARGET_HOURS: TargetHours = 20;

/** Planned courses have not started. Closed is a manual stop and is kept during recalculation. */
export type CourseLifecycleStatus = "planned" | "in_progress" | "completed" | "expired" | "closed";

export type LearningRecordState = "finalized" | "planned";

/** Prototype labels. The client has not confirmed learning-mode names. */
export type LearningMode = "in_room" | "online";

/** Teacher type used for pricing. Null means it has not been set. */
export type TeacherType = "thai" | "foreign";

export type ClassTypeCode = "private" | "group" | "pri_g";

/** Group 3 is free. Null means the status has not been assigned a confirmed group. */
export type AttendanceRateGroup = 1 | 2 | 3;

export type Group2ChargeMode = "separate_rate" | "surcharge";

/**
 * Proposed choices for a session with more than one teacher.
 * None of these is a confirmed pricing policy.
 */
export type MultipleTeacherPricingRule = "higher_teacher_type" | "sum_of_rates" | "unconfirmed";

export type DiscountKind = "percentage" | "fixed_amount" | "custom_hourly_rate";

export type HourKind = "main" | "additional";

export interface StaffUserRecord extends AuditFields {
  id: string;
  name: string;
  role: Role;
  email: string;
  accountStatus: AccountStatus;
  teacherType: TeacherType | null;
}

export interface StaffPermission extends AuditFields {
  id: string;
  staffUserId: string;
  code: string;
}

export interface Subject extends AuditFields {
  id: string;
  name: string;
  /** False keeps the row for old courses and hides it from new course choices. */
  active: boolean;
}

export interface StudentCourse extends AuditFields {
  id: string;
  studentId: string;
  subjectId: string;
  courseNumber: number;
  targetHours: TargetHours;
  firstLearningDate: string | null;
  expiryDate: string | null;
  lifecycleStatus: CourseLifecycleStatus;
  purchasedMainMinutes: number;
  purchasedAdditionalMinutes: number;
  rateVersionId: string | null;
  /** Class-type price list chosen on the first learning date. Null keeps the original rate version. */
  pricingVersionId?: string | null;
  completionDate: string | null;
  /** Set together when an admin closes a course. Recalculation does not clear these. */
  closedAt: string | null;
  closedBy: string | null;
  closeReason: string | null;
}

export interface CourseOpeningBalance extends AuditFields {
  id: string;
  studentCourseId: string;
  mainMinutes: number;
  additionalMinutes: number;
  note: string;
}

export interface ClassSession extends AuditFields {
  id: string;
  date: string;
  startTime: string;
  endTime: string;
  classType: ClassTypeCode;
  /** Registered group size used for Pri. G. pricing. It is not a seat limit. */
  registeredCount: number;
  staffUserIds: string[];
  notes: string;
  /** Classes created as one weekly series share this id. */
  seriesId: string | null;
}

export interface ClassStudent extends AuditFields {
  id: string;
  classSessionId: string;
  studentId: string;
}

export interface LearningRecord extends AuditFields {
  id: string;
  classStudentId: string;
  subjectId: string;
  startTime: string;
  endTime: string;
  durationMinutes: number;
  attendanceStatusId: string;
  learningMode: LearningMode;
  staffUserIds: string[];
  notes: string;
  /** Place where this student attends. Blank or missing means none was entered. */
  location?: string;
  /** Missing means finalized when the class date is today or earlier, and planned when it is later. */
  recordState?: LearningRecordState;
  /** Keeps a make-up or additional record on this course during later edits. */
  linkedCourseId?: string | null;
  /** The absent record completed by this make-up. Null when this record is not a make-up link. */
  coversAbsenceId: string | null;
  /** Copied across a weekly series so a later edit can find the same record. */
  seriesKey: string | null;
}

export interface CourseHourAllocation extends AuditFields {
  id: string;
  learningRecordId: string;
  studentCourseId: string;
  hourKind: HourKind;
  minutes: number;
}

export interface AttendanceStatusDefinition extends AuditFields {
  id: string;
  code: string;
  label: string;
  rateGroup: AttendanceRateGroup | null;
  countsTowardMainHours: boolean;
  chargesTuition: boolean;
  tracksHoursSeparately: boolean;
  /** Absent and every other stored status leave main hours unchanged. */
  deductsMainHours: boolean;
  selectableForNewRecords: boolean;
}

export interface RateTable extends AuditFields {
  id: string;
  subjectId: string;
  name: string;
}

export interface RateVersion extends AuditFields {
  id: string;
  rateTableId: string;
  effectiveFrom: string;
  pricePerHourSatang: number;
}

export interface StudentRateOverride extends AuditFields {
  id: string;
  studentId: string;
  subjectId: string;
  rateVersionId: string;
}

export interface Discount extends AuditFields {
  id: string;
  name: string;
  kind: DiscountKind;
  /** Fixed amount. Null when this discount is not a fixed amount. */
  amountSatang: number | null;
  /** Whole percent, from 1 to 100. Null unless kind is percentage. */
  percent: number | null;
  /** Satang per hour. Null unless kind is custom hourly rate. */
  customHourlyRateSatang: number | null;
  studentId: string | null;
  studentCourseId: string | null;
}

export type InvoiceChargeKind = "tuition" | "additional" | "expiry" | "discount";

export interface Invoice extends AuditFields {
  id: string;
  studentId: string;
  issuedAt: string;
  /** Assigned once. Missing on older rows until the billing upgrade fills it. */
  documentNumber?: string;
  studentNameSnapshot?: string;
  institutionNameSnapshot?: string;
  issuerNameSnapshot?: string;
  discountId?: string | null;
  discountSatang?: number;
  notes?: string;
}

export interface InvoiceItem extends AuditFields {
  id: string;
  invoiceId: string;
  studentCourseId: string;
  description: string;
  amountSatang: number;
  chargeKind?: InvoiceChargeKind;
}

/** Money received outside the app. Prepaid credit is earlier money, not a new receipt. */
export type PaymentFunding = "received" | "prepaid_credit";

export interface Payment extends AuditFields {
  id: string;
  studentId: string;
  paidAt: string;
  amountSatang: number;
  discountId: string | null;
  /** Missing on older rows. Those rows are money received, not a credit draw. */
  funding?: PaymentFunding;
  method?: string | null;
  reference?: string;
  notes?: string;
}

export interface PaymentAllocation extends AuditFields {
  id: string;
  paymentId: string;
  studentCourseId: string;
  amountSatang: number;
}

export interface Receipt extends AuditFields {
  id: string;
  paymentId: string;
  receiptCode: string;
  issuedAt: string;
  amountSatang: number;
  studentNameSnapshot: string;
  summarySnapshot: string;
  /** Missing means the receipt is still issued. */
  cancelledAt?: string | null;
  cancelledBy?: string | null;
  cancellationReason?: string | null;
  replacesReceiptId?: string | null;
  replacedByReceiptId?: string | null;
  institutionNameSnapshot?: string;
  issuerNameSnapshot?: string;
  issuerTitleSnapshot?: string;
  /** JSON written when the receipt is issued. Later edits do not change it. */
  allocationSnapshot?: string;
}

export interface AuditLog {
  id: string;
  entityType: string;
  entityId: string;
  action: string;
  at: string;
  actorId: string;
  summary: string;
}

/** Preserved catalog rows. These are not hour-based courses. */
export interface LegacyCourse {
  id: string;
  name: string;
  instructor: string;
  subject: string;
}

/** Archived enrollment rows from an earlier prototype. They are not hour balances. */
export interface LegacyEnrollment {
  id: string;
  studentId: string;
  courseId: string;
  enrollmentDate: string;
  /** Archived session count. It is not used for course hours. */
  archivedSessionCount: number;
  status: EnrollmentStatus;
  unit: "sessions";
}

/**
 * Prefix and sequence are opaque configuration.
 * This prototype does not assign a meaning to the prefix digits.
 */
export interface StudentCodeSettings {
  prefix: string;
  sequenceWidth: number;
  nextSequence: number;
}

/** Completed hours entered for an existing student. Null counts mean the history is unknown. */
export interface CourseProgressOpening extends AuditFields {
  id: string;
  studentCourseId: string;
  completedMainMinutes: number;
  completedAdditionalMinutes: number;
  presentCount: number | null;
  absentCount: number | null;
  lateCount: number | null;
  cancelledCount: number | null;
  onlineMinutes: number | null;
  onSiteMinutes: number | null;
}

/** Amounts entered during migration. Null means the amount was not supplied. */
export interface StudentFinanceOpening extends AuditFields {
  id: string;
  studentId: string;
  outstandingBalanceSatang: number | null;
  prepaidCreditSatang: number | null;
}

export interface PricingRateLine {
  id: string;
  classType: ClassTypeCode;
  teacherType: TeacherType;
  /** Set for Pri. G. only. Private and Group ignore it. */
  registeredStudentCount: number | null;
  group1PricePerHourSatang: number;
  group2PricePerHourSatang: number;
  group2SurchargePerHourSatang: number;
}

/** A price list that starts on effectiveFrom. Older versions are not rewritten. */
export interface PricingVersion extends AuditFields {
  id: string;
  effectiveFrom: string;
  label: string;
  sample: boolean;
  group2Mode: Group2ChargeMode;
  multipleTeacherRule: MultipleTeacherPricingRule;
  lines: PricingRateLine[];
}

/** Changes the Pri. G. registered count for future sessions. Recorded prices stay as they are. */
export interface CoursePricingOverride extends AuditFields {
  id: string;
  studentCourseId: string;
  appliesFromDate: string;
  registeredStudentCount: number;
  note: string;
}

/** A price written for one learning record. Later rate versions do not change this row. */
export interface RecordedSessionPrice extends AuditFields {
  id: string;
  learningRecordId: string;
  pricingVersionId: string;
  pricePerHourSatang: number;
  classType: ClassTypeCode;
  teacherType: TeacherType;
  rateGroup: AttendanceRateGroup;
  registeredStudentCount: number | null;
}

export interface DocumentNumbering {
  invoicePrefix: string;
  invoiceNext: number;
  invoiceWidth: number;
  receiptPrefix: string;
  receiptNext: number;
  receiptWidth: number;
}

export interface InstitutionProfile {
  name: string;
  issuerName: string;
  issuerTitle: string;
  /** Printed on an invoice when an admin has saved instructions. */
  paymentInstructions?: string;
  /** Data URL for a PNG, JPEG, GIF, or WebP logo. Empty means the PDF has no logo. */
  logoDataUrl?: string;
}

/** A displayed class size. It does not block saving a class. */
export interface ClassCapacityReference {
  id: string;
  classType: ClassTypeCode;
  referenceCapacity: number | null;
  note: string;
}

/** Admin decision for an expired course that did not reach its target. This does not create an invoice. */
export interface CourseExpiryResolution extends AuditFields {
  id: string;
  studentCourseId: string;
  finalChargeSatang: number;
  reason: string;
}

/** A recalculation changed hours on a course that already has an invoice or payment. Documents are not edited. */
export interface FinancialImpactFlag {
  id: string;
  studentCourseId: string;
  summary: string;
  createdAt: string;
  actorId: string;
}

/**
 * Prototype defaults for dashboard notices.
 * The school has not confirmed these thresholds.
 */
export interface NotificationThresholds {
  nearCompletionRemainingMinutes: number;
  expiryWarningDays: number;
}

export interface SystemConfiguration {
  defaultTargetHours: TargetHours;
  availableTargetHours: TargetHours[];
  courseExpiryCalendarMonths: number;
  numbering: DocumentNumbering;
  institution: InstitutionProfile;
  capacityReferences: ClassCapacityReference[];
  notificationThresholds?: NotificationThresholds;
}

export interface DomainSnapshot {
  version: 1;
  students: Student[];
  staffUsers: StaffUserRecord[];
  staffPermissions: StaffPermission[];
  subjects: Subject[];
  studentCourses: StudentCourse[];
  openingBalances: CourseOpeningBalance[];
  classSessions: ClassSession[];
  classStudents: ClassStudent[];
  learningRecords: LearningRecord[];
  courseHourAllocations: CourseHourAllocation[];
  attendanceStatuses: AttendanceStatusDefinition[];
  rateTables: RateTable[];
  rateVersions: RateVersion[];
  studentRateOverrides: StudentRateOverride[];
  discounts: Discount[];
  invoices: Invoice[];
  invoiceItems: InvoiceItem[];
  payments: Payment[];
  paymentAllocations: PaymentAllocation[];
  receipts: Receipt[];
  auditLogs: AuditLog[];
  legacyCourses: LegacyCourse[];
  legacyEnrollments: LegacyEnrollment[];
  studentCodeSettings: StudentCodeSettings;
  courseProgressOpenings: CourseProgressOpening[];
  studentFinanceOpenings: StudentFinanceOpening[];
  pricingVersions: PricingVersion[];
  coursePricingOverrides: CoursePricingOverride[];
  recordedSessionPrices: RecordedSessionPrice[];
  systemConfiguration: SystemConfiguration;
  courseExpiryResolutions: CourseExpiryResolution[];
  financialImpactFlags: FinancialImpactFlag[];
}
