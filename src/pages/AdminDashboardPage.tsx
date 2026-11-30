import { useSearchParams } from "react-router-dom";
import { AdminAttendancePanel } from "../components/admin/AdminAttendancePanel";
import { AdminDiscountsPanel } from "../components/admin/AdminDiscountsPanel";
import { AdminOverview } from "../components/admin/AdminOverview";
import { AdminPricingPanel } from "../components/admin/AdminPricingPanel";
import { AdminRateHistoryPanel } from "../components/admin/AdminRateHistoryPanel";
import { AdminSettingsPanel } from "../components/admin/AdminSettingsPanel";
import { AdminStaffPanel } from "../components/admin/AdminStaffPanel";
import { AdminSubjectsPanel } from "../components/admin/AdminSubjectsPanel";
import { cn } from "../utils/cn";

const TABS = [
  { id: "overview", label: "Overview" },
  { id: "staff", label: "Staff Management" },
  { id: "subjects", label: "Subject Management" },
  { id: "attendance", label: "Attendance Status" },
  { id: "pricing", label: "Pricing Management" },
  { id: "rates", label: "Rate History" },
  { id: "discounts", label: "Discounts" },
  { id: "settings", label: "System Settings" },
] as const;

type TabId = (typeof TABS)[number]["id"];

function isTab(value: string | null): value is TabId {
  return TABS.some((tab) => tab.id === value);
}

export function AdminDashboardPage() {
  const [params, setParams] = useSearchParams();
  const requested = params.get("tab");
  const tab: TabId = isTab(requested) ? requested : "overview";

  return (
    <div className="space-y-6 p-4 sm:p-6 lg:p-8">
      <header>
        <h1 className="text-2xl font-semibold tracking-tight text-slate-900">Admin Dashboard</h1>
        <p className="mt-1 max-w-3xl text-sm text-slate-500">
          Staff, subjects, attendance, pricing, and system settings for this browser. Only an active admin can open or
          save this page.
        </p>
      </header>
      <nav aria-label="Admin sections" className="flex gap-2 overflow-x-auto pb-1">
        {TABS.map((item) => (
          <button
            key={item.id}
            type="button"
            className={cn(
              "shrink-0 rounded-full px-3 py-1.5 text-sm font-medium outline-none focus-visible:ring-2 focus-visible:ring-indigo-500",
              tab === item.id ? "bg-indigo-600 text-white" : "bg-white text-slate-600 ring-1 ring-slate-200 hover:bg-slate-50",
            )}
            aria-current={tab === item.id ? "page" : undefined}
            onClick={() => setParams(item.id === "overview" ? {} : { tab: item.id })}
          >
            {item.label}
          </button>
        ))}
      </nav>
      {tab === "overview" ? <AdminOverview /> : null}
      {tab === "staff" ? <AdminStaffPanel /> : null}
      {tab === "subjects" ? <AdminSubjectsPanel /> : null}
      {tab === "attendance" ? <AdminAttendancePanel /> : null}
      {tab === "pricing" ? <AdminPricingPanel /> : null}
      {tab === "rates" ? <AdminRateHistoryPanel /> : null}
      {tab === "discounts" ? <AdminDiscountsPanel /> : null}
      {tab === "settings" ? <AdminSettingsPanel /> : null}
    </div>
  );
}
