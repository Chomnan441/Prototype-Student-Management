import { useState } from "react";
import type { FormEvent } from "react";
import { useNavigate } from "react-router-dom";
import { ConfirmDialog } from "../components/ui/ConfirmDialog";
import { useSession } from "../hooks/useSession";
import { useDomain } from "../hooks/useDomain";
import { useStudents } from "../hooks/useStudents";
import { useToast } from "../hooks/useToast";
import { formatStudentCode } from "../services/domain/studentCodes";

export function SettingsPage() {
  const { user } = useSession();
  const { resetDemoData } = useStudents();
  const { persistenceWarning, snapshot, updateStudentCodeSettings } = useDomain();
  const { pushToast } = useToast();
  const navigate = useNavigate();
  const [confirmReset, setConfirmReset] = useState(false);
  const settings = snapshot.studentCodeSettings;
  const [prefix, setPrefix] = useState(settings.prefix);
  const [sequenceWidth, setSequenceWidth] = useState(String(settings.sequenceWidth));
  const [nextSequence, setNextSequence] = useState(String(settings.nextSequence));
  const [settingsError, setSettingsError] = useState("");

  function reset() {
    resetDemoData();
    setConfirmReset(false);
    pushToast("Demo student data has been reset.");
    navigate("/students");
  }

  return (
    <div className="space-y-6 p-4 sm:p-6 lg:p-8">
      <header>
        <h1 className="text-2xl font-semibold tracking-tight text-slate-900">Settings</h1>
        <p className="mt-1 max-w-2xl text-sm text-slate-500">
          Demo controls for this browser. Accounts and student records are not connected to a server.
        </p>
      </header>

      <section className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm">
        <h2 className="text-base font-semibold text-slate-900">Signed-in staff</h2>
        <dl className="mt-4 grid gap-4 sm:grid-cols-3">
          <div>
            <dt className="text-xs font-medium uppercase tracking-wide text-slate-500">Name</dt>
            <dd className="mt-1 text-sm text-slate-900">{user?.name}</dd>
          </div>
          <div>
            <dt className="text-xs font-medium uppercase tracking-wide text-slate-500">Role</dt>
            <dd className="mt-1 text-sm text-slate-900">{user?.role === "admin" ? "Admin" : "Staff"}</dd>
          </div>
          <div>
            <dt className="text-xs font-medium uppercase tracking-wide text-slate-500">Email</dt>
            <dd className="mt-1 text-sm text-slate-900">{user?.email}</dd>
          </div>
        </dl>
      </section>

      <section className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm">
        <h2 className="text-base font-semibold text-slate-900">Student code sequence</h2>
        <p className="mt-2 max-w-2xl text-sm leading-6 text-slate-600">
          New student codes join the prefix to the next sequence. The digits are stored as configured values and are not given a meaning here.
          The next code with the values below is {formatStudentCode(
            {
              prefix: prefix || settings.prefix,
              sequenceWidth: Number(sequenceWidth) || settings.sequenceWidth,
              nextSequence: Number(nextSequence) || settings.nextSequence,
            },
            Number(nextSequence) || settings.nextSequence,
          )}.
        </p>
        <form
          className="mt-4 grid gap-4 sm:grid-cols-3"
          onSubmit={(event: FormEvent) => {
            event.preventDefault();
            try {
              updateStudentCodeSettings({
                prefix,
                sequenceWidth: Number(sequenceWidth),
                nextSequence: Number(nextSequence),
              });
              setSettingsError("");
              pushToast("Student code sequence saved.");
            } catch (caught) {
              const message = caught instanceof Error ? caught.message : "The sequence could not be saved.";
              setSettingsError(message);
              pushToast(message, "error");
            }
          }}
        >
          <label className="block text-sm font-medium text-slate-700" htmlFor="code-prefix">
            Prefix
            <input id="code-prefix" className="mt-1 h-10 w-full rounded-lg border border-slate-300 px-3 text-sm outline-none focus-visible:ring-2 focus-visible:ring-indigo-500" value={prefix} onChange={(event) => setPrefix(event.target.value)} />
          </label>
          <label className="block text-sm font-medium text-slate-700" htmlFor="code-width">
            Sequence width
            <input id="code-width" inputMode="numeric" className="mt-1 h-10 w-full rounded-lg border border-slate-300 px-3 text-sm outline-none focus-visible:ring-2 focus-visible:ring-indigo-500" value={sequenceWidth} onChange={(event) => setSequenceWidth(event.target.value)} />
          </label>
          <label className="block text-sm font-medium text-slate-700" htmlFor="code-next">
            Next sequence
            <input id="code-next" inputMode="numeric" className="mt-1 h-10 w-full rounded-lg border border-slate-300 px-3 text-sm outline-none focus-visible:ring-2 focus-visible:ring-indigo-500" value={nextSequence} onChange={(event) => setNextSequence(event.target.value)} />
          </label>
          {settingsError ? <p className="text-sm text-rose-600 sm:col-span-3">{settingsError}</p> : null}
          <div className="sm:col-span-3">
            <button type="submit" className="inline-flex h-10 items-center rounded-lg bg-indigo-600 px-4 text-sm font-medium text-white outline-none hover:bg-indigo-700 focus-visible:ring-2 focus-visible:ring-indigo-500">
              Save sequence
            </button>
          </div>
        </form>
      </section>

      {persistenceWarning ? (
        <section className="rounded-xl border border-amber-200 bg-amber-50 p-5">
          <h2 className="text-base font-semibold text-amber-900">Stored domain data was not replaced</h2>
          <p className="mt-2 text-sm leading-6 text-amber-900">{persistenceWarning}</p>
        </section>
      ) : null}

      <section className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm">
        <h2 className="text-base font-semibold text-slate-900">Reset Demo Data</h2>
        <p className="mt-2 max-w-2xl text-sm leading-6 text-slate-600">
          Restore the original student roster in the shared domain snapshot. Students you added or edited will be replaced.
          The earlier student archive stays in this browser and is not deleted. Legacy session counts are not converted into hours.
        </p>
        <button
          type="button"
          className="mt-4 inline-flex h-10 items-center rounded-lg border border-rose-200 bg-rose-50 px-4 text-sm font-medium text-rose-700 outline-none hover:bg-rose-100 focus-visible:ring-2 focus-visible:ring-rose-500"
          onClick={() => setConfirmReset(true)}
        >
          Reset Demo Data
        </button>
      </section>

      <ConfirmDialog
        open={confirmReset}
        title="Reset demo data"
        description="This replaces the shared domain snapshot in this browser with the original demo roster. Added and edited students will be lost. The earlier student archive is kept."
        confirmLabel="Reset data"
        tone="danger"
        onCancel={() => setConfirmReset(false)}
        onConfirm={reset}
      />
    </div>
  );
}
