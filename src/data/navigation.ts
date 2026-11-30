import {
  BarChart3,
  BookOpen,
  CalendarDays,
  Clock,
  Gauge,
  GraduationCap,
  LayoutDashboard,
  Receipt,
  Settings,
  Users,
} from "lucide-react";
import type { LucideIcon } from "lucide-react";
import type { PermissionCode } from "../services/domain/access";

export interface NavItem {
  to: string;
  label: string;
  icon: LucideIcon;
  description: string;
  permission: PermissionCode;
  adminOnly?: boolean;
  /** Kept in the list so a later phase can show it again. Hidden items are not linked. */
  hidden?: boolean;
}

export const NAV_ITEMS: NavItem[] = [
  {
    to: "/dashboard",
    label: "Dashboard",
    icon: Gauge,
    description: "Today's classes, course notices, and outstanding tuition.",
    permission: "students.view",
  },
  {
    to: "/schedule",
    label: "Weekly Schedule",
    icon: CalendarDays,
    description: "Weekly classes, learning records, and finalization.",
    permission: "schedules.view",
  },
  {
    to: "/students",
    label: "Student Management",
    icon: GraduationCap,
    description: "Manage student information, enrollment, and student records.",
    permission: "students.view",
  },
  {
    to: "/courses",
    label: "Course Management",
    icon: BookOpen,
    description: "Course hours, progress, and expiry for each student and subject.",
    permission: "students.view",
  },
  {
    to: "/availability",
    label: "Staff Availability",
    icon: Clock,
    description: "Staff availability will be added in a later release. Student records are available now.",
    permission: "schedules.view",
    hidden: true,
  },
  {
    to: "/receipts",
    label: "Billing & Receipts",
    icon: Receipt,
    description: "Invoices, payments received outside the app, and receipts.",
    permission: "finance.view",
  },
  {
    to: "/reports",
    label: "Reports",
    icon: BarChart3,
    description: "Learning, course, attendance, mode, and outstanding summaries.",
    permission: "students.view",
  },
  {
    to: "/staff",
    label: "Staff Accounts",
    icon: Users,
    description: "Approve staff registrations and grant receipt permissions.",
    permission: "staff.manage",
  },
  {
    to: "/settings",
    label: "Settings",
    icon: Settings,
    description: "Account details for the signed-in staff member.",
    permission: "students.view",
  },
  {
    to: "/admin",
    label: "Admin Dashboard",
    icon: LayoutDashboard,
    description: "Admin configuration for staff, subjects, pricing, and system settings.",
    permission: "settings.manage",
    adminOnly: true,
  },
];
