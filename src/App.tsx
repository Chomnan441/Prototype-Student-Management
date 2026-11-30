import type { ReactNode } from "react";
import { BrowserRouter, Navigate, Route, Routes } from "react-router-dom";
import { DashboardLayout } from "./components/layout/DashboardLayout";
import { SessionProvider } from "./context/SessionContext";
import { StudentProvider } from "./context/StudentContext";
import { ToastProvider } from "./context/ToastContext";
import { NAV_ITEMS } from "./data/navigation";
import { useAccess } from "./hooks/useAccess";
import { useSession } from "./hooks/useSession";
import { AccountGatePage } from "./pages/AccountGatePage";
import { DashboardPage } from "./pages/DashboardPage";
import { CourseManagementPage } from "./pages/CourseManagementPage";
import { AdminDashboardPage } from "./pages/AdminDashboardPage";
import { PlaceholderPage } from "./pages/PlaceholderPage";
import { BillingPage } from "./pages/BillingPage";
import { ReportsPage } from "./pages/ReportsPage";
import { RegisterPage } from "./pages/RegisterPage";
import { SettingsPage } from "./pages/SettingsPage";
import { SignInPage } from "./pages/SignInPage";
import { StaffAccountsPage } from "./pages/StaffAccountsPage";
import { StudentManagementPage } from "./pages/StudentManagementPage";
import { StudentProfilePage } from "./pages/StudentProfilePage";
import { WeeklySchedulePage } from "./pages/WeeklySchedulePage";
import type { PermissionCode } from "./services/domain/access";

function PermissionRoute({ permission, children }: { permission: PermissionCode; children: ReactNode }) {
  const { can } = useAccess();
  if (!can(permission)) {
    return (
      <PlaceholderPage
        title="Not allowed"
        description="This account does not have permission to open this page. The route checks the permission, not only the menu."
      />
    );
  }
  return children;
}

function AdminRoute({ children }: { children: ReactNode }) {
  const { user } = useSession();
  if (user?.role !== "admin" || user.accountStatus !== "active") {
    return (
      <PlaceholderPage
        title="Not allowed"
        description="Only an active admin can open the admin dashboard. Staff cannot view or change these settings."
      />
    );
  }
  return children;
}

function HomeRedirect() {
  return <Navigate to="/dashboard" replace />;
}

function AppRoutes() {
  const { user } = useSession();

  if (!user) {
    return (
      <Routes>
        <Route path="/login" element={<SignInPage />} />
        <Route path="/register" element={<RegisterPage />} />
        <Route path="/pending-approval" element={<Navigate to="/login" replace />} />
        <Route path="*" element={<Navigate to="/login" replace />} />
      </Routes>
    );
  }

  if (user.accountStatus === "pending") {
    return (
      <Routes>
        <Route path="/pending-approval" element={<AccountGatePage status="pending" />} />
        <Route path="*" element={<Navigate to="/pending-approval" replace />} />
      </Routes>
    );
  }

  if (user.accountStatus !== "active") {
    return <AccountGatePage status={user.accountStatus} />;
  }

  const availability = NAV_ITEMS.find((item) => item.to === "/availability");

  return (
    <Routes>
      <Route path="/login" element={<Navigate to="/dashboard" replace />} />
      <Route path="/register" element={<Navigate to="/dashboard" replace />} />
      <Route path="/pending-approval" element={<Navigate to="/dashboard" replace />} />
      <Route element={<DashboardLayout />}>
        <Route index element={<HomeRedirect />} />
        <Route path="dashboard" element={<DashboardPage />} />
        <Route
          path="students"
          element={
            <PermissionRoute permission="students.view">
              <StudentManagementPage />
            </PermissionRoute>
          }
        />
        <Route
          path="students/:id"
          element={
            <PermissionRoute permission="students.view">
              <StudentProfilePage />
            </PermissionRoute>
          }
        />
        <Route
          path="schedule"
          element={
            <PermissionRoute permission="schedules.view">
              <WeeklySchedulePage />
            </PermissionRoute>
          }
        />
        <Route
          path="courses"
          element={
            <PermissionRoute permission="students.view">
              <CourseManagementPage />
            </PermissionRoute>
          }
        />
        <Route
          path="receipts"
          element={
            <PermissionRoute permission="finance.view">
              <BillingPage />
            </PermissionRoute>
          }
        />
        <Route
          path="reports"
          element={
            <PermissionRoute permission="students.view">
              <ReportsPage />
            </PermissionRoute>
          }
        />
        <Route
          path="staff"
          element={
            <PermissionRoute permission="staff.manage">
              <StaffAccountsPage />
            </PermissionRoute>
          }
        />
        <Route path="settings" element={<SettingsPage />} />
        <Route
          path="admin"
          element={
            <AdminRoute>
              <AdminDashboardPage />
            </AdminRoute>
          }
        />
        {availability ? (
          <Route
            path="availability"
            element={
              <PermissionRoute permission={availability.permission}>
                <PlaceholderPage title={availability.label} description={availability.description} />
              </PermissionRoute>
            }
          />
        ) : null}
        <Route
          path="*"
          element={<PlaceholderPage title="Page not found" description="That page is not part of the staff portal." />}
        />
      </Route>
    </Routes>
  );
}

export default function App() {
  return (
    <BrowserRouter>
      <ToastProvider>
        <SessionProvider>
          <StudentProvider>
            <AppRoutes />
          </StudentProvider>
        </SessionProvider>
      </ToastProvider>
    </BrowserRouter>
  );
}
