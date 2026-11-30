export type StudentStatus = "active" | "inactive";

export type Role = "admin" | "staff";

export type AccountStatus = "pending" | "active" | "disabled" | "rejected";

/** Shared audit columns. Null deletion fields mean the row is still active. */
export interface AuditFields {
  createdAt: string;
  createdBy: string;
  updatedAt: string;
  updatedBy: string;
  deletedAt: string | null;
  deletedBy: string | null;
}

export interface Student extends AuditFields {
  id: string;
  studentCode: string;
  firstName: string;
  nickname: string;
  lastName: string;
  parentName: string;
  phone: string;
  registrationDate: string;
  status: StudentStatus;
  note: string;
}

export interface StudentDraft {
  id: string;
  studentCode: string;
  firstName: string;
  lastName: string;
  nickname: string;
  parentName: string;
  phone: string;
  registrationDate: string;
  status: StudentStatus;
  note: string;
}

export type EnrollmentStatus = "active" | "completed";

export interface StaffUser {
  id: string;
  name: string;
  role: Role;
  email: string;
  accountStatus: AccountStatus;
}

export type StatusFilter = "all" | StudentStatus;

export type SortKey = "newest" | "oldest" | "name-asc" | "name-desc";

export interface StudentFormErrors {
  studentCode?: string;
  firstName?: string;
  lastName?: string;
  nickname?: string;
  parentName?: string;
  phone?: string;
  registrationDate?: string;
  note?: string;
}
