export interface Crumb {
  label: string;
  to?: string;
}

export function describePath(pathname: string, studentName?: string): { pageName: string; crumbs: Crumb[] } {
  if (pathname === "/students") {
    return {
      pageName: "Student Management",
      crumbs: [
        { label: "Home", to: "/dashboard" },
        { label: "Student Management" },
      ],
    };
  }

  if (pathname.startsWith("/students/")) {
    return {
      pageName: "Student Profile",
      crumbs: [
        { label: "Student Management", to: "/students" },
        { label: studentName || "Student Profile" },
      ],
    };
  }

  const pages: Record<string, string> = {
    "/dashboard": "Dashboard",
    "/login": "Sign in",
    "/register": "Register",
    "/pending-approval": "Waiting for approval",
    "/schedule": "Weekly Schedule",
    "/courses": "Course Management",
    "/availability": "Staff Availability",
    "/receipts": "Billing & Receipts",
    "/reports": "Reports",
    "/staff": "Staff Accounts",
    "/settings": "Settings",
    "/admin": "Admin Dashboard",
  };

  const pageName = pages[pathname];
  if (pageName) {
    return {
      pageName,
      crumbs: [
        { label: "Home", to: "/dashboard" },
        { label: pageName },
      ],
    };
  }

  return {
    pageName: "Page not found",
    crumbs: [
      { label: "Home", to: "/dashboard" },
      { label: "Page not found" },
    ],
  };
}
