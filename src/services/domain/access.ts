import type { ClassSession, DomainSnapshot, LearningRecord, StaffUserRecord } from "../../types/domain";

export const PERMISSION_CODES = [
  "students.view",
  "schedules.view",
  "finance.view",
  "students.create",
  "students.update",
  "learning.manage.own",
  "schedules.manage.own",
  "learning.edit.own.history",
  "students.delete",
  "courses.delete",
  "receipts.issue",
  "payments.record",
  "receipts.cancel",
  "staff.manage",
  "pricing.configure",
  "settings.manage",
] as const;

export type PermissionCode = (typeof PERMISSION_CODES)[number];

/** These stay with the admin role. They are not granted to a staff account. */
export const ADMIN_ONLY_PERMISSIONS = ["staff.manage", "pricing.configure", "settings.manage"] as const satisfies readonly PermissionCode[];

export const ASSIGNABLE_PERMISSIONS = PERMISSION_CODES.filter(
  (code) => !(ADMIN_ONLY_PERMISSIONS as readonly string[]).includes(code),
);

const OWN_LEARNING = new Set<PermissionCode>(["learning.manage.own", "learning.edit.own.history"]);

export function actorAccount(snapshot: DomainSnapshot, actorId: string): StaffUserRecord | undefined {
  return snapshot.staffUsers.find((staff) => staff.id === actorId && staff.deletedAt === null);
}

export function can(snapshot: DomainSnapshot, actorId: string, code: PermissionCode): boolean {
  const account = actorAccount(snapshot, actorId);
  if (!account || account.accountStatus !== "active") return false;
  if (account.role === "admin") return true;
  return snapshot.staffPermissions.some(
    (permission) => permission.staffUserId === actorId && permission.code === code && permission.deletedAt === null,
  );
}

export function assertCan(snapshot: DomainSnapshot, actorId: string, code: PermissionCode): void {
  if (!can(snapshot, actorId, code)) {
    throw new Error("You do not have permission for this action.");
  }
}

export function assertAdmin(snapshot: DomainSnapshot, actorId: string): void {
  const account = actorAccount(snapshot, actorId);
  if (!account || account.role !== "admin" || account.accountStatus !== "active") {
    throw new Error("Only an active admin can change this configuration.");
  }
}

function requireAssigned(actorId: string, staffUserIds: string[]): void {
  if (!staffUserIds.includes(actorId)) {
    throw new Error("You can only change records assigned to you.");
  }
}

/**
 * A staff member may change a learning record only when they are assigned to it.
 * If another teacher is also assigned, the shared record stays protected.
 */
export function assertCanEditLearningRecord(snapshot: DomainSnapshot, actorId: string, record: LearningRecord): void {
  const account = actorAccount(snapshot, actorId);
  if (!account || account.accountStatus !== "active") {
    throw new Error("Your account cannot change records.");
  }
  if (account.role === "admin") return;
  const allowed = [...OWN_LEARNING].some((code) => can(snapshot, actorId, code));
  if (!allowed) throw new Error("You do not have permission to change learning records.");
  requireAssigned(actorId, record.staffUserIds);
  if (record.staffUserIds.some((id) => id !== actorId)) {
    throw new Error("This learning record is shared with another teacher and cannot be overwritten.");
  }
}

/** Same ownership rule for a class session: sole assigned teacher, or an admin. */
export function assertCanEditClassSession(snapshot: DomainSnapshot, actorId: string, session: ClassSession): void {
  const account = actorAccount(snapshot, actorId);
  if (!account || account.accountStatus !== "active") {
    throw new Error("Your account cannot change records.");
  }
  if (account.role === "admin") return;
  if (!can(snapshot, actorId, "schedules.manage.own")) {
    throw new Error("You do not have permission to change schedules.");
  }
  requireAssigned(actorId, session.staffUserIds);
  if (session.staffUserIds.some((id) => id !== actorId)) {
    throw new Error("This session is shared with another teacher and cannot be overwritten.");
  }
}
