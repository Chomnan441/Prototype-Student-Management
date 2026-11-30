import {
  BookOpen,
  CalendarDays,
  Clock,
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
}

export const NAV_ITEMS: NavItem[] = [
  {
    to: "/schedule",
    label: "Weekly Schedule",
    icon: CalendarDays,
    description: "Weekly class planning will be added in a later release. Student records are available now.",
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
    description: "Course setup will be added in a later release. Student records are available now.",
    permission: "students.view",
  },
  {
    to: "/availability",
    label: "Staff Availability",
    icon: Clock,
    description: "Staff availability will be added in a later release. Student records are available now.",
    permission: "schedules.view",
  },
  {
    to: "/receipts",
    label: "Receipt Management",
    icon: Receipt,
    description: "Receipts will be added in a later release. Student records are available now.",
    permission: "finance.view",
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
    description: "Demo settings for this browser.",
    permission: "settings.manage",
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
