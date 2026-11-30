import { useMemo, useState } from "react";
import { BarChart3 } from "lucide-react";
import { PdfButtons } from "../components/documents/PdfButtons";
import { ReportPdf } from "../components/documents/PdfDocuments";
import { EmptyState } from "../components/ui/EmptyState";
import { useAccess } from "../hooks/useAccess";
import { useDomain } from "../hooks/useDomain";
import { buildAttendanceSummary, buildCourseSummary, buildLearningSummary, buildModeSummary, buildOutstandingSummary, type ReportDocumentModel } from "../services/documents/documentModels";
import { displayName } from "../utils/format";

const fieldClass = "mt-1 h-10 w-full rounded-lg border border-slate-300 bg-white px-3 text-sm text-slate-900 outline-none focus-visible:ring-2 focus-visible:ring-indigo-500";

const TABS = [
  { id: "learning", label: "Student learning" },
  { id: "courses", label: "Courses" },
  { id: "attendance", label: "Attendance" },
  { id: "mode", label: "Online / On-site" },
  { id: "outstanding", label: "Outstanding payments" },
] as const;

type TabId = (typeof TABS)[number]["id"];

export function ReportsPage() {
  const { snapshot } = useDomain();
  const { can } = useAccess();
  const canFinance = can("finance.view");
  const [tab, setTab] = useState<TabId>("learning");
  const [studentId, setStudentId] = useState("all");
  const [subjectId, setSubjectId] = useState("all");
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const students = snapshot.students.filter((student) => student.deletedAt === null);
  const subjects = snapshot.subjects.filter((subject) => subject.deletedAt === null);
  const visibleTabs = TABS.filter((item) => item.id !== "outstanding" || canFinance);
  const model = useMemo(() => {
    const selected = { studentId, subjectId, from, to };
    if (tab === "courses") return buildCourseSummary(snapshot, selected);
    if (tab === "attendance") return buildAttendanceSummary(snapshot, selected);
    if (tab === "mode") return buildModeSummary(snapshot, selected);
    if (tab === "outstanding") return buildOutstandingSummary(snapshot, selected);
    return buildLearningSummary(snapshot, selected);
  }, [from, snapshot, studentId, subjectId, tab, to]);

  return (
    <div className="space-y-6 p-4 sm:p-6 lg:p-8">
      <header>
        <h1 className="text-2xl font-semibold tracking-tight text-slate-900">Reports</h1>
        <p className="mt-1 max-w-3xl text-sm text-slate-500">Summaries use the shared student, course, schedule, and billing records. Parent documents leave out classmates, notes, and internal pricing.</p>
      </header>
      <section className="grid gap-3 rounded-xl border border-slate-200 bg-white p-4 shadow-sm md:grid-cols-4" aria-label="Report filters">
        <label className="text-sm font-medium text-slate-700">Student
          <select className={fieldClass} value={studentId} onChange={(event) => setStudentId(event.target.value)}>
            <option value="all">All students</option>
            {students.map((student) => <option key={student.id} value={student.id}>{displayName(student.nickname, student.firstName)} · {student.studentCode}</option>)}
          </select>
        </label>
        <label className="text-sm font-medium text-slate-700">Subject
          <select className={fieldClass} value={subjectId} onChange={(event) => setSubjectId(event.target.value)}>
            <option value="all">All subjects</option>
            {subjects.map((subject) => <option key={subject.id} value={subject.id}>{subject.name}</option>)}
          </select>
        </label>
        <label className="text-sm font-medium text-slate-700">From
          <input className={fieldClass} type="date" value={from} onChange={(event) => setFrom(event.target.value)} />
        </label>
        <label className="text-sm font-medium text-slate-700">To
          <input className={fieldClass} type="date" value={to} onChange={(event) => setTo(event.target.value)} />
        </label>
      </section>
      <div className="flex flex-wrap gap-2" role="tablist" aria-label="Report types">
        {visibleTabs.map((item) => (
          <button key={item.id} type="button" role="tab" aria-selected={tab === item.id} className={`h-10 rounded-lg px-3 text-sm ${tab === item.id ? "bg-indigo-600 text-white" : "border border-slate-300 bg-white"}`} onClick={() => setTab(item.id)}>{item.label}</button>
        ))}
      </div>
      <ReportPanel model={model} />
    </div>
  );
}

function ReportPanel({ model }: { model: ReportDocumentModel }) {
  return (
    <section className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm">
      <header className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h2 className="text-lg font-semibold text-slate-900">{model.title}</h2>
          <p className="mt-1 text-sm text-slate-500">{model.filterLine}</p>
        </div>
        <PdfButtons filename={`${model.title}.pdf`} title={model.title} document={<ReportPdf model={model} />} downloadLabel="Download PDF" />
      </header>
      {model.rows.length === 0 ? <EmptyState icon={BarChart3} title="Nothing to show" description={model.empty} /> : (
        <div className="mt-4 overflow-x-auto">
          <table className="min-w-[720px] w-full text-left text-sm">
            <thead className="border-b border-slate-200 text-xs uppercase tracking-wide text-slate-500">
              <tr>{model.columns.map((column) => <th key={column} className="py-2 pr-4 font-medium" scope="col">{column}</th>)}</tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {model.rows.map((row) => <tr key={row.join("|")}>{row.map((cell, index) => <td key={`${cell}-${index}`} className="py-3 pr-4">{cell}</td>)}</tr>)}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}
