import { useEffect, useMemo, useState } from "react";
import { Plus, SearchX, Users } from "lucide-react";
import { useSearchParams } from "react-router-dom";
import { StudentFormModal } from "../components/students/StudentFormModal";
import { StudentSummaryCards } from "../components/students/StudentSummaryCards";
import { StudentTable } from "../components/students/StudentTable";
import { StudentToolbar } from "../components/students/StudentToolbar";
import { ConfirmDialog } from "../components/ui/ConfirmDialog";
import { EmptyState } from "../components/ui/EmptyState";
import { Pagination } from "../components/ui/Pagination";
import { useSession } from "../hooks/useSession";
import { useAccess } from "../hooks/useAccess";
import { useDomain } from "../hooks/useDomain";
import { useStudents } from "../hooks/useStudents";
import { useToast } from "../hooks/useToast";
import type { ExistingStudentExtras } from "../services/domain/existingStudent";
import { selectStudentListFacts } from "../services/domain/selectors";
import { describeNextCode } from "../services/domain/studentIdentity";
import type { SortKey, StatusFilter, Student, StudentDraft } from "../types";
import { displayName, todayISO } from "../utils/format";
import { filterAndSortStudents } from "../utils/students";

export function StudentManagementPage() {
  const { students, deletedStudents, addStudent, addExistingStudent, updateStudent, setStudentStatus, deleteStudent, restoreStudent } = useStudents();
  const { snapshot } = useDomain();
  const { user } = useSession();
  const { can } = useAccess();
  const { pushToast } = useToast();
  const canCreate = can("students.create");
  const canUpdate = can("students.update");
  const canDelete = can("students.delete");
  const [params, setParams] = useSearchParams();
  const requestedStatus = params.get("status");
  const urlStatus: StatusFilter = requestedStatus === "active" || requestedStatus === "inactive" ? requestedStatus : "all";
  const [query, setQuery] = useState("");
  const [status, setStatusState] = useState<StatusFilter>(urlStatus);
  const [seenStatus, setSeenStatus] = useState(requestedStatus);
  if (requestedStatus !== seenStatus) {
    setSeenStatus(requestedStatus);
    setStatusState(urlStatus);
  }
  function setStatus(value: StatusFilter) {
    setStatusState(value);
    const next = new URLSearchParams(params);
    if (value === "all") next.delete("status");
    else next.set("status", value);
    setParams(next, { replace: true });
  }
  const [sort, setSort] = useState<SortKey>("newest");
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(10);
  const [form, setForm] = useState<{ mode: "create" | "edit" | "existing"; draft: StudentDraft } | null>(null);
  const [statusTarget, setStatusTarget] = useState<Student | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<Student | null>(null);

  const filtered = useMemo(
    () => filterAndSortStudents(students, query, status, sort),
    [students, query, status, sort],
  );

  useEffect(() => {
    const totalPages = Math.max(1, Math.ceil(filtered.length / pageSize));
    if (page > totalPages) setPage(totalPages);
  }, [filtered.length, page, pageSize]);

  const pageRows = filtered.slice((page - 1) * pageSize, page * pageSize);
  const facts = Object.fromEntries(pageRows.map((student) => [student.id, selectStudentListFacts(snapshot, student.id)]));
  const staffNames = Object.fromEntries(snapshot.staffUsers.map((staff) => [staff.id, staff.name]));
  const canRestore = user?.role === "admin" && user.accountStatus === "active";
  const nextStatus = statusTarget?.status === "active" ? "inactive" : "active";

  function emptyDraft(studentCode: string): StudentDraft {
    return {
      id: "",
      studentCode,
      firstName: "",
      lastName: "",
      nickname: "",
      parentName: "",
      phone: "",
      registrationDate: todayISO(),
      status: "active",
      note: "",
    };
  }

  function openCreate() {
    setForm({ mode: "create", draft: emptyDraft(describeNextCode(snapshot)) });
  }

  function openExisting() {
    setForm({ mode: "existing", draft: emptyDraft("") });
  }

  function openEdit(student: Student) {
    setForm({
      mode: "edit",
      draft: {
        id: student.id,
        studentCode: student.studentCode,
        firstName: student.firstName,
        lastName: student.lastName,
        nickname: student.nickname,
        parentName: student.parentName,
        phone: student.phone,
        registrationDate: student.registrationDate,
        status: student.status,
        note: student.note,
      },
    });
  }

  function saveStudent(draft: StudentDraft, extras: ExistingStudentExtras | null) {
    if (!form) return;
    try {
      if (form.mode === "create") {
        const created = addStudent(draft);
        pushToast(`Added ${displayName(created.nickname, created.firstName)} (${created.studentCode}).`);
        setSort("newest");
        setPage(1);
      } else if (form.mode === "existing") {
        const created = addExistingStudent(draft, extras ?? { courses: [], outstandingBalanceBaht: null, prepaidCreditBaht: null });
        pushToast(`Added existing student ${displayName(created.nickname, created.firstName)} (${created.studentCode}).`);
        setSort("newest");
        setPage(1);
      } else {
        updateStudent(draft);
        pushToast(`Updated ${displayName(draft.nickname, draft.firstName)}.`);
      }
      setForm(null);
    } catch (caught) {
      pushToast(caught instanceof Error ? caught.message : "That change was refused.", "error");
    }
  }

  function confirmStatusChange() {
    if (!statusTarget) return;
    try {
      setStudentStatus(statusTarget.id, nextStatus);
      pushToast(
        `Marked ${displayName(statusTarget.nickname, statusTarget.firstName)} as ${nextStatus === "active" ? "Active" : "Inactive"}.`,
      );
      setStatusTarget(null);
    } catch (caught) {
      pushToast(caught instanceof Error ? caught.message : "That change was refused.", "error");
    }
  }

  function confirmDelete() {
    if (!deleteTarget) return;
    try {
      deleteStudent(deleteTarget.id);
      pushToast(`Deleted ${displayName(deleteTarget.nickname, deleteTarget.firstName)} (${deleteTarget.studentCode}). Financial history was kept.`);
      setDeleteTarget(null);
    } catch (caught) {
      pushToast(caught instanceof Error ? caught.message : "That change was refused.", "error");
    }
  }

  return (
    <div className="space-y-6 p-4 sm:p-6 lg:p-8">
      <header className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-slate-900">Student Management</h1>
          <p className="mt-1 max-w-2xl text-sm text-slate-500">
            Manage student information, enrollment, and student records.
          </p>
        </div>
        {canCreate ? (
          <div className="flex flex-col gap-2 sm:flex-row">
            <button
              type="button"
              className="inline-flex h-10 items-center justify-center gap-2 rounded-lg bg-indigo-600 px-4 text-sm font-medium text-white outline-none hover:bg-indigo-700 focus-visible:ring-2 focus-visible:ring-indigo-500 focus-visible:ring-offset-2"
              onClick={openCreate}
            >
              <Plus className="size-4" aria-hidden="true" />
              Add New Student
            </button>
            <button
              type="button"
              className="inline-flex h-10 items-center justify-center gap-2 rounded-lg border border-slate-300 bg-white px-4 text-sm font-medium text-slate-700 outline-none hover:bg-slate-50 focus-visible:ring-2 focus-visible:ring-indigo-500"
              onClick={openExisting}
            >
              Add Existing Student
            </button>
          </div>
        ) : null}
      </header>

      <StudentSummaryCards students={students} />

      <StudentToolbar
        query={query}
        status={status}
        sort={sort}
        matchCount={filtered.length}
        totalCount={students.length}
        onQueryChange={(value) => {
          setQuery(value);
          setPage(1);
        }}
        onStatusChange={(value) => {
          setStatus(value);
          setPage(1);
        }}
        onSortChange={(value) => {
          setSort(value);
          setPage(1);
        }}
        onClear={() => {
          setQuery("");
          setStatus("all");
          setSort("newest");
          setPage(1);
        }}
      />

      <section className="overflow-hidden rounded-xl border border-slate-200 bg-white shadow-sm">
        {students.length === 0 ? (
          <EmptyState
            icon={Users}
            title="No students yet"
            description="Add the first student record to start the roster."
            action={
              canCreate ? (
                <button
                  type="button"
                  className="inline-flex h-10 items-center gap-2 rounded-lg bg-indigo-600 px-4 text-sm font-medium text-white outline-none hover:bg-indigo-700 focus-visible:ring-2 focus-visible:ring-indigo-500"
                  onClick={openCreate}
                >
                  <Plus className="size-4" aria-hidden="true" />
                  Add Student
                </button>
              ) : undefined
            }
          />
        ) : filtered.length === 0 ? (
          <EmptyState
            icon={SearchX}
            title="No students match"
            description="Try a different name, nickname, student ID, or status."
            action={
              <button
                type="button"
                className="inline-flex h-10 items-center rounded-lg border border-slate-300 bg-white px-4 text-sm font-medium text-slate-700 outline-none hover:bg-slate-50 focus-visible:ring-2 focus-visible:ring-indigo-500"
                onClick={() => {
                  setQuery("");
                  setStatus("all");
                  setSort("newest");
                  setPage(1);
                }}
              >
                Clear Filters
              </button>
            }
          />
        ) : (
          <>
            <StudentTable
              students={pageRows}
              facts={facts}
              staffNames={staffNames}
              canUpdate={canUpdate}
              canDelete={canDelete}
              onEdit={openEdit}
              onChangeStatus={setStatusTarget}
              onDelete={setDeleteTarget}
            />
            <Pagination
              page={page}
              pageSize={pageSize}
              total={filtered.length}
              onPageChange={setPage}
              onPageSizeChange={(size) => {
                setPageSize(size);
                setPage(1);
              }}
            />
          </>
        )}
      </section>

      {canRestore && deletedStudents.length > 0 ? (
        <section className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm">
          <h2 className="text-base font-semibold text-slate-900">Deleted students</h2>
          <p className="mt-1 max-w-2xl text-sm text-slate-500">
            Restore is a proposed admin action. It is not a confirmed business rule. Courses and payments stay attached to the internal student id.
          </p>
          <ul className="mt-4 divide-y divide-slate-100">
            {deletedStudents.map((student) => (
              <li key={student.id} className="flex flex-col gap-2 py-3 sm:flex-row sm:items-center sm:justify-between">
                <p className="text-sm text-slate-700">
                  <span className="font-medium text-slate-900">{student.studentCode}</span>{" "}
                  {displayName(student.nickname, student.firstName)}
                </p>
                <button
                  type="button"
                  className="inline-flex h-9 items-center rounded-lg border border-slate-300 px-3 text-sm font-medium text-slate-700 outline-none hover:bg-slate-50 focus-visible:ring-2 focus-visible:ring-indigo-500"
                  onClick={() => {
                    try {
                      restoreStudent(student.id);
                      pushToast(`Restored ${displayName(student.nickname, student.firstName)} (${student.studentCode}).`);
                    } catch (caught) {
                      pushToast(caught instanceof Error ? caught.message : "That change was refused.", "error");
                    }
                  }}
                >
                  Restore
                </button>
              </li>
            ))}
          </ul>
        </section>
      ) : null}

      {form ? (
        <StudentFormModal
          key={`${form.mode}-${form.draft.id || "new"}`}
          mode={form.mode}
          initial={form.draft}
          subjects={snapshot.subjects
            .filter((subject) => subject.deletedAt === null && subject.active)
            .map((subject) => ({ id: subject.id, name: subject.name }))}
          availableHours={snapshot.systemConfiguration.availableTargetHours}
          defaultTargetHours={snapshot.systemConfiguration.defaultTargetHours}
          rates={snapshot.rateVersions.filter((rate) => rate.deletedAt === null).map((rate) => {
            const table = snapshot.rateTables.find((item) => item.id === rate.rateTableId);
            return { id: rate.id, label: table?.name ?? rate.id };
          })}
          audit={
            form.mode === "edit"
              ? {
                  createdAt: snapshot.students.find((student) => student.id === form.draft.id)?.createdAt ?? "",
                  createdBy: staffNames[snapshot.students.find((student) => student.id === form.draft.id)?.createdBy ?? ""] ?? "",
                  updatedAt: snapshot.students.find((student) => student.id === form.draft.id)?.updatedAt ?? "",
                  updatedBy: staffNames[snapshot.students.find((student) => student.id === form.draft.id)?.updatedBy ?? ""] ?? "",
                }
              : null
          }
          onClose={() => setForm(null)}
          onSubmit={saveStudent}
        />
      ) : null}

      <ConfirmDialog
        open={Boolean(statusTarget)}
        title="Change student status"
        description={
          statusTarget
            ? `Change ${displayName(statusTarget.nickname, statusTarget.firstName)} (${statusTarget.studentCode}) from ${statusTarget.status === "active" ? "Active" : "Inactive"} to ${nextStatus === "active" ? "Active" : "Inactive"}? The student record will be kept.`
            : ""
        }
        confirmLabel={nextStatus === "active" ? "Mark as Active" : "Mark as Inactive"}
        onCancel={() => setStatusTarget(null)}
        onConfirm={confirmStatusChange}
      />
      <ConfirmDialog
        open={Boolean(deleteTarget)}
        title="Delete student"
        description={
          deleteTarget
            ? `Delete ${displayName(deleteTarget.nickname, deleteTarget.firstName)} (${deleteTarget.studentCode})? The student leaves the roster. Courses, payments, and receipts stay on the internal id.`
            : ""
        }
        confirmLabel="Delete student"
        tone="danger"
        onCancel={() => setDeleteTarget(null)}
        onConfirm={confirmDelete}
      />
    </div>
  );
}
