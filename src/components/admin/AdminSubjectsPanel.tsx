import { useState } from "react";
import type { FormEvent } from "react";
import { useDomain } from "../../hooks/useDomain";
import { useToast } from "../../hooks/useToast";
import { adminCard, adminErrorMessage, adminField, adminPrimary, adminQuiet } from "./adminStyles";

export function AdminSubjectsPanel() {
  const { snapshot, saveSubject, deactivateSubject } = useDomain();
  const { pushToast } = useToast();
  const [name, setName] = useState("");
  const [editingId, setEditingId] = useState("");
  const [error, setError] = useState("");
  const subjects = snapshot.subjects.filter((subject) => subject.deletedAt === null);

  function run(action: () => void, success: string) {
    try {
      setError("");
      action();
      pushToast(success);
    } catch (caught) {
      const message = adminErrorMessage(caught);
      setError(message);
      pushToast(message, "error");
    }
  }

  function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    run(() => {
      saveSubject({ id: editingId, name });
      setName("");
      setEditingId("");
    }, "Subject saved.");
  }

  return (
    <div className="space-y-4">
      <section className={adminCard}>
        <h2 className="text-base font-semibold text-slate-900">Subjects</h2>
        <p className="mt-1 text-sm leading-6 text-slate-500">
          Math and Math Adv. are separate subjects. Math Online is not a subject. Online and On-site are learning modes
          for every subject. Deactivating a subject keeps older courses linked to it.
        </p>
        <form className="mt-4 flex flex-col gap-3 sm:flex-row sm:items-end" onSubmit={onSubmit}>
          <label className="block flex-1 text-sm font-medium text-slate-700">
            {editingId ? "Edit subject" : "New subject"}
            <input className={adminField} value={name} onChange={(event) => setName(event.target.value)} />
          </label>
          <button type="submit" className={adminPrimary}>
            Save subject
          </button>
          {editingId ? (
            <button
              type="button"
              className={adminQuiet}
              onClick={() => {
                setEditingId("");
                setName("");
              }}
            >
              Cancel edit
            </button>
          ) : null}
        </form>
        {error ? (
          <p className="mt-3 text-sm text-rose-700" role="alert">
            {error}
          </p>
        ) : null}
      </section>
      <section className="overflow-x-auto rounded-xl border border-slate-200 bg-white shadow-sm">
        <table className="min-w-full text-left text-sm">
          <thead className="border-b border-slate-200 text-xs uppercase tracking-wide text-slate-500">
            <tr>
              <th scope="col" className="px-4 py-3 font-medium">Subject</th>
              <th scope="col" className="px-4 py-3 font-medium">Courses</th>
              <th scope="col" className="px-4 py-3 font-medium">Status</th>
              <th scope="col" className="px-4 py-3 font-medium">Actions</th>
            </tr>
          </thead>
          <tbody>
            {subjects.map((subject) => {
              const courseCount = snapshot.studentCourses.filter(
                (course) => course.subjectId === subject.id && course.deletedAt === null,
              ).length;
              return (
                <tr key={subject.id} className="border-b border-slate-100 last:border-b-0">
                  <td className="px-4 py-3 font-medium text-slate-900">{subject.name}</td>
                  <td className="px-4 py-3 text-slate-600">{courseCount}</td>
                  <td className="px-4 py-3 text-slate-600">{subject.active ? "Active" : "Inactive"}</td>
                  <td className="px-4 py-3">
                    <div className="flex flex-wrap gap-2">
                      <button
                        type="button"
                        className={adminQuiet}
                        onClick={() => {
                          setEditingId(subject.id);
                          setName(subject.name);
                        }}
                      >
                        Edit
                      </button>
                      {subject.active ? (
                        <button
                          type="button"
                          className={adminQuiet}
                          onClick={() => run(() => deactivateSubject(subject.id), `${subject.name} deactivated.`)}
                        >
                          Deactivate
                        </button>
                      ) : null}
                    </div>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </section>
    </div>
  );
}
