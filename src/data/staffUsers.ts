import type { PermissionCode } from "../services/domain/access";
import type { StaffUser } from "../types";

/**
 * Demo identities only. These records do not contain passwords.
 * LocalStorage cannot prove who is at the keyboard.
 */
export const DEMO_USERS: StaffUser[] = [
  {
    id: "admin-1",
    name: "Kittisak Wongchai",
    role: "admin",
    email: "kittisak.wongchai@brightmind.academy",
    accountStatus: "active",
  },
  {
    id: "staff-1",
    name: "Pimchanok Saelim",
    role: "staff",
    email: "pimchanok.saelim@brightmind.academy",
    accountStatus: "active",
  },
  {
    id: "staff-receipt",
    name: "Siriporn Maneerat",
    role: "staff",
    email: "siriporn.maneerat@brightmind.academy",
    accountStatus: "active",
  },
  {
    id: "staff-pending",
    name: "Anuwat Chaidee",
    role: "staff",
    email: "anuwat.chaidee@brightmind.academy",
    accountStatus: "pending",
  },
];

/** Shown in the header as a labeled development switch, not as authorization. */
export const DEMO_SWITCH_IDS = ["admin-1", "staff-1"] as const;

export const STAFF_DEFAULT_PERMISSIONS: PermissionCode[] = [
  "students.view",
  "schedules.view",
  "finance.view",
  "students.create",
  "learning.manage.own",
  "schedules.manage.own",
  "learning.edit.own.history",
  "students.delete",
  "courses.delete",
];

/** Receipt issuing is a confirmed extra grant. Payment and cancellation stay off until an admin grants them. */
export const DEMO_PERMISSIONS: Record<string, PermissionCode[]> = {
  "admin-1": [
    ...STAFF_DEFAULT_PERMISSIONS,
    "receipts.issue",
    "payments.record",
    "receipts.cancel",
    "staff.manage",
    "pricing.configure",
    "settings.manage",
  ],
  "staff-1": STAFF_DEFAULT_PERMISSIONS,
  "staff-receipt": [...STAFF_DEFAULT_PERMISSIONS, "receipts.issue"],
  "staff-pending": STAFF_DEFAULT_PERMISSIONS,
};

export function findStaffUser(userId: string): StaffUser | undefined {
  return DEMO_USERS.find((user) => user.id === userId);
}
